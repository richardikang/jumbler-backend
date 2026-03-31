import { supabase } from "../config/supabase.js"

const DIAGNOSTIC_WINDOW_MS = 60 * 60 * 1000
const PUZZLE_WARNING_THRESHOLD = 7
const PUZZLE_CRITICAL_THRESHOLD = 3
const WHISPER_WARNING_THRESHOLD = 20
const WHISPER_CRITICAL_THRESHOLD = 8
const TOKEN_WARNING_THRESHOLD = 500
const TOKEN_CRITICAL_THRESHOLD = 900
const ORB_LOG_SAMPLE_LIMIT = 1000

function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout")), ms)
    ),
  ])
}

export async function runGameMasterBot() {
  console.log("Game Director mode running")

  try {
    const [puzzleHealth, whisperHealth, economyHealth, orbHealth] =
      await Promise.all([
        withTimeout(checkPuzzleSupply()),
        withTimeout(checkWhisperPool()),
        withTimeout(checkEconomy()),
        withTimeout(checkOrbHealth()),
      ])


    await applyDirectorRecommendations({
      puzzleHealth,
      whisperHealth,
      economyHealth,
      orbHealth,
    })

    console.log("Game Director mode complete", {
      puzzleHealth,
      whisperHealth,
      economyHealth,
      orbHealth,
    })
  } catch (err) {
    console.error("Game Director mode failure:", err)
  }
}

/* =========================
   DIAGNOSTIC LOGGING
========================= */

async function logDiagnostic(type, severity, metadata) {
  try {
    const since = new Date(Date.now() - DIAGNOSTIC_WINDOW_MS).toISOString()

    const { data: existing, error: lookupError } = await supabase
      .from("diagnostics")
      .select("id")
      .eq("type", type)
      .eq("severity", severity)
      .gte("created_at", since)
      .limit(1)

    if (lookupError) {
      console.error("Diagnostic dedupe lookup failed:", type, lookupError)
      return
    }

    if (existing && existing.length > 0) return

    const { error: insertError } = await supabase.from("diagnostics").insert({
      type,
      severity,
      metadata,
      created_at: new Date().toISOString(),
    })

    if (insertError) {
      console.error("Diagnostics logging failed:", type, insertError)
    }
  } catch (err) {
    console.error("Diagnostics logging crashed:", type, err)
  }
}

/* =========================
   PUZZLE SUPPLY
========================= */

async function checkPuzzleSupply() {
  const today = new Date().toISOString().slice(0, 10)

  const { count, error } = await supabase
    .from("daily_puzzles")
    .select("*", { count: "exact", head: true })
    .gte("date", today)

  if (error) {
    await logDiagnostic("puzzle_supply_check_failed", "warning", {
      message: error.message,
    })
    return { status: "error", count: 0 }
  }

  const futurePuzzles = count ?? 0

  if (futurePuzzles < PUZZLE_CRITICAL_THRESHOLD) {
    await logDiagnostic("low_puzzle_supply", "critical", {
      future_puzzles: futurePuzzles,
      threshold: PUZZLE_CRITICAL_THRESHOLD,
    })
    return { status: "critical", count: futurePuzzles }
  }

  if (futurePuzzles < PUZZLE_WARNING_THRESHOLD) {
    await logDiagnostic("low_puzzle_supply", "warning", {
      future_puzzles: futurePuzzles,
      threshold: PUZZLE_WARNING_THRESHOLD,
    })
    return { status: "warning", count: futurePuzzles }
  }

  return { status: "healthy", count: futurePuzzles }
}

/* =========================
   WHISPER POOL
========================= */

async function checkWhisperPool() {
  const { count, error } = await supabase
    .from("orb_whispers")
    .select("*", { count: "exact", head: true })

  if (error) {
    await logDiagnostic("whisper_pool_check_failed", "warning", {
      message: error.message,
    })
    return { status: "error", count: 0 }
  }

  const whisperCount = count ?? 0

  if (whisperCount < WHISPER_CRITICAL_THRESHOLD) {
    await logDiagnostic("low_whisper_pool", "critical", {
      whisper_count: whisperCount,
      threshold: WHISPER_CRITICAL_THRESHOLD,
    })
    return { status: "critical", count: whisperCount }
  }

  if (whisperCount < WHISPER_WARNING_THRESHOLD) {
    await logDiagnostic("low_whisper_pool", "warning", {
      whisper_count: whisperCount,
      threshold: WHISPER_WARNING_THRESHOLD,
    })
    return { status: "warning", count: whisperCount }
  }

  return { status: "healthy", count: whisperCount }
}

/* =========================
   ECONOMY HEALTH
========================= */

async function checkEconomy() {
  const { data, error } = await supabase
    .from("profiles")
    .select("token_balance")
    .limit(500)

  if (error) {
    await logDiagnostic("economy_check_failed", "warning", {
      message: error.message,
    })
    return { status: "error", averageTokens: 0, sampledPlayers: 0 }
  }

  if (!data || data.length === 0) {
    return { status: "healthy", averageTokens: 0, sampledPlayers: 0 }
  }

  const totalTokens = data.reduce(
    (sum, row) => sum + (row.token_balance ?? 0),
    0
  )

  const averageTokens = totalTokens / data.length

  if (averageTokens > TOKEN_CRITICAL_THRESHOLD) {
    await logDiagnostic("token_inflation", "critical", {
      average_tokens: averageTokens,
      threshold: TOKEN_CRITICAL_THRESHOLD,
      sampled_players: data.length,
    })
    return {
      status: "critical",
      averageTokens,
      sampledPlayers: data.length,
    }
  }

  if (averageTokens > TOKEN_WARNING_THRESHOLD) {
    await logDiagnostic("token_inflation", "warning", {
      average_tokens: averageTokens,
      threshold: TOKEN_WARNING_THRESHOLD,
      sampled_players: data.length,
    })
    return {
      status: "warning",
      averageTokens,
      sampledPlayers: data.length,
    }
  }

  return {
    status: "healthy",
    averageTokens,
    sampledPlayers: data.length,
  }
}

