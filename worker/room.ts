import { DurableObject } from "cloudflare:workers";
import nounsText from "../NOUNS.txt?raw";
import { judgeGuesses, revealCandidates, scoreClue, scoreOnly } from "./ai.ts";
import * as g from "./game.ts";

const NOUNS = g.parseNouns(nounsText);

type Msg =
  | { t: "start" }
  | { t: "pick"; word: string }
  | { t: "clue"; word: string }
  | { t: "reveal" }
  | { t: "guess"; word: string }
  | { t: "next" }
  | { t: "skip" }
  | { t: "leave" };

async function playerId(token: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One game room per code. Thin wrapper: state lives in game.ts, AI in ai.ts. */
export class Room extends DurableObject<Env> {
  s: g.State | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get<g.State>("state")) ?? null;
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/init") {
      if (this.s) return new Response("taken", { status: 409 });
      this.s = g.newState(url.searchParams.get("code")!, "");
      await this.save();
      return new Response("ok");
    }
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });

    const [client, server] = Object.values(new WebSocketPair());
    const token = url.searchParams.get("token") ?? "";
    const fail = (msg: string) => {
      server.accept();
      server.send(JSON.stringify({ t: "fatal", msg }));
      server.close(4000, msg);
      return new Response(null, { status: 101, webSocket: client });
    };
    if (!this.s) return fail("Room not found.");
    if (token.length < 16) return fail("Bad token.");
    const s = this.s;
    const id = await playerId(token);
    const err = g.join(s, id, url.searchParams.get("name") ?? "");
    if (err) return fail(err);
    if (!s.creatorId) s.creatorId = id;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id });
    await this.save();
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const s = this.s!;
    const { id } = ws.deserializeAttachment() as { id: string };
    let msg: Msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    const word = "word" in msg ? String(msg.word ?? "") : "";
    let err: string | null = null;
    switch (msg.t) {
      case "start":
        err = g.start(s, id, NOUNS);
        break;
      case "pick":
        err = g.pick(s, id, word);
        break;
      case "clue":
        err = await this.clue(id, word);
        break;
      case "reveal":
        if (s.phase === "clues" && g.host(s)?.id === id && g.round(s).clues.length >= g.MAX_CLUES && !s.busy)
          err = await this.reveal();
        break;
      case "guess":
        err = g.guess(s, id, word);
        break;
      case "next":
        g.advance(s);
        break;
      case "skip":
        err = g.skip(s, id, this.connected());
        break;
      case "leave":
        g.leaveLobby(s, id);
        ws.close(1000, "left");
        break;
    }
    if (err) ws.send(JSON.stringify({ t: "error", msg: err }));
    await this.afterChange();
  }

  async webSocketClose() {
    await this.afterChange();
  }

  /** Scores a clue with Jev; on the 10th miss asks for the reveal. Returns an error for the host. */
  private async clue(id: string, word: string): Promise<string | null> {
    const s = this.s!;
    const err = g.checkClue(s, id, word);
    if (err) return err;
    const at = this.where();
    s.busy = true;
    this.broadcast();
    try {
      const r = await scoreClue(this.env, g.norm(word), g.host(s)!.hidden!);
      if (this.where() !== at) return null; // turn was skipped meanwhile
      if (!r.noun) return `"${word.trim()}" isn't a noun. Try another clue.`;
      if (g.addClue(s, word, r.score) === "reveal") return await this.reveal(true);
      return null;
    } catch (e) {
      console.error("clue scoring failed", e);
      return "Scoring failed, try again.";
    } finally {
      s.busy = false;
    }
  }

  /** The AI supplies the most associated word after 10 misses. */
  private async reveal(alreadyBusy = false): Promise<string | null> {
    const s = this.s!;
    const at = this.where();
    s.busy = true;
    if (!alreadyBusy) this.broadcast();
    try {
      const hidden = g.host(s)!.hidden!;
      let word = g.pickReveal(s, await revealCandidates(this.env, hidden, g.usedWords(s)));
      word ??= g.pickReveal(s, await revealCandidates(this.env, hidden, g.usedWords(s)));
      if (!word) return "The AI couldn't find a word to reveal. Press Reveal to retry.";
      const score = await scoreOnly(this.env, word, hidden);
      if (this.where() === at) g.addClue(s, word, score, true);
      return null;
    } catch (e) {
      console.error("reveal failed", e);
      return "The AI reveal failed. Press Reveal to retry.";
    } finally {
      if (!alreadyBusy) s.busy = false;
    }
  }

  /** Judges guesses once every connected guesser is in. Exact matches skip Jev. */
  private async judge() {
    const s = this.s!;
    const at = this.where();
    const hidden = g.host(s)!.hidden!;
    const entries = Object.entries(s.pending);
    const exact = Object.fromEntries(entries.map(([pid, w]) => [pid, g.sameWord(w, hidden)]));
    const unsure = entries.filter(([pid]) => !exact[pid]);
    s.busy = true;
    this.broadcast();
    let jev: Record<string, boolean> = {};
    try {
      if (unsure.length) jev = await judgeGuesses(this.env, hidden, unsure);
    } catch (e) {
      console.error("guess judging failed, using exact match", e);
    }
    s.busy = false;
    if (this.where() !== at) return;
    g.resolveRound(s, Object.fromEntries(entries.map(([pid]) => [pid, exact[pid] || !!jev[pid]])));
  }

  private where() {
    const s = this.s!;
    return `${s.phase}:${s.turn}:${s.rounds.length}`;
  }

  private async afterChange() {
    if (this.s && g.readyToJudge(this.s, this.connected())) await this.judge();
    await this.save();
    this.broadcast();
  }

  private sockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private connected() {
    return new Set(this.sockets().map((ws) => (ws.deserializeAttachment() as { id: string }).id));
  }

  private broadcast() {
    const s = this.s;
    if (!s) return;
    const connected = this.connected();
    for (const ws of this.sockets()) {
      const { id } = ws.deserializeAttachment() as { id: string };
      ws.send(JSON.stringify({ t: "state", view: g.view(s, id, connected) }));
    }
  }

  private save() {
    return this.ctx.storage.put("state", this.s);
  }
}
