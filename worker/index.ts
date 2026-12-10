import { handleAuth } from "./auth.ts";
export { Room } from "./room.ts";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => ALPHABET[b % ALPHABET.length]).join("");

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = await handleAuth(request, env, url);
    if (auth) return auth;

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
