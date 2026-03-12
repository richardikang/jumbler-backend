import { supabase } from "../config/supabase.js"

export async function runRetentionMonitorBot(){

console.log("Retention monitor running")

const { data:players } = await supabase
.from("players")
.select("user_id")

for(const p of players){

await supabase.rpc(
"update_retention_state",
{ p_user: p.user_id }
)

}

}
