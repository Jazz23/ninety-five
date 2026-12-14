import { DurableObject } from "cloudflare:workers";

/** One per signed-in user (keyed by their Google account ID): what we keep about them, which so far is the confetti they've popped, the games they've played, and the ad-free games they've bought. */
export class Account extends DurableObject<Env> {
  async confetti() {
    return (await this.ctx.storage.get<number>("confetti")) ?? 0;
  }

  async addConfetti(n: number) {
    const total = (await this.confetti()) + n;
    await this.ctx.storage.put("confetti", total);
    return total;
  }

  async resetConfetti() {
    await this.ctx.storage.put("confetti", 0);
    return 0;
  }

  /** Games played to the end, and how many of them were won (a tie counts as a win) or lost. */
  async games() {
    const [played, won, lost] = await Promise.all(["games", "won", "lost"].map(async (k) => (await this.ctx.storage.get<number>(k)) ?? 0));
    return { played, won, lost };
  }

  async addGame(won: boolean) {
    const g = await this.games();
    await this.ctx.storage.put({ games: g.played + 1, [won ? "won" : "lost"]: (won ? g.won : g.lost) + 1 });
  }

  async adFree() {
    return (await this.ctx.storage.get<number>("adFree")) ?? 0;
  }

  /** Adds n ad-free games for a paid Checkout Session, once per session however often it's called. */
  async creditCheckout(sessionId: string, n: number) {
    const key = `checkout:${sessionId}`;
    if (!(await this.ctx.storage.get(key))) await this.ctx.storage.put({ [key]: true, adFree: (await this.adFree()) + n });
    return this.adFree();
  }

  /** Forgets everything about this user. */
  async deleteAll() {
    await this.ctx.storage.deleteAll();
  }
}
