import { dirname, relative, resolve, sep } from "node:path"
import { atomicWriteFile, ensureContainedDirectory, assertPathContained, assertSafeSegment } from "../storage-local/filesystem"
import { assertIntegrationResult, type IntegrationResult } from "./model"

export const MAX_INTEGRATION_SUMMARY_BYTES = 16 * 1024 * 1024
export const serializeIntegrationSummary = (result: IntegrationResult) => Buffer.from(`${JSON.stringify(result, null, 2)}\n`)

const escape = (value: unknown) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)

function renderBaseHtml(result: IntegrationResult, projectRoot: string): string {
  const link = (path: string, label: string) => {
    assertPathContained(projectRoot, resolve(projectRoot, path))
    const href = relative(dirname(result.summaryHtmlPath), resolve(projectRoot, path)).split(sep)
      .map((part) => part === ".." ? part : encodeURIComponent(part)).join("/")
    return `<a href="${escape(href)}">${escape(label)}</a>`
  }
  const scenarios = result.stages.filter(stage => stage.kind === "scenario")
  const stages = result.stages.filter(stage => stage.kind !== "scenario")
  const source = result.source?.commitSha
  const dirtyTree = result.source?.dirtyTree
  const executionIssues = stages.filter(stage => stage.status !== "pass" && stage.status !== "not-run")
  const evidence = (stage: IntegrationResult["stages"][number]) => stage.reports.map(report =>
    `<li>${escape(report.variantKey)} · ${escape(report.status)} · ${link(report.htmlPath, "View evidence")} · ${link(report.reportPath, "JSON")}<ul>${report.capabilities.map(capability => `<li>${escape(capability.dimension)}: ${escape(capability.status)} — ${escape(capability.detail)}</li>`).join("")}</ul></li>`,
  ).join("")
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>UI Eval integration</title>
<style>body{font:16px/1.5 system-ui;max-width:900px;margin:32px auto;padding:0 20px;overflow-wrap:anywhere}details{padding:12px 0;border-bottom:1px solid #ccc}summary{cursor:pointer}li{margin:8px 0}.table{overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:12px;border:1px solid #ccc;text-align:left;vertical-align:top}</style>
<h1>${escape(result.suiteId)}: ${escape(result.status)}</h1>
<p>${escape(result.projectId)} · ${escape(result.adapter)} · ${scenarios.filter(stage => stage.status === "pass").length}/${scenarios.length} scenarios passed${source ? ` · Revision <code>${escape(source.slice(0, 12))}</code>${dirtyTree ? " (dirty worktree)" : ""}` : ""}</p>
${executionIssues.length ? `<h2>Execution issues</h2><ul>${executionIssues.map(stage => `<li><strong>${escape(stage.id)} · ${escape(stage.status)}</strong> — ${escape(stage.reason)}</li>`).join("")}</ul>` : ""}
${scenarios.length ? `<h2>Scenarios</h2>${scenarios.map(stage => `<details${stage.status === "pass" || stage.status === "not-run" ? "" : " open"}><summary>${escape(stage.id)} · ${escape(stage.status)}</summary><p>${escape(stage.reason)} · ${Math.round(stage.durationMs)} ms</p>${stage.reports.length ? `<ul>${evidence(stage)}</ul>` : ""}</details>`).join("")}` : ""}
<h2>Acceptance limits</h2><ul>${result.limitations.map(item => `<li>${escape(item)}</li>`).join("")}</ul>
<details><summary>Execution details</summary>
<p>Engine: <code>${escape(result.engine.revision)}</code> · Profile: ${escape(result.executionProfile ?? "default")} · Browser: ${escape(result.browserChannel ?? "adapter default")}</p>
<p>Exit: ${escape(result.exitCode)} · Duration: ${Math.round(result.durationMs)} ms${source ? ` · Revision <code>${escape(source)}</code>` : ""}</p>
${dirtyTree && result.source?.diffDigest ? `<p>Worktree diff: <code>${escape(result.source.diffDigest)}</code></p>` : ""}
<ul>${stages.map(stage => `<li>${escape(stage.kind)} · ${escape(stage.id)}${stage.dimension ? ` · ${escape(stage.dimension)}` : ""} · ${escape(stage.status)} · ${Math.round(stage.durationMs)} ms<p>${escape(stage.reason)}</p>${stage.reports.length ? `<ul>${evidence(stage)}</ul>` : ""}</li>`).join("")}</ul></details>
<p>${link(relative(projectRoot, result.summaryPath), "Canonical integration JSON")}</p></html>\n`
}

function renderRecoveryHtml(result: IntegrationResult, projectRoot: string): string {
  const remaining = result.stages.filter((stage) => stage.status !== "pass").map((stage) => escape(stage.id)).join(", ") || "none"
  const recovery = `<h2>Scope and recovery</h2><p>Scope is fixed by the sealed suite. Remaining stages: ${remaining}.</p>${result.stages.map((stage) =>
    `${stage.reusedFrom ? `<p>${escape(stage.id)} reused from <code>${escape(stage.reusedFrom)}</code>.</p>` : ""}${stage.attempts ?
      `<details><summary>${escape(stage.id)} attempts (${stage.attempts.length})</summary><ol>${stage.attempts.map((attempt) =>
        `<li>${escape(attempt.status)} · ${Math.round(attempt.durationMs)} ms — ${escape(attempt.reason)}</li>`).join("")}</ol></details>` : ""}`).join("")}`
  return renderBaseHtml(result, projectRoot).replace("<h2>Acceptance limits</h2>", `${recovery}<h2>Acceptance limits</h2>`)
}

function renderVerificationHtml(result: IntegrationResult, projectRoot: string): string {
  const html = renderRecoveryHtml(result, projectRoot)
  const verification = result.verification
  if (!verification) return html
  const { assessment, plan } = verification
  const section = `<h2>Verification against declared plan</h2><p>${escape(plan.outcome)}</p><p>Code verification: ${escape(assessment.conclusions.code)} · UI acceptance: ${escape(assessment.conclusions.ui)} · Release readiness: ${escape(assessment.conclusions.release)}</p><p>Plan: <code>${escape(assessment.planDigest)}</code>. These conclusions cover the declared requirements only.</p><div class="table"><table><thead><tr><th>Required outcome</th><th>Level and environment</th><th>Result</th></tr></thead><tbody>${assessment.requirements.map((item, index) => {
    const requirement = plan.requirements[index]
    return `<tr><td>${escape(item.id)}: ${escape(requirement.expectedOutcome)}</td><td>${escape(requirement.level)} · ${escape(JSON.stringify(requirement.environment))}</td><td>${escape(item.status)}<ul>${item.reasons.map((reason) => `<li>${escape(reason)}</li>`).join("")}</ul><code>${item.evidenceIds.map(escape).join("<br>")}</code></td></tr>`
  }).join("")}</tbody></table></div><h3>Declared omissions</h3><ul>${plan.omissions.map((item) => `<li>${escape(item.scope)}: ${escape(item.reason)}</li>`).join("")}</ul>`
  return html.replace("<h2>Acceptance limits</h2>", `${section}<h2>Acceptance limits</h2>`)
}

export const renderIntegrationHtml = renderVerificationHtml

/** Publish the human view first; only a complete pair is a completed integration. */
export async function writeIntegrationArtifacts(result: IntegrationResult, projectRoot: string): Promise<void> {
  assertIntegrationResult(result)
  assertSafeSegment(result.executionId, "integration executionId")
  if (result.summaryPath !== resolve(projectRoot, ".ui-eval/integration", result.executionId, "summary.json")) throw new Error("Integration summary must belong to its generated execution directory")
  if (result.summaryHtmlPath !== resolve(dirname(result.summaryPath), "summary.html") ||
    result.summaryPath !== resolve(dirname(result.summaryPath), "summary.json")) throw new Error("Invalid integration report paths")
  const html = Buffer.from(renderIntegrationHtml(result, projectRoot))
  const json = serializeIntegrationSummary(result)
  if (html.length > MAX_INTEGRATION_SUMMARY_BYTES || json.length > MAX_INTEGRATION_SUMMARY_BYTES) {
    throw new Error("Integration summary exceeds the publication byte limit")
  }
  await ensureContainedDirectory(projectRoot, dirname(result.summaryPath))
  await atomicWriteFile(result.summaryHtmlPath, html)
  await atomicWriteFile(result.summaryPath, json)
}
