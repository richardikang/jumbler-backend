import { supabase } from "../config/supabase.js";

const BATCH_SIZE = 200;
const CONCURRENCY = 10;

export async function runRetentionMonitorBot() {
  console.log("Retention monitor running");

  let from = 0;
  let totalProcessed = 0;
  let totalFailed = 0;

  while (true) {
    const { data: players, error } = await supabase
      .from("players")
      .select("user_id, shadow_banned")
      .eq("shadow_banned", false)
      .range(from, from + BATCH_SIZE - 1);

    if (error) {
      console.error("Failed to fetch players:", error);
      return;
    }

    if (!players || players.length === 0) {
      break;
    }

    console.log(`Processing batch ${from} → ${from + players.length}`);

    const failed = await processBatch(players);
    totalFailed += failed;
    totalProcessed += players.length;
    from += BATCH_SIZE;
  }

  console.log(
    `Retention monitor finished. Total processed: ${totalProcessed}. Failures: ${totalFailed}`
  );

  await runRetentionFollowups();
}

async function processBatch(players) {
  let index = 0;
  let failed = 0;

  async function worker() {
    while (index < players.length) {
      const current = players[index++];

      try {
        await supabase.rpc("update_retention_state", {
          p_user: current.user_id,
        });
      } catch (err) {
        failed++;
        console.error("Retention update failed:", current.user_id, err);
      }
    }
  }

  const workers = Array.from({ length: CONCURRENCY }, () => worker());
  await Promise.all(workers);

  return failed;
}

async function runRetentionFollowups() {
  const { data, error } = await supabase
    .from("retention_targets")
    .select("*");

  if (error) {
    console.error("Failed to load retention targets:", error);
    return;
  }

  if (!data || data.length === 0) {
    console.log("No retention targets found");
    return;
  }

  let atRisk = 0;
  let churnRisk = 0;
  let dormant = 0;

  for (const row of data) {
    if (row.retention_state === "at_risk") atRisk++;
    if (row.retention_state === "churn_risk") churnRisk++;
    if (row.retention_state === "dormant") dormant++;
  }

  console.log(
    `Retention targets: at_risk=${atRisk}, churn_risk=${churnRisk}, dormant=${dormant}`
  );
}
