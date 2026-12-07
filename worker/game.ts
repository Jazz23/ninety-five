// Pure rules engine for Ninety-Five (see RULES.md). No I/O: AI results are passed in.

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 10;
export const WORDS_DEALT = 3;
export const MAX_CLUES = 10;
export const MAX_ROUNDS = 3;
export const STOP_SCORE = 95;

export type Phase = "lobby" | "picking" | "clues" | "guessing" | "roundEnd" | "over";

export interface Player {
  id: string;
  name: string;
  score: number;
  words: string[];
  hidden: string | null;
}

export interface Clue {
  word: string;
  score: number;
  revealed: boolean; // true when the AI supplied it after 10 misses
}

export interface Guess {
  playerId: string;
  guess: string;
  correct: boolean;
}

export interface Round {
  clues: Clue[];
  guesses: Guess[];
}

export interface State {
  code: string;
  creatorId: string;
  players: Player[];
  phase: Phase;
  order: string[]; // host order, player ids
  turn: number; // index into order
  rounds: Round[]; // rounds of the current turn
  pending: Record<string, string>; // guesses not yet revealed
  busy: boolean; // an AI call is in flight
}

export type Rng = () => number;

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const squash = (s: string) => norm(s).replace(/[\s'-]/g, "");
// shortcut: naive singular (drops trailing "es"/"s"); upgrade to a real stemmer if players hit odd plurals.
export const singular = (s: string) => {
  const w = squash(s);
  if (w.length > 4 && /(ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};
export const sameWord = (a: string, b: string) => singular(a) === singular(b);

export function newState(code: string, creatorId: string): State {
  return { code, creatorId, players: [], phase: "lobby", order: [], turn: 0, rounds: [], pending: {}, busy: false };
}

export const host = (s: State) => s.players.find((p) => p.id === s.order[s.turn]);
export const round = (s: State) => s.rounds[s.rounds.length - 1];
const player = (s: State, id: string) => s.players.find((p) => p.id === id);

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Returns an error message, or null on success. */
export function join(s: State, id: string, name: string): string | null {
  if (player(s, id)) return null; // reconnect
  if (s.phase !== "lobby") return "This game has already started.";
  if (s.players.length >= MAX_PLAYERS) return "This room is full.";
  const clean = name.trim().slice(0, 20);
  if (!clean) return "Enter a name.";
  if (s.players.some((p) => norm(p.name) === norm(clean))) return "That name is taken in this room.";
  s.players.push({ id, name: clean, score: 0, words: [], hidden: null });
  return null;
}

export function leaveLobby(s: State, id: string) {
  if (s.phase !== "lobby") return;
  s.players = s.players.filter((p) => p.id !== id);
  if (s.creatorId === id && s.players[0]) s.creatorId = s.players[0].id;
}

export function start(s: State, by: string, nouns: string[], rng: Rng = Math.random): string | null {
  if (by !== s.creatorId) return "Only the room creator can start.";
  if (s.phase !== "lobby") return "Already started.";
  if (s.players.length < MIN_PLAYERS) return `Need at least ${MIN_PLAYERS} players.`;
  const unique = [...new Map(nouns.map((n) => [singular(n), n.trim()])).values()].filter(Boolean);
  if (unique.length < s.players.length * WORDS_DEALT) return "Not enough nouns in NOUNS.txt.";
  const deck = shuffle(unique, rng);
  s.players.forEach((p, i) => {
    p.words = deck.slice(i * WORDS_DEALT, (i + 1) * WORDS_DEALT);
    p.hidden = null;
    p.score = 0;
  });
  s.order = shuffle(s.players.map((p) => p.id), rng);
  s.phase = "picking";
  return null;
}

export function pick(s: State, id: string, word: string): string | null {
  const p = player(s, id);
  if (s.phase !== "picking" || !p) return "Not picking now.";
  if (!p.words.includes(word)) return "Pick one of your words.";
  p.hidden = word;
  if (s.players.every((q) => q.hidden)) beginTurn(s, 0);
  return null;
}

function beginTurn(s: State, turn: number) {
  s.turn = turn;
  s.rounds = [{ clues: [], guesses: [] }];
  s.pending = {};
  s.phase = "clues";
}

/** Checks a clue before it goes to the AI. Returns an error, or null if the AI should score it. */
export function checkClue(s: State, by: string, clue: string): string | null {
  const h = host(s);
  if (s.phase !== "clues" || !h || h.id !== by) return "It's not your turn to give a clue.";
  if (s.busy) return "Still scoring the last clue.";
  const c = norm(clue);
  if (!c) return "Enter a clue.";
  if (c.length > 40 || !/^[\p{L}][\p{L}' -]*$/u.test(c)) return "Clues are words only (letters, spaces, hyphens).";
  if (squash(c).includes(squash(h.hidden!)) || singular(c).includes(singular(h.hidden!)))
    return "A clue can't contain your hidden word.";
  const used = s.rounds.flatMap((r) => r.clues.map((x) => x.word));
  if (used.some((u) => sameWord(u, c))) return "That clue was already used this turn.";
  return null;
}

/** Words the reveal may not use: the hidden word and every clue this turn. */
export function usedWords(s: State): string[] {
  return [host(s)!.hidden!, ...s.rounds.flatMap((r) => r.clues.map((c) => c.word))];
}

/** The first candidate the AI may reveal, or null. */
export function pickReveal(s: State, candidates: string[]): string | null {
  const hidden = host(s)!.hidden!;
  const used = usedWords(s);
  return (
    candidates
      .map(norm)
      .find(
        (c) => c && !squash(c).includes(squash(hidden)) && !used.some((u) => sameWord(u, c)),
      ) ?? null
  );
}

/** Records a scored clue. Returns "reveal" when the AI must now supply a word. */
export function addClue(s: State, clue: string, score: number, revealed = false): "guess" | "reveal" | "more" {
  const r = round(s);
  r.clues.push({ word: norm(clue), score: Math.max(0, Math.min(100, Math.round(score))), revealed });
  if (revealed || score >= STOP_SCORE) {
    s.phase = "guessing";
    s.pending = {};
    return "guess";
  }
  return r.clues.length >= MAX_CLUES ? "reveal" : "more";
}

export function guess(s: State, id: string, text: string): string | null {
  if (s.phase !== "guessing" || s.busy) return "Not guessing now.";
  if (id === s.order[s.turn] || !player(s, id)) return "The host doesn't guess.";
  const g = norm(text);
  if (!g || g.length > 40) return "Enter a guess.";
  s.pending[id] = g;
  return null;
}

/** Guessers who still owe a guess, given who is connected. */
export function waitingOn(s: State, connected: Set<string>): string[] {
  return s.players
    .filter((p) => p.id !== s.order[s.turn] && connected.has(p.id) && !(p.id in s.pending))
    .map((p) => p.id);
}

export const readyToJudge = (s: State, connected: Set<string>) =>
  s.phase === "guessing" && !s.busy && Object.keys(s.pending).length > 0 && waitingOn(s, connected).length === 0;

/** Applies the judged guesses and scores the round. `correct` maps playerId → correct. */
export function resolveRound(s: State, correct: Record<string, boolean>) {
  const r = round(s);
  r.guesses = Object.entries(s.pending).map(([playerId, g]) => ({ playerId, guess: g, correct: !!correct[playerId] }));
  s.pending = {};
  const winners = r.guesses.filter((g) => g.correct);
  for (const g of winners) player(s, g.playerId)!.score += 1;
  if (!winners.length) host(s)!.score += s.rounds.length; // +1, +2, +3 by round
  s.phase = "roundEnd";
}

/** After a round's results: next round, next host, or game over. */
export function advance(s: State) {
  if (s.phase !== "roundEnd") return;
  const found = round(s).guesses.some((g) => g.correct);
  if (!found && s.rounds.length < MAX_ROUNDS) {
    s.rounds.push({ clues: [], guesses: [] });
    s.phase = "clues";
    return;
  }
  nextTurn(s);
}

function nextTurn(s: State) {
  if (s.turn + 1 >= s.order.length) s.phase = "over";
  else beginTurn(s, s.turn + 1);
}

/** Creator skips the turn of a disconnected host (no points), or random-picks for absent pickers. */
export function skip(s: State, by: string, connected: Set<string>, rng: Rng = Math.random): string | null {
  if (by !== s.creatorId) return "Only the room creator can skip.";
  if (s.phase === "picking") {
    const absent = s.players.filter((p) => !p.hidden && !connected.has(p.id));
    if (!absent.length) return "Everyone missing a word is still here.";
    for (const p of absent) p.hidden = p.words[Math.floor(rng() * p.words.length)];
    if (s.players.every((q) => q.hidden)) beginTurn(s, 0);
    return null;
  }
  if (s.phase === "clues" || s.phase === "guessing") {
    if (connected.has(s.order[s.turn])) return "The host is still connected.";
    s.busy = false;
    nextTurn(s);
    return null;
  }
  return "Nothing to skip.";
}

export const winners = (s: State) => {
  const top = Math.max(...s.players.map((p) => p.score));
  return s.players.filter((p) => p.score === top).map((p) => p.id);
};

/** What one player may see: other players' words stay secret until the turn is over. */
export function view(s: State, me: string, connected: Set<string>) {
  const hostId = s.order[s.turn];
  const turnOver = s.phase === "over" || (s.phase === "roundEnd" && (round(s).guesses.some((g) => g.correct) || s.rounds.length >= MAX_ROUNDS));
  return {
    code: s.code,
    me,
    creatorId: s.creatorId,
    phase: s.phase,
    busy: s.busy,
    order: s.order,
    turn: s.turn,
    hostId: s.phase === "lobby" || s.phase === "picking" ? null : hostId,
    rounds: s.rounds,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: connected.has(p.id),
      picked: !!p.hidden,
      guessed: p.id in s.pending,
      words: p.id === me ? p.words : [],
      hidden:
        p.id === me || s.phase === "over" || (p.id === hostId && turnOver) || s.order.slice(0, s.turn).includes(p.id)
          ? p.hidden
          : null,
    })),
    winners: s.phase === "over" ? winners(s) : [],
  };
}

export type View = ReturnType<typeof view>;

export function parseNouns(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}
