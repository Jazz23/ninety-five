# Ninety-Five

The word-clue party game (rules: [RULES.md](RULES.md)). React + Vite front end, a Cloudflare Worker with one Durable Object per game room (`worker/room.ts`), and a pure rules engine (`worker/game.ts`).

## Run locally

```bash
cp .dev.vars.example .dev.vars   # then fill in the two values
bun install
bun dev
```

| Variable | What |
| :-- | :-- |
| `OPENROUTER_API_KEY` | OpenRouter key. Used for Jev (`typesafe/jev-1.14`), which scores clues, checks clues are nouns and judges guesses. |
| `REVEAL_MODEL` | Any OpenRouter chat model id. Picks the word the AI reveals when 10 clues miss 95%. |

Words are dealt from `NOUNS.txt` (one per line, `#` comments allowed).

## Test and deploy

```bash
bun test
bunx wrangler secret put OPENROUTER_API_KEY && bunx wrangler secret put REVEAL_MODEL && bun run deploy
```
