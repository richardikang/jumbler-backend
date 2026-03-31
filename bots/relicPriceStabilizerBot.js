import { supabase } from "../config/supabase.js"

const DIAGNOSTIC_WINDOW_MS = 60 * 60 * 1000
const ACTION_COOLDOWN_MS = 30 * 60 * 1000
const MAX_ACTIONS_PER_RUN = 8
const MIN_SALES_FOR_CONFIDENCE = 5
const SHORT_WINDOW_DAYS = 3
const LONG_WINDOW_DAYS = 14

/* =========================
   DIAGNOSTIC LOGGER (BATCH + DEDUPE)
========================= */
async function logDiagnosticsBatch(entries) {
  if (!entries.length) return

  try {
    const since = new Date(Date.now() - DIAGNOSTIC_WINDOW_MS).toISOString()
    const types = [...new Set(entries.map((e) => e.type))]

    const { data: existing, error } = await supabase
      .from("diagnostics")
      .select("type, severity")
      .in("type", types)
      .gte("created_at", since)

    if (error) {
      console.error("Diagnostic lookup failed:", error)
      return
    }

    const existingSet = new Set(
      (existing ?? []).map((e) => `${e.type}:${e.severity}:${JSON.stringify(e.metadata ?? {})}`)
    )

    const filtered = entries.filter((e) => {
      const key = `${e.type}:${e.severity}:${JSON.stringify(e.metadata ?? {})}`
      return !existingSet.has(key)
    })

    if (!filtered.length) return

    const payload = filtered.map((e) => ({
      ...e,
      created_at: new Date().toISOString(),
    }))

    const { error: insertError } = await supabase.from("diagnostics").insert(payload)

    if (insertError) {
      console.error("Batch diagnostic insert failed:", insertError)
    }
  } catch (err) {
    console.error("Batch diagnostic logging failed:", err)
  }
}

/* =========================
   ACTION COOLDOWN / AUDIT
========================= */
async function canRunAction(key) {
  try {
    const since = new Date(Date.now() - ACTION_COOLDOWN_MS).toISOString()

    const { data, error } = await supabase
      .from("bot_actions")
      .select("id")
      .eq("action_key", key)
      .gte("created_at", since)
      .limit(1)

    if (error) {
      console.error("Action cooldown lookup failed:", error)
      return true
    }

    return !data?.length
  } catch {
    return true
  }
}

async function recordAction(key, metadata) {
  try {
    const { error } = await supabase.from("bot_actions").insert({
      action_key: key,
      metadata,
      created_at: new Date().toISOString(),
    })

    if (error) {
      console.error("Failed to record action:", error)
    }
  } catch (err) {
    console.error("Failed to record action:", err)
  }
}

/* =========================
   HELPERS
========================= */
function mean(values) {
  if (!values.length) return 0
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

function pushAction(actions, action) {
  if (!action?.key) return
  actions.push(action)
}

/* =========================
   MARKET SNAPSHOT
========================= */
async function loadRecentTransactions() {
  const { data, error } = await supabase
    .from("relic_market_transactions")
    .select("relic_title, price, created_at")
    .gte("created_at", daysAgo(LONG_WINDOW_DAYS))

  if (error) {
    console.error("Failed to load recent transactions:", error)
    return []
  }

  return data ?? []
}

async function loadActiveListings() {
  const { data, error } = await supabase
    .from("relic_market_listings")
    .select("relic_title, price, status, created_at")
    .eq("status", "active")

  if (error) {
    console.error("Failed to load active listings:", error)
    return []
  }

  return data ?? []
}

/* =========================
   ANALYSIS: PRICE SPIKES / VOLATILITY
========================= */
async function checkRelicPriceSpikes(diagnostics, actions, marketState) {
  const { data, error } = await supabase
    .from("relic_market_stats")
    .select("*")

  if (error || !data?.length) {
    if (error) console.error("relic_market_stats read failed:", error)
    return
  }

  for (const row of data) {
    const avg = row.avg_sale_price ?? 0
    const max = row.max_sale_price ?? 0
    const min = row.min_sale_price ?? 0
    const sold = row.sold_count ?? 0
    const relic = row.relic_title

    if (sold >= MIN_SALES_FOR_CONFIDENCE && avg > 1500) {
      diagnostics.push({
        type: "relic_market_overpriced",
        severity: avg > 2500 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          avg_sale_price: avg,
          sold_count: sold,
        },
      })

      pushAction(actions, {
        key: `price_cap:${relic}`,
        type: "price_soft_cap",
        relic,
        priority: avg > 2500 ? 100 : 70,
      })
    }

    if (sold >= MIN_SALES_FOR_CONFIDENCE && min > 0 && max / min >= 5) {
      diagnostics.push({
        type: "relic_market_volatility",
        severity: max / min >= 8 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          min_sale_price: min,
          max_sale_price: max,
          sold_count: sold,
        },
      })

      pushAction(actions, {
        key: `volatility:${relic}`,
        type: "reduce_volatility",
        relic,
        priority: max / min >= 8 ? 95 : 65,
      })
    }

    marketState.byRelic[relic] = {
      ...(marketState.byRelic[relic] ?? {}),
      stats: { avg, max, min, sold },
    }
  }
}

