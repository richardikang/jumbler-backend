import { supabase } from "../config/supabase.js"

/* =========================
   CONFIG
========================= */

const templates = [
  "The orb watches quietly.",
  "Truth bends for those who rush.",
  "Something ancient stirs.",
  "Not all clues are honest.",
  "The answer hides in plain sight.",
]

const personalities = [
  "ancient",
  "cryptic",
  "helpful",
  "mischievous",
  "chaotic",
]

const rarityWeights = {
  common: 0.6,
  rare: 0.3,
  mythic: 0.1,
}

/* =========================
   RNG
========================= */

function seededRandom(seed) {
  let h = 0
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0
  }
  return () => {
    h = (h * 1664525 + 1013904223) >>> 0
    return h / 4294967296
  }
}

function pickWeighted(rand, weights) {
  let r = rand()
  let acc = 0
  for (const [k, v] of Object.entries(weights)) {
    acc += v
    if (r <= acc) return k
  }
  return "common"
}

/* =========================
   EFFECT ENGINE
========================= */

function buildEffect(rarity, personality) {
  let effect = {
    lie_bias: 0,
    luck_boost: 0,
    reward_multiplier: 1,
  }

  if (rarity === "rare") {
    effect.lie_bias += 0.1
    effect.reward_multiplier = 1.1
  }

  if (rarity === "mythic") {
    effect.lie_bias += 0.2
    effect.luck_boost = 0.1
    effect.reward_multiplier = 1.25
  }

  if (personality === "chaotic") effect.lie_bias += 0.1
  if (personality === "helpful") effect.lie_bias -= 0.05

  return effect
}

/* =========================
   MARKET CONTEXT
========================= */

async function getMarketMood() {
  const { data } = await supabase
    .from("relic_market_stats")
    .select("avg_sale_price, sold_count")
    .limit(10)

  if (!data?.length) return "neutral"

  const avg =
    data.reduce((s, r) => s + (r.avg_sale_price ?? 0), 0) / data.length

  if (avg > 1500) return "inflated"
  return "neutral"
}

/* =========================
   ACTIVE MANAGEMENT
========================= */

async function deactivateExpired() {
  await supabase
    .from("orb_whispers")
    .update({ is_active: false })
    .lt("expires_at", new Date().toISOString())
}

/* =========================
   MAIN GENERATOR
========================= */

export async function generateWhispers() {
  try {
    console.log("🔮 Generating NEXT GEN whisper...")

    await deactivateExpired()

    const marketMood = await getMarketMood()

    const seed = `${new Date().toISOString().slice(0, 13)}:${marketMood}`
    const rand = seededRandom(seed)

    const rarity = pickWeighted(rand, rarityWeights)
    const personality =
      personalities[Math.floor(rand() * personalities.length)]

    const base =
      templates[Math.floor(rand() * templates.length)]

    const styled =
      personality === "cryptic" ? "... " + base :
      personality === "mischievous" ? base + " Or is it?" :
      personality === "chaotic" ? base.toUpperCase() :
      base

    const effect = buildEffect(rarity, personality)

    const expiresAt = new Date(
      Date.now() + (rarity === "mythic" ? 6 : 3) * 3600000
    )

    // 🔥 deactivate current if higher priority
    await supabase
      .from("orb_whispers")
      .update({ is_active: false })
      .lt("priority", rarity === "mythic" ? 3 : rarity === "rare" ? 2 : 1)

    const { data: whisper } = await supabase
      .from("orb_whispers")
      .insert({
        text: styled,
        rarity,
        personality,
        is_active: true,
        priority: rarity === "mythic" ? 3 : rarity === "rare" ? 2 : 1,
        expires_at: expiresAt.toISOString(),
        context_key: `${rarity}:${personality}:${marketMood}`,
        meta: {
          effect,
          seed,
          marketMood,
        },
      })
      .select()
      .single()

    console.log("✨ Active whisper:", styled)

    return whisper

  } catch (err) {
    console.error("❌ whisper generation failed", err)
  }
}
