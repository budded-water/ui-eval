import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { open, realpath } from "node:fs/promises"
import { join, relative } from "node:path"
import { canonicalDigest } from "../contracts/canonical-json"
import { assertPathContained, assertSafeSegment } from "../storage-local/filesystem"
import { containedPath } from "../wechat-pilot/config"
import type { EnginePin, IntegrationSuite } from "./config"
import { assertIntegrationResult, type IntegrationResult, type IntegrationStage } from "./model"
import { MAX_INTEGRATION_SUMMARY_BYTES, renderIntegrationHtml, serializeIntegrationSummary } from "./report"
import { createIntegrationStages } from "./stages"
import { integrationVerification, loadVerificationPlan } from "./verification"

const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}` as const
const stageIdentity = ({ id, kind, dimension }: IntegrationStage) => [id, kind, dimension ?? null]

export interface IntegrationHandoffScope {
  projectRoot: string
  suite: IntegrationSuite
  pin: EnginePin
  deviceId?: string
  /** The explicitly requested previous execution, if the invocation uses resume. */
  resume?: string
}

export interface IntegrationHandoffExpectation extends IntegrationHandoffScope {
  /** Wall-clock milliseconds taken before launching the pinned engine. */
  startedAt: number
  verificationPlanDigest?: string
  exitCode: number
}

/** Snapshot trusted input, including the contents of a plan addressed by the suite. */
export async function prepareIntegrationHandoff(
  scope: IntegrationHandoffScope,
): Promise<Omit<IntegrationHandoffExpectation, "exitCode">> {
  const expected = structuredClone(scope)
  expected.projectRoot = await realpath(expected.projectRoot)
  const plan = await loadVerificationPlan(expected.projectRoot, expected.suite)
  return { ...expected, startedAt: Date.now(), ...(plan ? { verificationPlanDigest: canonicalDigest(plan) } : {}) }
}

function verifyRecoveryScope(result: IntegrationResult, expected: IntegrationHandoffScope): void {
  const { suite, resume } = expected
  const recoveryStarted = suite.recovery && result.stages.some((stage) => stage.kind === "check" &&
    stage.id === "recovery-context-before" && stage.status === "pass")
  const recoveryFinished = suite.recovery && result.stages.some((stage) => stage.kind === "check" &&
    stage.id === "recovery-context-after" && stage.status === "pass")
  if ((!suite.recovery && (resume || result.resumedFrom || result.recoveryContextDigest)) ||
    ((result.resumedFrom || recoveryStarted) && result.resumedFrom !== resume) ||
    ((result.resumedFrom || recoveryStarted || recoveryFinished) && !result.recoveryContextDigest)) {
    throw new Error("Integration handoff contains unexpected recovery context")
  }
  const scenarios = new Map(suite.scenarios.map((scenario) => [scenario.id, scenario]))
  for (const stage of result.stages) {
    if (stage.kind !== "scenario") continue
    const mayReplay = !!suite.recovery && scenarios.get(stage.id)?.replaySafe === true
    const missingAttempts = suite.recovery && !stage.reusedFrom && !stage.attempts &&
      ["pass", "fail", "needs-review"].includes(stage.status)
    const invalidRetry = stage.attempts?.slice(0, -1).some(({ reports }) =>
      reports.length !== 1 || reports[0].status !== "inconclusive")
    if (missingAttempts || (stage.reusedFrom &&
      (!mayReplay || !result.recoveryContextDigest || stage.reusedFrom !== result.resumedFrom)) ||
      (stage.attempts && (!suite.recovery || invalidRetry ||
        (stage.attempts.length > 1 && !result.recoveryContextDigest) ||
        stage.attempts.length > (mayReplay ? suite.recovery.maxAttempts : 1)))) {
      throw new Error("Integration handoff contains unauthorized scenario recovery")
    }
  }
}

async function readSummary(root: string, path: string): Promise<Buffer> {
  await containedPath(root, relative(root, path))
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_INTEGRATION_SUMMARY_BYTES) {
      throw new Error("Integration summary must be a contained, bounded regular file")
    }
    assertPathContained(root, await realpath(path))
    const buffer = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw new Error("Integration summary changed during read")
    return buffer.subarray(0, offset)
  } finally {
    await file.close()
  }
}

/** Bind an observed engine result to this invocation and its published summaries. */
export async function verifyIntegrationHandoff(
  input: unknown,
  expected: IntegrationHandoffExpectation,
): Promise<{ result: IntegrationResult; jsonDigest: `sha256:${string}`; htmlDigest: `sha256:${string}` }> {
  assertIntegrationResult(input)
  const { suite, pin, deviceId, exitCode, startedAt } = expected
  if (input.exitCode !== exitCode || input.projectId !== suite.projectId || input.suiteId !== suite.id ||
    input.adapter !== suite.adapter || input.deviceId !== deviceId || input.executionProfile !== suite.executionProfile ||
    input.browserChannel !== suite.browserChannel || input.suiteDigest !== canonicalDigest(suite) ||
    canonicalDigest(input.engine) !== canonicalDigest(pin)) {
    throw new Error("Integration handoff differs from the expected scope, engine, device or exit")
  }
  if (canonicalDigest(input.stages.map(stageIdentity)) !== canonicalDigest(createIntegrationStages(suite).all.map(stageIdentity))) {
    throw new Error("Integration handoff differs from the suite's mandatory stages")
  }
  for (const stage of input.stages) {
    if (stage.kind === "source" && stage.status === "pass" && (!input.source || !input.sourceDigest)) {
      throw new Error("Integration handoff lacks the verified source provenance")
    }
    if (stage.kind === "scenario") continue
    if (stage.status === "needs-review" || (stage.status === "fail" &&
      !(stage.kind === "check" && suite.checks.some((check) => check.id === stage.id && check.failureOutcome === "candidate")))) {
      throw new Error("Integration handoff contradicts the suite's stage failure classifications")
    }
  }
  if (Boolean(suite.verificationPlan) !== Boolean(expected.verificationPlanDigest) ||
    input.verification?.assessment.planDigest !== expected.verificationPlanDigest) {
    throw new Error("Integration handoff differs from the expected verification plan")
  }
  if (input.verification &&
    canonicalDigest(integrationVerification(suite, input, input.verification.plan)) !== canonicalDigest(input.verification)) {
    throw new Error("Integration handoff evidence differs from the reviewed suite")
  }
  verifyRecoveryScope(input, expected)
  const runStartedAt = Date.parse(input.startedAt)
  if (!Number.isFinite(startedAt) || !Number.isFinite(runStartedAt) || runStartedAt < startedAt || runStartedAt > Date.now()) {
    throw new Error("Integration handoff is not fresh for this invocation")
  }
  assertSafeSegment(input.executionId, "integration executionId")
  const root = await realpath(expected.projectRoot)
  const directory = join(root, ".ui-eval", "integration", input.executionId)
  if (input.summaryPath !== join(directory, "summary.json") || input.summaryHtmlPath !== join(directory, "summary.html")) {
    throw new Error("Integration summaries must belong to their execution")
  }
  const [json, html] = await Promise.all([
    readSummary(root, input.summaryPath),
    readSummary(root, input.summaryHtmlPath),
  ])
  const persisted: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(json))
  assertIntegrationResult(persisted)
  if (!json.equals(serializeIntegrationSummary(persisted)) || canonicalDigest(persisted) !== canonicalDigest(input)) {
    throw new Error("Integration JSON summary differs from the observed result")
  }
  if (!html.equals(Buffer.from(renderIntegrationHtml(persisted, root)))) {
    throw new Error("Integration HTML summary differs from the canonical JSON")
  }
  return { result: persisted, jsonDigest: digest(json), htmlDigest: digest(html) }
}