/* =========================
   ANALYSIS: OVERSUPPLY
========================= */
async function checkUnsoldListingPressure(diagnostics, actions, marketState) {
  const activeListings = await loadActiveListings()
  if (!activeListings.length) return

  const counts = {}
  const listingPrices = {}

  for (const row of activeListings) {
    counts[row.relic_title] = (counts[row.relic_title] ?? 0) + 1
    if (!listingPrices[row.relic_title]) listingPrices[row.relic_title] = []
    listingPrices[row.relic_title].push(row.price ?? 0)
  }

  for (const [relic, count] of Object.entries(counts)) {
    const prices = listingPrices[relic] ?? []
    const med = median(prices)

    if (count >= 10) {
      diagnostics.push({
        type: "relic_market_oversupply",
        severity: count >= 20 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          active_listings: count,
          median_active_price: med,
        },
      })

      pushAction(actions, {
        key: `oversupply:${relic}`,
        type: "boost_demand",
        relic,
        priority: count >= 20 ? 90 : 60,
      })
    }

    marketState.byRelic[relic] = {
      ...(marketState.byRelic[relic] ?? {}),
      active: { count, medianPrice: med },
    }
  }
}

/* =========================
   ANALYSIS: TREND DRIFT
========================= */
async function checkTrendDrift(diagnostics, actions, marketState) {
  const tx = await loadRecentTransactions()
  if (!tx.length) return

  const shortSince = daysAgo(SHORT_WINDOW_DAYS)

  const byRelic = {}
  for (const row of tx) {
    if (!byRelic[row.relic_title]) byRelic[row.relic_title] = { short: [], long: [] }
    const price = row.price ?? 0
    byRelic[row.relic_title].long.push(price)
    if (row.created_at >= shortSince) {
      byRelic[row.relic_title].short.push(price)
    }
  }

  for (const [relic, buckets] of Object.entries(byRelic)) {
    if (buckets.long.length < MIN_SALES_FOR_CONFIDENCE || buckets.short.length < 2) continue

    const longMean = mean(buckets.long)
    const shortMean = mean(buckets.short)
    if (longMean <= 0) continue

    const ratio = shortMean / longMean

    if (ratio >= 1.6) {
      diagnostics.push({
        type: "relic_market_uptrend_spike",
        severity: ratio >= 2 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          short_avg: shortMean,
          long_avg: longMean,
          ratio,
        },
      })

      pushAction(actions, {
        key: `trend_up:${relic}`,
        type: "price_soft_cap",
        relic,
        priority: ratio >= 2 ? 92 : 68,
      })
    }

    if (ratio <= 0.6) {
      diagnostics.push({
        type: "relic_market_downtrend_collapse",
        severity: ratio <= 0.4 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          short_avg: shortMean,
          long_avg: longMean,
          ratio,
        },
      })

      pushAction(actions, {
        key: `trend_down:${relic}`,
        type: "boost_demand",
        relic,
        priority: ratio <= 0.4 ? 88 : 64,
      })
    }

    marketState.byRelic[relic] = {
      ...(marketState.byRelic[relic] ?? {}),
      trend: { shortMean, longMean, ratio },
    }
  }
}

