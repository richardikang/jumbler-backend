import { runGameMasterBot } from "./gameMasterBot.js"
import { runEconomyMonitorBot } from "./economyMonitorBot.js"
import { runGameplayMonitorBot } from "./gameplayMonitorBot.js"
import { supabase } from "../config/supabase.js"

async function collectSystemSignals() {
  const { data, error } = await supabase
    .from("diagnostics")
    .select("type, severity, metadata, created_at")
    .gte("created_at", new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString())

  if (error) {
    console.error("collectSystemSignals failed:", error)
    return []
  }

  return data ?? []
}

async function applyGlobalAdjustments(signals) {
  console.log("Applying global adjustments...", { signals_count: signals.length })
}

export async function runSystemController() {
  console.log("🧠 System Controller starting...")

  const start = Date.now()

  try {
    await Promise.all([
      runGameMasterBot(),
      runEconomyMonitorBot(),
      runGameplayMonitorBot(),
    ])

    const signals = await collectSystemSignals()
    await applyGlobalAdjustments(signals)

    console.log("🧠 System Controller complete", {
      duration: Date.now() - start,
      signals,
    })
  } catch (err) {
    console.error("System Controller failed:", err)
  }
}
