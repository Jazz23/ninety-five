# Hit 95

The word-clue party game (rules: [RULES.md](RULES.md)). React + Vite front end, a Cloudflare Worker with one Durable Object per game room (`worker/room.ts`), and a pure rules engine (`worker/game.ts`).

## Run locally

```bash
cp .dev.vars.example .dev.vars   # then fill in your OpenRouter key
bun install
bun dev
```

| Variable | What |
| :-- | :-- |
| `OPENROUTER_API_KEY` | OpenRouter key. Used for Jev (`typesafe/jev-1.14`), which scores clues, checks guesses are nouns and judges guesses. |
| `STRIPE_SECRET_KEY` | Stripe secret key (geohuntr account; `sk_test_…` locally). Used by `POST /api/checkout` for the $5 tip button. |

Words are dealt from `NOUNS.txt` (one per line, `#` comments allowed).

## Calibrating clue scores

`CALIBRATION.txt` lists `hidden word, clue, minimum score` or `hidden word, clue, max maximum score`, one pair per line. `bun run calibrate` asks Jev about every pair and refits the scoring so each pair stays within its limit: the curve's slope, and a gate that holds clues Jev doesn't call near-perfect at 94, so close associations can't end the round on their own. It then rewrites `worker/calibration.ts`; restart `bun dev` to pick it up.

## Test and deploy

```bash
bun test
bunx wrangler secret put OPENROUTER_API_KEY && bunx wrangler secret put STRIPE_SECRET_KEY && bun run deploy
```