/* =========================
   ORB HEALTH
========================= */

async function checkOrbHealth() {
  const { data, error } = await supabase
    .from("orb_logs")
    .select("result, trust, momentum, duplicate, created_at")
    .order("created_at", { ascending: false })
    .limit(ORB_LOG_SAMPLE_LIMIT)

  if (error) {
    await logDiagnostic("orb_health_check_failed", "warning", {
      message: error.message,
    })
    return {
      status: "error",
      goodRate: 0,
      duplicateRate: 0,
      painLevel: 0,
      dangerLevel: 0,
    }
  }

  if (!data || data.length === 0) {
    return {
      status: "healthy",
      goodRate: 0,
      duplicateRate: 0,
      painLevel: 0,
      dangerLevel: 0,
    }
  }

  const total = data.length
  const good = data.filter(
    (x) => x.result === "epic" || x.result === "mythic"
  ).length
  const duplicates = data.filter((x) => x.duplicate === true).length
  const pain = data.filter((x) => (x.momentum ?? 0) < -2).length
  const danger = data.filter((x) => (x.trust ?? 0.5) < 0.3).length

  const goodRate = good / total
  const duplicateRate = duplicates / total
  const painLevel = pain / total
  const dangerLevel = danger / total

  const systemScore =
  goodRate * 0.4 +
  (1 - duplicateRate) * 0.2 +
  (1 - painLevel) * 0.2 +
  (1 - dangerLevel) * 0.2

  if (dangerLevel > 0.4 || painLevel > 0.45) {
    await logDiagnostic("orb_health_degraded", "warning", {
      good_rate: goodRate,
      duplicate_rate: duplicateRate,
      pain_level: painLevel,
      danger_level: dangerLevel,
      sample_size: total,
    })

    return {
      status: "warning",
      goodRate,
      duplicateRate,
      painLevel,
      dangerLevel,
      systemScore,
    }
  }

    return {
      status: systemScore < 0.5 ? "warning" : "healthy",
      goodRate,
      duplicateRate,
      painLevel,
      dangerLevel,
      systemScore,
    }

}

/* =========================
   DIRECTOR ACTIONS
========================= */

async function applyDirectorRecommendations({
  puzzleHealth,
  whisperHealth,
  economyHealth,
  orbHealth,
}) {
  if (puzzleHealth.status === "critical") {
    await logDiagnostic("director_action_needed", "critical", {
      system: "puzzles",
      recommendation: "Generate at least 10 future puzzles immediately.",
    })

    await attemptPuzzleRecovery(10)
  } else if (puzzleHealth.status === "warning") {
    await logDiagnostic("director_action_needed", "warning", {
      system: "puzzles",
      recommendation: "Generate 5 future puzzles soon.",
    })
  }

  if (whisperHealth.status === "critical") {
    await logDiagnostic("director_action_needed", "critical", {
      system: "whispers",
      recommendation: "Seed whisper pool urgently.",
    })

    await attemptWhisperRecovery(15)
  } else if (whisperHealth.status === "warning") {
    await logDiagnostic("director_action_needed", "warning", {
      system: "whispers",
      recommendation: "Add more whisper lines.",
    })
  }

  if (economyHealth.status === "critical") {
    await logDiagnostic("director_balance_recommendation", "critical", {
      system: "economy",
      recommendation:
        "Reduce token faucets, increase sinks, and review duplicate payouts.",
      average_tokens: economyHealth.averageTokens,
    })
  } else if (economyHealth.status === "warning") {
    await logDiagnostic("director_balance_recommendation", "warning", {
      system: "economy",
      recommendation: "Monitor inflation and review reward sources.",
      average_tokens: economyHealth.averageTokens,
    })
  }

    if (orbHealth.systemScore < 0.4) {
      await supabase.rpc("adjust_orb_balance", {
        p_mode: "recovery",
      })
    } else if (orbHealth.systemScore < 0.6) {
      await supabase.rpc("adjust_orb_balance", {
        p_mode: "stabilize",
      })
    }
    await logDiagnostic("orb_auto_adjustment", "info", {
      mode: orbHealth.systemScore < 0.4 ? "recovery" : "stabilize",
      score: orbHealth.systemScore,
    })


}

/* =========================
   RECOVERY STUBS
========================= */

async function attemptPuzzleRecovery(targetCount) {
  try {
    // Replace this with your real generator later.
    await logDiagnostic("puzzle_recovery_stub", "info", {
      target_count: targetCount,
      message: "Puzzle recovery requested but generator is not wired yet.",
    })
  } catch (err) {
    console.error("Puzzle recovery failed:", err)
  }
}

async function attemptWhisperRecovery(targetCount) {
  try {
    // Replace this with your real seeder later.
    await logDiagnostic("whisper_recovery_stub", "info", {
      target_count: targetCount,
      message: "Whisper recovery requested but seeder is not wired yet.",
    })
  } catch (err) {
    console.error("Whisper recovery failed:", err)
  }
}
