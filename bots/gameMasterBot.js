import { supabase } from "../config/supabase.js"

async function logDiagnostic(type, severity, metadata) {

  await supabase.from("diagnostics").insert({
    type,
    severity,
    metadata
  })

}

async function checkPuzzleSupply() {

  const today = new Date().toISOString().slice(0,10)

  const { data } = await supabase
  .from("daily_puzzles")
  .select("date")
  .gte("date", today)

  if(!data || data.length < 7){

    await logDiagnostic(
      "low_puzzle_supply",
      "warning",
      { future_puzzles: data ? data.length : 0 }
    )

  }

}

async function checkWhisperPool(){

  const { data } = await supabase
  .from("orb_whispers")
  .select("id")

  if(!data || data.length < 20){

    await logDiagnostic(
      "low_whisper_pool",
      "warning",
      { whisper_count: data ? data.length : 0 }
    )

  }

}

async function checkEconomy(){

  const { data } = await supabase
  .from("profiles")
  .select("token_balance")

  if(!data || data.length === 0) return

  const avg =
  data.reduce((sum,p)=>sum+(p.token_balance||0),0)/data.length

  if(avg > 500){

    await logDiagnostic(
      "token_inflation",
      "warning",
      { average_tokens: avg }
    )

  }

}

export async function runGameMasterBot(){

  console.log("Game Master Bot running")

  await checkPuzzleSupply()

  await checkWhisperPool()

  await checkEconomy()

  console.log("Game Master Bot complete")

}
