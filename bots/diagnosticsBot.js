import { supabase } from "../config/supabase.js"

export async function runDiagnostics(){

  console.log("Running diagnostics")

  const { count: relicCount } = await supabase
  .from("relics")
  .select("*", { count: "exact", head: true })

  const { count: puzzleCount } = await supabase
  .from("daily_puzzles")
  .select("*", { count: "exact", head: true })

  if(relicCount < 50){

    await supabase
    .from("diagnostics")
    .insert({
      type: "relic_table_small",
      value: relicCount
    })

  }

  if(puzzleCount < 30){

    await supabase
    .from("diagnostics")
    .insert({
      type: "low_puzzle_inventory",
      value: puzzleCount
    })

  }

  console.log("Diagnostics complete")

}
