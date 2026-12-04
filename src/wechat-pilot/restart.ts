import { randomUUID } from "node:crypto"
import { setTimeout } from "node:timers/promises"
import { IncompleteCleanupError } from "../runtime/cleanup"
import { record, WechatDriverError, type WechatDriver } from "./driver"

async function evaluate(driver: WechatDriver, projectArgs: string[], expression: string, budgetMs: number) {
  const evaluated = record(await driver.call("automation_evaluate", [...projectArgs, "--fn-source", expression], false, budgetMs))
  return record(evaluated.result).result
}

/** A refresh acknowledgement only confirms that DevTools started the operation. */
export async function restartWechatApp(driver: WechatDriver, projectArgs: string[], keys: readonly string[], signal?: AbortSignal) {
  const marker = JSON.stringify(`__uiEvalGeneration_${randomUUID()}`)
  const mark = `function () {
    var app = getApp();
    if (!app) return false;
    app[${marker}] = true;
    return app[${marker}] === true;
  }`
  if (await evaluate(driver, projectArgs, mark, 4000) !== true) throw new WechatDriverError("Could not mark the current WeChat App generation")

  // The App check and selected storage reads share one synchronous runtime turn.
  const inspect = `function () {
    var app = getApp();
    if (!app || app[${marker}] === true) return null;
    var present = wx.getStorageInfoSync().keys;
    if (!Array.isArray(present)) return { storage: null };
    for (var i = 0; i < present.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(present, i) || typeof present[i] !== "string") return { storage: null };
    }
    return { storage: ${JSON.stringify(keys)}.map(function (key) {
      return present.indexOf(key) === -1 ? { present: false } : { present: true, value: wx.getStorageSync(key) };
    }) };
  }`
  signal?.throwIfAborted()
  let refreshAcknowledged = false
  try {
    await driver.call("simulator_refresh", projectArgs, false, 5000)
    refreshAcknowledged = true
    const deadline = performance.now() + 18000
    for (let remaining = deadline - performance.now(); remaining >= 1; remaining = deadline - performance.now()) {
      signal?.throwIfAborted()
      try {
        const observed = await evaluate(driver, projectArgs, inspect, Math.floor(Math.min(3000, remaining)))
        signal?.throwIfAborted()
        if (performance.now() >= deadline) break
        if (observed !== null) {
          const { storage } = record(observed)
          if (storage !== null && !Array.isArray(storage)) throw new WechatDriverError("Invalid WeChat App generation evidence")
          return storage
        }
      } catch (error) {
        if (!(error instanceof WechatDriverError) || !["command-failed", "automator-timeout"].includes(error.failureCode)) throw error
      }
      await setTimeout(Math.min(200, Math.max(0, deadline - performance.now())), undefined, { signal })
    }
    throw new WechatDriverError("No new WeChat App generation after refreshing the simulator")
  } catch (error) {
    if (!refreshAcknowledged && error instanceof WechatDriverError && error.failureCode === "deadline") throw error
    const unsettled = new IncompleteCleanupError("WeChat App refresh could still be pending")
    throw new AggregateError([error, unsettled], unsettled.message, { cause: error })
  }
}
