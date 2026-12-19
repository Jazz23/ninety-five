import { DurableObject } from "cloudflare:workers";

/** One per signed-in user (keyed by their Google account ID): what we keep about them, which so far is the confetti they've popped and the games they've played. */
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

  /** Forgets everything about this user. */
  async deleteAll() {
    await this.ctx.storage.deleteAll();
  }
}
