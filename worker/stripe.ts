// Buying ad-free games with Stripe Checkout (hosted page). Paid sessions are credited when the buyer lands back on /account.

import type { User } from "./auth.ts";

export const GAMES_PER_PURCHASE = 500;
const PRICE_CENTS = 500;

async function stripe<T>(env: Env, path: string, body?: Record<string, string>): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    body: body && new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`Stripe ${path}: ${res.status} ${await res.text()}`);
  return res.json<T>();
}

/** A Checkout Session for one pack of ad-free games; returns the URL of Stripe's payment page. */
export async function createCheckout(env: Env, user: User, origin: string) {
  const session = await stripe<{ url: string }>(env, "checkout/sessions", {
    mode: "payment",
    client_reference_id: user.sub,
    customer_email: user.email,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(PRICE_CENTS),
    "line_items[0][price_data][product_data][name]": `${GAMES_PER_PURCHASE} ad-free games`,
    success_url: `${origin}/account?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/account`,
  });
  return session.url;
}

/** True when the session is this user's and has been paid. */
export async function checkoutPaid(env: Env, user: User, sessionId: string) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return false;
  const s = await stripe<{ client_reference_id: string | null; payment_status: string }>(env, `checkout/sessions/${sessionId}`);
  return s.client_reference_id === user.sub && s.payment_status === "paid";
}
