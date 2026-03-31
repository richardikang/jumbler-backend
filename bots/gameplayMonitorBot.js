import { supabase } from "../config/supabase.js"

function hoursAgoIso(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

async function logDiagnostic(type, severity, value, metadata) {
  const payload = {
    type,
    severity,
    value,
    metadata: JSON.stringify(metadata ?? {}),
  }

  const { error } = await supabase.from("diagnostics").insert(payload)

  if (error) {
    console.error("Failed to log diagnostic:", error)
  }
}

async function fetchRecentSessions(hours) {
  const { data, error } = await supabase
    .from("game_sessions")
    .select("id, completed, abandoned, finished, created_at, started_at")
    .gte("created_at", hoursAgoIso(hours))

  if (error) {
    console.error("fetchRecentSessions failed:", error)
    return null
  }

  return data ?? []
}

async function checkLowSessionCompletions() {
  const data = await fetchRecentSessions(6)
  if (!data?.length) return

  const total = data.length
  const completed = data.filter((row) => row.completed === true).length
  const completionRate = total > 0 ? completed / total : 0

  if (total >= 20 && completionRate < 0.35) {
    await logDiagnostic(
      "low_session_completion_rate",
      "warning",
      completionRate,
      {
        total_sessions: total,
        completed_sessions: completed,
        completion_rate: completionRate,
        window_hours: 6,
      }
    )
  }
}

async function checkHighAbortRate() {
  const data = await fetchRecentSessions(6)
  if (!data?.length) return

  const total = data.length
  const abandoned = data.filter((row) => row.abandoned === true).length
  const abortRate = total > 0 ? abandoned / total : 0

  if (total >= 20 && abortRate > 0.45) {
    await logDiagnostic(
      "high_abort_rate",
      "warning",
      abortRate,
      {
        total_sessions: total,
        abandoned_sessions: abandoned,
        abort_rate: abortRate,
        window_hours: 6,
      }
    )
  }
}

async function checkUnfinishedSessionRate() {
  const data = await fetchRecentSessions(6)
  if (!data?.length) return

  const total = data.length
  const unfinished = data.filter(
    (row) => row.finished !== true && row.completed !== true && row.abandoned !== true
  ).length
  const unfinishedRate = total > 0 ? unfinished / total : 0

  if (total >= 20 && unfinishedRate > 0.25) {
    await logDiagnostic(
      "high_unfinished_session_rate",
      "info",
      unfinishedRate,
      {
        total_sessions: total,
        unfinished_sessions: unfinished,
        unfinished_rate: unfinishedRate,
        window_hours: 6,
      }
    )
  }
}

async function checkSessionVolumeDrop() {
  const recent = await fetchRecentSessions(6)
  if (!recent) return

  const { count: previousCount, error } = await supabase
    .from("game_sessions")
    .select("*", { count: "exact", head: true })
    .gte("created_at", hoursAgoIso(12))
    .lt("created_at", hoursAgoIso(6))

  if (error) {
    console.error("checkSessionVolumeDrop failed:", error)
    return
  }

  const recentCount = recent.length
  const priorCount = previousCount ?? 0

  if (priorCount >= 20 && recentCount <= priorCount * 0.5) {
    const dropRatio =
      priorCount > 0 ? (priorCount - recentCount) / priorCount : 0

    await logDiagnostic(
      "session_volume_drop",
      "warning",
      dropRatio,
      {
        previous_window_sessions: priorCount,
        current_window_sessions: recentCount,
        drop_ratio: dropRatio,
        previous_window_hours: "12_to_6_hours_ago",
        current_window_hours: "last_6_hours",
      }
    )
  }
}

export async function runGameplayMonitorBot() {
  console.log("Gameplay Monitor Bot running...")

  try {
    await checkLowSessionCompletions()
    await checkHighAbortRate()
    await checkUnfinishedSessionRate()
    await checkSessionVolumeDrop()

    console.log("Gameplay Monitor Bot complete.")
  } catch (err) {
    console.error("Gameplay Monitor Bot failed:", err)
  }
}
