import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import { canonicalDigest } from "../contracts/canonical-json"
import type { IntegrationSuite } from "./config"
import { verifyIntegrationHandoff } from "./handoff"
import type { IntegrationResult } from "./model"
import { writeIntegrationArtifacts } from "./report"

const fileDigest = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`

async function fixture(onCleanup: (callback: () => Promise<void>) => void, adapter: IntegrationSuite["adapter"] = "web") {
  const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "ui-eval-handoff-")))
  onCleanup(() => rm(projectRoot, { recursive: true, force: true }))
  const startedAt = Date.now()
  const pin = { repository: "https://example.invalid/ui-eval.git", revision: "a".repeat(40) }
  const suite: IntegrationSuite = {
    apiVersion: "uieval.io/integration-v1alpha1", kind: "IntegrationSuite",
    projectId: "candidate", id: "smoke", adapter, checks: [],
    scenarios: [{ id: "home", timeoutMs: 1000 }],
  }
  const deviceId = adapter === "native-pilot" ? "12345678-1234-1234-1234-123456789abc" : undefined
  const executionId = "current-run"
  const directory = join(projectRoot, ".ui-eval", "integration", executionId)
  const result: IntegrationResult = {
    apiVersion: suite.apiVersion, kind: "IntegrationResult", executionId, adapter,
    projectId: suite.projectId, suiteId: suite.id, suiteDigest: canonicalDigest(suite), engine: pin,
    ...(deviceId ? { deviceId } : {}),
    startedAt: new Date(startedAt).toISOString(), durationMs: 123, exitCode: 2, status: "inconclusive",
    stages: [{ id: "home", kind: "scenario", status: "not-run", reason: "Required stage has not run", durationMs: 0, reports: [] }],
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

  it("rejects missing, oversized and contradictory reports", async ({ onTestFinished }) => {
    const expected = await fixture(onTestFinished)
    const { summaryPath, summaryHtmlPath } = expected.result
    await writeFile(summaryHtmlPath, "<html>Unrelated report</html>")
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/HTML/)
    await writeIntegrationArtifacts(expected.result, expected.projectRoot)
    await writeFile(summaryPath, JSON.stringify({ ...expected.result, durationMs: 456 }))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/JSON/)
    await writeFile(summaryPath, Buffer.alloc(16 * 1024 * 1024 + 1))
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow(/bounded/)
    await rm(summaryPath)
    await expect(verifyIntegrationHandoff(expected.result, expected)).rejects.toThrow()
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
})
