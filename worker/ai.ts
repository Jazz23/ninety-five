// AI calls through OpenRouter: Jev (TypeSafe's decisions model) scores clues and judges
// guesses; REVEAL_MODEL (any chat model) supplies the word revealed after 10 misses.

export const JEV_MODEL = "typesafe/jev-1.14";
const BASE = "https://openrouter.ai/api";
// Zero data retention, as in globehuntr.
const PROVIDER = { data_collection: "deny", zdr: true };

export interface AiEnv {
  OPENROUTER_API_KEY: string;
  REVEAL_MODEL: string;
}

function key(env: AiEnv) {
  if (!env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is not set (see .dev.vars.example).");
  return env.OPENROUTER_API_KEY;
}

async function post(env: AiEnv, path: string, body: unknown) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${key(env)}`, "Content-Type": "application/json", "X-Title": "Ninety-Five" },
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

export const nounQuestion = (clue: string) =>
  `Is "${clue}" an English noun or noun phrase: a word or multi-word name for a thing, person, place, animal, substance, event or idea (like "dog", "fire truck" or "happiness")? Verbs, adjectives, adverbs, sentences, made-up words and gibberish do not count.`;

export const similarityQuestion = (clue: string, hidden: string) =>
  `In a word-association game, is the clue "${clue}" extremely similar to the hidden word "${hidden}"? Weigh three things together: ` +
  `semantic distance (how much the two words' dictionary definitions and concepts overlap), ` +
  `contextual co-occurrence (how often the two words appear together in text), and ` +
  `relational structure (how directly the two words are connected, such as a synonym, part and whole, kind of, or cause and effect). ` +
  `The closer "${clue}" comes to meaning "${hidden}" itself, the more likely the answer is yes.`;

export const guessQuestion = (guess: string, hidden: string) =>
  `In a word-guessing game the hidden word is "${hidden}" and a player guessed "${guess}". Does the guess name the same thing as the hidden word: ` +
  `the same word, a misspelling or typo of it, a singular or plural of it, or a true synonym (another name for exactly the same thing, like "couch" for "sofa")? ` +
  `A merely related word (like "lake" for "water") does not count.`;

/** Scores a clue: is it a noun, and how similar (0–100) is it to the hidden word. */
export async function scoreClue(env: AiEnv, clue: string, hidden: string) {
  const [noun, sim] = await jev(env, [nounQuestion(clue), similarityQuestion(clue, hidden)]);
  return { noun: noun >= 0.5, score: Math.round(sim * 100) };
}

export async function scoreOnly(env: AiEnv, clue: string, hidden: string) {
  const [sim] = await jev(env, [similarityQuestion(clue, hidden)]);
  return Math.round(sim * 100);
}

/** Judges guesses (playerId → guess). Retries once; throws if Jev keeps failing. */
export async function judgeGuesses(env: AiEnv, hidden: string, guesses: [string, string][]) {
  const ask = () => jev(env, guesses.map(([, g]) => guessQuestion(g, hidden)));
  const ps = await ask().catch(ask);
  return Object.fromEntries(guesses.map(([id], i) => [id, ps[i] >= 0.5]));
}

/** Asks REVEAL_MODEL for the nouns it most associates with the hidden word, best first. */
export async function revealCandidates(env: AiEnv, hidden: string, used: string[]): Promise<string[]> {
  if (!env.REVEAL_MODEL) throw new Error("REVEAL_MODEL is not set (see .dev.vars.example).");
  const json = await post(env, "/v1/chat/completions", {
    model: env.REVEAL_MODEL,
    provider: PROVIDER,
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content:
          `List the 8 English nouns (single or multi-word) most strongly associated with "${hidden}", best first. ` +
          `None may contain "${hidden}", and none may be any of: ${used.map((u) => `"${u}"`).join(", ")}. ` +
          `Reply with only a JSON array of strings.`,
      },
    ],
  });
  const text: string = json?.choices?.[0]?.message?.content ?? "";
  const arr = text.match(/\[[\s\S]*\]/)?.[0];
  const words = arr ? (JSON.parse(arr) as unknown[]).filter((w): w is string => typeof w === "string") : [];
  if (!words.length) throw new Error(`REVEAL_MODEL gave no words: ${text.slice(0, 200)}`);
  return words;
}
