// AI calls through OpenRouter: Jev (TypeSafe's decisions model) scores clues and checks guesses.

import { GATE, SLOPE } from "./calibration.ts";
import { mayBeLongerName } from "./game.ts";

export const JEV_MODEL = "typesafe/jev-1.14";
const BASE = "https://openrouter.ai/api";
// Zero data retention, as in globehuntr.
const PROVIDER = { data_collection: "deny", zdr: true };

export interface AiEnv {
  OPENROUTER_API_KEY: string;
}

function key(env: AiEnv) {
  if (!env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is not set (see .dev.vars.example).");
  return env.OPENROUTER_API_KEY;
}

async function post(env: AiEnv, path: string, body: unknown) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${key(env)}`, "Content-Type": "application/json", "X-Title": "Hit 95" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as any;
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${json?.error?.message ?? "unknown error"}`);
  return json;
}

/** Asks Jev one yes/no ("noul") question per entry; returns each probability (0–1). */
export async function jev(env: AiEnv, questions: string[]): Promise<number[]> {
  const json = await post(env, "/alpha/decisions", {
    model: JEV_MODEL,
    provider: PROVIDER,
    state: [],
    questions: Object.fromEntries(questions.map((q, i) => [`q${i}`, { type: "noul", instructions: q }])),
  });
  return questions.map((_, i) => {
    const p = json?.answers?.[`q${i}`]?.noul;
    if (typeof p !== "number") throw new Error(`Jev gave no probability for q${i}`);
    return p;
  });
}

export const nounQuestion = (word: string) =>
  `Can "${word}" be used as an English noun or noun phrase in at least one common sense? It counts if it names a thing, person, place, animal, substance, event, idea or quality, even when the same word is more often another part of speech: colors like "grey" or "red" (the color itself), "cold" (the illness or the temperature), "run" (a run). Multi-word names like "fire truck" count. ` +
  `It does not count if dictionaries list it only as a verb, adjective or adverb (like "eat", "happy" or "quickly"), or if it is a sentence, a made-up word or gibberish.`;

export const oneThingQuestion = (clue: string) =>
  `Is "${clue}" the established name or term for one single thing, the kind that has its own dictionary or encyclopedia entry? ` +
  `It counts if it names one thing, person, place, title, event, activity or idea, like "fire truck", "New York", "ice skating" or "The Lord of the Rings". ` +
  `It does not count if it is a sentence or part of one ("you drink it", "found in oceans"), a description ("big yellow fruit", "wet stuff"), an instruction, or several things listed together ("cat dog").`;

export const similarityQuestion = (clue: string, hidden: string) =>
  `In a word-association game, how directly does the clue "${clue}" point to the word "${hidden}"? Answer yes only if there is a specific, well-known link between them: ` +
  `"${clue}" is a synonym, or the kind of thing "${hidden}" is ("liquid" for "water"); one contains, makes up or is made of the other ("wheel" for "car"); ` +
  `it is a defining feature, action, tool or behavior ("web" for "spider"); it is the main thing "${hidden}" is used in or for ("envelope" for "stamp"); ` +
  `or they form a famous pairing or everyday phrase in any sense of the word ("electron" for "field", as in electric field). The link counts in either direction. ` +
  `Answer no if the link is loose, needs explaining, or would fit many unrelated words equally well ("kitchen" for "spoon" is loose, "happy" for "birthday cake" is loose), ` +
  `or if the words are unrelated ("shoe" for "cloud"), even if a rare product, title or story happens to use both.`;

/** Second question for every clue: only clues Jev calls near-perfect may score 95 or more (see clueScore). */
export const perfectQuestion = (clue: string, hidden: string) =>
  `In a word-association game, is "${clue}" a near-perfect clue for "${hidden}"? Near-perfect clues: a synonym or the kind of thing it is ("liquid" for "water", "rectangle" for "square"); ` +
  `what it is made of or helps make up ("wheel" for "car"); a distinctive part, feature, tool or action ("web" for "spider", "crater", "orbit" for "moon"); a famous pairing or phrase in any sense of the word ("football", "farm", "electron" as in electric field, for "field"). ` +
  `Good but not near-perfect: a place it is found, a form it takes, or a setting it appears in ("ocean", "river", "rain" for "water"; "grass" for "field"; "night" for "moon"). ` +
  `Weigh semantic distance, contextual co-occurrence and relational structure together.`;

