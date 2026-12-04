import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { relative, resolve } from "node:path"
import { runInNewContext } from "node:vm"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PNG } from "pngjs"
import { loadWechatProject, loadWechatScenario } from "./config"
import { decodeWechatResponse, type CommandRunner } from "./driver"
import { fingerprintRuntime, inspectWechatPng } from "./evidence"
import { doctorWechatPilot, evaluateWechatPilot } from "./run"
import { runWechatPilotCli } from "./cli"
import { collectSourceRevision } from "../orchestrator/identity"
import { IncompleteCleanupError } from "../runtime/cleanup"
import { probeWechatPilot } from "./probe"
import { recordWechatReview, verifyWechatReport, verifyWechatReview } from "./review"
import { assessWechatScope } from "./assess"
import { canonicalDigest } from "../contracts/canonical-json"
import { renderWechatReport } from "./report"
import { wechatIntegrationEvidence } from "../integration/evidence"

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })
const source: typeof collectSourceRevision = async () => ({ repository: "local:test", commitSha: "a".repeat(40), dirtyTree: false })
const project = {
  apiVersion: "uieval.io/wechat-pilot-v1", kind: "WechatPilotProject", projectId: "synthetic-app",
  runtimeProject: ".ui-eval/runtime", appId: "wx0123456789abcdef",
  driver: { clientName: "Codex", skillVersion: "0.3.9" }, timeoutMs: 30000,
  scenarios: { login: "ui-eval/login.json" },
}
const scenario = {
  apiVersion: "uieval.io/wechat-pilot-v1", kind: "WechatPilotScenario", id: "login",
  storage: [{ key: "pilot-market", value: "GIN" }], mocks: [{ method: "getLocation", result: { latitude: 0, longitude: 0 } }],
  steps: [{ action: "navigate", url: "/pages/login/index" }, { action: "assertText", selector: ".title", includes: "Sign in" }, { action: "screenshot", checkpointId: "login" }],
}
async function fixture() {
  const root = await mkdtemp(resolve(tmpdir(), "ui-eval-wechat-test-")); roots.push(root)
  await mkdir(resolve(root, "ui-eval"))
  await mkdir(resolve(root, ".ui-eval/runtime/miniprogram"), { recursive: true })
  await writeFile(resolve(root, "ui-eval/wechat.json"), JSON.stringify(project))
  await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify(scenario))
  await writeFile(resolve(root, ".ui-eval/runtime/project.config.json"), JSON.stringify({ appid: project.appId, compileType: "miniprogram", miniprogramRoot: "./miniprogram/" }))
  await writeFile(resolve(root, ".ui-eval/runtime/ui-eval-runtime.json"), JSON.stringify({ synthetic: true, projectId: project.projectId }))
  await writeFile(resolve(root, ".ui-eval/runtime/miniprogram/app.js"), "App({})")
  await writeFile(resolve(root, ".ui-eval/runtime/miniprogram/app.json"), '{"pages":["pages/login/index"]}')
  return root
}
function fakeDriver(options: { text?: unknown; corrupt?: boolean; dimensions?: boolean; restoreFails?: boolean; failedTool?: string; mutate?: string; pending?: boolean } = {}) {
  const calls: string[] = []
  const storageCalls: string[] = []
  const storage = new Map<string, unknown>([["pilot-market", "FRA"]])
  const command: CommandRunner = async (_binary, args) => {
    const tool = args[2]; calls.push(tool)
    let result: unknown = { success: true }
    if (options.failedTool === tool) return { exitCode: 1, stdout: "", stderr: "untrusted secret" }
    if (tool === "check_wechatide_status") result = options.pending ? { success: true, status: "pending", taskId: "auth-pending" } : { success: true, loginExpired: false, tokenRequired: false, skillVersion: "0.3.9", versionRelation: "equal" }
    if (tool === "automation_element_action" && args.includes("text")) result = Object.hasOwn(options, "text") ? options.text : "Sign in"
    if (tool === "automation_wx_api" && args.includes("--args-file")) {
      const values = JSON.parse(await readFile(args[args.indexOf("--args-file") + 1], "utf8"))
      const method = args[args.indexOf("--method") + 1]
      storageCalls.push(method)
      if (method === "getStorageInfoSync") result = { success: true, result: { keys: [...storage.keys()] } }
      else if (method === "getStorageSync") result = { success: true, result: storage.get(values[0]) }
      else if (method === "batchGetStorageSync") result = { success: true, result: values[0].map((key: string) => storage.get(key)) }
      else if (method === "batchSetStorageSync") {
        for (const { key, value } of values[0]) storage.set(key, value)
      }
      else if (method === "setStorageSync") {
        if (options.restoreFails && values[1] === "FRA") return { exitCode: 1, stdout: "", stderr: "failed restoration" }
        storage.set(values[0], values[1])
      } else if (method === "removeStorageSync") storage.delete(values[0])
    }
    if (tool === "simulator_screenshot") {
      const path = args[args.indexOf("--path") + 1]
      await writeFile(path, options.corrupt ? Buffer.from("not a PNG") : PNG.sync.write(new PNG({ width: 2, height: 2 })))
      result = { success: true, path, imageWidth: options.dimensions ? 3 : 2, imageHeight: 2 }
      if (options.mutate) await writeFile(options.mutate, "changed compiled code")
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result }), stderr: "" }
  }
  return { command, calls, storage, storageCalls }
}

