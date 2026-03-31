import { supabase } from "../config/supabase.js"

export async function runDiagnostics() {
  console.log("Diagnostics: starting")

  try {
    const [relicCount, puzzleCount] = await Promise.all([
      getCount("relics"),
      getCount("daily_puzzles"),
    ])

    await Promise.all([
      checkRelicHealth(relicCount),
      checkPuzzleHealth(puzzleCount),
    ])

    console.log("Diagnostics complete", {
      relics: relicCount,
      puzzles: puzzleCount,
    })
  } catch (err) {
    console.error("Diagnostics failed:", err)
  }
}

async function getCount(table) {
  const { count, error } = await supabase
    .from(table)
    .select("*", { count: "exact", head: true })

  if (error) {
    throw new Error(`Count failed for ${table}: ${error.message}`)
  }

  return count ?? 0
}

async function checkRelicHealth(count) {
  if (count >= 50) return

  await logDiagnostic({
    type: "relic_table_small",
    value: count,
    severity: "warning",
  })
}

async function checkPuzzleHealth(count) {
  if (count >= 30) return

  await logDiagnostic({
    type: "low_puzzle_inventory",
    value: count,
    severity: "warning",
  })
}

async function logDiagnostic(entry) {
  try {
    // ✅ prevent spam (same issue within 1 hour)
    const { data: existing } = await supabase
      .from("diagnostics")
      .select("id, created_at")
      .eq("type", entry.type)
      .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
      .limit(1)

    if (existing && existing.length > 0) {
      return
    }

    await supabase.from("diagnostics").insert({
      ...entry,
      created_at: new Date().toISOString(),
    })
  } catch (err) {
    console.error("Failed to log diagnostic:", entry.type, err)
  }
}
