import { supabase } from "../config/supabase.js"

const templates = [

"The orb watches quietly.",
"Something ancient stirs.",
"The answer hides where few look.",
"The orb senses hesitation.",
"Truth waits behind patience."

]

const personalities = [
"ancient",
"cryptic",
"helpful",
"mischievous"
]

const rarities = [
"common",
"rare",
"mythic"
]

export async function generateWhispers(){

const text = templates[Math.floor(Math.random()*templates.length)]

const personality =
personalities[Math.floor(Math.random()*personalities.length)]

const rarity =
rarities[Math.floor(Math.random()*rarities.length)]

const weight =
rarity === "common" ? 5 :
rarity === "rare" ? 3 :
1

await supabase.from("orb_whispers").insert({

text,
rarity,
personality,
weight

})

console.log("Generated whisper:", text)

}

