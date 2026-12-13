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
  pickHost(s);
  return s;
}
function pickHost(s: g.State) {
  expect(s.phase).toBe("picking");
  expect(g.pick(s, s.order[s.turn], g.host(s)!.words[0])).toBeNull();
}
const all = (s: g.State) => new Set(s.players.map((p) => p.id));
const guessers = (s: g.State) => s.players.filter((p) => p.id !== s.order[s.turn]);

describe("lobby", () => {
  test("needs 2 players and only the creator starts", () => {
    const s = g.newState("ABCD", "p0");
    g.join(s, "p0", "A");
    expect(g.start(s, "p0", nouns)).toMatch(/at least 2/);
    g.join(s, "p1", "B");
    expect(g.start(s, "p1", nouns)).toMatch(/creator/);
    expect(g.start(s, "p0", nouns)).toBeNull();
    expect(g.join(s, "p2", "C")).toMatch(/started/);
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
  test("rename keeps names unique and works mid-game", () => {
    const s = g.newState("ABCD", "p0");
    g.join(s, "p0", "A");
    g.join(s, "p1", "B");
    expect(g.rename(s, "p1", " a ")).toMatch(/taken/);
    expect(g.rename(s, "p1", "  ")).toMatch(/Enter/);
    expect(g.rename(s, "p1", "b")).toBeNull(); // own name, different case
    expect(g.rename(s, "x", "Z")).toMatch(/not in/);
    g.start(s, "p0", nouns);
    expect(g.rename(s, "p0", "Alice")).toBeNull();
    expect(s.players.find((p) => p.id === "p0")!.name).toBe("Alice");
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
  test("only the host picks, one of their own words, at the start of their turn", () => {
    const s = g.newState("ABCD", "p0");
    for (let i = 0; i < 3; i++) g.join(s, `p${i}`, `P${i}`);
    g.start(s, "p0", nouns, seq());
    expect(s.phase).toBe("picking");
    const h = g.host(s)!;
    const other = s.players.find((p) => p !== h)!;
    expect(g.pick(s, other.id, other.words[0])).toMatch(/Not your turn/);
    expect(g.pick(s, h.id, "nope")).toMatch(/your words/);
    expect(g.pick(s, h.id, h.words[1])).toBeNull();
    expect(h.hidden).toBe(h.words[1]);
    expect(s.phase).toBe("clues");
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
  test("10 misses: everyone else +2, host nothing, and the turn ends", () => {
    const s = game();
    const h = g.host(s)!;
    for (let i = 0; i < 9; i++) expect(g.addClue(s, `c${"x".repeat(i)}`, 94)).toBe("more");
    expect(g.addClue(s, "river", 94)).toBe("failed");
    expect(s.phase).toBe("roundEnd");
    expect(g.round(s).failed).toBe(true);
    expect(h.score).toBe(0);
    for (const p of guessers(s)) expect(p.score).toBe(2);
    expect(g.view(s, guessers(s)[0].id, all(s)).players.find((p) => p.id === h.id)!.hidden).toBe(h.hidden);
    g.advance(s);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("picking");
  });
  test("failing in a later round keeps the host's earlier points but ends the turn", () => {
    const s = game();
    const h = g.host(s)!;
    g.addClue(s, "close", 99);
    for (const p of guessers(s)) g.guess(s, p.id, "nope");
    g.resolveRound(s, {});
    expect(h.score).toBe(1);
    g.advance(s);
    for (let i = 0; i < 10; i++) g.addClue(s, `m${"x".repeat(i)}`, 50);
    expect(h.score).toBe(1);
    for (const p of guessers(s)) expect(p.score).toBe(2);
    g.advance(s);
    expect(s.turn).toBe(1);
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
  test("waits for every guesser, even disconnected ones", () => {
    const s = game();
    g.addClue(s, "x", 99);
    const [a, b] = guessers(s);
    expect(g.guess(s, s.order[0], "w")).toMatch(/dealer/);
    g.guess(s, a.id, "w");
    expect(g.readyToJudge(s)).toBe(false);
    g.guess(s, b.id, "w");
    expect(g.readyToJudge(s)).toBe(true);
  });
  test("correct guessers +2 and the turn ends", () => {
    const s = game();
    const [a, b] = guessers(s);
    g.addClue(s, "x", 99);
    g.guess(s, a.id, "right");
    g.guess(s, b.id, "wrong");
    g.resolveRound(s, { [a.id]: true });
    expect(a.score).toBe(2);
    expect(b.score).toBe(0);
    expect(g.host(s)!.score).toBe(0);
    g.advance(s);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("picking");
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
  test("play again returns only that player to the lobby with scores reset", () => {
    const s = game(2);
    expect(g.playAgain(s, "p0")).toMatch(/isn't over/);
    s.phase = "over";
    s.players[0].score = 4;
    expect(g.playAgain(s, "p0")).toBeNull();
    expect(g.onResults(s, "p0")).toBe(false);
    expect(g.onResults(s, "p1")).toBe(true);
    expect(g.view(s, "p1", new Set()).phase).toBe("over");
    expect(g.start(s, "p0", nouns)).toMatch(/results/);
    expect(g.playAgain(s, "p1")).toBeNull();
    expect(g.start(s, "p0", nouns, Math.random, new Set(["p0"]))).toMatch(/away/);
    expect(s.phase).toBe("lobby");
    expect(s.players.map((p) => p.score)).toEqual([0, 0]);
    expect(s.players.every((p) => !p.words.length && p.hidden === null)).toBe(true);
  });

  test("game ends after everyone hosted; ties share the win", () => {
    const s = game();
    for (let t = 0; t < 3; t++) {
      if (t) pickHost(s);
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
  test("guesses must be exact", () => {
    expect(g.exactGuess(" Fire-Truck", "fire truck")).toBe(true);
    expect(g.exactGuess("stench", "funk")).toBe(false);
    expect(g.exactGuess("apples", "apple")).toBe(false);
    expect(g.mayBeLongerName("bathtub", "bath")).toBe(true);
    expect(g.mayBeLongerName("apples", "apple")).toBe(false);
    expect(g.mayBeLongerName("stench", "funk")).toBe(false);
  });
  test("only the creator can kick, and the kicked can't rejoin", () => {
    const s = g.newState("ABCD", "a");
    g.join(s, "a", "Ann");
    g.join(s, "b", "Bob");
    expect(g.kick(s, "b", "a")).not.toBeNull();
    expect(g.kick(s, "a", "a")).not.toBeNull();
    expect(g.kick(s, "a", "b")).toBeNull();
    expect(s.players.map((p) => p.id)).toEqual(["a"]);
    expect(g.join(s, "b", "Bob")).not.toBeNull();
  });
  test("a clue can't be an earlier clue with words added or removed", () => {
    expect(g.addsWords("musketeers", "three musketeers")).toBe(true);
    expect(g.addsWords("three musketeers", "musketeer")).toBe(true);
    expect(g.addsWords("ice cream", "ice skating")).toBe(false);
  });
  test("parses NOUNS.txt", () => {
    expect(g.parseNouns("a\n\n# c\n b \r\n")).toEqual(["a", "b"]);
  });
});

describe("privacy and skipping", () => {
  test("you only see your dealt words while you're the host", () => {
    const s = g.newState("ABCD", "p0");
    for (let i = 0; i < 3; i++) g.join(s, `p${i}`, `P${i}`);
    g.start(s, "p0", nouns, seq());
    const h = g.host(s)!;
    const [a] = guessers(s);
    const mine = (who: string) => g.view(s, who, all(s)).players.find((p) => p.id === who)!;
    expect(mine(h.id).words).toEqual(h.words);
    expect(mine(a.id).words).toEqual([]);
    expect(g.view(s, a.id, all(s)).players.find((p) => p.id === h.id)!.words).toEqual([]);
    g.pick(s, h.id, h.words[0]);
    expect(g.view(s, a.id, all(s)).players.find((p) => p.id === h.id)!.hidden).toBeNull();
    expect(mine(h.id).hidden).toBe(h.words[0]);
  });
  test("creator skips a disconnected host's turn", () => {
    const s = game();
    const gone = new Set(s.players.map((p) => p.id).filter((id) => id !== s.order[0]));
    expect(g.skip(s, "p0", all(s))).toMatch(/still connected/);
    expect(g.skip(s, "p0", gone)).toBeNull();
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("picking");
  });
});

describe("laps", () => {
  const many = Array.from({ length: 30 }, (_, i) => `noun${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`);
  const playTurn = (s: g.State) => {
    expect(g.pick(s, s.order[s.turn], g.host(s)!.words[0])).toBeNull();
    g.addClue(s, "x", 99);
    for (const p of guessers(s)) g.guess(s, p.id, "w");
    g.resolveRound(s, { [guessers(s)[0].id]: true });
    g.advance(s);
  };
  const lobby = () => {
    const s = g.newState("ABCD", "p0");
    for (let i = 0; i < 3; i++) g.join(s, `p${i}`, `P${i}`);
    return s;
  };

  test("only the creator sets laps, in the lobby, 1 to 10", () => {
    const s = lobby();
    expect(g.setLaps(s, "p1", 2)).toMatch(/creator/);
    expect(g.setLaps(s, "p0", 0)).toMatch(/1 to 10/);
    expect(g.setLaps(s, "p0", 11)).toMatch(/1 to 10/);
    expect(g.setLaps(s, "p0", 2)).toBeNull();
    expect(s.laps).toBe(2);
    g.start(s, "p0", many, seq());
    expect(g.setLaps(s, "p0", 3)).toMatch(/started/);
  });

  test("needs enough nouns for every lap", () => {
    const s = lobby();
    g.setLaps(s, "p0", 2);
    expect(g.start(s, "p0", nouns, seq())).toMatch(/Not enough nouns/); // 12 < 3 players × 3 × 2
  });

  test("loops back to the first host with fresh words, then ends after the last lap", () => {
    const s = lobby();
    g.setLaps(s, "p0", 2);
    expect(g.start(s, "p0", many, seq())).toBeNull();
    const firstOrder = [...s.order];
    const lap1 = s.players.flatMap((p) => p.words);
    for (let t = 0; t < 3; t++) playTurn(s);
    expect(s.lap).toBe(2);
    expect(s.turn).toBe(0);
    expect(s.phase).toBe("picking");
    expect(s.order).toEqual(firstOrder);
    expect(s.players.every((p) => p.hidden === null)).toBe(true);
    const lap2 = s.players.flatMap((p) => p.words);
    expect(lap2.length).toBe(9);
    expect(lap2.filter((w) => lap1.includes(w))).toEqual([]);
    const scores = s.players.map((p) => p.score);
    expect(scores.reduce((a, b) => a + b)).toBe(3); // carried over from lap 1
    for (let t = 0; t < 3; t++) playTurn(s);
    expect(s.phase).toBe("over");
    expect(s.players.reduce((a, p) => a + p.score, 0)).toBe(6);
  });

  test("skipping the last host of a lap starts the next lap", () => {
    const s = lobby();
    g.setLaps(s, "p0", 2);
    g.start(s, "p0", many, seq());
    playTurn(s);
    playTurn(s);
    expect(g.skip(s, "p0", new Set())).toBeNull();
    expect(s.lap).toBe(2);
    expect(s.phase).toBe("picking");
  });
});
