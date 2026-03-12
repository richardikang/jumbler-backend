import { supabase } from "../config/supabase.js"

const relicNames = [
"Sun Fragment",
"Chrono Crystal",
"Orb of Tides",
"Abyss Shard",
"Echo Relic"
]

const rarities = [
"common",
"rare",
"epic",
"mythic"
]

export async function generateRelic(){

const title =
relicNames[Math.floor(Math.random()*relicNames.length)]

const rarity =
rarities[Math.floor(Math.random()*rarities.length)]

await supabase.from("relics").insert({

title,
rarity,
category: "generated"

})

console.log("New relic discovered:", title)

}
