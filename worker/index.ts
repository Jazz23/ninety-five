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

    if (url.pathname === "/api/checkout" && request.method === "POST") {
      // shortcut: fixed $5 tip via inline price_data, move to a dashboard Price if products grow
      const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          mode: "payment",
          "line_items[0][quantity]": "1",
          "line_items[0][price_data][currency]": "usd",
          "line_items[0][price_data][unit_amount]": "500",
          "line_items[0][price_data][product_data][name]": "Tip for Hit 95",
          success_url: `${url.origin}/?tip=thanks`,
          cancel_url: `${url.origin}/`,
        }),
      });
      const session = await res.json<{ url?: string; error?: { message: string } }>();
      if (!res.ok || !session.url) return new Response(session.error?.message ?? "Stripe error", { status: 502 });
      return Response.json({ url: session.url });
    }

    const exists = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})$/);
    if (exists && request.method === "GET") return env.ROOM.getByName(exists[1]).fetch("https://room/exists");

    const ws = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})\/ws$/);
    if (ws) return env.ROOM.getByName(ws[1]).fetch(request);

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
