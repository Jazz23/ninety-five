import { DurableObject } from "cloudflare:workers";
import nounsText from "../NOUNS.txt?raw";
import { isNoun, sameThings, scoreClue } from "./ai.ts";
import { currentUser } from "./auth.ts";
import * as g from "./game.ts";

const NOUNS = g.parseNouns(nounsText);

type Msg =
  | { t: "start" }
  | { t: "laps"; n: number }
  | { t: "pick"; word: string }
  | { t: "clue"; word: string }
  | { t: "guess"; word: string }
  | { t: "next" }
  | { t: "skip" }
  | { t: "again" }
  | { t: "leave" }
  | { t: "kick"; id: string }
  | { t: "rename"; name: string };

async function playerId(token: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One game room per code. Thin wrapper: state lives in game.ts, AI in ai.ts. */
export class Room extends DurableObject<Env> {
  s: g.State | null = null;
  /** The signed-in players: player id to Google account ID, so a finished game counts toward their games played. */
  accounts: Record<string, string> = {};
  /** Whether the game now over was already counted, so each game counts once. */
  counted = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get<g.State>("state")) ?? null;
      this.accounts = (await ctx.storage.get<Record<string, string>>("accounts")) ?? {};
      this.counted = (await ctx.storage.get<boolean>("counted")) ?? false;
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
    if (url.pathname === "/exists") return new Response(null, { status: this.s ? 204 : 404 });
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
    const user = await currentUser(req, this.env); // the session cookie comes with the WebSocket request
    if (user && this.accounts[id] !== user.sub) {
      this.accounts[id] = user.sub;
      await this.ctx.storage.put("accounts", this.accounts);
    }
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
      case "laps":
        err = g.setLaps(s, id, Number(msg.n));
        break;
      case "start":
        err = g.start(s, id, NOUNS, Math.random, this.connected());
        break;
      case "pick":
        err = g.pick(s, id, word);
        break;
      case "clue":
        err = await this.clue(id, word);
        break;
      case "guess":
        err = await this.guess(id, word);
        break;
      case "next":
        if (id !== g.host(s)?.id) err = "Only the dealer can start the next round.";
        else g.advance(s);
        break;
      case "again":
        err = g.playAgain(s, id);
        break;
      case "skip":
        err = g.skip(s, id, this.connected());
        break;
      case "rename":
        err = g.rename(s, id, String(msg.name ?? ""));
        break;
      case "kick": {
        const target = String(msg.id ?? "");
        err = g.kick(s, id, target);
        if (err) break;
        for (const w of this.sockets()) {
          if ((w.deserializeAttachment() as { id: string }).id !== target) continue;
          w.send(JSON.stringify({ t: "fatal", msg: "You were kicked from this room." })); // fatal stops the page reconnecting
          w.close(4000, "kicked");
        }
        break;
      }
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

  /** Scores a clue with Jev. Returns an error for the host. */
  private async clue(id: string, word: string): Promise<string | null> {
    const s = this.s!;
    const err = g.checkClue(s, id, word);
    if (err) return err;
    const at = this.where();
    s.busy = true;
    this.broadcast();
    try {
      const score = await scoreClue(this.env, g.norm(word), g.host(s)!.hidden!, g.usedClues(s.rounds));
      if (this.where() !== at) return null; // turn was skipped meanwhile
      if (score === "gibberish") return "That's not a real word. Try another clue.";
      if (score === "repeat") return "That's a clue you already gave, spelled differently. Try another clue.";
      if (score === "phrase") return "A clue must be one thing, not a sentence or description. Try another clue.";
      g.addClue(s, word, score);
      return null;
    } catch (e) {
      console.error("clue scoring failed", e);
      return "Scoring failed, try again.";
    } finally {
      s.busy = false;
    }
  }

  /** Locks in a guess if it's a noun. Returns an error for the guesser. */
  private async guess(id: string, word: string): Promise<string | null> {
    const s = this.s!;
    const err = g.checkGuess(s, id, word);
    if (err) return err;
    const at = this.where();
    if (!g.exactGuess(word, g.host(s)!.hidden!)) {
      try {
        if (!(await isNoun(this.env, g.norm(word)))) return `"${word.trim()}" isn't a noun. Try another guess.`;
      } catch (e) {
        console.error("guess noun check failed, accepting guess", e);
      }
    }
    if (this.where() !== at) return null; // turn was skipped meanwhile
    return g.guess(s, id, word);
  }

  /** Scores the round once every guesser is in. Guesses must be the hidden word, however it is spelled, or a longer name for the same thing. */
  private async judge() {
    const s = this.s!;
    const at = this.where();
    const hidden = g.host(s)!.hidden!;
    const entries = Object.entries(s.pending);
    const unsure = entries.filter(([, w]) => !g.sameWord(w, hidden)); // plurals are wrong, exact guesses right
    let same = new Set<string>();
    if (unsure.length) {
      s.busy = true;
      this.broadcast();
      try {
        same = await sameThings(this.env, hidden, unsure).catch(() => sameThings(this.env, hidden, unsure));
      } catch (e) {
        console.error("guess judging failed, using exact match", e);
      }
      if (this.where() !== at) return; // turn was skipped meanwhile
      s.busy = false;
    }
    g.resolveRound(s, Object.fromEntries(entries.map(([pid, w]) => [pid, g.exactGuess(w, hidden) || same.has(pid)])));
  }

  private where() {
    const s = this.s!;
    return `${s.phase}:${s.lap}:${s.order[s.turn]}:${s.rounds.length}`; // the dealer's id, not their seat: kicking someone earlier in the order moves the seat
  }

  private async afterChange() {
    if (this.s && g.readyToJudge(this.s)) await this.judge();
    await this.countGame();
    await this.save();
    this.broadcast();
  }

  /** When a game ends, adds one to games played, and to games won or lost, for each signed-in player still in it. */
  private async countGame() {
    const s = this.s;
    if (!s) return;
    const over = s.phase === "over";
    if (over === this.counted) return;
    this.counted = over;
    await this.ctx.storage.put("counted", over);
    if (!over) return;
    const winners = g.winners(s);
    await Promise.all(
      s.players.filter((p) => this.accounts[p.id]).map(async (p) => {
        try {
          await this.env.ACCOUNT.getByName(this.accounts[p.id]).addGame(winners.includes(p.id));
        } catch (e) {
          console.error("counting a game failed", e);
        }
      }),
    );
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
