import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PNG } from "pngjs"
import { evaluateWechatPilot } from "../wechat-pilot/run"
import type { CommandRunner } from "../wechat-pilot/driver"
import { runCliProcess, type CliSignal } from "../cli/main"
import { runIntegrationSuite } from "./run"

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })
const source = async () => ({ repository: "synthetic", commitSha: "a".repeat(40), dirtyTree: false })
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ui-eval-wechat-integration-"))); roots.push(root)
  await mkdir(join(root, "ui-eval/integrations"), { recursive: true })
  await mkdir(join(root, ".ui-eval/runtime/miniprogram"), { recursive: true })
  await writeFile(join(root, "ui-eval/engine.json"), JSON.stringify({ repository: "https://example.invalid/ui-eval.git", revision: "a".repeat(40) }))
  await writeFile(join(root, "ui-eval/integrations/smoke.json"), JSON.stringify({ apiVersion: "uieval.io/integration-v1alpha1", kind: "IntegrationSuite",
    id: "smoke", projectId: "synthetic-app", adapter: "wechat-pilot", checks: [], scenarios: [{ id: "login", timeoutMs: 10000 }] }))
  await writeFile(join(root, "ui-eval/wechat.json"), JSON.stringify({ apiVersion: "uieval.io/wechat-pilot-v1", kind: "WechatPilotProject", projectId: "synthetic-app",
    runtimeProject: ".ui-eval/runtime", appId: "wx0123456789abcdef", driver: { clientName: "Codex", skillVersion: "0.3.9" }, timeoutMs: 30000,
    scenarios: { login: "ui-eval/login.json" } }))
  await writeFile(join(root, "ui-eval/login.json"), JSON.stringify({ apiVersion: "uieval.io/wechat-pilot-v1", kind: "WechatPilotScenario", id: "login",
    storage: [], mocks: [], steps: [{ action: "navigate", url: "/pages/login/index" }, { action: "assertText", selector: ".title", includes: "Sign in" }, { action: "screenshot", checkpointId: "login" }] }))
  await writeFile(join(root, ".ui-eval/runtime/project.config.json"), JSON.stringify({ compileType: "miniprogram", appid: "wx0123456789abcdef", miniprogramRoot: "miniprogram" }))
  await writeFile(join(root, ".ui-eval/runtime/ui-eval-runtime.json"), JSON.stringify({ synthetic: true, projectId: "synthetic-app" }))
  await writeFile(join(root, ".ui-eval/runtime/miniprogram/app.js"), "App({})")
  await writeFile(join(root, ".ui-eval/runtime/miniprogram/app.json"), '{"pages":["pages/login/index"]}')
  return root
}
function driver(text = "Sign in"): CommandRunner {
  return async (_binary, args) => {
    const tool = args[2]
    let result: unknown = { success: true }
    if (tool === "check_wechatide_status") result = { success: true, loginExpired: false, tokenRequired: false, skillVersion: "0.3.9", versionRelation: "equal" }
    if (tool === "automation_element_action") result = text
    if (tool === "simulator_screenshot") {
      const path = args[args.indexOf("--path") + 1]
      await writeFile(path, PNG.sync.write(new PNG({ width: 2, height: 2 })))
      result = { success: true, path, imageWidth: 2, imageHeight: 2 }
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result }), stderr: "" }
  }
}
describe("WeChat integration capabilities", () => {
  it("restores staged storage when the standalone CLI is interrupted during a refresh", async () => {
    const root = await fixture()
    execFileSync("git", ["init", "-q"], { cwd: root })
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-q", "--allow-empty", "-m", "Fixture"], { cwd: root })
    const scenarioPath = join(root, "ui-eval/login.json")
    const scenario = JSON.parse(await readFile(scenarioPath, "utf8"))
    scenario.storage = [{ key: "session", value: "synthetic" }]
    scenario.restartAppAfterStorage = ["session"]
    await writeFile(scenarioPath, JSON.stringify(scenario))
    const driverPath = join(root, "synthetic-driver.cjs")
    await writeFile(driverPath, `#!/usr/bin/env node
      const { writeFileSync } = require("node:fs");
      const args = process.argv.slice(2);
      const tool = args[2];
      let result = { success: true };
      if (tool === "check_wechatide_status") result = { loginExpired: false, tokenRequired: false, skillVersion: "0.3.9", versionRelation: "equal" };
      if (args.includes("getStorageInfoSync")) result.result = { keys: [] };
      if (args.includes("setStorageSync")) writeFileSync("staged", "yes");
      if (args.includes("removeStorageSync")) writeFileSync("restored", "yes");
      if (tool === "automation_evaluate") result.result = { result: true };
      if (tool === "simulator_refresh") {
        writeFileSync("refresh-requested", "yes");
        setInterval(() => {}, 1000);
      } else process.stdout.write(JSON.stringify({ ok: true, tool, clientName: args[1], result }));
    `, { mode: 0o700 })
    const listeners = new Map<CliSignal, () => void>()
    const forceExit = vi.fn()
    const schedule = vi.fn(() => () => {})
    const stdout: string[] = []
    const stderr: string[] = []
    const pending = runCliProcess(["wechat-pilot", "evaluate", "login", "--driver", driverPath, "--format", "json"], {
      cwd: root, stdout: (line) => stdout.push(line), stderr: (line) => stderr.push(line),
    }, {}, { runtime: {
      addSignalListener: (signal, listener) => { listeners.set(signal, listener) },
      removeSignalListener: (signal) => { listeners.delete(signal) },
      forceExit, schedule,
    } })
    let interruptedAt = 0
    try {
      await vi.waitFor(async () => {
        expect([...stdout, ...stderr]).toEqual([])
        expect(await readFile(join(root, "refresh-requested"), "utf8")).toBe("yes")
      }, { timeout: 8_000 })
    } finally {
      interruptedAt = performance.now()
      listeners.get("SIGINT")?.()
    }
    await expect(pending).resolves.toBe(130)
    expect(performance.now() - interruptedAt).toBeLessThan(4_500)
    expect(JSON.parse(stdout.join(""))).toMatchObject({ error: { code: "INTERRUPTED", signal: "SIGINT" } })
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 35_000)
    expect(forceExit).not.toHaveBeenCalled()
    expect(await readFile(join(root, "staged"), "utf8")).toBe("yes")
    expect(await readFile(join(root, "restored"), "utf8")).toBe("yes")
    expect(await readFile(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "utf8")).toBeTruthy()
  }, 14_000)

  it.each(["Sign in", "Wrong page"])("aggregates declared pilot evidence with truthful coverage (%s)", async (text) => {
    const root = await fixture()
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, { source, verifyEngine: async () => {},
      wechat: (options) => evaluateWechatPilot(options, { source, command: driver(text) }),
    })
    expect(result.exitCode).toBe(text === "Sign in" ? 0 : 1)
    const reports = result.stages.find((stage) => stage.kind === "scenario")!.reports
    expect(reports[0].capabilities).toContainEqual(expect.objectContaining({ dimension: "Runtime / network / design / real device", status: "unsupported" }))
    expect(await readFile(result.summaryHtmlPath, "utf8")).toContain("Experimental WeChat DevTools evidence only")
  })
  it.each(["available", "missing"])("stops after incomplete cleanup when the HTML report is %s", async (html) => {
    const root = await fixture()
    const command = vi.fn()
    const path = join(root, "ui-eval/integrations/smoke.json")
    const suite = JSON.parse(await readFile(path, "utf8"))
    suite.checks = [{ id: "after", phase: "after", dimension: "api", failureOutcome: "candidate", command: "node", args: [], timeoutMs: 1000 }]
    await writeFile(path, JSON.stringify(suite))
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, { source, verifyEngine: async () => {}, command,
      wechat: async (options) => {
        const output = await evaluateWechatPilot(options, { source, command: driver() })
        output.result.status = "inconclusive"; output.result.cleanup = "incomplete"
        await writeFile(output.reportPath, JSON.stringify(output.result))
        if (html === "missing") await rm(output.htmlPath)
        return output
      },
    })
    expect(result.exitCode).toBe(2); expect(command).not.toHaveBeenCalled()
    expect(result.stages.find((stage) => stage.kind === "scenario")?.cleanupSettled).toBe(false)
  })
  it.each(["deadline", "report write"])("skips after-checks on an unsettled refresh after %s failure", async (failure) => {
    const root = await fixture()
    const command = vi.fn()
    const suitePath = join(root, "ui-eval/integrations/smoke.json")
    const suite = JSON.parse(await readFile(suitePath, "utf8"))
    suite.scenarios[0].timeoutMs = 1000
    suite.checks = [{ id: "after", phase: "after", dimension: "api", failureOutcome: "candidate", command: "node", args: [], timeoutMs: 1000 }]
    await writeFile(suitePath, JSON.stringify(suite))
    const scenarioPath = join(root, "ui-eval/login.json")
    const scenario = JSON.parse(await readFile(scenarioPath, "utf8"))
    scenario.storage = [{ key: "session", value: "synthetic" }]
    scenario.restartAppAfterStorage = ["session"]
    await writeFile(scenarioPath, JSON.stringify(scenario))

    const base = driver()
    let refreshDispatched = false
    let storageRestored = false
    const adapterCommand: CommandRunner = async (binary, args, options) => {
      const tool = args[2]
      if (tool === "simulator_refresh") {
        refreshDispatched = true
        if (failure === "report write") {
          const runs = join(root, ".ui-eval/wechat-runs")
          const [run] = await readdir(runs)
          await mkdir(join(runs, run, "report.html"))
          const result = { status: "pending", taskId: "refresh-confirmation" }
          return { exitCode: 0, stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result }), stderr: "" }
        }
        const signal = options.signal!
        return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }))
      }
      if (args.includes("removeStorageSync")) storageRestored = true
      const result = tool === "automation_evaluate" ? { success: true, result: { result: true } }
        : args.includes("getStorageInfoSync") ? { success: true, result: { keys: [] } } : undefined
      if (!result) return base(binary, args, options)
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result }), stderr: "" }
    }
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, {
      source, command, verifyEngine: async () => {},
      wechat: (options) => evaluateWechatPilot(options, { source, command: adapterCommand }),
    })

    expect(refreshDispatched).toBe(true)
    expect(storageRestored).toBe(true)
    expect(result.exitCode).toBe(2)
    expect(command).not.toHaveBeenCalled()
    expect(result.stages.find((stage) => stage.kind === "scenario")?.cleanupSettled).toBe(false)
    const executionId = await readFile(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "utf8")
    const report = JSON.parse(await readFile(join(root, ".ui-eval/wechat-runs", executionId, "report.json"), "utf8"))
    expect(report).toMatchObject({ status: "inconclusive", cleanup: "incomplete", screenshots: [] })

    const retryDriver = vi.fn<CommandRunner>()
    await rm(join(root, ".ui-eval/runtime/miniprogram/app.js"))
    const retry = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, {
      source, command, verifyEngine: async () => {},
      wechat: (options) => evaluateWechatPilot(options, { source, command: retryDriver }),
    })
    expect(retry.exitCode).toBe(2)
    expect(retry.stages).toContainEqual(expect.objectContaining({ status: "inconclusive", cleanupSettled: false }))
    expect(retry.stages.find((stage) => stage.kind === "scenario")?.status).toBe("not-run")
    expect(command).not.toHaveBeenCalled()
    expect(retryDriver).not.toHaveBeenCalled()
    expect(await readFile(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "utf8")).toBe(executionId)

    await rm(join(root, "ui-eval/wechat.json"))
    const withoutManifest = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, {
      source, command, verifyEngine: async () => {},
      wechat: (options) => evaluateWechatPilot(options, { source, command: retryDriver }),
    })
    expect(withoutManifest.stages).toContainEqual(expect.objectContaining({ status: "inconclusive", cleanupSettled: false }))
    expect(command).not.toHaveBeenCalled()
    expect(retryDriver).not.toHaveBeenCalled()
  })

  it("checks again before after-checks when preparation left a runtime lock", async () => {
    const root = await fixture()
    const suitePath = join(root, "ui-eval/integrations/smoke.json")
    const suite = JSON.parse(await readFile(suitePath, "utf8"))
    suite.prepare = { command: "prepare", args: [], timeoutMs: 1000 }
    suite.checks = [{ id: "after", phase: "after", dimension: "api", failureOutcome: "candidate", command: "after", args: [], timeoutMs: 1000 }]
    await writeFile(suitePath, JSON.stringify(suite))
    const command = vi.fn(async () => {
      await writeFile(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "unsettled-runtime", { flag: "wx" })
      return { exitCode: 1, stdout: "", stderr: "" }
    })
    const wechat = vi.fn()
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, { source, command, wechat, verifyEngine: async () => {} })

    expect(result.exitCode).toBe(2)
    expect(command).toHaveBeenCalledTimes(1)
    expect(wechat).not.toHaveBeenCalled()
    expect(result.stages).toContainEqual(expect.objectContaining({ status: "inconclusive", cleanupSettled: false }))
    expect(result.stages.find((stage) => stage.id === "after")).toMatchObject({ status: "inconclusive", cleanupSettled: false })
  })

  it("rechecks runtime ownership between after-check commands", async () => {
    const root = await fixture()
    const suitePath = join(root, "ui-eval/integrations/smoke.json")
    const suite = JSON.parse(await readFile(suitePath, "utf8"))
    suite.checks = ["first", "second"].map((id) => ({ id, phase: "after", dimension: "api", failureOutcome: "candidate", command: id, args: [], timeoutMs: 1000 }))
    await writeFile(suitePath, JSON.stringify(suite))
    const command = vi.fn(async () => {
      await writeFile(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "another-run", { flag: "wx" })
      return { exitCode: 0, stdout: "", stderr: "" }
    })
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke" }, {
      source, command, verifyEngine: async () => {},
      wechat: (options) => evaluateWechatPilot(options, { source, command: driver() }),
    })
    expect(result.exitCode).toBe(2)
    expect(command).toHaveBeenCalledTimes(1)
    expect(result.stages.find((stage) => stage.id === "first")?.status).toBe("pass")
    expect(result.stages.find((stage) => stage.id === "second")).toMatchObject({ status: "inconclusive", cleanupSettled: false })
  })

  it("checks runtime ownership after reporting that an after-check is starting", async () => {
    const root = await fixture()
    const suitePath = join(root, "ui-eval/integrations/smoke.json")
    const suite = JSON.parse(await readFile(suitePath, "utf8"))
    suite.checks = [{ id: "after", phase: "after", dimension: "api", failureOutcome: "candidate", command: "after", args: [], timeoutMs: 1000 }]
    await writeFile(suitePath, JSON.stringify(suite))
    const command = vi.fn()
    const result = await runIntegrationSuite({ projectRoot: root, suite: "smoke", onProgress: (message) => {
      if (message.endsWith(" after")) writeFileSync(join(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "another-run", { flag: "wx" })
    } }, { source, command, verifyEngine: async () => {}, wechat: (options) => evaluateWechatPilot(options, { source, command: driver() }) })
    expect(result.exitCode).toBe(2)
    expect(command).not.toHaveBeenCalled()
    expect(result.stages.find((stage) => stage.id === "after")).toMatchObject({ status: "inconclusive", cleanupSettled: false })
  })
})