/* =========================
   ANALYSIS: DEAD MARKET / ILLIQUIDITY
========================= */
async function checkMarketStagnation(diagnostics, actions, marketState) {
  const tx = await loadRecentTransactions()
  const activeListings = await loadActiveListings()

  const txCounts = {}
  const listingCounts = {}

  for (const row of tx) {
    txCounts[row.relic_title] = (txCounts[row.relic_title] ?? 0) + 1
  }

  for (const row of activeListings) {
    listingCounts[row.relic_title] = (listingCounts[row.relic_title] ?? 0) + 1
  }

  const relics = new Set([
    ...Object.keys(txCounts),
    ...Object.keys(listingCounts),
    ...Object.keys(marketState.byRelic),
  ])

  for (const relic of relics) {
    const sales = txCounts[relic] ?? 0
    const listings = listingCounts[relic] ?? 0

    if (listings >= 8 && sales === 0) {
      diagnostics.push({
        type: "relic_market_dead_zone",
        severity: listings >= 15 ? "critical" : "warning",
        metadata: {
          relic_title: relic,
          active_listings: listings,
          recent_sales: sales,
        },
      })

      pushAction(actions, {
        key: `dead_zone:${relic}`,
        type: "boost_demand",
        relic,
        priority: listings >= 15 ? 94 : 72,
      })
    }

    marketState.byRelic[relic] = {
      ...(marketState.byRelic[relic] ?? {}),
      liquidity: { recentSales: sales, activeListings: listings },
    }
  }
}

/* =========================
   ACTION ENGINE
========================= */
async function applyMarketActions(actions) {
  if (!actions.length) return { attempted: 0, applied: 0 }

  const unique = new Map()
  for (const a of actions) {
    const existing = unique.get(a.key)
    if (!existing || (a.priority ?? 0) > (existing.priority ?? 0)) {
      unique.set(a.key, a)
    }
  }

  const sorted = [...unique.values()].sort(
    (a, b) => (b.priority ?? 0) - (a.priority ?? 0)
  )

  const budgeted = sorted.slice(0, MAX_ACTIONS_PER_RUN)

  let applied = 0

  for (const action of budgeted) {
    try {
      const allowed = await canRunAction(action.key)
      if (!allowed) continue

      const { error } = await supabase.rpc("adjust_relic_market", {
        p_mode: action.type,
        p_relic: action.relic,
      })

      if (error) {
        console.error("adjust_relic_market failed:", action, error)
        continue
      }

      await recordAction(action.key, action)
      applied += 1
    } catch (err) {
      console.error("Market action failed:", action, err)
    }
  }

  return {
    attempted: budgeted.length,
    applied,
  }
}

/* =========================
   RUN SUMMARY
========================= */
async function recordRunSummary(summary) {
  try {
    const { error } = await supabase.from("diagnostics").insert({
      type: "relic_price_stabilizer_run",
      severity: "info",
      metadata: summary,
      created_at: new Date().toISOString(),
    })

    if (error) {
      console.error("Failed to record run summary:", error)
    }
  } catch (err) {
    console.error("Failed to record run summary:", err)
  }
}

/* =========================
   MAIN BOT
========================= */
export async function runRelicPriceStabilizerBot() {
  console.log("Relic Price Stabilizer running...")

  const diagnostics = []
  const actions = []
  const marketState = { byRelic: {} }

  try {
    await checkRelicPriceSpikes(diagnostics, actions, marketState)
    await checkUnsoldListingPressure(diagnostics, actions, marketState)
    await checkTrendDrift(diagnostics, actions, marketState)
    await checkMarketStagnation(diagnostics, actions, marketState)

    await logDiagnosticsBatch(diagnostics)
    const actionResult = await applyMarketActions(actions)

    await recordRunSummary({
      diagnostics_count: diagnostics.length,
      unique_action_candidates: [...new Set(actions.map((a) => a.key))].length,
      actions_attempted: actionResult.attempted,
      actions_applied: actionResult.applied,
      relics_observed: Object.keys(marketState.byRelic).length,
    })

    console.log("Relic Price Stabilizer complete.", {
      diagnostics: diagnostics.length,
      actions_attempted: actionResult.attempted,
      actions_applied: actionResult.applied,
    })
  } catch (err) {
    console.error("Relic Price Stabilizer failure:", err)
  }
}
