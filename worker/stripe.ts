// Tips with Stripe Checkout (hosted page). A tip buys nothing, so there is nothing to do here once it's paid.

const TIP_CENTS = 500;

/** A Checkout Session for a tip from a room's host, who needs no account; returns the URL of Stripe's payment page. */
export async function createTip(env: Env, code: string, origin: string) {
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    body: new URLSearchParams({
      mode: "payment",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(TIP_CENTS),
      "line_items[0][price_data][product_data][name]": "Tip for Hit 95",
      success_url: `${origin}/r/${code}`,
      cancel_url: `${origin}/tip/${code}`,
    }),
  });
  if (!res.ok) throw new Error(`Stripe checkout: ${res.status} ${await res.text()}`);
  return (await res.json<{ url: string }>()).url;
}
