import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import { canonicalDigest } from "../contracts/canonical-json"
import type { IntegrationSuite } from "./config"
import { prepareIntegrationHandoff, verifyIntegrationHandoff } from "./handoff"
import type { IntegrationResult, IntegrationStage } from "./model"
import { MAX_INTEGRATION_SUMMARY_BYTES, writeIntegrationArtifacts } from "./report"
import { integrationVerification } from "./verification"
import type { VerificationPlan } from "../contracts/verification"

const fileDigest = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`

async function fixture(onCleanup: (callback: () => Promise<void>) => void, adapter: IntegrationSuite["adapter"] = "web") {
  const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "ui-eval-handoff-")))
  onCleanup(() => rm(projectRoot, { recursive: true, force: true }))
  const startedAt = Date.now()
  const pin = { repository: "https://example.invalid/ui-eval.git", revision: "a".repeat(40) }
  const suite: IntegrationSuite = {
    apiVersion: "uieval.io/integration-v1alpha1", kind: "IntegrationSuite",
    projectId: "candidate", id: "smoke", adapter,
    checks: [{ id: "check-fixture", phase: "before", dimension: "fixture", command: "node", args: [], timeoutMs: 1000, failureOutcome: "infrastructure" }],
    scenarios: [{ id: "home", timeoutMs: 1000 }],
  }
  const deviceId = adapter === "native-pilot" ? "12345678-1234-1234-1234-123456789abc" : undefined
  const executionId = "current-run"
  const directory = join(projectRoot, ".ui-eval", "integration", executionId)
  const stage = (id: string, kind: IntegrationStage["kind"]): IntegrationStage => ({
    id, kind, status: "not-run", reason: "Required stage has not run", durationMs: 0, reports: [],
  })
  const result: IntegrationResult = {
    apiVersion: suite.apiVersion, kind: "IntegrationResult", executionId, adapter,
    projectId: suite.projectId, suiteId: suite.id, suiteDigest: canonicalDigest(suite), engine: pin,
    ...(deviceId ? { deviceId } : {}),
    startedAt: new Date(startedAt).toISOString(), durationMs: 123, exitCode: 2, status: "inconclusive",
    stages: [stage("engine-before", "engine"), stage("source-before", "source"),
      { ...stage("check-fixture", "check"), dimension: "fixture" }, stage("home", "scenario"),
      stage("evidence-after", "evidence"), stage("source-after", "source"), stage("engine-after", "engine")],
    summaryPath: join(directory, "summary.json"), summaryHtmlPath: join(directory, "summary.html"),
    limitations: [],
  }
  await writeIntegrationArtifacts(result, projectRoot)
  return { result, projectRoot, pin, suite, deviceId, startedAt, exitCode: result.exitCode }
}

describe("integration handoff verification", () => {
  it.for(["web", "native-pilot"] as const)("verifies the published pair for %s", async (adapter, { onTestFinished }) => {
    const expected = await fixture(onTestFinished, adapter)
    const verified = await verifyIntegrationHandoff(expected.result, expected)
    expect(verified.result).toEqual(expected.result)
    const { summaryPath, summaryHtmlPath } = expected.result
    expect(verified.jsonDigest).toBe(fileDigest(await readFile(summaryPath)))
    expect(verified.htmlDigest).toBe(fileDigest(await readFile(summaryHtmlPath)))
  })

  it("rejects a different suite, pin, device, exit or invocation", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished, "native-pilot")
    for (const changed of [
      { suite: { ...expected.suite, scenarios: [{ id: "other", timeoutMs: 1000 }] } },
      { pin: { ...expected.pin, revision: "b".repeat(40) } },
      { deviceId: "87654321-1234-1234-1234-123456789abc" },
      { exitCode: 0 },
      { startedAt: expected.startedAt + 1 },
      { startedAt: Number.NaN },
    ]) await expect(verifyIntegrationHandoff(expected.result, { ...expected, ...changed })).rejects.toThrow()
    await expect(verifyIntegrationHandoff({ ...expected.result, startedAt: "invalid" }, expected)).rejects.toThrow()
  })

  it("keeps an interrupted report diagnostic even when both summaries exist", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const interrupted = { ...expected.result, exitCode: 143, status: "interrupted" } as const
    await writeIntegrationArtifacts(interrupted, expected.projectRoot)
    await expect(verifyIntegrationHandoff(interrupted, { ...expected, exitCode: 143 })).resolves.toMatchObject({ result: { status: "interrupted" } })
    await expect(verifyIntegrationHandoff(interrupted, expected)).rejects.toThrow()
  })

  it("rejects matching summaries that omit a mandatory scenario or check", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const adapterReport = {
      executionId: "capture", variantKey: "default", status: "pass" as const,
      reportPath: ".ui-eval/runs/capture/report.json", htmlPath: ".ui-eval/runs/capture/report.html",
      reportDigest: `sha256:${"a".repeat(64)}`, htmlDigest: `sha256:${"b".repeat(64)}`, capabilities: [],
    }
    for (const missing of ["home", "check-fixture"]) {
      const stages = expected.result.stages.filter(({ id }) => id !== missing).map((stage) => ({
        ...stage, status: "pass" as const, reports: stage.kind === "scenario" ? [adapterReport] : [],
      }))
      const result: IntegrationResult = { ...expected.result, exitCode: 0, status: "pass", stages }
      await writeIntegrationArtifacts(result, expected.projectRoot)
      await expect(verifyIntegrationHandoff(result, { ...expected, exitCode: 0 })).rejects.toThrow(/mandatory stages/)
    }
  })

  it("rejects successful source stages without provenance and misclassified command failures", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const { result } = expected
    const sourceStage = result.stages.find(({ id }) => id === "source-before")!
    sourceStage.status = "pass"
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/source provenance/)
    sourceStage.status = "not-run"
    result.stages.find(({ id }) => id === "check-fixture")!.status = "fail"
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/failure classifications/)
  })

  it("requires the plan selected before launch and the reviewed command evidence level", async ({ onTestFinished }) => {
    const fixtureResult = await fixture(onTestFinished)
    const { projectRoot, suite, result, pin } = fixtureResult
    suite.verificationPlan = "ui-eval/plan.json"
    await mkdir(join(projectRoot, "ui-eval"))
    const plan: VerificationPlan = {
      kind: "VerificationPlan", apiVersion: "uieval.io/verification-v1alpha1",
      id: "home-plan", projectId: suite.projectId, outcome: "Home is reachable",
      plannedAt: new Date().toISOString(), planningContext: "Synthetic fixture",
      requirements: [{ id: "home", category: "ui", rationale: "Smoke coverage", expectedOutcome: "Home opens",
        level: "L4", environment: { platform: "web" }, selector: { kind: "scenario", id: "home" }, visualReview: false }],
      omissions: [],
    }
    await writeFile(join(projectRoot, suite.verificationPlan), JSON.stringify(plan))
    const expected = { ...await prepareIntegrationHandoff({ projectRoot, suite, pin }), exitCode: 2 }
    result.suiteDigest = canonicalDigest(suite)
    result.startedAt = new Date(expected.startedAt).toISOString()
    await writeIntegrationArtifacts(result, projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/verification plan/)
    result.verification = integrationVerification(suite, result, { ...plan, outcome: "Changed before the engine loaded it" })
    await writeIntegrationArtifacts(result, projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/verification plan/)
    result.source = { repository: "https://example.invalid/candidate", commitSha: "c".repeat(40), dirtyTree: false }
    result.sourceDigest = canonicalDigest(result.source)
    const differentChecks = suite.checks.map((check) => ({ ...check, verificationLevel: "L3" as const }))
    result.verification = integrationVerification({ ...suite, checks: differentChecks }, result, plan)
    await writeIntegrationArtifacts(result, projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/reviewed suite/)
    result.verification = integrationVerification(suite, result, plan)
    await writeIntegrationArtifacts(result, projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).resolves.toMatchObject({ result })
  })

  it("rejects claimed recovery when the native suite cannot replay the scenario", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished, "native-pilot")
    const result = expected.result
    const stage = result.stages.find(({ id }) => id === "home")!
    stage.status = "pass"
    stage.reusedFrom = "previous"
    stage.reports = [{ executionId: "capture", variantKey: "ios-simulator", status: "pass",
      reportPath: ".ui-eval/native-runs/capture/report.json", htmlPath: ".ui-eval/native-runs/capture/report.html",
      reportDigest: `sha256:${"a".repeat(64)}`, htmlDigest: `sha256:${"b".repeat(64)}`, capabilities: [] }]
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/unauthorized scenario recovery/)
  })

  it("requires the recovery witness and attempt reports dictated by the observed stages", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished, "native-pilot")
    const { result, suite } = expected
    suite.recovery = { maxAttempts: 2, context: { command: "node", args: [], timeoutMs: 1000 } }
    suite.scenarios[0].replaySafe = true
    result.suiteDigest = canonicalDigest(suite)
    result.recoveryContextDigest = `sha256:${"c".repeat(64)}`
    const stageIndex = result.stages.findIndex(({ id }) => id === "home")
    const stage = result.stages[stageIndex]
    for (const [offset, phase] of ["before", "after"].entries()) {
      result.stages.splice(stageIndex + offset * 2, 0, {
        ...stage, id: `recovery-context-${phase}`, kind: "check", dimension: "fixture-state",
      })
    }
    stage.status = "inconclusive"
    stage.attempts = [
      { status: "inconclusive", durationMs: 1, reason: "No adapter report was returned", reports: [] },
      { status: "inconclusive", durationMs: 1, reason: "Second attempt", reports: [] },
    ]
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/unauthorized scenario recovery/)
    stage.attempts[0].reports = [{ executionId: "capture", variantKey: "ios-simulator", status: "inconclusive",
      reportPath: ".ui-eval/native-runs/capture/report.json", htmlPath: ".ui-eval/native-runs/capture/report.html",
      reportDigest: `sha256:${"a".repeat(64)}`, htmlDigest: `sha256:${"b".repeat(64)}`, capabilities: [] }]
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).resolves.toMatchObject({ result })
    delete result.recoveryContextDigest
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/unauthorized scenario recovery/)
    result.stages.find(({ id }) => id === "recovery-context-before")!.status = "pass"
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/unexpected recovery context/)
    result.recoveryContextDigest = `sha256:${"c".repeat(64)}`
    stage.reports = [{ ...stage.attempts[0].reports[0], status: "pass" }]
    stage.status = "pass"
    delete stage.attempts
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).rejects.toThrow(/unauthorized scenario recovery/)
  })

  it.for(["recovery-context-before", "recovery-context-after"])("allows ordinary check %s in a suite without recovery", async (id, { onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const { result, suite } = expected
    suite.checks[0].id = id
    result.suiteDigest = canonicalDigest(suite)
    const check = result.stages.find(({ kind }) => kind === "check")!
    check.id = id
    check.status = "pass"
    await writeIntegrationArtifacts(result, expected.projectRoot)
    await expect(verifyIntegrationHandoff(result, expected)).resolves.toMatchObject({ result })
  })

  it("rejects missing, oversized and contradictory reports", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const { summaryPath, summaryHtmlPath } = expected.result
    await writeFile(summaryHtmlPath, "<html>Unrelated report</html>")
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/HTML/)
    await writeIntegrationArtifacts(expected.result, expected.projectRoot)
    const json = await readFile(summaryPath, "utf8")
    await writeFile(summaryPath, json.replace("{\n", '{\n  "status": "fail",\n'))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/JSON/)
    const { kind, ...rest } = expected.result
    await writeFile(summaryPath, JSON.stringify({ ...rest, kind }, null, 2) + "\n")
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/JSON/)
    await writeFile(summaryPath, JSON.stringify({ ...expected.result, durationMs: 456 }))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/JSON/)
    await writeFile(summaryPath, Buffer.alloc(MAX_INTEGRATION_SUMMARY_BYTES + 1))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/bounded/)
    await rm(summaryPath)
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow()
  })

  it("rejects invalid UTF-8 even if a lossy decoder would recover the result", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    expected.result.limitations = ["Literal replacement character: �"]
    await writeIntegrationArtifacts(expected.result, expected.projectRoot)
    const path = expected.result.summaryPath
    const bytes = await readFile(path)
    const replacement = Buffer.from("�")
    const offset = bytes.indexOf(replacement)
    expect(offset).toBeGreaterThan(0)
    await writeFile(path, Buffer.concat([bytes.subarray(0, offset), Buffer.of(0xff), bytes.subarray(offset + replacement.length)]))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/JSON summary/)
  })

  it("publishes neither projection when the rendered HTML exceeds the shared byte limit", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const result = expected.result
    await rm(result.summaryPath)
    await rm(result.summaryHtmlPath)
    result.limitations = [">".repeat(MAX_INTEGRATION_SUMMARY_BYTES / 4)]
    await expect(writeIntegrationArtifacts(result, expected.projectRoot)).rejects.toThrow(/publication byte limit/)
    await expect(readFile(result.summaryPath)).rejects.toMatchObject({ code: "ENOENT" })
    await expect(readFile(result.summaryHtmlPath)).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("rejects foreign paths and symlinked summaries or execution directories", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const { summaryPath, summaryHtmlPath } = expected.result
    await expect(verifyIntegrationHandoff({ ...expected.result, executionId: ".." }, expected)).rejects.toThrow()
    await expect(verifyIntegrationHandoff({ ...expected.result, summaryPath: join(expected.projectRoot, "other.json") }, expected)).rejects.toThrow()
    const otherDirectory = join(expected.projectRoot, "other")
    await mkdir(otherDirectory)
    const otherFile = join(otherDirectory, "summary.html")
    await writeFile(otherFile, await readFile(summaryHtmlPath))
    await rm(summaryHtmlPath)
    await symlink(otherFile, summaryHtmlPath)
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/symlink/)
    await writeFile(join(otherDirectory, "summary.json"), await readFile(summaryPath))
    await rm(dirname(summaryPath), { recursive: true })
    await symlink(otherDirectory, dirname(summaryPath), "dir")
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/symlink/)
  })

  it("accepts ordinary containment under a differently cased directory on case-insensitive filesystems", async ({ onTestFinished, skip }) => {
    const expected = await fixture(onTestFinished)
    const directory = join(expected.projectRoot, ".ui-eval")
    const temporary = join(expected.projectRoot, "temporary")
    await rename(directory, temporary)
    await rename(temporary, join(expected.projectRoot, ".UI-EVAL"))
    if (!(await realpath(directory).catch(() => undefined))) skip()
    await expect(verifyIntegrationHandoff(expected.result, expected)).resolves.toMatchObject({ result: expected.result })
  })
})
