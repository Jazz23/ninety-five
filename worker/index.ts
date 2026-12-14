import { currentUser, handleAuth } from "./auth.ts";
import { checkoutPaid, createCheckout, GAMES_PER_PURCHASE } from "./stripe.ts";
export { Room } from "./room.ts";
export { Account } from "./account.ts";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => ALPHABET[b % ALPHABET.length]).join("");

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = await handleAuth(request, env, url);
    if (auth) return auth;

    // confetti popped by the signed-in user: GET the total, POST { n } to add n pops, DELETE to reset it to zero
    if (url.pathname === "/api/confetti") {
      const user = await currentUser(request, env);
      if (!user) return new Response(null, { status: 401 });
      const account = env.ACCOUNT.getByName(user.sub);
      if (request.method === "GET") return Response.json({ popped: await account.confetti() });
      if (request.method === "DELETE") return Response.json({ popped: await account.resetConfetti() });
      if (request.method === "POST") {
        const { n } = await request.json<{ n: unknown }>().catch(() => ({ n: 0 }));
        if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 1000) return new Response("bad count", { status: 400 });
        return Response.json({ popped: await account.addConfetti(n as number) });
      }
    }

    // games the signed-in user has played to the end: { played, won, lost }
    if (url.pathname === "/api/games" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return new Response(null, { status: 401 });
      return Response.json(await env.ACCOUNT.getByName(user.sub).games());
    }

    // ad-free games: GET how many are left; POST /api/checkout to get a Stripe payment page URL;
    // POST { id } to /api/checkout/complete when back from it, to credit the games if that session was paid
    if (url.pathname === "/api/adfree" && request.method === "GET") {
      const user = await currentUser(request, env);
      if (!user) return new Response(null, { status: 401 });
      return Response.json({ adFree: await env.ACCOUNT.getByName(user.sub).adFree() });
    }
    if (url.pathname === "/api/checkout" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return new Response(null, { status: 401 });
      return Response.json({ url: await createCheckout(env, user, url.origin) });
    }
    if (url.pathname === "/api/checkout/complete" && request.method === "POST") {
      const user = await currentUser(request, env);
      if (!user) return new Response(null, { status: 401 });
      const { id } = await request.json<{ id: unknown }>().catch(() => ({ id: null }));
      if (typeof id !== "string" || !(await checkoutPaid(env, user, id))) return new Response("not paid", { status: 402 });
      return Response.json({ adFree: await env.ACCOUNT.getByName(user.sub).creditCheckout(id, GAMES_PER_PURCHASE) });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      for (let i = 0; i < 10; i++) {
        const code = newCode();
        const res = await env.ROOM.getByName(code).fetch(`https://room/init?code=${code}`);
        if (res.ok) return Response.json({ code });
      }
      return new Response("Could not allocate a room", { status: 503 });
    }

    const exists = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})$/);
    if (exists && request.method === "GET") return env.ROOM.getByName(exists[1]).fetch("https://room/exists");

    const ws = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})\/ws$/);
    if (ws) return env.ROOM.getByName(ws[1]).fetch(request);

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
