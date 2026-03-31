import { supabase } from "../config/supabase.js"
import { generateRelic } from "./generateRelic.js"
import { computeRelicRarity } from "../utils/orbUtils.js"

function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout")), ms)
    ),
  ])
}

// 🧠 fetch player state
async function getPlayerContext(userId) {
  try {
    const [
      { data: retention },
      { data: profile },
      { data: intel },
    ] = await Promise.all([
      supabase.rpc("get_player_retention_state", { p_user: userId }),
      supabase.from("profiles").select("shadow_banned").eq("id", userId).single(),
      supabase.rpc("get_orb_intelligence", { p_user: userId }),
    ])

    const retentionState = Array.isArray(retention)
      ? retention[0]?.retention_state
      : retention?.retention_state

    return {
      retentionState,
      shadowBanned: profile?.shadow_banned ?? false,
      orbIntel: intel ?? {},
    }
  } catch (err) {
    console.error("getPlayerContext failed:", err)
    return {}
  }
}

// 🎯 behavior classification (simple)
function classifyBehavior(pullHistory = []) {
  if (pullHistory.length < 3) return "normal"

  const intervals = pullHistory
    .slice(1)
    .map((t, i) => t - pullHistory[i])

  const avg =
    intervals.reduce((a, b) => a + b, 0) / intervals.length

  if (avg < 2000) return "greedy"
  if (avg > 10000) return "patient"

  return "normal"
}

// 🧠 retention → trust modifier
function adjustTrust(baseTrust, retentionState) {
  let trust = baseTrust

  if (retentionState === "at_risk") trust += 0.05
  if (retentionState === "churn_risk") trust += 0.1
  if (retentionState === "dormant") trust += 0.15

  return Math.max(0, Math.min(1, trust))
}

export async function generateRelicForPlayer({
  userId,
  momentum = 0,
  trust = 0.5,
  pullHistory = [],
}) {
  try {
    const context = await getPlayerContext(userId)

    const behavior = classifyBehavior(pullHistory)

    const adjustedTrust = adjustTrust(trust, context.retentionState)

    const roll = Math.random()

    // 🎯 compute rarity using YOUR orb system
    const rarity = computeRelicRarity({
      roll,
      orbIntel: context.orbIntel,
      momentum,
      behavior,
      trust: adjustedTrust,
      config: {
        shadowBanned: context.shadowBanned,
      },
      segment: "player",
      pityCounter: 0,
      mythicPityCounter: 0,
    })

    // 🎲 generate base relic
    const base = await generateRelic()

    if (!base.success) return base

    const finalRelic = {
      ...base.relic,
      rarity,
    }

    // 📝 persist final rarity override
    await withTimeout(
      supabase.from("relics").update({
        rarity,
      }).eq("title", finalRelic.title)
    )

    console.log("🎯 Player relic:", finalRelic.title, rarity)

    return {
      success: true,
      relic: finalRelic,
      debug: {
        retention: context.retentionState,
        behavior,
        trust: adjustedTrust,
      },
    }

  } catch (err) {
    console.error("generateRelicForPlayer failed:", err)

    return {
      success: false,
      error: "exception",
    }
  }
}
