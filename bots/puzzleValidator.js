import { supabase } from "../config/supabase.js"

const THIRTY_DAYS_MS = 30 * 86400000

// 🔒 Block obvious junk / unsafe words
const BLOCKED_WORDS = new Set([
  "admin",
  "test",
  "null",
  "undefined",
])

// 🧠 Optional lightweight dictionary (replace with DB if needed)
const COMMON_WORDS = new Set([
  "planet",
  "forest",
  "bridge",
  "castle",
  "shadow",
  "crystal",
  "dragon",
  "temple",
])

function normalizeWord(word) {
  return word?.trim().toLowerCase()
}

function isSpam(word) {
  return /^(.)\1+$/.test(word) // aaaaaa
}

function scoreWord(word) {
  let score = 0

  if (word.length >= 6) score += 1
  if (word.length >= 8) score += 1

  if (/[zxq]/.test(word)) score += 1

  return score
}

function classifyWord(word) {
  if (word.length <= 5) return "easy"
  if (word.length <= 7) return "medium"
  return "hard"
}

// ⏱ timeout wrapper (prevents hanging queries)
function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout")), ms)
    ),
  ])
}

export async function validatePuzzle(word) {
  try {
    const normalized = normalizeWord(word)

    if (!normalized) {
      return { valid: false, reason: "empty_word" }
    }

    // 🔒 blocked words
    if (BLOCKED_WORDS.has(normalized)) {
      return { valid: false, reason: "blocked_word" }
    }

    // 🚫 spam
    if (isSpam(normalized)) {
      return { valid: false, reason: "spam_pattern" }
    }

    // 📏 basic sanity
    if (normalized.length < 3 || normalized.length > 12) {
      return { valid: false, reason: "invalid_length" }
    }

    // 📚 dictionary check (simple version)
    if (!COMMON_WORDS.has(normalized)) {
      return { valid: false, reason: "not_in_dictionary" }
    }

    // 🔁 prevent reuse (last 30 days)
    const since = new Date(Date.now() - THIRTY_DAYS_MS).toISOString()

    const { count, error } = await withTimeout(
      supabase
        .from("daily_puzzles")
        .select("*", { count: "exact", head: true })
        .ilike("word", normalized)
        .gte("created_at", since)
    )

    if (error) {
      console.error("validatePuzzle DB error:", error)
      return { valid: false, reason: "db_error" }
    }

    if ((count ?? 0) > 0) {
      return { valid: false, reason: "recent_duplicate" }
    }

    // ✅ SUCCESS
    return {
      valid: true,
      word: normalized,
      difficulty: classifyWord(normalized),
      score: scoreWord(normalized),
    }

  } catch (err) {
    console.error("validatePuzzle failed:", err)

    return {
      valid: false,
      reason: "exception",
    }
  }
}
