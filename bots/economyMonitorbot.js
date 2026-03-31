import { supabase } from "../config/supabase.js"

const DIAGNOSTIC_WINDOW_MS = 60 * 60 * 1000 // 1 hour

export async function runEconomyMonitorBot() {
  console.log("Economy Monitor Bot running...")

  try {
    await Promise.all([
      checkTokenInflation(),
      checkRelicPriceInflation(),
      checkRelicOwnershipDistribution(),
      checkMarketplaceVolume(),
    ])
  } catch (err) {
    console.error("Economy Monitor failure:", err)
  }

  console.log("Economy Monitor Bot finished.")
}

/**
 * 🔒 Deduped diagnostic logger
 */
async function logDiagnostic(type, severity, metadata) {
  try {
    const since = new Date(Date.now() - DIAGNOSTIC_WINDOW_MS).toISOString()

    const { data: existing } = await supabase
      .from("diagnostics")
      .select("id")
      .eq("type", type)
      .gte("created_at", since)
      .limit(1)

    if (existing && existing.length > 0) return

    await supabase.from("diagnostics").insert({
      type,
      severity,
      metadata,
      created_at: new Date().toISOString(),
    })
  } catch (err) {
    console.error("Diagnostics logging failed:", type, err)
  }
}

/**
 * 💰 TOKEN ECONOMY HEALTH
 */
async function checkTokenInflation() {
  const { data, error } = await supabase
    .from("profiles")
    .select("token_balance")
    .limit(1000) // ✅ prevent full table scan

  if (error || !data?.length) return

  const totalTokens = data.reduce(
    (sum, row) => sum + (row.token_balance ?? 0),
    0
  )

  const avgTokens = totalTokens / data.length

  if (avgTokens > 500) {
    await logDiagnostic("token_inflation", "warning", {
      average_token_balance: avgTokens,
      sampled_players: data.length,
    })
  }
}

/**
 * 📈 RELIC PRICE INFLATION
 */
async function checkRelicPriceInflation() {
  const { data, error } = await supabase
    .from("relic_market_transactions")
    .select("relic_title, price, created_at")
    .order("created_at", { ascending: false })
    .limit(1000) // ✅ only recent trades

  if (error || !data?.length) return

  const relicPrices = {}

  for (const row of data) {
    if (!relicPrices[row.relic_title]) {
      relicPrices[row.relic_title] = []
    }

    relicPrices[row.relic_title].push(row.price ?? 0)
  }

  for (const relic in relicPrices) {
    const prices = relicPrices[relic]

    const avg =
      prices.reduce((a, b) => a + b, 0) / prices.length

    if (avg > 1000) {
      await logDiagnostic("relic_price_inflation", "warning", {
        relic_title: relic,
        average_price: avg,
        samples: prices.length,
      })
    }
  }
}

/**
 * 🧬 RELIC OWNERSHIP DISTRIBUTION
 */
async function checkRelicOwnershipDistribution() {
  const { data, error } = await supabase
    .from("player_relics")
    .select("relic_title")
    .limit(2000) // ✅ sampling

  if (error || !data?.length) return

  const counts = {}

  for (const row of data) {
    counts[row.relic_title] =
      (counts[row.relic_title] ?? 0) + 1
  }

  const sorted = Object.entries(counts).sort(
    (a, b) => b[1] - a[1]
  )

  if (!sorted.length) return

  const [topRelic, count] = sorted[0]

  if (count > 50) {
    await logDiagnostic("relic_distribution_skew", "info", {
      relic_title: topRelic,
      owned_count: count,
    })
  }
}

/**
 * 🛒 MARKETPLACE HEALTH
 */
async function checkMarketplaceVolume() {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const { count, error } = await supabase
    .from("relic_market_transactions")
    .select("*", { count: "exact", head: true })
    .gte("created_at", since)

  if (error) return

  if (!count || count === 0) {
    await logDiagnostic("marketplace_inactive", "info", {
      window: "24h",
      message: "No relic trades recorded.",
    })
  }
}
