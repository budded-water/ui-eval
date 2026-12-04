import type { IntegrationSuite } from "./config"
import type { IntegrationStage } from "./model"

/** The ordered stage floor is shared by execution and consumers of its handoff. */
export function createIntegrationStages(suite: IntegrationSuite) {
  const stage = (id: string, kind: IntegrationStage["kind"], dimension?: string): IntegrationStage => ({
    id, kind, ...(dimension ? { dimension } : {}), status: "not-run", durationMs: 0,
    reason: "Required stage has not run", reports: [],
  })
  const engineBefore = stage("engine-before", "engine")
  const sourceBefore = stage("source-before", "source")
  const prepare = suite.prepare ? stage("prepare", "prepare") : undefined
  const sessionStart = suite.session ? stage("session-start", "session") : undefined
  const sessionStop = suite.session ? stage("session-stop", "session") : undefined
  const before = suite.checks.filter((check) => check.phase === "before").map((check) => stage(check.id, "check", check.dimension))
  const scenarios = suite.scenarios.map((scenario) => stage(scenario.id, "scenario"))
  const contextBefore = suite.recovery ? stage("recovery-context-before", "check", "fixture-state") : undefined
  const contextAfter = suite.recovery ? stage("recovery-context-after", "check", "fixture-state") : undefined
  const after = suite.checks.filter((check) => check.phase === "after").map((check) => stage(check.id, "check", check.dimension))
  const sourceAfter = stage("source-after", "source")
  const evidenceAfter = stage("evidence-after", "evidence")
  const engineAfter = stage("engine-after", "engine")
  const all = [engineBefore, sourceBefore, ...(prepare ? [prepare] : []), ...(sessionStart ? [sessionStart] : []), ...before,
    ...(contextBefore ? [contextBefore] : []), ...scenarios, ...after, ...(contextAfter ? [contextAfter] : []),
    ...(sessionStop ? [sessionStop] : []), evidenceAfter, sourceAfter, engineAfter]
  return { all, engineBefore, sourceBefore, prepare, sessionStart, sessionStop, before, scenarios, contextBefore,
    contextAfter, after, evidenceAfter, sourceAfter, engineAfter }
}
