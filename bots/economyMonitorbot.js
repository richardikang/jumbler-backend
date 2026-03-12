import { supabase } from "../config/supabase.js"

async function logDiagnostic(type, severity, metadata) {

  try {

    await supabase.from("diagnostics").insert({
      type,
      severity,
      metadata
    })

  } catch (err) {

    console.error("Diagnostics logging failed:", err)

  }

}



async function checkTokenInflation() {

  const { data, error } = await supabase
    .from("profiles")
    .select("token_balance")

  if (error || !data?.length) return

  const totalTokens = data.reduce(
    (sum, row) => sum + (row.token_balance ?? 0),
    0
  )

  const avgTokens = totalTokens / data.length

  if (avgTokens > 500) {

    await logDiagnostic(
      "token_inflation",
      "warning",
      {
        average_token_balance: avgTokens,
        total_tokens: totalTokens,
        players: data.length
      }
    )

  }

}



async function checkRelicPriceInflation() {

  const { data, error } = await supabase
    .from("relic_market_transactions")
    .select("relic_title, price")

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

      await logDiagnostic(
        "relic_price_inflation",
        "warning",
        {
          relic_title: relic,
          average_price: avg,
          transactions: prices.length
        }
      )

    }

  }

}



async function checkRelicOwnershipDistribution() {

  const { data, error } = await supabase
    .from("player_relics")
    .select("relic_title")

  if (error || !data?.length) return

  const counts = {}

  for (const row of data) {

    counts[row.relic_title] =
      (counts[row.relic_title] ?? 0) + 1

  }

  const sorted = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])

  if (sorted.length === 0) return

  const topRelic = sorted[0]

  if (topRelic[1] > 50) {

    await logDiagnostic(
      "relic_distribution_skew",
      "info",
      {
        relic_title: topRelic[0],
        owned_count: topRelic[1]
      }
    )

  }

}



async function checkMarketplaceVolume() {

  const { data, error } = await supabase
    .from("relic_market_transactions")
    .select("id")

  if (error) return

  if (!data || data.length === 0) {

    await logDiagnostic(
      "marketplace_inactive",
      "info",
      { message: "No relic trades recorded." }
    )

  }

}



export async function runEconomyMonitorBot() {

  console.log("Economy Monitor Bot running...")

  try {

    await checkTokenInflation()

    await checkRelicPriceInflation()

    await checkRelicOwnershipDistribution()

    await checkMarketplaceVolume()

  } catch (err) {

    console.error("Economy Monitor failure:", err)

  }

  console.log("Economy Monitor Bot finished.")

}