const logit = (p: number) => Math.log(Math.max(p, 1e-4) / Math.max(1 - p, 1e-4));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
/** Probability that maps to itself: unrelated clues (piano for water) stay low whatever the slope. */
export const ANCHOR = 0.04;
/** Highest score a clue gets when it doesn't pass the gate: just under the 95 that ends the clues. */
export const GATED_MAX = 94;
/** Highest score any clue can get: 100% would mean the clue is the hidden word itself, which isn't allowed. */
export const MAX_SCORE = 99;

/**
 * Jev's association probability → the 0–100 curve: a straight line in log-odds through ANCHOR,
 * steeper than 1 so strong clues can reach 95 (Jev tops out near 0.85 for water/liquid). Order is kept.
 */
export const calibrate = (p: number, slope = SLOPE) => Math.round(100 * sigmoid(logit(ANCHOR) + slope * (logit(p) - logit(ANCHOR))));

/**
 * The score players see: the association curve (never above MAX_SCORE), capped at GATED_MAX unless Jev rates the clue
 * near-perfect at least GATE. Slope and gate are fitted from CALIBRATION.txt by `bun run calibrate`.
 */
export const clueScore = (assoc: number, perfect: number, slope = SLOPE, gate = GATE) => {
  const score = Math.min(calibrate(assoc, slope), MAX_SCORE);
  return perfect >= gate ? score : Math.min(score, GATED_MAX);
};

type Rule = { assoc: number; perfect: number; target: number; kind: "min" | "max" };

/**
 * Fits slope and gate so every "min" pair scores at least its target and every "max" pair at most its
 * target. `margin` keeps the curve that many points inside each limit. `impossible`: min pairs Jev rates
 * as unrelated (assoc ≤ ANCHOR), which no slope can lift. `conflict`: a min and a max pair that can't both
 * hold: the max isn't blocked by the gate, and Jev rates its association as high as the min's.
 */
export function fitCalibration<T extends Rule>(rules: T[], margin = 0) {
  const L = logit(ANCHOR);
  const need = (x: T, target: number) => (logit(Math.min(Math.max(target, 0.1), 99.9) / 100) - L) / (logit(x.assoc) - L);
  const impossible = rules.filter((x) => x.kind === "min" && x.assoc <= ANCHOR);

  // Gate: let through every min that must reach 95, block every max that must stay under 95.
  const mustPass = rules.filter((x) => x.kind === "min" && x.target > GATED_MAX).map((x) => logit(x.perfect));
  const mustBlock = rules.filter((x) => x.kind === "max" && x.target >= GATED_MAX && x.target < 95).map((x) => logit(x.perfect));
  const hi = mustPass.length ? Math.min(...mustPass) : Infinity;
  const lo = mustBlock.length ? Math.max(...mustBlock) : -Infinity;
  // Midway between them in log-odds when they separate; otherwise just under the lowest must-pass.
  const g = hi === Infinity ? (lo === -Infinity ? -Infinity : lo + 1) : lo < hi ? (lo === -Infinity ? hi - 1 : (lo + hi) / 2) : hi - 1e-6;
  const gate = g === -Infinity ? 0 : sigmoid(g);

  const mins = rules.filter((x) => x.kind === "min" && x.assoc > ANCHOR);
  const binding = mins.reduce<T | null>((m, x) => (!m || need(x, x.target + margin) > need(m, m.target + margin) ? x : m), null);
  const slope = Math.max(0.1, binding ? need(binding, binding.target + margin) : 0.1);
  // A max holds by itself when its cap (GATED_MAX if gated, else 100) is within the limit; otherwise it bounds the slope.
  const capped = rules.filter(
    (x) => x.kind === "max" && x.assoc > ANCHOR && x.target < (x.perfect >= gate ? 100 : GATED_MAX),
  );
  const tightest = capped.reduce<T | null>((m, x) => (!m || need(x, x.target - margin) < need(m, m.target - margin) ? x : m), null);
  const conflict = binding && tightest && need(tightest, tightest.target - margin) < slope ? { min: binding, max: tightest } : null;
  return { slope, gate, impossible, conflict };
}

