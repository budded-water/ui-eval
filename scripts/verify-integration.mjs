import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createServer } from "node:net"
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { prepareIntegrationHandoff, verifyIntegrationHandoff } from "../dist/index.js"

const exec = promisify(execFile)
const engine = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const cli = resolve(engine, "dist/cli.js")
const pkg = JSON.parse(await readFile(resolve(engine, "package.json"), "utf8"))
const revision = (await exec("git", ["rev-parse", "HEAD"], { cwd: engine })).stdout.trim()
const root = await realpath(await mkdtemp(resolve(tmpdir(), "ui-eval-prepared-web-")))
const invoke = async (args, expected) => {
  let output
  let actual = 0
  try { output = await exec(process.execPath, [cli, ...args, "--project-root", root], { cwd: engine, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }) }
  catch (error) { actual = error.code; if (actual !== expected) throw error; output = error }
  assert.equal(actual, expected, "CLI process exit must match the expected outcome")
  return output
}
try {
  await cp(resolve(engine, "examples/prepared-web"), root, { recursive: true })
  await invoke(["init", "--route", "/", "--scenario", "home", "--yes"], 0)
  const probe = createServer()
  await new Promise((done, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", done) })
  const port = probe.address().port
  await new Promise((done) => probe.close(done))
  const projectPath = resolve(root, "ui-eval/project.json")
  const project = JSON.parse(await readFile(projectPath, "utf8"))
  project.projectId = "prepared-web"
  project.devServer = { command: process.execPath, args: ["server.mjs"], url: `http://127.0.0.1:${port}`, reuseExisting: false, startupTimeoutMs: 15000 }
  project.baseUrls.local = project.devServer.url
  await writeFile(projectPath, JSON.stringify(project))
  const scenarioPath = resolve(root, "ui-eval/scenarios/home.json")
  const scenario = JSON.parse(await readFile(scenarioPath, "utf8")); scenario.matrix.locales = ["en", "zh-CN"]
  await writeFile(scenarioPath, JSON.stringify(scenario))
  await writeFile(resolve(root, "ui-eval/engine.json"), JSON.stringify({ repository: pkg.repository.url, revision, bunVersion: pkg.packageManager.slice(4) }))
  await mkdir(resolve(root, "ui-eval/agents"), { recursive: true })
  await writeFile(resolve(root, "ui-eval/agents/smoke.json"), JSON.stringify({
    apiVersion: "uieval.io/v1alpha1", kind: "AgentSuite", id: "smoke", revision: 1,
    maxIterations: 1, plateau: { maxConsecutiveNoImprovement: 1, minScoreImprovement: 0 },
    requiredDimensions: ["ui"], checks: [],
    scenarios: [{ id: "home", dimensions: ["ui"], timeoutMs: 60_000 }],
    mutation: { allowedPathPrefixes: ["src"], protectedPathPrefixes: ["ui-eval"], maxChangedFiles: 1 },
  }))
  await exec("git", ["init", "-q"], { cwd: root })
  await exec("git", ["add", "."], { cwd: root })
  await exec("git", ["-c", "user.name=Synthetic", "-c", "user.email=synthetic@example.invalid", "commit", "-qm", "synthetic candidate"], { cwd: root })
  const suitePath = resolve(root, "ui-eval/integrations/smoke.json")
  const suite = JSON.parse(await readFile(suitePath, "utf8"))
  const pin = JSON.parse(await readFile(resolve(root, "ui-eval/engine.json"), "utf8"))
  const expectedHandoff = await prepareIntegrationHandoff({ projectRoot: root, suite, pin })
  const passed = JSON.parse((await invoke(["integrate", "smoke", "--format", "json"], 0)).stdout)
  const handoff = await verifyIntegrationHandoff(passed, { ...expectedHandoff, exitCode: 0 })
  assert.equal(handoff.result.status, "pass")
  assert.equal(passed.verification.assessment.conclusions.ui, "pass")
  assert.equal(passed.verification.assessment.conclusions.release, "not-assessed")
  assert.equal(passed.exitCode, 0)
  assert.equal(passed.stages.filter((stage) => stage.kind === "prepare").length, 1)
  assert.equal(passed.stages.find((stage) => stage.kind === "scenario").reports.length, 2)
  assert.deepEqual(JSON.parse(await readFile(passed.summaryPath, "utf8")), passed)
  assert.match(await readFile(passed.summaryHtmlPath, "utf8"), /smoke: pass/)
  const agent = JSON.parse((await invoke(["agent", "smoke", "--format", "json"], 0)).stdout)
  assert.equal(agent.status, "accepted")
  assert.equal(agent.iterations[0].scenarios[0].reports.length, 2)
  assert.deepEqual(JSON.parse(await readFile(agent.summaryPath, "utf8")), agent)
  assert.match(await readFile(agent.summaryHtmlPath, "utf8"), /accepted/i)
  const diagnostic = "synthetic private command output"
  suite.checks.push({ id: "injected-defect", phase: "after", dimension: "synthetic-contract", failureOutcome: "candidate", command: process.execPath,
    args: ["-e", `console.error(${JSON.stringify(diagnostic)}); process.exitCode = 1`], timeoutMs: 10000 })
  await writeFile(suitePath, JSON.stringify(suite))
  const failedOutput = await invoke(["integrate", "smoke", "--format", "json"], 1)
  assert.equal(failedOutput.stdout.includes(diagnostic) || failedOutput.stderr.includes(diagnostic), false)
  const failed = JSON.parse(failedOutput.stdout)
  assert.equal(failed.exitCode, 1); assert.equal(failed.status, "fail")
  const failedCheckNumber = failed.stages.findIndex((stage) => stage.id === "injected-defect") + 1
  const log = await readFile(resolve(dirname(failed.summaryPath), `command-logs/${failedCheckNumber}-injected-defect.log`), "utf8")
  assert.ok(log.includes(diagnostic))
  for (const report of failed.stages.find((stage) => stage.kind === "scenario").reports) {
    assert.equal(JSON.parse(await readFile(resolve(root, report.reportPath), "utf8")).spec.rawStatus, "pass")
  }
  assert.match(await readFile(failed.summaryHtmlPath, "utf8"), /injected-defect/)
  suite.checks.pop()
  await writeFile(suitePath, JSON.stringify(suite))
  const verificationPath = resolve(root, "ui-eval/verification.json")
  const plan = JSON.parse(await readFile(verificationPath, "utf8"))
  plan.requirements.push({
    id: "real-phone", category: "release", rationale: "Exercise missing environment handling", expectedOutcome: "Real phone flow works",
    level: "L5", environment: { platform: "physical-device" }, selector: { kind: "external", id: "real-phone" }, visualReview: false,
  })
  await writeFile(verificationPath, JSON.stringify(plan))
  const incomplete = JSON.parse((await invoke(["integrate", "smoke", "--format", "json"], 2)).stdout)
  assert.equal(incomplete.verification.assessment.conclusions.ui, "pass")
  assert.equal(incomplete.verification.assessment.conclusions.release, "not-run")
  assert.equal(incomplete.stages.every((stage) => stage.status === "pass"), true)
  assert.match(await readFile(incomplete.summaryHtmlPath, "utf8"), /Release readiness: not-run/)
  // Exercise the built CLI's real signal boundary after its owned prepare child is ready.
  const marker = resolve(root, ".ui-eval/signal-ready")
  suite.prepare = { command: process.execPath, args: ["-e",
    "require('node:fs').writeFileSync('.ui-eval/signal-ready', String(process.pid)); setInterval(() => {}, 1000)"], timeoutMs: 30000 }
  await writeFile(suitePath, JSON.stringify(suite))
  for (const [signal, expected] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    await rm(marker, { force: true })
    let child
    const finished = new Promise((done) => {
      child = execFile(process.execPath, [cli, "integrate", "smoke", "--project-root", root, "--format", "json"],
        { cwd: engine, timeout: 45000, maxBuffer: 8 * 1024 * 1024 },
        (error, stdout, stderr) => done({ error, stdout, stderr }))
    })
    try {
      const deadline = performance.now() + 15000
      let pid
      while (performance.now() < deadline) {
        try { pid = Number(await readFile(marker, "utf8")); break } catch (error) { if (error.code !== "ENOENT") throw error }
        if (child.exitCode !== null || child.signalCode !== null) throw new Error("Integration exited before prepare readiness")
        await delay(20)
      }
      assert.ok(Number.isInteger(pid) && pid > 0, "Owned prepare child must start before interruption")
      assert.equal(child.kill(signal), true)
      const output = await finished
      assert.equal(output.error?.code, expected)
      const envelope = JSON.parse(output.stdout)
      assert.equal(envelope.error.signal, signal)
      const summary = envelope.partialIntegration
      assert.equal(summary.status, "interrupted"); assert.equal(summary.exitCode, expected)
      assert.deepEqual(JSON.parse(await readFile(summary.summaryPath, "utf8")), summary)
      assert.match(await readFile(summary.summaryHtmlPath, "utf8"), /smoke: interrupted/)
      assert.equal(summary.stages.find((stage) => stage.kind === "scenario").status, "not-run")
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }, "Owned prepare process must be gone")
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM")
      await finished
    }
  }
  process.stdout.write("Verified planned Web integration, two variants, post-check rejection, missing-device acceptance gap and real SIGINT/SIGTERM summary handoffs with owned cleanup.\n")
} finally { await rm(root, { recursive: true, force: true }) }