describe("WeChat pilot acceptance", () => {
  it.each(["unchanged", "no App yet", "recreated", "changed JSON", "invalid keys", "sparse keys"])("checks one storage snapshot from the new App (%s)", async (launchState) => {
    const root = await fixture(), driver = fakeDriver()
    const configuration = JSON.parse('{"__proto__":{"fixture":true}}')
    const storage = [...scenario.storage, { key: "previous-viewer" }, { key: "initial-cache" }, { key: "configuration", value: configuration }, { key: "signed-zero", value: "TEST_SIGNED_ZERO" }]
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({
      ...scenario, storage, restartAppAfterStorage: ["pilot-market", "previous-viewer", "configuration", "signed-zero"],
    }).replace('"TEST_SIGNED_ZERO"', "-0"))
    driver.storage.set("previous-viewer", "old")
    const lifecycle: string[] = []
    let app: object | undefined = {}
    let probes = 0
    const command: CommandRunner = async (binary, args, options) => {
      const tool = args[2]
      if (tool === "automation_evaluate") {
        const expression = args[args.indexOf("--fn-source") + 1]
        expect(expression).not.toContain("fixture")
        if (expression.includes("getApp()")) {
          lifecycle.push("probe")
          if (probes === 1 && launchState === "no App yet") app = undefined
          // Only the second readback after refresh sees a new App object.
          if (++probes === 3) {
            app = {}
            driver.storage.set("initial-cache", "recreated at launch")
            if (launchState === "recreated") driver.storage.set("previous-viewer", "old")
            if (launchState === "changed JSON") driver.storage.set("configuration", {})
          }
        }
        const wx = {
          getStorageInfoSync: () => {
            lifecycle.push("keys")
            const keys = [...driver.storage.keys()]
            if (launchState === "sparse keys") keys.length += 1
            return { keys: launchState === "invalid keys" ? [...keys, null] : keys }
          },
          getStorageSync: (key: string) => { lifecycle.push(`read:${key}`); return driver.storage.get(key) },
        }
        const observed = runInNewContext(`(${expression})()`, { getApp: () => app, wx }, { timeout: 500 })
        return { exitCode: 0, stderr: "", stdout: JSON.stringify({
          ok: true, tool, clientName: args[1], result: { success: true, result: { result: observed } },
        }) }
      }
      if (tool === "simulator_refresh") {
        lifecycle.push("refresh")
        expect(driver.storage.get("pilot-market")).toBe("GIN")
        expect(driver.storage.has("previous-viewer")).toBe(false)
      }
      if (tool === "automation_wx_api" && options.signal && lifecycle.includes("refresh")) expect(args).toContain("mock")
      if (tool === "automation_wx_api" && args.includes("mock")) lifecycle.push("mock")
      if (tool === "automation_navigate") lifecycle.push("navigate")
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login", signal: new AbortController().signal }, { source, command })
    const { result } = output
    const matching = launchState === "unchanged" || launchState === "no App yet"
    expect(lifecycle).toEqual([
      "probe", "refresh", "probe", "probe", "keys",
      ...(["invalid keys", "sparse keys"].includes(launchState) ? [] : ["read:pilot-market", ...(launchState === "recreated" ? ["read:previous-viewer"] : []), "read:configuration", "read:signed-zero"]),
      ...(matching ? ["mock", "navigate"] : []),
    ])
    expect(result.status).toBe(matching ? "passed" : "inconclusive")
    expect(result.screenshots).toHaveLength(matching ? 1 : 0)
    expect(result.cleanup).toBe("completed")
    expect(driver.storage).toEqual(new Map([["pilot-market", "FRA"], ["previous-viewer", "old"]]))
    if (launchState === "unchanged") {
      const path = resolve(root, "ui-eval/login.json")
      const modified = JSON.parse(await readFile(path, "utf8"))
      modified.storage.find((entry: { key: string }) => entry.key === "configuration").value = {}
      await writeFile(path, JSON.stringify(modified))
      await expect(wechatIntegrationEvidence(root, {
        apiVersion: "uieval.io/integration-v1alpha1", kind: "IntegrationSuite", id: "smoke", projectId: project.projectId,
        adapter: "wechat-pilot", checks: [], scenarios: [{ id: "login", timeoutMs: 10000 }],
      }, "login", output, canonicalDigest(await source(root)))).rejects.toThrow("does not match the declared plan")
    }
  })

  it.each(["cancelled", "late reply"])("restores storage but keeps the lock while refresh proof is unsettled (%s)", async (failure) => {
    const root = await fixture(), driver = fakeDriver()
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({ ...scenario, restartAppAfterStorage: ["pilot-market"] }))
    const controller = new AbortController()
    const app = {}
    let refreshRequested = false
    let now = 0
    const clock = failure === "late reply" ? vi.spyOn(performance, "now").mockImplementation(() => now) : undefined
    const command: CommandRunner = async (binary, args, options) => {
      const tool = args[2]
      if (tool === "simulator_refresh") refreshRequested = true
      if (tool !== "automation_evaluate") return driver.command(binary, args, options)
      const expression = args[args.indexOf("--fn-source") + 1]
      const late = refreshRequested && failure === "late reply"
      const value = runInNewContext(`(${expression})()`, {
        getApp: () => late ? {} : app,
        wx: { getStorageInfoSync: () => ({ keys: ["pilot-market"] }), getStorageSync: () => "GIN" },
      }, { timeout: 500 })
      if (late) now = 18001
      else if (refreshRequested) controller.abort(new Error("stopped before late launch"))
      return { exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result: { success: true, result: { result: value } } }) }
    }
    try {
      const run = evaluateWechatPilot({ projectRoot: root, scenario: "login", signal: controller.signal }, { source, command })
      if (failure === "cancelled") await expect(run).rejects.toMatchObject({ name: "IncompleteCleanupError", cause: { message: "stopped before late launch" } })
      else await expect(run).resolves.toMatchObject({ result: { status: "inconclusive" } })
    } finally {
      clock?.mockRestore()
    }
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(driver.calls).toContain("simulator_refresh")
    expect(driver.calls).not.toContain("automation_navigate")
    const executionId = await readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"), "utf8")
    const report = JSON.parse(await readFile(resolve(root, ".ui-eval/wechat-runs", executionId, "report.json"), "utf8"))
    expect(report).toMatchObject({ status: "inconclusive", cleanup: "incomplete", screenshots: [] })
  })

  it("rejects an App restart declaration without staged storage before contacting DevTools", async () => {
    const root = await fixture(), driver = fakeDriver()
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({ ...scenario, restartAppAfterStorage: ["undeclared"] }))
    await expect(evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { source, command: driver.command }))
      .rejects.toThrow("must be declared in scenario storage")
    expect(driver.calls).toEqual([])
  })

  it.each([0, null])("preserves pending refresh authorization and the runtime lock (command exit: %s)", async (exitCode) => {
    const root = await fixture(), driver = fakeDriver()
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({ ...scenario, restartAppAfterStorage: ["pilot-market"] }))
    const called: string[] = []
    const command: CommandRunner = (binary, args, options) => {
      const tool = args[2]
      called.push(tool)
      if (tool !== "simulator_refresh" && tool !== "automation_evaluate") return driver.command(binary, args, options)
      const result = tool === "simulator_refresh" ? { status: "pending", taskId: "refresh-authorization" }
        : { success: true, result: { result: true } }
      return Promise.resolve({ exitCode: tool === "simulator_refresh" ? exitCode : 0, stderr: "", stdout: JSON.stringify({ ok: true, tool, clientName: args[1], result }) })
    }
    const { result, reportPath } = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { source, command })
    expect(result.status).toBe("inconclusive")
    expect(result.pendingTaskId).toBe("refresh-authorization")
    expect(JSON.parse(await readFile(reportPath, "utf8")).pendingTaskId).toBe("refresh-authorization")
    expect(result.cleanup).toBe("incomplete")
    expect(called.filter(tool => tool === "automation_evaluate")).toHaveLength(1)
    expect(called).not.toContain("automation_navigate")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(await readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"), "utf8")).toBe(result.executionId)
  })

  it("releases the runtime lock when the deadline expires before refresh dispatch", async () => {
    const root = await fixture(), driver = fakeDriver()
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({ ...scenario, restartAppAfterStorage: ["pilot-market"] }))
    let now = Date.now()
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
    const command: CommandRunner = (binary, args, options) => {
      if (args[2] !== "automation_evaluate") return driver.command(binary, args, options)
      now += project.timeoutMs + 1
      const result = { success: true, result: { result: true } }
      return Promise.resolve({ exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: args[1], result }) })
    }
    try {
      const { result } = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { source, command })
      expect(result).toMatchObject({ status: "inconclusive", cleanup: "completed", screenshots: [] })
      expect(result.diagnostics?.[0]).toMatchObject({ tool: "simulator_refresh", code: "deadline" })
    } finally {
      clock.mockRestore()
    }
    expect(driver.calls).not.toContain("simulator_refresh")
    expect(driver.calls).not.toContain("automation_navigate")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    await expect(readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"))).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("reuses a matching open runtime and still restores scenario storage", async () => {
    const root = await fixture(), driver = fakeDriver()
    const digest = await fingerprintRuntime(root, await loadWechatProject(root))
    const command: CommandRunner = (binary, args, options) => {
      if (args[2] !== "automation_runtime_info") return driver.command(binary, args, options)
      expect(args.slice(3)).toEqual(["--project", resolve(root, project.runtimeProject), "--action", "currentPage"])
      expect(options.timeoutMs).toBeLessThanOrEqual(5000)
      return Promise.resolve({ exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: args[1], result: { success: true, currentPage: { path: "pages/login/index" } } }) })
    }
    const stdout: string[] = []
    expect(await runWechatPilotCli(["evaluate", "login", "--reuse-runtime", digest, "--format", "json"], { cwd: root, stdout: (line) => stdout.push(line) }, undefined, { source, command })).toBe(0)
    expect(JSON.parse(stdout[0]).result.cleanup).toBe("completed")
    expect(driver.calls).not.toContain("open_project_window")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
  })
  it("opens normally when the matching runtime has no active page", async () => {
    const root = await fixture(), driver = fakeDriver()
    const digest = await fingerprintRuntime(root, await loadWechatProject(root))
    const command: CommandRunner = (binary, args, options) => args[2] === "automation_runtime_info"
      ? Promise.resolve({ exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: args[1], result: { success: true, currentPage: null } }) })
      : driver.command(binary, args, options)
    const { result } = await evaluateWechatPilot({ projectRoot: root, scenario: "login", reuseRuntimeDigest: digest }, { source, command })
    expect(result.status).toBe("passed")
    expect(driver.calls.filter((tool) => tool === "open_project_window")).toHaveLength(1)
  })
  it("refuses reuse of a different compiled runtime before contacting DevTools", async () => {
    const driver = fakeDriver()
    await expect(evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login", reuseRuntimeDigest: "sha256:" + "0".repeat(64) }, { source, command: driver.command })).rejects.toThrow("Runtime fingerprint changed")
    expect(driver.calls).toEqual([])
  })
  it("does not reopen when the reuse probe leaves an unsettled process", async () => {
    const root = await fixture(), driver = fakeDriver()
    const digest = await fingerprintRuntime(root, await loadWechatProject(root))
    const command: CommandRunner = (binary, args, options) => {
      if (args[2] === "automation_runtime_info") throw new IncompleteCleanupError("unsettled probe")
      return driver.command(binary, args, options)
    }
    const { result } = await evaluateWechatPilot({ projectRoot: root, scenario: "login", reuseRuntimeDigest: digest }, { source, command })
    expect(result).toMatchObject({ status: "inconclusive", cleanup: "incomplete" })
    expect(driver.calls).not.toContain("open_project_window")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(await readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"), "utf8")).toBe(result.executionId)
  })
  it("does not reopen on a probe response bound to a different client", async () => {
    const root = await fixture(), driver = fakeDriver()
    const digest = await fingerprintRuntime(root, await loadWechatProject(root))
    const command: CommandRunner = (binary, args, options) => args[2] === "automation_runtime_info"
      ? Promise.resolve({ exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: "other", result: { success: true, currentPage: { path: "pages/login/index" } } }) })
      : driver.command(binary, args, options)
    const { result } = await evaluateWechatPilot({ projectRoot: root, scenario: "login", reuseRuntimeDigest: digest }, { source, command })
    expect(result.status).toBe("inconclusive")
    expect(result.diagnostics?.[0].code).toBe("response-binding")
    expect(driver.calls).not.toContain("open_project_window")
    expect(driver.calls).not.toContain("automation_wx_api")
  })
  async function batchedStorageFixture() {
    const root = await fixture()
    const driver = fakeDriver()
    driver.storage.set("old", null)
    driver.storage.set("unrelated", "kept")
    await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify({
      ...scenario, batchStorage: true, mocks: [],
      storage: [{ key: "pilot-market", value: "GIN" }, { key: "old" }, { key: "new", value: false }],
    }))
    return { root, driver, original: [...driver.storage] }
  }
  it("batches storage reads and writes while restoring present and absent keys", async () => {
    const { root, driver, original } = await batchedStorageFixture()
    const command: CommandRunner = (binary, args, options) => {
      if (args[2] === "automation_navigate") {
        expect(driver.storage.get("pilot-market")).toBe("GIN")
        expect(driver.storage.has("old")).toBe(false)
        expect(driver.storage.get("new")).toBe(false)
      }
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "passed", cleanup: "completed" })
    expect(driver.storage).toEqual(new Map(original))
    expect(driver.storageCalls).toEqual(["getStorageInfoSync", "batchGetStorageSync", "removeStorageSync", "batchSetStorageSync", "removeStorageSync", "batchSetStorageSync"])
  })
  it("removes replaced keys before batch writes when capacity is limited", async () => {
    const { root, driver, original } = await batchedStorageFixture()
    const command: CommandRunner = async (binary, args, options) => {
      if (args.includes("batchSetStorageSync")) {
        const [writes] = JSON.parse(await readFile(args[args.indexOf("--args-file") + 1], "utf8"))
        const count = new Set([...driver.storage.keys(), ...writes.map(({ key }: { key: string }) => key)]).size
        if (count > original.length) return { exitCode: 1, stderr: "", stdout: "" }
      }
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "passed", cleanup: "completed" })
    expect(driver.storage).toEqual(new Map(original))
  })
  it("rejects an incomplete batch backup before changing storage", async () => {
    const { root, driver, original } = await batchedStorageFixture()
    const command: CommandRunner = (binary, args, options) => args.includes("batchGetStorageSync")
      ? Promise.resolve({ exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: args[1], result: { success: true, result: ["FRA"] } }) })
      : driver.command(binary, args, options)
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "inconclusive", cleanup: "completed" })
    expect(driver.storage).toEqual(new Map(original))
    expect(driver.storageCalls).toEqual(["getStorageInfoSync"])
    expect(driver.calls).not.toContain("automation_navigate")
  })
  it.each([false, true])("restores a partial batch write, with restore failure=%s", async (failRestore) => {
    const { root, driver, original } = await batchedStorageFixture()
    let writes = 0
    const command: CommandRunner = (binary, args, options) => {
      if (args.includes("batchSetStorageSync")) {
        if (++writes === 1) {
          driver.storage.set("pilot-market", "PARTIAL")
          driver.storage.set("new", false)
          return Promise.resolve({ exitCode: 1, stderr: "", stdout: "" })
        }
        if (failRestore) return Promise.resolve({ exitCode: 1, stderr: "", stdout: "" })
      }
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "inconclusive", cleanup: failRestore ? "incomplete" : "completed" })
    const expected = new Map(original)
    if (failRestore) {
      expected.set("pilot-market", "PARTIAL")
      expected.delete("old")
    }
    expect(driver.storage).toEqual(expected)
    expect(writes).toBe(2)
    expect(driver.calls).not.toContain("automation_navigate")
    const lock = readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"), "utf8")
    if (failRestore) await expect(lock).resolves.toBe(output.result.executionId)
    else await expect(lock).rejects.toThrow()
  })
  async function visualFixture() {
    const root = await fixture()
    await writeFile(resolve(root, "ui-eval/wechat.json"), JSON.stringify({ ...project, reviews: [{ id: "spacing", scenarioId: "login", checkpointId: "login", criterion: "Controls remain visibly separated" }] }))
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command: fakeDriver().command, source })
    const report = relative(root, output.reportPath)
    const review = await recordWechatReview({ projectRoot: root, report, review: "spacing", decision: "pass", reviewer: "operator", note: "Inspected the original checkpoint image" }, source)
    const plan = { apiVersion: "uieval.io/verification-v1alpha1", kind: "VerificationPlan", id: "visual", projectId: project.projectId, outcome: "Controls are usable", plannedAt: "2026-10-22T00:00:00.000Z", planningContext: "Declared before capture",
      requirements: [{ id: "spacing", category: "ui", rationale: "Reported spacing regression", expectedOutcome: "Controls remain separated", level: "L4", environment: { platform: "wechat-devtools" }, selector: { kind: "scenario", id: "login" }, visualReview: true, visualReviewId: "spacing" }], omissions: [] }
    await writeFile(resolve(root, "ui-eval/verification.json"), JSON.stringify(plan))
    const scope = { apiVersion: "uieval.io/wechat-assessment-v1", kind: "WechatAssessmentScope", verificationPlan: "ui-eval/verification.json", reports: [report], reviews: [relative(root, review.reportPath)] }
    await writeFile(resolve(root, ".ui-eval/scope.json"), JSON.stringify(scope))
    return { root, output, review, plan, scope }
  }
  it("recognizes the exact tracked Chinese verification-plan path through Git", async () => {
    const { root, scope, plan } = await visualFixture()
    scope.verificationPlan = "ui-eval/验收 [本地].json"
    await writeFile(resolve(root, scope.verificationPlan), JSON.stringify(plan))
    await writeFile(resolve(root, ".ui-eval/scope.json"), JSON.stringify(scope))
    execFileSync("git", ["init", "-q"], { cwd: root })
    execFileSync("git", ["--literal-pathspecs", "add", "--", scope.verificationPlan], { cwd: root })
    const result = await assessWechatScope({ projectRoot: root, scope: ".ui-eval/scope.json" }, source)
    expect(result.record.assessment.conclusions.ui).toBe("pass")
  })

  it("records a screenshot-bound observation and reconciles only the declared simulator scope", async () => {
    const { root, scope, plan } = await visualFixture()
    const run = () => assessWechatScope({ projectRoot: root, scope: ".ui-eval/scope.json" }, source, async () => "ui-eval/verification.json\0")
    expect((await run()).record.assessment.conclusions).toEqual({ code: "not-assessed", ui: "pass", release: "not-assessed" })
    await writeFile(resolve(root, "ui-eval/verification.json"), JSON.stringify({ ...plan, requirements: [...plan.requirements, { id: "phone", category: "release", rationale: "Actual permissions", expectedOutcome: "Real GPS works", level: "L5", environment: { platform: "physical-device" }, selector: { kind: "external", id: "gps" }, visualReview: false }] }))
    expect((await run()).record.assessment).toMatchObject({ exitCode: 2, conclusions: { ui: "pass", release: "not-run" } })
    await writeFile(resolve(root, ".ui-eval/scope.json"), JSON.stringify({ ...scope, reviews: [] }))
    expect((await run()).record.assessment.conclusions.ui).toBe("needs-review")
  })
  it("rejects stale or altered visual evidence, untracked plans and conflicting observations", async () => {
    const { root, output, review, scope } = await visualFixture()
    await expect(assessWechatScope({ projectRoot: root, scope: ".ui-eval/scope.json" }, source, async () => "")).rejects.toThrow("tracked")
    await expect(recordWechatReview({ projectRoot: root, report: scope.reports[0], review: "undeclared", decision: "pass", reviewer: "operator", note: "Observed" }, source)).rejects.toThrow("declared")
    await expect(recordWechatReview({ projectRoot: root, report: scope.reports[0], review: "spacing", decision: "pass", reviewer: "operator", note: "Observed" }, async () => ({ repository: "local:test", commitSha: "b".repeat(40), dirtyTree: false }))).rejects.toThrow()
    const other = await recordWechatReview({ projectRoot: root, report: scope.reports[0], review: "spacing", decision: "fail", reviewer: "operator", note: "Conflicting later observation" }, source)
    await writeFile(resolve(root, ".ui-eval/scope.json"), JSON.stringify({ ...scope, reviews: [...scope.reviews, relative(root, other.reportPath)] }))
    await expect(assessWechatScope({ projectRoot: root, scope: ".ui-eval/scope.json" }, source, async () => "ui-eval/verification.json\0")).rejects.toThrow("Conflicting")
    const html = await readFile(output.htmlPath, "utf8")
    await writeFile(output.htmlPath, '<html><img src="different.png"></html>')
    await expect(recordWechatReview({ projectRoot: root, report: scope.reports[0], review: "spacing", decision: "pass", reviewer: "operator", note: "Observed" }, source)).rejects.toThrow("Original WeChat JSON/HTML pair")
    await expect(assessWechatScope({ projectRoot: root, scope: ".ui-eval/scope.json" }, source, async () => "ui-eval/verification.json\0")).rejects.toThrow("Original WeChat JSON/HTML pair")
    await writeFile(output.htmlPath, html)
    await writeFile(review.htmlPath, "altered derived report")
    await expect(verifyWechatReview(root, scope.reviews[0], output.result)).rejects.toThrow("pair")
    await writeFile(resolve(output.reportPath, "..", output.result.screenshots[0].path), "altered image")
    await expect(verifyWechatReport(root, scope.reports[0], canonicalDigest(await source(root)))).rejects.toThrow()
  })
  it("records only sanitized phase diagnostics for an automator timeout", async () => {
    const driver = fakeDriver()
    const command: CommandRunner = async (bin, args, options) => args[2] === "automation_wx_api" ? {
      exitCode: 1, stderr: "PRIVATE_STDERR_SENTINEL", stdout: JSON.stringify({ ok: false, tool: args[2], clientName: "Codex", message: "timeout waiting for automator response", private: "PRIVATE_PAYLOAD_SENTINEL" }),
    } : driver.command(bin, args, options)
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.diagnostics?.[0]).toMatchObject({ phase: "state", tool: "automation_wx_api", code: "automator-timeout", exitCode: 1 })
    expect(output.result.timings?.driver).toContainEqual({ phase: "state", tool: "automation_wx_api", calls: 1, failedCalls: 1, elapsedMs: expect.any(Number) })
    expect(JSON.stringify(output.result)).not.toContain("PRIVATE_")
    expect(await readFile(output.htmlPath, "utf8")).toContain("automator-timeout")
  })
  it("probes an existing synthetic runtime without opening windows or writing storage", async () => {
    const root = await fixture(), driver = fakeDriver()
    const command: CommandRunner = async (bin, args, options) => args[2] === "automation_runtime_info" ? {
      exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: "Codex", result: { success: true, currentPage: { path: "pages/login/index", query: "PRIVATE_QUERY" } } }),
    } : driver.command(bin, args, options)
    const result = await probeWechatPilot({ projectRoot: root }, { command, source })
    expect(result.status).toBe("ready"); expect(result.storageKeyCount).toBe(1)
    expect(driver.calls).not.toContain("open_project_window")
    expect(JSON.stringify(result)).not.toContain("pilot-market")
    expect(JSON.stringify(result)).not.toContain("PRIVATE_")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    await expect(readFile(resolve(root, project.runtimeProject, ".ui-eval-pilot.lock"))).rejects.toThrow()
  })
  it("keeps the full-window automator available before changing and restoring synthetic storage", async () => {
    const root = await fixture(); const driver = fakeDriver()
    let fullWindow = false
    const command: CommandRunner = async (binary, args, options) => {
      if (args[2] === "open_project_window") fullWindow = args[args.indexOf("--window-mode") + 1] === "fullMode"
      if (args[2] === "automation_wx_api" && !fullWindow) return { exitCode: 1, stdout: "", stderr: "automator unavailable after lite-window switch" }
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result.status).toBe("passed")
    expect(output.result.cleanup).toBe("completed")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
  })
  it("runs the declared scope, validates PNGs, restores state and synchronizes JSON/HTML", async () => {
    const root = await fixture(); const driver = fakeDriver()
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command: driver.command, source })
    expect(output.result.status).toBe("passed")
    expect(output.result.assertions).toEqual({ passed: 1, failed: 0 })
    expect(output.result.screenshots).toHaveLength(1)
    expect(output.result.steps.every((step) => step.status === "passed")).toBe(true)
    expect(output.result.steps.every((step) => Number.isInteger(step.elapsedMs) && step.elapsedMs! >= 0)).toBe(true)
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    const timings = output.result.timings!
    expect(timings.driver.reduce((sum, row) => sum + row.calls, 0)).toBe(driver.calls.length)
    expect(timings.driver).toContainEqual({ phase: "cleanup", tool: "automation_wx_api", calls: 2, failedCalls: 0, elapsedMs: expect.any(Number) })
    expect(timings.driver).toContainEqual({ phase: "open", tool: "open_project_window", calls: 1, failedCalls: 0, elapsedMs: expect.any(Number) })
    expect(timings.totalMs).toBeGreaterThanOrEqual(timings.identityBeforeMs + timings.identityAfterMs - 1)
    expect(JSON.parse(await readFile(output.reportPath, "utf8"))).toEqual(output.result)
    expect(await readFile(output.htmlPath, "utf8")).toContain("Driver timing by phase and tool")
    expect(await readFile(output.htmlPath, "utf8")).toContain("<th>Step elapsed (ms)</th>")
    const legacy = { ...output.result, steps: output.result.steps.map((step) => {
      const copy = { ...step }
      delete copy.elapsedMs
      return copy
    }) }
    delete legacy.timings
    expect(renderWechatReport(legacy)).toContain("login: passed")
    expect(renderWechatReport(legacy)).not.toContain("Driver timing by phase and tool")
    expect(renderWechatReport(legacy)).not.toContain("Step elapsed")
  })
  it("allows subsequent storage restoration after a slow cleanup call", async () => {
    const root = await fixture(), driver = fakeDriver()
    let now = Date.now()
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
    const command: CommandRunner = (binary, args, options) => {
      if (args.includes("restore")) now += 16_000
      return driver.command(binary, args, options)
    }
    try {
      const { result } = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { source, command })
      expect(result).toMatchObject({ status: "passed", cleanup: "completed" })
      expect(driver.storage.get("pilot-market")).toBe("FRA")
    } finally {
      clock.mockRestore()
    }
  })
  it("classifies an observed assertion mismatch as a product failure with missing later evidence", async () => {
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command: fakeDriver({ text: "Wrong page" }).command, source })
    expect(output.result.status).toBe("failed")
    expect(output.result.assertions.failed).toBe(1)
    expect(output.result.steps.map((step) => step.status)).toEqual(["passed", "failed", "not-run"])
    expect(output.result.steps[1].elapsedMs).toEqual(expect.any(Number))
    expect(output.result.steps[2]).not.toHaveProperty("elapsedMs")
    expect(output.result.screenshots).toEqual([])
  })
  it("times an attempted driver step without reporting an accepted result", async () => {
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command: fakeDriver({ failedTool: "automation_element_action" }).command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.steps[1]).toMatchObject({ status: "not-run", elapsedMs: expect.any(Number) })
    expect(output.result.steps[2]).not.toHaveProperty("elapsedMs")
  })
  it.each([{ text: null }, { corrupt: true }, { dimensions: true }, { failedTool: "simulator_screenshot" }, { restoreFails: true }])("fails closed for invalid or unavailable evidence: %j", async (failure) => {
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command: fakeDriver(failure).command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.assertions.failed).toBe(0)
    expect(await readFile(output.htmlPath, "utf8")).not.toContain("untrusted secret")
  })
  it("preserves pending authorization and does not perform dependent operations", async () => {
    const driver = fakeDriver({ pending: true })
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command: driver.command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.pendingTaskId).toBe("auth-pending")
    expect(driver.calls).toEqual(["check_wechatide_status"])
  })
  it("invalidates a run when compiled bytes change even though assertions passed", async () => {
    const root = await fixture()
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command: fakeDriver({ mutate: resolve(root, ".ui-eval/runtime/miniprogram/app.js") }).command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.reason).toContain("changed during capture")
  })
  it("invalidates accepted screenshots when candidate source changes during capture", async () => {
    let snapshots = 0
    const changedSource: typeof collectSourceRevision = async (root) => ({ ...await source(root), commitSha: (++snapshots === 1 ? "a" : "b").repeat(40) })
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command: fakeDriver().command, source: changedSource })
    expect(output.result.status).toBe("inconclusive")
    expect(output.result.reason).toContain("changed during capture")
  })
  it("records interruption and restores state without executing later steps", async () => {
    const root = await fixture(); const driver = fakeDriver(); const controller = new AbortController()
    const command: CommandRunner = async (binary, args, options) => {
      const output = await driver.command(binary, args, options)
      if (args[2] === "automation_element_action") controller.abort(new Error("cancelled"))
      return output
    }
    await expect(evaluateWechatPilot({ projectRoot: root, scenario: "login", signal: controller.signal }, { command, source })).rejects.toThrow("cancelled")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(driver.calls).not.toContain("simulator_screenshot")
  })
  it("prevents concurrent runs against the same compiled runtime", async () => {
    const root = await fixture()
    await writeFile(resolve(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "other-run")
    await expect(evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command: fakeDriver().command, source }))
      .rejects.toMatchObject({ name: "IncompleteCleanupError", cause: { code: "EEXIST" } })
  })
  it("produces exactly one JSON CLI payload with report paths", async () => {
    const root = await fixture(); const stdout: string[] = []
    const code = await runWechatPilotCli(["evaluate", "login", "--format", "json"], { cwd: root, stdout: (value) => stdout.push(value) }, undefined, { command: fakeDriver().command, source })
    expect(code).toBe(0); expect(stdout).toHaveLength(1)
    expect(JSON.parse(stdout[0])).toMatchObject({ result: { status: "passed" }, htmlPath: expect.stringContaining("report.html") })
  })
})
describe("WeChat pilot trust boundaries", () => {
  it("rejects compiled roots outside the dedicated runtime and private overrides", async () => {
    const root = await fixture()
    await mkdir(resolve(root, "dist"))
    await writeFile(resolve(root, ".ui-eval/runtime/project.config.json"), JSON.stringify({ appid: project.appId, compileType: "miniprogram", miniprogramRoot: "../../dist" }))
    await expect(loadWechatProject(root)).rejects.toThrow("below")
    await writeFile(resolve(root, ".ui-eval/runtime/project.config.json"), JSON.stringify({ appid: project.appId, compileType: "miniprogram", miniprogramRoot: "miniprogram" }))
    await writeFile(resolve(root, ".ui-eval/runtime/project.private.config.json"), "{}")
    await expect(loadWechatProject(root)).rejects.toThrow("private")
  })
  it.each(["automation_navigate", "automation_wx_api"])("rejects missing action evidence for %s", async (tool) => {
    const driver = fakeDriver()
    const command: CommandRunner = async (binary, args, options) => args[2] === tool
      ? { exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool, clientName: "Codex", result: null }) }
      : driver.command(binary, args, options)
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command, source })
    expect(output.result.status).toBe("inconclusive")
  })
  it("quarantines the runtime when owned process cleanup cannot be established", async () => {
    const root = await fixture(); const driver = fakeDriver()
    const command: CommandRunner = async (binary, args, options) => {
      if (args[2] === "automation_navigate") throw new IncompleteCleanupError("unresolved process")
      return driver.command(binary, args, options)
    }
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "inconclusive", cleanup: "incomplete" })
    expect(await readFile(resolve(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "utf8")).toBe(output.result.executionId)
  })
  it("requires explicit restore acknowledgement and retains the runtime lock on missing evidence", async () => {
    const root = await fixture(); const driver = fakeDriver()
    const command: CommandRunner = async (binary, args, options) => args[2] === "automation_wx_api" && args.includes("restore")
      ? { exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: "Codex", result: {} }) }
      : driver.command(binary, args, options)
    const output = await evaluateWechatPilot({ projectRoot: root, scenario: "login" }, { command, source })
    expect(output.result).toMatchObject({ status: "inconclusive", cleanup: "incomplete" })
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(await readFile(resolve(root, ".ui-eval/runtime/.ui-eval-pilot.lock"), "utf8")).toBe(output.result.executionId)
  })
  it("does not overwrite existing storage when its backup value is missing", async () => {
    const driver = fakeDriver()
    const command: CommandRunner = async (binary, args, options) => args[2] === "automation_wx_api" && args.includes("getStorageSync")
      ? { exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, tool: args[2], clientName: "Codex", result: { success: true } }) }
      : driver.command(binary, args, options)
    const output = await evaluateWechatPilot({ projectRoot: await fixture(), scenario: "login" }, { command, source })
    expect(output.result.status).toBe("inconclusive")
    expect(driver.storage.get("pilot-market")).toBe("FRA")
    expect(driver.calls).not.toContain("automation_navigate")
  })
  it("rejects wrong-tool, wrong-client, malformed and timed-out envelopes", () => {
    for (const envelope of [{ ok: true, tool: "wrong", clientName: "Codex", result: "Sign in" }, { ok: true, tool: "text", clientName: "Other", result: "Sign in" }, { ok: false, tool: "text", clientName: "Codex", result: "Sign in" }]) {
      expect(() => decodeWechatResponse(JSON.stringify(envelope), 0, "text", "Codex")).toThrow()
    }
    expect(() => decodeWechatResponse("not JSON", 0, "text", "Codex")).toThrow()
    expect(() => decodeWechatResponse("{}", null, "text", "Codex")).toThrow()
  })
  it("rejects corrupted PNG CRCs", () => {
    const bytes = PNG.sync.write(new PNG({ width: 2, height: 2 }))
    bytes[29] ^= 1
    expect(() => inspectWechatPng(bytes)).toThrow()
  })
  it("refuses non-synthetic projects and runtime symlink escapes before driver execution", async () => {
    const root = await fixture()
    await writeFile(resolve(root, ".ui-eval/runtime/ui-eval-runtime.json"), JSON.stringify({ synthetic: false, projectId: project.projectId }))
    await expect(doctorWechatPilot({ projectRoot: root }, { command: fakeDriver().command })).rejects.toThrow("synthetic")
    await rm(resolve(root, ".ui-eval/runtime"), { recursive: true })
    await symlink(tmpdir(), resolve(root, ".ui-eval/runtime"))
    await expect(loadWechatProject(root)).rejects.toThrow("symlink")
  })
  it("refuses traversal, arbitrary code and unbound screenshot scenarios", async () => {
    const root = await fixture(); const loaded = await loadWechatProject(root)
    for (const invalid of [{ ...scenario, steps: [{ action: "evaluate", script: "arbitrary code" }] }, { ...scenario, steps: [{ action: "screenshot", checkpointId: "alone" }, ...scenario.steps] }]) {
      await writeFile(resolve(root, "ui-eval/login.json"), JSON.stringify(invalid))
      await expect(loadWechatScenario(root, loaded, "login")).rejects.toThrow()
    }
    await expect(loadWechatScenario(root, { ...loaded, scenarios: { login: "../outside.json" } }, "login")).rejects.toThrow("below")
  })
})
