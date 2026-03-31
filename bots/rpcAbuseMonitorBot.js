import { supabase } from "../config/supabase.js"

const FLAG_DEDUPE_WINDOW_MS = 60 * 60 * 1000
const DIAGNOSTIC_WINDOW_MS = 60 * 60 * 1000
const TEMP_BAN_MS = 60 * 60 * 1000

const RPC_THRESHOLDS = {
  pull_relic: 80,
  get_player_clues: 120,
  unlock_clue_with_tokens: 80,
  get_orb_intelligence: 150,
  default: 200,
}

function thresholdForRpc(rpcName) {
  return RPC_THRESHOLDS[rpcName] ?? RPC_THRESHOLDS.default
}

function calculateSeverity(requests, threshold) {
  const ratio = threshold > 0 ? requests / threshold : 1

  if (ratio >= 8) return 5
  if (ratio >= 4) return 4
  if (ratio >= 2) return 3
  return 2
}

function calculatePunishment(strikes, maxRequests, threshold) {
  const ratio = threshold > 0 ? maxRequests / threshold : 1

  if (strikes >= 7 || ratio >= 8) return "ban"
  if (strikes >= 5 || ratio >= 4) return "shadow"
  if (strikes >= 3 || ratio >= 2) return "throttle"
  return "warn"
}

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
      console.warn("diagnostic lookup failed", lookupError)
      return
    }

    if (existing?.length) return

    const { error } = await supabase.from("diagnostics").insert({
      type,
      severity,
      metadata,
      created_at: new Date().toISOString(),
    })

    if (error) {
      console.warn("diagnostic insert failed", error)
    }
  } catch (e) {
    console.warn("diagnostic log failed", e)
  }
}

async function logDiagnosticsBatch(entries) {
  if (!entries.length) return

  for (const entry of entries) {
    await logDiagnostic(entry.type, entry.severity, entry.metadata)
  }
}

async function hasRecentRpcSpamFlag(userId) {
  const since = new Date(Date.now() - FLAG_DEDUPE_WINDOW_MS).toISOString()

  const { data, error } = await supabase
    .from("cheat_flags")
    .select("id")
    .eq("user_id", userId)
    .eq("reason", "rpc_spam")
    .gte("created_at", since)
    .limit(1)

  if (error) {
    console.warn("recent flag lookup failed", error)
    return false
  }

  return !!data?.length
}

async function insertCheatFlag(userId, severity, meta) {
  const alreadyFlagged = await hasRecentRpcSpamFlag(userId)
  if (alreadyFlagged) return false

  const { error } = await supabase.from("cheat_flags").insert({
    user_id: userId,
    reason: "rpc_spam",
    severity,
    meta,
  })

  if (error) {
    console.warn("cheat flag insert failed", error)
    return false
  }

  return true
}

async function getStrikeCount(userId) {
  const { data, error } = await supabase.rpc("get_user_cheat_count", {
    p_user: userId,
  })

  if (error) {
    console.warn("strike count failed", error)
    return 1
  }

  return data ?? 1
}

async function readProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, reward_multiplier, banned_until, is_shadow_banned, shadow_banned, shadow_reason"
    )
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    console.warn("profile read failed", error)
    return null
  }

  return data
}

