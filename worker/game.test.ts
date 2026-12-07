import { describe, expect, test } from "bun:test";
import * as g from "./game";

const nouns = ["water", "apple", "fire truck", "dog", "cat", "house", "tree", "moon", "car", "boat", "lamp", "book"];
const seq = () => {
  let i = 0;
  return () => ((i++ * 7) % 10) / 10;
};

function game(n = 3) {
  const s = g.newState("ABCD", "p0");
  for (let i = 0; i < n; i++) expect(g.join(s, `p${i}`, `P${i}`)).toBeNull();
  expect(g.start(s, "p0", nouns, seq())).toBeNull();
  for (const p of s.players) expect(g.pick(s, p.id, p.words[0])).toBeNull();
  return s;
}
const all = (s: g.State) => new Set(s.players.map((p) => p.id));
const guessers = (s: g.State) => s.players.filter((p) => p.id !== s.order[s.turn]);

describe("lobby", () => {
  test("needs 3 players and only the creator starts", () => {
    const s = g.newState("ABCD", "p0");
    g.join(s, "p0", "A");
    g.join(s, "p1", "B");
    expect(g.start(s, "p0", nouns)).toMatch(/at least 3/);
    g.join(s, "p2", "C");
    expect(g.start(s, "p1", nouns)).toMatch(/creator/);
    expect(g.start(s, "p0", nouns)).toBeNull();
    expect(g.join(s, "p3", "D")).toMatch(/started/);
    expect(g.join(s, "p1", "B")).toBeNull(); // reconnect
  });
  test("max 10 players, unique names", () => {
    const s = g.newState("ABCD", "p0");
    for (let i = 0; i < 10; i++) g.join(s, `p${i}`, `P${i}`);
    expect(g.join(s, "x", "X")).toMatch(/full/);
    const t = g.newState("ABCD", "p0");
    g.join(t, "p0", "Sam");
    expect(g.join(t, "p1", " sam ")).toMatch(/taken/);
  });
});

describe("setup", () => {
  test("deals 3 unique words each, random order, everyone hosts once", () => {
    const s = game(4);
    const dealt = s.players.flatMap((p) => p.words);
    expect(dealt.length).toBe(12);
    expect(new Set(dealt).size).toBe(12);
    expect([...s.order].sort()).toEqual(["p0", "p1", "p2", "p3"]);
    expect(s.phase).toBe("clues");
  });
  test("must pick one of own words; turn starts once all picked", () => {
    const s = g.newState("ABCD", "p0");
    for (let i = 0; i < 3; i++) g.join(s, `p${i}`, `P${i}`);
    g.start(s, "p0", nouns, seq());
    expect(g.pick(s, "p0", "nope")).toMatch(/your words/);
    g.pick(s, "p0", s.players[0].words[1]);
    expect(s.phase).toBe("picking");
  });
});

describe("clues", () => {
  test("only host, no hidden word inside, no repeats, words only", () => {
    const s = game();
    const h = g.host(s)!;
    h.hidden = "water";
    const other = guessers(s)[0].id;
    expect(g.checkClue(s, other, "river")).toMatch(/not your turn/);
    expect(g.checkClue(s, h.id, "Waterfall")).toMatch(/contain/);
    expect(g.checkClue(s, h.id, "salt water")).toMatch(/contain/);
    expect(g.checkClue(s, h.id, "river 2")).toMatch(/words only/);
    expect(g.checkClue(s, h.id, "fire truck")).toBeNull(); // multi-word ok
    g.addClue(s, "river", 40);
    expect(g.checkClue(s, h.id, "Rivers")).toMatch(/already used/);
  });
  test("stops at 95 or more", () => {
    const s = game();
    expect(g.addClue(s, "a", 94.4)).toBe("more");
    expect(g.addClue(s, "b", 95)).toBe("guess");
    expect(s.phase).toBe("guessing");
  });
  test("after 10 misses the AI reveals a word not used and not containing the hidden word", () => {
    const s = game();
    g.host(s)!.hidden = "water";
    for (let i = 0; i < 9; i++) expect(g.addClue(s, `c${"x".repeat(i)}`, 10)).toBe("more");
    expect(g.addClue(s, "river", 10)).toBe("reveal");
    expect(g.pickReveal(s, ["Water", "waters", "watermelon", "rivers", "ocean"])).toBe("ocean");
    expect(g.addClue(s, "ocean", 80, true)).toBe("guess");
  });
  test("repeats are checked across rounds of the turn", () => {
    const s = game();
    const h = g.host(s)!;
    g.addClue(s, "river", 99);
    for (const p of guessers(s)) g.guess(s, p.id, "nope");
    g.resolveRound(s, {});
    g.advance(s);
    expect(g.checkClue(s, h.id, "river")).toMatch(/already used/);
  });
});

