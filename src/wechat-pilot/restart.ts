import { randomUUID } from "node:crypto"
import { setTimeout } from "node:timers/promises"
import { record, WechatDriverError, type WechatDriver } from "./driver"

/** A refresh acknowledgement only confirms that DevTools started the operation. */
export async function restartWechatApp(driver: WechatDriver, projectArgs: string[], signal?: AbortSignal) {
  const marker = JSON.stringify(`__uiEvalGeneration_${randomUUID()}`)
  const inspect = async (mark: boolean, budgetMs: number) => {
    // The expression only accesses a random in-memory marker on the dedicated App.
    const expression = `function () {
      var app = getApp();
      if (!app) return null;
      ${mark ? `app[${marker}] = true;` : ""}
      return app[${marker}] === true;
    }`
    const evaluated = record(await driver.call("automation_evaluate", [...projectArgs, "--fn-source", expression], false, budgetMs))
    const { result } = record(evaluated.result)
    if (result !== null && typeof result !== "boolean") throw new WechatDriverError("Invalid WeChat App generation evidence")
    return result
  }
  if (await inspect(true, 4000) !== true) throw new WechatDriverError("Could not mark the current WeChat App generation")
  await driver.call("simulator_refresh", projectArgs, false, 5000)
  const deadline = performance.now() + 18000
  for (let remaining = deadline - performance.now(); remaining >= 1; remaining = deadline - performance.now()) {
    signal?.throwIfAborted()
    try {
      if (await inspect(false, Math.floor(Math.min(3000, remaining))) === false) return
    } catch (error) {
      if (!(error instanceof WechatDriverError) || !["command-failed", "automator-timeout"].includes(error.failureCode)) throw error
    }
    await setTimeout(Math.min(200, Math.max(0, deadline - performance.now())), undefined, { signal })
  }
  throw new WechatDriverError("No new WeChat App generation after refreshing the simulator")
}