async function applyThrottle(userId, profile) {
  if (!profile) return false

  if ((profile.reward_multiplier ?? 1) <= 0.5) return false

  const { error } = await supabase
    .from("profiles")
    .update({
      reward_multiplier: 0.5,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)

  if (error) {
    console.warn("throttle update failed", error)
    return false
  }

  return true
}

async function applyShadow(userId, profile) {
  if (!profile) return false

  const alreadyShadow =
    profile.is_shadow_banned === true || profile.shadow_banned === true

  if (alreadyShadow) return false

  const payload = {
    updated_at: new Date().toISOString(),
  }

  if ("is_shadow_banned" in profile) {
    payload.is_shadow_banned = true
  }

  if ("shadow_banned" in profile) {
    payload.shadow_banned = true
  }

  if ("shadow_reason" in profile) {
    payload.shadow_reason = "rpc_spam"
  }

  const { error } = await supabase
    .from("profiles")
    .update(payload)
    .eq("id", userId)

  if (error) {
    console.warn("shadow ban update failed", error)
    return false
  }

  return true
}

async function applyTempBan(userId, profile) {
  if (!profile) return false

  const now = Date.now()
  const existingBanUntil = profile.banned_until
    ? new Date(profile.banned_until).getTime()
    : 0

  if (existingBanUntil > now) return false

  const banUntil = new Date(now + TEMP_BAN_MS).toISOString()

  const { error } = await supabase
    .from("profiles")
    .update({
      banned_until: banUntil,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)

  if (error) {
    console.warn("temp ban update failed", error)
    return false
  }

  return true
}

async function resetRpcCounters(rows) {
  if (!rows.length) return

  for (const row of rows) {
    const { error } = await supabase
      .from("rpc_rate_limits")
      .update({ requests: 0 })
      .eq("user_id", row.user_id)
      .eq("rpc_name", row.rpc_name)

    if (error) {
      console.warn("rpc counter reset failed", row.user_id, row.rpc_name, error)
    }
  }
}

function groupOffenders(offenders) {
  const grouped = new Map()

  for (const offender of offenders) {
    const userId = offender.user_id
    if (!userId) continue

    const threshold = thresholdForRpc(offender.rpc_name)
    const requests = offender.requests ?? 0

    if (requests <= threshold) continue

    if (!grouped.has(userId)) {
      grouped.set(userId, {
        user_id: userId,
        total_requests: 0,
        max_requests: 0,
        worst_rpc: offender.rpc_name,
        worst_threshold: threshold,
        offenders: [],
      })
    }

    const entry = grouped.get(userId)
    entry.total_requests += requests
    entry.offenders.push({
      rpc_name: offender.rpc_name,
      requests,
      threshold,
    })

    if (requests > entry.max_requests) {
      entry.max_requests = requests
      entry.worst_rpc = offender.rpc_name
      entry.worst_threshold = threshold
    }
  }

  return [...grouped.values()]
}

export async function runRpcAbuseMonitorBot() {
  console.log("RPC abuse monitor running")

  try {
    const { data: rawOffenders, error } = await supabase
      .from("rpc_rate_limits")
      .select("*")
      .gt("requests", 0)

    if (error) {
      console.error("rpc_rate_limits fetch failed", error)
      return
    }

    if (!rawOffenders || rawOffenders.length === 0) {
      console.log("no abuse detected")
      return
    }

    const grouped = groupOffenders(rawOffenders)

    if (grouped.length === 0) {
      console.log("no abuse detected")
      return
    }

    const diagnostics = []
    let flaggedUsers = 0
    let throttledUsers = 0
    let shadowedUsers = 0
    let bannedUsers = 0

    for (const offender of grouped) {
      const user = offender.user_id
      const severity = calculateSeverity(
        offender.max_requests,
        offender.worst_threshold
      )

      const inserted = await insertCheatFlag(user, severity, {
        rpc: offender.worst_rpc,
        requests: offender.max_requests,
        total_requests: offender.total_requests,
        offenders: offender.offenders,
      })

      if (inserted) flaggedUsers += 1

      const strikes = await getStrikeCount(user)
      const action = calculatePunishment(
        strikes,
        offender.max_requests,
        offender.worst_threshold
      )

      const profile = await readProfile(user)

      console.log(
        `RPC abuse: ${user} rpc=${offender.worst_rpc} requests=${offender.max_requests} strikes=${strikes} action=${action}`
      )

      if (action === "warn") {
        diagnostics.push({
          type: "rpc_warned",
          severity: "info",
          metadata: {
            user,
            strikes,
            rpc: offender.worst_rpc,
            requests: offender.max_requests,
          },
        })
      }

      if (action === "throttle") {
        const changed = await applyThrottle(user, profile)
        if (changed) throttledUsers += 1

        diagnostics.push({
          type: "rpc_throttled",
          severity: "warning",
          metadata: {
            user,
            strikes,
            rpc: offender.worst_rpc,
            requests: offender.max_requests,
            changed,
          },
        })
      }

      if (action === "shadow") {
        const throttled = await applyThrottle(user, profile)
        const shadowed = await applyShadow(user, await readProfile(user))

        if (throttled) throttledUsers += 1
        if (shadowed) shadowedUsers += 1

        diagnostics.push({
          type: "rpc_shadow_ban",
          severity: "warning",
          metadata: {
            user,
            strikes,
            rpc: offender.worst_rpc,
            requests: offender.max_requests,
            throttled,
            shadowed,
          },
        })
      }

      if (action === "ban") {
        const throttled = await applyThrottle(user, profile)
        const shadowed = await applyShadow(user, await readProfile(user))
        const banned = await applyTempBan(user, await readProfile(user))

        if (throttled) throttledUsers += 1
        if (shadowed) shadowedUsers += 1
        if (banned) bannedUsers += 1

        diagnostics.push({
          type: "rpc_temp_ban",
          severity: "error",
          metadata: {
            user,
            strikes,
            rpc: offender.worst_rpc,
            requests: offender.max_requests,
            throttled,
            shadowed,
            banned,
          },
        })
      }
    }

    await logDiagnosticsBatch(diagnostics)

    await resetRpcCounters(rawOffenders)

    console.log("RPC abuse monitor complete", {
      users_flagged: flaggedUsers,
      users_throttled: throttledUsers,
      users_shadowed: shadowedUsers,
      users_banned: bannedUsers,
    })
  } catch (err) {
    console.error("abuse monitor error", err)
  }
}
