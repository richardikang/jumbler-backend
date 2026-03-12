import cron from "node-cron"
import { generateWeekPuzzles } from "./jobs/generateWeekPuzzles.js"
import { runGameMasterBot } from "./bots/gameMasterBot.js"
import { runEconomyMonitorBot } from "./bots/economyMonitorBot.js"
import { runRelicPriceStabilizerBot } from "./bots/relicPriceStabilizerBot.js"
import { runGameplayMonitorBot } from "./bots/gameplayMonitorBot.js"
import { runRpcAbuseMonitorBot } from "./bots/rpcAbuseMonitorBot.js"

console.log("Backend started")

async function startup() {
  try {

    await generateWeekPuzzles()
    await runGameMasterBot()
    await runEconomyMonitorBot()
    await runRelicPriceStabilizerBot()
    await runGameplayMonitorBot()
    await runRpcAbuseMonitorBot()

    console.log("Startup tasks complete")

  } catch (err) {
    console.error("Startup failure:", err)
  }
}

startup()


cron.schedule("0 3 * * *", async () => {
  await generateWeekPuzzles()
})

cron.schedule("0 */6 * * *", async () => {
  await runGameMasterBot()
})

cron.schedule("15 */6 * * *", async () => {
  await runRelicPriceStabilizerBot()
})

cron.schedule("30 */6 * * *", async () => {
  await runEconomyMonitorBot()
})

cron.schedule("45 */6 * * *", async () => {
  await runGameplayMonitorBot()
})

cron.schedule("45 */6 * * * *", async () => {
  await runRpcAbuseMonitorBot()
})