describe("guessing and scoring", () => {
  test("waits for every connected guesser; disconnected ones are skipped", () => {
    const s = game();
    g.addClue(s, "x", 99);
    const [a, b] = guessers(s);
    expect(g.guess(s, s.order[0], "w")).toMatch(/host/);
    g.guess(s, a.id, "w");
    expect(g.readyToJudge(s, all(s))).toBe(false);
    expect(g.readyToJudge(s, new Set([s.order[0], a.id]))).toBe(true);
    g.guess(s, b.id, "w");
    expect(g.readyToJudge(s, all(s))).toBe(true);
  });
  test("correct guessers +1 and the turn ends", () => {
    const s = game();
    const [a, b] = guessers(s);
    g.addClue(s, "x", 99);
    g.guess(s, a.id, "right");
    g.guess(s, b.id, "wrong");
    g.resolveRound(s, { [a.id]: true });
    expect(a.score).toBe(1);
    expect(b.score).toBe(0);
    expect(g.host(s)!.score).toBe(0);
    g.advance(s);
    expect(s.turn).toBe(1);
    expect(s.rounds.length).toBe(1);
  });
  test("host earns 1+2+3 = 6 when never found, then the turn passes", () => {
    const s = game();
    const h = g.host(s)!;
    for (let r = 1; r <= 3; r++) {
      g.addClue(s, `clue${"x".repeat(r)}`, 99);
      for (const p of guessers(s)) g.guess(s, p.id, "nope");
      g.resolveRound(s, {});
      g.advance(s);
    }
    expect(h.score).toBe(6);
    expect(s.turn).toBe(1);
  });
  test("game ends after everyone hosted; ties share the win", () => {
    const s = game();
    for (let t = 0; t < 3; t++) {
      g.addClue(s, "x", 99);
      const [a] = guessers(s);
      for (const p of guessers(s)) g.guess(s, p.id, "w");
      g.resolveRound(s, { [a.id]: true });
      g.advance(s);
    }
    expect(s.phase).toBe("over");
    const top = Math.max(...s.players.map((p) => p.score));
    expect(g.winners(s)).toEqual(s.players.filter((p) => p.score === top).map((p) => p.id));
  });
});

describe("words", () => {
  test("plural-insensitive matching", () => {
    expect(g.sameWord("Apples", "apple")).toBe(true);
    expect(g.sameWord("boxes", "box")).toBe(true);
    expect(g.sameWord("glass", "glass")).toBe(true);
    expect(g.sameWord("fire trucks", "Fire truck")).toBe(true);
    expect(g.sameWord("cat", "car")).toBe(false);
  });
  test("parses NOUNS.txt", () => {
    expect(g.parseNouns("a\n\n# c\n b \r\n")).toEqual(["a", "b"]);
  });
});

describe("privacy and skipping", () => {
  test("others' words are hidden until that host's turn is over", () => {
    const s = game();
    const [a] = guessers(s);
    const v = g.view(s, a.id, all(s));
    expect(v.players.find((p) => p.id === s.order[0])!.hidden).toBeNull();
    expect(v.players.find((p) => p.id === s.order[0])!.words).toEqual([]);
    expect(v.players.find((p) => p.id === a.id)!.hidden).toBe(a.hidden);
  });
  test("creator skips a disconnected host's turn", () => {
    const s = game();
    const gone = new Set(s.players.map((p) => p.id).filter((id) => id !== s.order[0]));
    expect(g.skip(s, "p0", all(s))).toMatch(/still connected/);
    expect(g.skip(s, "p0", gone)).toBeNull();
    expect(s.turn).toBe(1);
  });
});
