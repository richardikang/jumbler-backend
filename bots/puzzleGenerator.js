export function generatePuzzle(){

const words = ["planet","forest","bridge","castle"]

const word = words[Math.floor(Math.random()*words.length)]

return {
word,
clues:[
`Starts with ${word[0]}`,
`${word.length} letters`,
`Ends with ${word[word.length-1]}`
]
}

}
