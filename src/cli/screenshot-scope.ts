import { parseArgs } from "node:util"
import { loadNativePilotProject, loadNativePilotScenario } from "../native-pilot/config"
import { loadWechatProjectDefinition, loadWechatScenario } from "../wechat-pilot/config"
import type { CliIo } from "./main"

export async function checkScreenshotsCommand(args: string[], io: CliIo, signal?: AbortSignal): Promise<number> {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, strict: true, options: {
    adapter: { type: "string" },
    checkpoint: { type: "string", multiple: true },
    "project-root": { type: "string" },
    format: { type: "string", default: "text" },
  } })
  const [scenarioId] = positionals
  const { adapter, checkpoint, format } = values
  if (positionals.length !== 1 || !scenarioId) throw new Error("check-screenshots requires one scenario ID")
  if (adapter !== "native-pilot" && adapter !== "wechat-pilot") throw new Error("--adapter must be native-pilot or wechat-pilot")
  if (format !== "text" && format !== "json") throw new Error("--format must be text or json")
  if (!checkpoint?.length || checkpoint.some((id) => !id.trim()) || new Set(checkpoint).size !== checkpoint.length) {
    throw new Error("Supply one or more distinct, nonempty --checkpoint IDs")
  }

  const root = values["project-root"] ?? io.cwd
  const scenario = adapter === "native-pilot"
    ? await loadNativePilotScenario(root, await loadNativePilotProject(root), scenarioId)
    : await loadWechatScenario(root, await loadWechatProjectDefinition(root), scenarioId)
  signal?.throwIfAborted()
  const declared = scenario.steps.flatMap((step) => step.action === "screenshot" ? [step.checkpointId] : [])
  const missing = checkpoint.filter((id) => !declared.includes(id))
  const unexpected = declared.filter((id) => !checkpoint.includes(id))
  const status = missing.length || unexpected.length ? "mismatch" : "matched"
  const result = { adapter, scenarioId, status, declared, missing, unexpected }
  io.stdout(format === "json" ? `${JSON.stringify(result)}\n` : [
    `Screenshot scope ${status} for ${scenarioId}`,
    `  Declared ${JSON.stringify(declared)}`,
    `  Missing ${JSON.stringify(missing)}`,
    `  Unexpected ${JSON.stringify(unexpected)}`,
    "",
  ].join("\n"))
  return status === "matched" ? 0 : 2
}
