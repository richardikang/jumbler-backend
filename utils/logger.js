import { supabase } from "../config/supabase.js"

export async function log(service, level, message, meta = {}) {

  await supabase
  .from("system_logs")
  .insert({
    service,
    level,
    message,
    meta
  })

}
