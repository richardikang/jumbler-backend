import { supabase } from "../config/supabase.js"

export async function runGameplayMonitorBot() {
  console.log("Gameplay Monitor Bot running...")

  await supabase.rpc("flag_suspicious_daily_scores")

  console.log("Gameplay Monitor Bot complete.")
}
