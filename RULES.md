# Ninety-Five Rules

## Overview

An individual game for X players. On your turn you are the **host**: you give clue words so that the other players can find your **hidden word**. An AI scores how similar each clue is to the hidden word. You get points when the others fail to find your word, and they get points when they find it.

## Setup

1. Each player is given **3 nouns**.  
2. Each player secretly chooses one of their 3 words as their hidden word for Round 1.  
3. Players are put in a random order of play.  
4. Every player takes one turn as the host.

## The similarity score

An AI language model scores each clue against the hidden word as a percentage. It combines three things:

- **Semantic distance**: how much the two words' dictionary definitions and concepts overlap.  
- **Contextual co-occurrence**: how often the two words appear together in text.  
- **Relational structure**: how the two words are connected to each other.

## A turn

A turn has up to **3 rounds**. Each round has the same two steps.

### 1. Clues

- The host says clue words one at a time. A clue must be a noun that does not contain the hidden word.  
- Every player sees each clue and its similarity score as the host chooses them.  
- The host may give up to **10 clues**.  
- The round’s clues stop as soon as a clue scores **95% or higher**.  
- If none of the 10 clues reaches 95%, the host has failed: every other player scores a point, the host scores nothing for that round, and the host’s turn ends.

### 2. Guessing

- The other players have to write down a guess for the hidden word. Then everyone reveals at the same time.  
- Everyone who guesses correctly scores a point. The host's turn ends and the next player becomes the host.  
- If no one guesses correctly, the host scores and play moves to the next round, which starts again with a fresh set of up to 10 clues.

## Scoring

| Event | Points |
| :---- | :---- |
| Your guess is correct | +1 |
| The host gives 10 clues and none reaches 95% (every other player) | +1 |
| As host, no one guessed after round 1 | +1 |
| As host, no one guessed after round 2 | +2 |
| As host, no one guessed after round 3 | +3 |

Host points add up across stages. If your word is never found, you get 1 + 2 + 3 \= **6 points**.

## End of game

After everyone has been the host, the winner is whoever has the highest score.  
