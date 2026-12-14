// Optional Google sign-in: OAuth code flow + an HMAC-signed session cookie. Nothing in the game requires it.

export type User = { sub: string; email: string };

const enc = new TextEncoder();
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const key = (env: Env) => crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const getCookie = (req: Request, name: string) => req.headers.get("Cookie")?.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];
const cookie = (name: string, value: string, maxAge: number, path = "/") => `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const redirect = (to: string, ...cookies: string[]) => {
  const h = new Headers({ Location: to });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
};
const SESSION_DAYS = 30;

export async function currentUser(req: Request, env: Env): Promise<User | null> {
  const [body, sig] = getCookie(req, "session")?.split(".") ?? [];
  if (!body || !sig) return null;
  const sigBytes = Uint8Array.from(unb64url(sig), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify("HMAC", await key(env), sigBytes, enc.encode(body)))) return null;
  const { exp, ...user } = JSON.parse(unb64url(body)) as User & { exp: number };
  return exp > Date.now() ? user : null;
}

export async function handleAuth(req: Request, env: Env, url: URL): Promise<Response | null> {
  const redirectUri = `${url.origin}/auth/callback`;

  if (url.pathname === "/auth/google") {
    const state = crypto.randomUUID();
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email", // no profile scope: we only need an identity
      state,
      prompt: "select_account",
    });
    return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, cookie("oauth_state", state, 600, "/auth"));
  }

  if (url.pathname === "/auth/callback") {
    const fail = redirect("/signin?error=1", cookie("oauth_state", "", 0, "/auth"));
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.get("state") !== getCookie(req, "oauth_state")) return fail;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    });
    if (!res.ok) return fail;
    // The id_token came straight from Google over TLS, so its signature needn't be re-checked; aud/iss still are.
    const idToken = (await res.json<{ id_token: string }>()).id_token;
    const p = JSON.parse(unb64url(idToken.split(".")[1])) as { aud: string; iss: string; sub: string; email: string };
    if (p.aud !== env.GOOGLE_CLIENT_ID || !["accounts.google.com", "https://accounts.google.com"].includes(p.iss)) return fail;
    const body = b64url(enc.encode(JSON.stringify({ sub: p.sub, email: p.email, exp: Date.now() + SESSION_DAYS * 864e5 })).buffer as ArrayBuffer);
    const sig = b64url(await crypto.subtle.sign("HMAC", await key(env), enc.encode(body)));
    return redirect("/account", cookie("session", `${body}.${sig}`, SESSION_DAYS * 86400), cookie("oauth_state", "", 0, "/auth"));
  }

  if (url.pathname === "/auth/signout" && req.method === "POST") {
    return new Response(null, { status: 204, headers: { "Set-Cookie": cookie("session", "", 0) } });
  }

  // deletes everything kept about the signed-in user, then signs them out
  if (url.pathname === "/api/account" && req.method === "DELETE") {
    const user = await currentUser(req, env);
    if (!user) return new Response(null, { status: 401 });
    await env.ACCOUNT.getByName(user.sub).deleteAll();
    return new Response(null, { status: 204, headers: { "Set-Cookie": cookie("session", "", 0) } });
  }

  // The email goes only to its owner, for the account page; the Google account ID never leaves the server.
  if (url.pathname === "/api/me") {
    const user = await currentUser(req, env);
    return Response.json(user ? { signedIn: true, email: user.email } : null);
  }

  return null;
}
