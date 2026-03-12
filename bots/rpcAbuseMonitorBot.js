import { supabase } from "../config/supabase.js"

export async function runRpcAbuseMonitorBot(){

console.log("RPC abuse monitor running")

try{

const { data: offenders } = await supabase
.from("rpc_rate_limits")
.select("*")
.gt("requests",200)

if(!offenders || offenders.length===0){
console.log("no abuse detected")
return
}

for(const offender of offenders){

const user = offender.user_id

await supabase.from("cheat_flags").insert({
user_id:user,
reason:"rpc_spam",
severity:2,
meta:{rpc:offender.rpc_name}
})

const { data:count } = await supabase
.rpc("get_user_cheat_count",{p_user:user})

const strikes = count ?? 1

// reduce rewards
if(strikes >=3){

await supabase
.from("profiles")
.update({reward_multiplier:0.5})
.eq("id",user)

}

// shadow ban
if(strikes >=5){

await supabase
.from("profiles")
.update({is_shadow_banned:true})
.eq("id",user)

}

// temporary ban
if(strikes >=7){

const banUntil = new Date(Date.now()+3600*1000)

await supabase
.from("profiles")
.update({banned_until:banUntil})
.eq("id",user)

}

}

}catch(err){

console.error("abuse monitor error",err)

}

}
