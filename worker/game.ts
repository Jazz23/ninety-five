// Pure rules engine for Hit 95 (see RULES.md). No I/O: AI results are passed in.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const WORDS_DEALT = 3;
export const MAX_CLUES = 10;
export const MAX_ROUNDS = 3;
export const STOP_SCORE = 95;
export const MAX_LAPS = 10;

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
}

export interface Guess {
  playerId: string;
  guess: string;
  correct: boolean;
}

export interface Round {
  clues: Clue[];
  guesses: Guess[];
  failed?: boolean; // 10 clues, none at 95: everyone else scored and the turn ended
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
  laps: number; // times around the table, set by the creator
  lap: number; // current lap, 1-based
  kicked?: string[]; // player ids who may not rejoin; missing in rooms saved before kicking existed
  deck: string[]; // undealt nouns; each lap deals fresh words from it
  final?: Final; // the last game's results, kept for players still on the victory screen after someone else played again
  back?: string[]; // after a game: players who chose to play again and are in the lobby
  left?: string[]; // players who went home from the victory screen before anyone played again
}

export interface Final {
  players: { id: string; name: string; score: number; hidden: string | null }[];
  winners: string[];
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
/** The guess is the hidden word itself; only case, spaces, hyphens and apostrophes are forgiven. */
export const exactGuess = (a: string, b: string) => squash(a) === squash(b);
/** A guess with the hidden word inside it, which may be a longer name for it (bathtub for bath). Plurals don't count. */
export const mayBeLongerName = (guess: string, hidden: string) => squash(guess).includes(squash(hidden)) && !sameWord(guess, hidden);
export const sameWord = (a: string, b: string) => singular(a) === singular(b);

export function newState(code: string, creatorId: string): State {
  return { code, creatorId, players: [], phase: "lobby", order: [], turn: 0, rounds: [], pending: {}, busy: false, laps: 1, lap: 1, deck: [] };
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
  if (s.kicked?.includes(id)) return "You were kicked from this room.";
  if (s.phase !== "lobby") return "This game has already started.";
  if (s.players.length >= MAX_PLAYERS) return "This room is full.";
  const clean = name.trim().slice(0, 13);
  const err = badName(s, id, clean);
  if (err) return err;
  s.players.push({ id, name: clean, score: 0, words: [], hidden: null });
  if (s.final) (s.back ??= []).push(id); // new arrivals go straight to the lobby
  return null;
}

function badName(s: State, id: string, clean: string): string | null {
  if (!clean) return "Enter a name.";
  if (s.players.some((p) => p.id !== id && norm(p.name) === norm(clean))) return "That name is taken in this room.";
  return null;
}

/** Changes a player's display name. Allowed in any phase: everything else refers to players by id. */
export function rename(s: State, id: string, name: string): string | null {
  const p = player(s, id);
  if (!p) return "You're not in this room.";
  const clean = name.trim().slice(0, 13);
  const err = badName(s, id, clean);
  if (err) return err;
  p.name = clean;
  return null;
}

/** Leaves the room from the lobby or the victory screen. Mid-game, leaving just makes you away. */
export function leaveLobby(s: State, id: string) {
  if (s.phase === "over") {
    if (player(s, id) && !s.left?.includes(id)) (s.left ??= []).push(id); // removed when someone plays again, so the scores stay put
    return;
  }
  if (s.phase !== "lobby") return;
  s.players = s.players.filter((p) => p.id !== id);
  if (s.back) s.back = s.back.filter((b) => b !== id);
  if (s.creatorId === id && s.players[0]) s.creatorId = (s.players.find((p) => onResults(s, p.id) === false) ?? s.players[0]).id;
}

/** True if this player is still looking at the last game's results while the room is back in the lobby. */
export const onResults = (s: State, id: string) => s.phase === "lobby" && !!s.final && !s.back?.includes(id);

/** The creator removes someone for good: anyone in the lobby, or during the game only a player who is away. */
export function kick(s: State, by: string, id: string, connected: Set<string> = new Set()): string | null {
  if (by !== s.creatorId) return "Only the room creator can kick players.";
  if (id === by) return "You can't kick yourself.";
  if (!player(s, id)) return "That player isn't in this room.";
  if (s.phase === "over") return "The game is over.";
  if (s.phase === "lobby") leaveLobby(s, id);
  else if (connected.has(id)) return "Only players who are away can be kicked during the game.";
  else removeMidGame(s, id);
  (s.kicked ??= []).push(id);
  return null;
}

/** Takes a player out of a game in progress. A kicked dealer's turn ends with no points; too few players left ends the game. */
function removeMidGame(s: State, id: string) {
  const i = s.order.indexOf(id);
  const wasDealer = i === s.turn;
  s.players = s.players.filter((p) => p.id !== id);
  delete s.pending[id];
  if (i >= 0) {
    s.order.splice(i, 1);
    if (i < s.turn || wasDealer) s.turn--;
  }
  if (s.players.length < MIN_PLAYERS) {
    s.busy = false;
    s.phase = "over";
    return;
  }
  if (wasDealer) {
    s.busy = false;
    nextTurn(s);
  }
}

export function setLaps(s: State, by: string, laps: number): string | null {
  if (by !== s.creatorId) return "Only the room creator can set rounds.";
  if (s.phase !== "lobby") return "The game has already started.";
  if (!Number.isInteger(laps) || laps < 1 || laps > MAX_LAPS) return `Rounds must be 1 to ${MAX_LAPS}.`;
  s.laps = laps;
  return null;
}

/** `connected`, when given, blocks the start while anyone is away. */
export function start(s: State, by: string, nouns: string[], rng: Rng = Math.random, connected?: Set<string>): string | null {
  if (by !== s.creatorId) return "Only the room creator can start.";
  if (s.phase !== "lobby") return "Already started.";
  if (s.players.length < MIN_PLAYERS) return `Need at least ${MIN_PLAYERS} players.`;
  if (connected) {
    const away = s.players.find((p) => !connected.has(p.id));
    if (away) return `${away.name} is away. Wait for them to come back, or kick them.`;
  }
  const viewing = s.players.find((p) => onResults(s, p.id));
  if (viewing) return `${viewing.name} is still on the results screen.`;
  const unique = [...new Map(nouns.map((n) => [singular(n), n.trim()])).values()].filter(Boolean);
  if (unique.length < s.players.length * WORDS_DEALT * s.laps)
    return `Not enough nouns in NOUNS.txt for ${s.laps} rounds with ${s.players.length} players.`;
  s.deck = shuffle(unique, rng);
  for (const p of s.players) p.score = 0;
  delete s.final;
  delete s.back;
  delete s.left;
  s.order = shuffle(s.players.map((p) => p.id), rng);
  s.lap = 1;
  deal(s);
  beginTurn(s, 0);
  return null;
}

/**
 * After game over: only the player who clicks goes back to the lobby (same room, players and laps).
 * Everyone else keeps seeing the results until they play again too, or go home.
 */
export function playAgain(s: State, id: string): string | null {
  if (!player(s, id)) return "You're not in this room.";
  if (s.phase === "lobby" && s.final) {
    if (!s.back?.includes(id)) (s.back ??= []).push(id);
    return null;
  }
  if (s.phase !== "over") return "The game isn't over yet.";
  s.final = {
    players: s.players.map((p) => ({ id: p.id, name: p.name, score: p.score, hidden: p.hidden })),
    winners: winners(s),
  };
  s.back = [id];
  const gone = new Set(s.left ?? []);
  delete s.left;
  s.players = s.players.filter((p) => !gone.has(p.id));
  if (!player(s, s.creatorId)) s.creatorId = id;
  Object.assign(s, { phase: "lobby", order: [], turn: 0, rounds: [], pending: {}, busy: false, lap: 1, deck: [] });
  for (const p of s.players) Object.assign(p, { score: 0, words: [], hidden: null });
  return null;
}

/** Fresh words for everyone at the start of each lap; words never repeat within a game. */
function deal(s: State) {
  for (const p of s.players) {
    p.words = s.deck.splice(0, WORDS_DEALT);
    p.hidden = null;
  }
}

/** The host picks their hidden word at the start of their own turn. */
export function pick(s: State, id: string, word: string): string | null {
  const h = host(s);
  if (s.phase !== "picking" || !h || h.id !== id) return "Not your turn to pick.";
  if (!h.words.includes(word)) return "Pick one of your words.";
  h.hidden = word;
  s.phase = "clues";
  return null;
}

function beginTurn(s: State, turn: number) {
  s.turn = turn;
  s.rounds = [{ clues: [], guesses: [] }];
  s.pending = {};
  s.phase = "picking";
}

/** Checks a clue before it goes to the AI. Returns an error, or null if the AI should score it. */
export function checkClue(s: State, by: string, clue: string): string | null {
  const h = host(s);
  if (s.phase !== "clues" || !h || h.id !== by) return "It's not your turn to give a clue.";
  if (s.busy) return "Still scoring the last clue.";
  return badClue(clue, h.hidden!, s.rounds);
}

/** True if one clue is just the other with words added ("musketeers" and "three musketeers"). */
export function addsWords(a: string, b: string) {
  const [short, long] = [a, b].map((x) => norm(x).split(/[ -]+/).filter(Boolean).map(singular)).sort((x, y) => x.length - y.length);
  return short.every((w) => long.includes(w));
}

/** Every clue given so far this turn, across its rounds. */
export const usedClues = (rounds: Round[]) => rounds.flatMap((r) => r.clues.map((x) => x.word));

// Four keys in a row on a keyboard, either way ("asdf", "lkjh"). Left out: runs inside real words ("liberty", "qwerty").
const KEY_RUNS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"]
  .flatMap((row) => [row, [...row].reverse().join("")])
  .flatMap((row) => [...row].slice(0, -3).map((_, i) => row.slice(i, i + 4)))
  .filter((run) => !["qwer", "wert", "erty"].includes(run));
// Letter pairs English words (and the names people use as clues) almost never have.
const ODD_PAIRS = /j[bcdfgklmnpqrtvwxz]|q[cdfghjkmnpvwxz]|v[bcdfghjkmnpqxz]|x[jkqz]|z[fjqx]|[gkptwxz]q|[bcfgjkpqvwz]x|[bfkpqvwx]z/;

/** A best guess that one word of a clue is random letters ("asdf", "fjdksla", "zzxqw"). Not a dictionary: some gibberish gets through. */
export function looksRandom(word: string): boolean {
  const w = word.replace(/'/g, "");
  if (!/^[a-z]+$/.test(w)) return false; // only judges plain English letters
  const vowels = /[aeiouy]/.test(w);
  if (w.length >= 4 && !vowels) return true; // "qwrtz"; short ones may be acronyms (dvd, bbc)
  if (/([a-y])\1\1/.test(w)) return true; // the same letter three times ("aaa"); zzz is fine
  if (/[^aeiouy]{6}/.test(w)) return true; // six consonants in a row; real words top out around five (matchstick)
  if (vowels && /^[^aeiouy]{3}/.test(w) && !/^(s|.h)/.test(w)) return true; // three opening consonants: only str-, chr-, thr- and the like
  if (ODD_PAIRS.test(w)) return true;
  return KEY_RUNS.some((run) => w.includes(run));
}

/** Why a clue isn't allowed, or null if it is. Also used by the page to disable its button. */
export function badClue(clue: string, hidden: string, rounds: Round[]): string | null {
  const c = norm(clue);
  if (!c) return "Enter a clue.";
  if (c.length > 40 || !/^[\p{L}][\p{L}' -]*$/u.test(c)) return "Clues are words only (letters, spaces, hyphens).";
  // shortcut: catches keyboard mashing here, so the button stays off; the AI rejects subtler gibberish when scoring
  if (c.split(/[ -]+/).some(looksRandom)) return "That's not a real word.";
  if (squash(c).includes(squash(hidden)) || singular(c).includes(singular(hidden)))
    return "A clue can't contain your hidden word.";
  if (usedClues(rounds).some((u) => sameWord(u, c))) return "That clue was already used this turn.";
  if (usedClues(rounds).some((u) => addsWords(u, c))) return "That's too close to a clue you already gave.";
  return null;
}

/**
 * Records a scored clue. At 95+ the clues stop and everyone guesses. If the 10th clue still misses,
 * the host has failed: every other player scores 2, the host scores nothing, and the turn ends.
 */
export function addClue(s: State, clue: string, score: number): "guess" | "failed" | "more" {
  const r = round(s);
  r.clues.push({ word: norm(clue), score: Math.max(0, Math.min(100, Math.round(score))) });
  if (score >= STOP_SCORE) {
    s.phase = "guessing";
    s.pending = {};
    return "guess";
  }
  if (r.clues.length < MAX_CLUES) return "more";
  r.failed = true;
  for (const p of s.players) if (p.id !== s.order[s.turn]) p.score += 2;
  s.phase = "roundEnd";
  return "failed";
}

export function checkGuess(s: State, id: string, text: string): string | null {
  if (s.phase !== "guessing" || s.busy) return "Not guessing now.";
  if (id === s.order[s.turn] || !player(s, id)) return "The dealer doesn't guess.";
  const g = norm(text);
  if (!g || g.length > 40) return "Enter a guess.";
  return null;
}

export function guess(s: State, id: string, text: string): string | null {
  const err = checkGuess(s, id, text);
  if (err) return err;
  s.pending[id] = norm(text);
  return null;
}

/** Guessers who still owe a guess. Away players count too: the game waits for them to come back (or for the creator to kick them). */
export function waitingOn(s: State): string[] {
  return s.players
    .filter((p) => p.id !== s.order[s.turn] && !(p.id in s.pending))
    .map((p) => p.id);
}

export const readyToJudge = (s: State) =>
  s.phase === "guessing" && !s.busy && Object.keys(s.pending).length > 0 && waitingOn(s).length === 0;

/** Applies the judged guesses and scores the round. `correct` maps playerId → correct. */
export function resolveRound(s: State, correct: Record<string, boolean>) {
  const r = round(s);
  r.guesses = Object.entries(s.pending).map(([playerId, g]) => ({ playerId, guess: g, correct: !!correct[playerId] }));
  s.pending = {};
  const winners = r.guesses.filter((g) => g.correct);
  for (const g of winners) player(s, g.playerId)!.score += 2;
  if (!winners.length) host(s)!.score += s.rounds.length; // +1, +2, +3 by round
  s.phase = "roundEnd";
}

/** After a round's results: next round, next host, or game over. */
export function advance(s: State) {
  if (s.phase !== "roundEnd") return;
  const found = round(s).guesses.some((g) => g.correct);
  if (!found && !round(s).failed && s.rounds.length < MAX_ROUNDS) {
    s.rounds.push({ clues: [], guesses: [] });
    s.phase = "clues";
    return;
  }
  nextTurn(s);
}

/** Next host; after the last one, loop back to the first with new words, until the laps run out. */
function nextTurn(s: State) {
  if (s.turn + 1 < s.order.length) return beginTurn(s, s.turn + 1);
  if (s.lap >= s.laps) {
    s.phase = "over";
    return;
  }
  s.lap++;
  deal(s);
  beginTurn(s, 0);
}

/** Creator skips the turn of a disconnected host (no points). */
export function skip(s: State, by: string, connected: Set<string>): string | null {
  if (by !== s.creatorId) return "Only the room creator can skip.";
  if (s.phase === "picking" || s.phase === "clues" || s.phase === "guessing" || s.phase === "roundEnd") {
    if (connected.has(s.order[s.turn])) return "The dealer is still connected.";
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
  const base = liveView(s, me, connected);
  if (!onResults(s, me) || !s.final) return base;
  // Still on the victory screen while others are back in the lobby: show the last game's results.
  return {
    ...base,
    phase: "over" as Phase,
    hostId: null,
    rounds: [],
    myGuess: null,
    players: s.final.players.map((p) => ({ ...p, connected: connected.has(p.id), guessed: false, words: [] as string[] })),
    winners: s.final.winners,
  };
}

function liveView(s: State, me: string, connected: Set<string>) {
  const hostId = s.order[s.turn];
  const turnOver = s.phase === "over" || (s.phase === "roundEnd" && (round(s).guesses.some((g) => g.correct) || round(s).failed || s.rounds.length >= MAX_ROUNDS));
  return {
    code: s.code,
    me,
    creatorId: s.creatorId,
    phase: s.phase,
    busy: s.busy,
    order: s.order,
    turn: s.turn,
    laps: s.laps,
    lap: s.lap,
    hostId: s.phase === "lobby" || s.phase === "over" ? null : hostId,
    rounds: s.rounds,
    myGuess: s.pending[me] ?? null,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: connected.has(p.id),
      guessed: p.id in s.pending,
      // You only see your dealt words while you're the host.
      words: p.id === me && p.id === hostId && s.phase !== "lobby" && s.phase !== "over" ? p.words : [],
      hidden:
        p.id === me || s.phase === "over" || (p.id === hostId && turnOver) || s.order.slice(0, s.turn).includes(p.id)
          ? p.hidden
          : null,
    })),
    winners: s.phase === "over" ? winners(s) : [],
    onResults: s.players.filter((p) => onResults(s, p.id)).map((p) => p.id), // players not back in the lobby yet
  };
}

export type View = ReturnType<typeof view>;

export function parseNouns(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}
