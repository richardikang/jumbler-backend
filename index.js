import cron from "node-cron"
import { generateWeekPuzzles } from "./jobs/generateWeekPuzzles.js"
import { runGameMasterBot } from "./bots/gameMasterBot.js"
import { runEconomyMonitorBot } from "./bots/economyMonitorBot.js"
import { runRelicPriceStabilizerBot } from "./bots/relicPriceStabilizerBot.js"
import { runGameplayMonitorBot } from "./bots/gameplayMonitorBot.js"
import { runRpcAbuseMonitorBot } from "./bots/rpcAbuseMonitorBot.js"
import { runRetentionMonitorBot } from "./bots/retentionMonitorBot.js"

import { safeRun } from "./utils/safeRun.js"

console.log("Backend started")

async function startup() {
  try {

    await safeRun("GameMasterBot", runGameMasterBot)
    await safeRun("EconomyMonitorBot", runEconomyMonitorBot)
    await safeRun("RelicPriceStabilizerBot", runRelicPriceStabilizerBot)
    await safeRun("GameplayMonitorBot", runGameplayMonitorBot)
    await safeRun("RpcAbuseMonitorBot", runRpcAbuseMonitorBot)
    await safeRun("runRetentionMonitorBot", runRetentionMonitorBot)


    console.log("Startup tasks complete")

  } catch (err) {
    console.error("Startup failure:", err)
  }
}

startup()


cron.schedule("0 3 * * *", async () => {
  await saferun("generateWeekPuzzles", generateWeekPuzzles)
})

cron.schedule("0 */6 * * *", async () => {
  await safeRun("GameMasterBot", runGameMasterBot)
})

cron.schedule("15 */6 * * *", async () => {
  await safeRun("RelicPriceStabilizerBot", runRelicPriceStabilizerBot)
})

cron.schedule("30 */6 * * *", async () => {
  await safeRun("EconomyMonitorBot", runEconomyMonitorBot)
})

cron.schedule("45 */6 * * *", async () => {
  await safeRun("EconomyMonitorBot", runEconomyMonitorBot)
})

cron.schedule("45 */6 * * * *", async () => {
  await safeRun("GameplayMonitorBot", runGameplayMonitorBot)
})

cron.schedule("0 */3 * * *", async () => {
  await safeRun("runRetentionMonitorBot", runRetentionMonitorBot)
})

