import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { runCli } from "./main"

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function prepare(adapter: "wechat-pilot" | "native-pilot") {
  const root = await mkdtemp(join(tmpdir(), "ui-eval-screenshot-scope-"))
  roots.push(root)
  const directory = join(root, "ui-eval")
  await mkdir(directory)
  const apiVersion = `uieval.io/${adapter}-v1`
  const shared = { apiVersion, projectId: "demo", timeoutMs: 5000, scenarios: { confirm: "ui-eval/confirm.json" } }
  const wechat = adapter === "wechat-pilot"
  const project = wechat
    ? { ...shared, kind: "WechatPilotProject", runtimeProject: ".ui-eval/weapp", appId: "wx0000000000000000", driver: { clientName: "Test", skillVersion: "1.0.0" } }
    : { ...shared, kind: "NativePilotProject", platform: "ios-simulator", appId: "example.demo", maestroVersion: "2.9.0" }
  const assertion = wechat
    ? { action: "assertText", selector: "#title", includes: "Ready" }
    : { action: "assert-visible", selector: { id: "title" } }
  const steps = ["waiting", "finished"].flatMap((checkpointId) => [
    assertion, { action: "screenshot", checkpointId },
  ])
  const scenario = wechat
    ? { apiVersion, kind: "WechatPilotScenario", id: "confirm", steps, storage: [], mocks: [] }
    : { apiVersion, kind: "NativePilotScenario", scenarioId: "confirm", steps }
  await writeFile(join(directory, wechat ? "wechat.json" : "native.json"), JSON.stringify(project))
  await writeFile(join(directory, "confirm.json"), JSON.stringify(scenario))
  return root
}

async function check(root: string, adapter: string, ...checkpoints: string[]) {
  const stdout: string[] = []
  const stderr: string[] = []
  const code = await runCli([
    "check-screenshots", "confirm", "--adapter", adapter, "--format", "json",
    ...checkpoints.flatMap((id) => ["--checkpoint", id]),
  ], { cwd: root, stdout: (value) => stdout.push(value), stderr: (value) => stderr.push(value) })
  expect(stderr).toEqual([])
  expect(stdout).toHaveLength(1)
  return { code, result: JSON.parse(stdout[0]) }
}

describe("check-screenshots", () => {
  it.each(["wechat-pilot", "native-pilot"] as const)("checks exact scope without a build for %s", async (adapter) => {
    const root = await prepare(adapter)
    expect(await check(root, adapter, "finished", "waiting")).toEqual({
      code: 0,
      result: { adapter, scenarioId: "confirm", status: "matched", declared: ["waiting", "finished"], missing: [], unexpected: [] },
    })
    expect(await check(root, adapter, "finished", "failed")).toEqual({
      code: 2,
      result: { adapter, scenarioId: "confirm", status: "mismatch", declared: ["waiting", "finished"], missing: ["failed"], unexpected: ["waiting"] },
    })
    await expect(access(join(root, ".ui-eval"))).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("rejects an empty or duplicate expectation rather than reporting success", async () => {
    const root = await prepare("wechat-pilot")
    for (const checkpoints of [[], ["waiting", "waiting"], [""]]) {
      expect(await check(root, "wechat-pilot", ...checkpoints)).toMatchObject({
        code: 2, result: { error: { message: expect.stringContaining("--checkpoint") } },
      })
    }
  })
})