export const realWordQuestion = (clue: string) =>
  `Is "${clue}" a real English word, name or term that people actually use, like "water", "Paris", "fire truck" or "Harry Potter"? ` +
  `It does not count if it is random letters, keyboard mashing or a made-up string ("asdfgh", "qwzx", "blorptank").`;

export const repeatQuestion = (clue: string, used: string) =>
  `In a word game a player already gave the clue "${used}" and now gives "${clue}". Is the new clue just the old one again: ` +
  `the same word respelled or misspelled (either one may be the misspelling, or both may be misspellings of one word, like "wter" and "watr" for "water"), ` +
  `an abbreviation of it, or another form of it (like "swim" and "swimming")? ` +
  `It does not count if they are two different real words, even if they look alike ("rain" and "train") or mean nearly the same ("ocean" and "sea").`;

/**
 * Scores a clue: how close (0–100) is it to the hidden word. "phrase" if it has several words that don't name one
 * thing, "repeat" if it's a respelling of one of the turn's `used` clues, "gibberish" if it's random letters.
 */
export async function scoreClue(env: AiEnv, clue: string, hidden: string, used: string[]) {
  const questions = [similarityQuestion(clue, hidden), perfectQuestion(clue, hidden), realWordQuestion(clue)];
  const repeats = used.map((u) => repeatQuestion(clue, u));
  if (/[ -]/.test(clue)) questions.push(oneThingQuestion(clue));
  const ps = await jev(env, [...repeats, ...questions]);
  const [assoc, perfect, real, oneThing = 1] = ps.slice(repeats.length);
  if (real < 0.5) return "gibberish";
  if (ps.slice(0, repeats.length).some((p) => p >= 0.5)) return "repeat";
  if (oneThing < 0.5) return "phrase";
  return clueScore(assoc, perfect);
}

export const longerNameQuestion = (guess: string, hidden: string) =>
  `In a word-guessing game the hidden word is "${hidden}" and a player guessed "${guess}", which contains it. Is "${guess}" just a longer everyday name for the same thing as "${hidden}", ` +
  `like "bathtub" for "bath" or "telephone" for "phone"? ` +
  `It does not count if it is only one particular kind of it ("cheeseburger" for "burger"), a different thing ("bathroom" for "bath", "carpet" for "car"), or a word that only happens to contain the letters ("million" for "lion").`;

export const spellingQuestion = (guess: string, hidden: string) =>
  `Are "${guess}" and "${hidden}" two accepted spellings of the very same English word, like "donut" and "doughnut", "grey" and "gray", or "yogurt" and "yoghurt"? ` +
  `It does not count if they are synonyms ("couch" and "sofa"), different words that look or sound alike ("flour" and "flower"), singular and plural ("apple" and "apples"), or if either one is a misspelling.`;

/** Which of these guesses (playerId → guess) are the hidden word spelled differently, or just a longer name for it. */
export async function sameThings(env: AiEnv, hidden: string, guesses: [string, string][]) {
  const asked = guesses.flatMap(([id, guess]) => {
    const spelling = { id, q: spellingQuestion(guess, hidden) };
    return mayBeLongerName(guess, hidden) ? [spelling, { id, q: longerNameQuestion(guess, hidden) }] : [spelling];
  });
  const ps = await jev(env, asked.map((a) => a.q));
  return new Set(asked.filter((_, i) => ps[i] >= 0.5).map((a) => a.id));
}

export async function isNoun(env: AiEnv, word: string) {
  const [p] = await jev(env, [nounQuestion(word)]);
  return p >= 0.5;
}
