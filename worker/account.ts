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

  async games() {
    return (await this.ctx.storage.get<number>("games")) ?? 0;
  }

  async addGame() {
    await this.ctx.storage.put("games", (await this.games()) + 1);
  }
}
