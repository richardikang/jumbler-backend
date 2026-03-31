import { supabase } from "../config/supabase.js"
import crypto from "crypto"

export async function generateWeekPuzzles() {
  console.log("🧩 Generating next 7 days of puzzles...")

  for (let i = 0; i < 7; i++) {
    const date = new Date()
    date.setDate(date.getDate() + i)

    const puzzleDate = date.toISOString().slice(0, 10)

    // 🔑 deterministic seed
    const seed = crypto
      .createHash("md5")
      .update(puzzleDate)
      .digest("hex")

    // 🎯 basic difficulty curve (expand later)
    const difficulty =
      i < 2 ? "easy" :
      i < 5 ? "medium" :
      "hard"

    const category = "general"

    // 🚫 NO CLUES STORED ANYMORE
    const { error } = await supabase
      .from("daily_puzzles")
      .upsert({
        puzzle_date: puzzleDate,
        seed,
        difficulty,
        category,
      })

    if (error) {
      console.error("❌ insert failed:", error.message)
    } else {
      console.log("✅ puzzle created:", puzzleDate)
    }
  }

  console.log("✨ Weekly puzzles ready")
}
