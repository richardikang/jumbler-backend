import { supabase } from "../config/supabase.js"

async function logDiagnostic(type, severity, metadata) {
  await supabase.from("diagnostics").insert({
    type,
    severity,
    metadata
  })
}

async function checkRelicPriceSpikes() {
  const { data, error } = await supabase
    .from("relic_market_stats")
    .select("*")

  if (error || !data?.length) return

  for (const row of data) {
    const avg = row.avg_sale_price ?? 0
    const max = row.max_sale_price ?? 0
    const min = row.min_sale_price ?? 0
    const sold = row.sold_count ?? 0

    if (sold >= 5 && avg > 1500) {
      await logDiagnostic("relic_market_overpriced", "warning", {
        relic_title: row.relic_title,
        avg_sale_price: avg,
        sold_count: sold
      })
    }

    if (sold >= 5 && min > 0 && max / min >= 5) {
      await logDiagnostic("relic_market_price_volatility", "info", {
        relic_title: row.relic_title,
        min_sale_price: min,
        max_sale_price: max,
        sold_count: sold
      })
    }
  }
}

async function checkUnsoldListingPressure() {
  const { data, error } = await supabase
    .from("relic_market_listings")
    .select("relic_title, price, status")
    .eq("status", "active")

  if (error || !data?.length) return

  const counts = {}
  for (const row of data) {
    counts[row.relic_title] = (counts[row.relic_title] ?? 0) + 1
  }

  for (const [relic, count] of Object.entries(counts)) {
    if (count >= 10) {
      await logDiagnostic("relic_market_oversupply", "info", {
        relic_title: relic,
        active_listings: count
      })
    }
  }
}

export async function runRelicPriceStabilizerBot() {
  console.log("Relic Price Stabilizer running...")
  await checkRelicPriceSpikes()
  await checkUnsoldListingPressure()
  console.log("Relic Price Stabilizer complete.")
}
