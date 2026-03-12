import { supabase } from "../config/supabase.js"
import { generatePuzzle } from "../bots/puzzleGenerator.js"
import { validatePuzzle } from "../bots/puzzleValidator.js"

export async function generateWeekPuzzles(){

for(let i=1;i<=7;i++){

let puzzle
let valid = false

while(!valid){

  puzzle = generatePuzzle()

  valid = await validatePuzzle(puzzle.word)

}

const date = new Date()
date.setDate(date.getDate()+i)

await supabase.from("daily_puzzles").insert({
date: date.toISOString().slice(0,10),
word: puzzle.word,
clues: puzzle.clues
})

}

console.log("Puzzles generated")

}
