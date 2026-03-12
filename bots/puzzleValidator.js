import { supabase } from "../config/supabase.js"

export async function validatePuzzle(word){

  const { data } = await supabase
  .from("daily_puzzles")
  .select("word")
  .eq("word", word)
  .limit(1)

  if(data && data.length > 0){
    return false
  }

  return true
}
