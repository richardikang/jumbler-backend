import { supabase } from "../config/supabase.js"

export async function overrideTodayPuzzle({ clues }) {
  const today = new Date().toISOString().slice(0, 10)

  const { error } = await supabase
    .from("daily_puzzles")
    .update({
      override_clues: clues,
    })
    .eq("puzzle_date", today)

  if (error) {
    console.error("Override failed:", error)
    return false
  }

  console.log("✅ Puzzle override applied for", today)
  return true
}
