import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { MAX_PLAYERS, MAX_ROUNDS, badClue, type View } from "../worker/game";
import QRCode from "qrcode";
import { muted, play, playChange, setMuted } from "./sound";

const MAX_CLUES = 10;
const MAX_LAPS = 3;
const STOP = 95;

const token = () => {
  let t = localStorage.getItem("nf-token");
  if (!t) localStorage.setItem("nf-token", (t = crypto.randomUUID()));
  return t;
};

const SITE = "https://hit-ninety-five.com"; // also in public/robots.txt and sitemap.xml

function go(path: string) {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  return path;
}

type User = { signedIn: true; email: string } | null; // the email is only shown to its owner, on the account page

// Who's signed in, shared by every page: undefined until /api/me answers.
let me: User | undefined;
const meListeners = new Set<() => void>();
function setMe(u: User) {
  me = u;
  for (const f of meListeners) f();
}
fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then(setMe, () => setMe(null));

const subscribeMe = (f: () => void) => (meListeners.add(f), () => void meListeners.delete(f));
const useUser = () => useSyncExternalStore(subscribeMe, () => me);

// Confetti popped while signed in, sent to the server in batches.
let unsentPops = 0;
let popTimer: ReturnType<typeof setTimeout> | undefined;
const popListeners = new Set<() => void>();
async function flushPops() {
  clearTimeout(popTimer);
  popTimer = undefined;
  while (unsentPops) {
    const n = Math.min(unsentPops, 1000); // the server takes up to 1000 at a time
    unsentPops -= n;
    await fetch("/api/confetti", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n }), keepalive: true }).catch(() => {});
  }
}
function countPop() {
  if (!me) return;
  unsentPops++;
  for (const f of popListeners) f();
  popTimer ??= setTimeout(flushPops, 2000);
}
addEventListener("pagehide", () => void flushPops());

// Sends the signed-in user to Stripe's payment page for 500 ad-free games.
async function checkout() {
  const r = await fetch("/api/checkout", { method: "POST" }).catch(() => null);
  if (r?.ok) location.href = ((await r.json()) as { url: string }).url;
  else alert("Checkout didn’t start. Try again?");
}

export default function App() {
  const path = usePath();
  const code = path.match(/^\/r\/([A-Za-z0-9]{4})$/)?.[1]?.toUpperCase();
  // the ad ("commercial") page: only the host sees it, between creating a room (or playing again) and the lobby
  const adCode = path.match(/^\/ad\/([A-Za-z0-9]{4})$/)?.[1]?.toUpperCase();
  return (
    <>
      <Header inGame={!!code} onAccount={path === "/account"} />
      {code || adCode || path === "/signin" || path === "/subscribe" || path === "/account"
        ? <meta name="robots" content="noindex" />
        : <link rel="canonical" href={`${SITE}${path === "/privacy" ? "/privacy" : "/"}`} />}
      {code ? <RoomGate code={code} />
        : adCode ? <AdPage code={adCode} />
        : path === "/subscribe" ? <Subscribe />
        : path === "/signin" ? <SignIn />
        : path === "/account" ? <Account />
        : path === "/privacy" ? <Privacy />
        : <Landing />}
      {!code && path !== "/privacy" && <footer className="foot"><a href="/privacy" onClick={(e) => (e.preventDefault(), go("/privacy"))}>Privacy policy</a></footer>}
    </>
  );
}

function Header({ inGame, onAccount }: { inGame: boolean; onAccount: boolean }) {
  const help = useRef<HTMLDialogElement>(null);
  const user = useUser();
  const [quiet, setQuiet] = useState(muted);
  return (
    <header className="wrap top">
      <a className="brand" href="/" onClick={(e) => (e.preventDefault(), location.pathname === "/" ? (shake(e.currentTarget), dropConfetti()) : go("/"))}>
        <span className="chip">HIT</span>
        <span className="name">95</span>
      </a>
      <nav className="nav" aria-label="Main">
        <button type="button" className="linkish" onClick={() => (setMuted(!quiet), setQuiet(!quiet))}>Sound: {quiet ? "off" : "on"}</button>
        {inGame && (
          <button type="button" className="linkish" onClick={() => help.current?.showModal()}>How to play?</button>
        )}
        {user ? (
          !inGame && !onAccount && <a href="/account" onClick={(e) => (e.preventDefault(), go("/account"))}>Account</a>
        ) : (
          !inGame && <a href="/signin" onClick={(e) => (e.preventDefault(), go("/signin"))}>Sign in</a>
        )}
      </nav>
      {inGame && (
        <dialog ref={help} className="help" aria-labelledby="help-title" onClick={(e) => e.target === e.currentTarget && help.current?.close()}>
          <button type="button" className="help-x" aria-label="Close" onClick={() => help.current?.close()}>×</button>
          <div className="stack" style={{ gap: 20 }}>
            <h2 id="help-title" style={{ color: "var(--accent)", textAlign: "center" }}>How to play?</h2>
            <HowSteps />
          </div>
        </dialog>
      )}
    </header>
  );
}

/* ---------- Sign in (optional; the game never requires it) ---------- */

function SignIn() {
  const failed = new URLSearchParams(location.search).has("error");
  return (
    <main className="wrap">
      <div className="panel stack" style={{ gap: 16, maxWidth: 540, margin: "0 auto" }}>
        <h2 style={{ color: "var(--accent)" }}>Sign in</h2>
        <p>Optional. Every game works without an account.</p>
        {failed && <p className="toast" role="alert">Google sign-in didn’t finish. Try again?</p>}
        <a className="btn" href="/auth/google" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>Sign in with Google</a>
      </div>
      {/* Back home gets a panel of its own under the sign-in panel */}
      <div className="panel" style={{ maxWidth: 540, margin: "20px auto 0" }}>
        <button type="button" className="btn back leave" onClick={() => go("/")}>Back home</button>
      </div>
    </main>
  );
}

/* ---------- Account page: signed-in users only ---------- */

function Account() {
  const user = useUser();
  // each count is 0 until it comes, and when there is nothing to count
  const [games, setGames] = useState({ played: 0, won: 0, lost: 0 });
  const [popped, setPopped] = useState(0);
  const [adFree, setAdFree] = useState(0);
  useEffect(() => {
    if (user === null) go("/signin"); // not signed in
    if (!user) return;
    let stale = false;
    // back from Stripe: credit the games if that payment went through, then show the count
    const paid = new URLSearchParams(location.search).get("checkout");
    if (paid) history.replaceState(null, "", "/account");
    (paid
      ? fetch("/api/checkout/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: paid }) })
          .then((r) => (r.ok ? r : fetch("/api/adfree")))
      : fetch("/api/adfree")
    ).then((r) => (r.ok ? r.json() : null)).then((d: { adFree: number } | null) => {
      if (!stale && d) setAdFree(d.adFree);
    }, () => {});
    fetch("/api/games").then((r) => (r.ok ? r.json() : null)).then((d: typeof games | null) => {
      if (!stale && d) setGames(d);
    }, () => {});
    // send any pops still waiting first, so the total includes them
    flushPops().then(() => fetch("/api/confetti")).then((r) => (r.ok ? r.json() : null)).then((d: { popped: number } | null) => {
      if (!stale && d) setPopped(d.popped + unsentPops);
    }, () => {});
    // pops on this page count up right away
    const bump = () => setPopped((p) => p + 1);
    popListeners.add(bump);
    return () => {
      stale = true;
      popListeners.delete(bump);
    };
  }, [user]);
  const signOut = async () => {
    await flushPops();
    await fetch("/auth/signout", { method: "POST" });
    setMe(null);
    go("/");
  };
  const deleteAccount = async () => {
    if (!confirm("Delete your account? Your stats and any ad-free games left are gone for good.")) return;
    unsentPops = 0;
    const r = await fetch("/api/account", { method: "DELETE" }).catch(() => null);
    if (!r?.ok) return alert("Your account wasn’t deleted. Try again?");
    setMe(null);
    go("/");
  };
  if (!user) return null;
  return (
    <main className="wrap player-page">
      <div className="account-row">
      {/* ad-free games left, and the way to buy more; left of the email panel */}
      <div className="account-buy">
        <Step title="How Many Games?">
          You currently have <strong>{adFree.toLocaleString()}</strong> ad-free games left. To get more, click below to pay $5 for 500 games! Thank you for supporting us!
        </Step>
        <button type="button" className="btn" onClick={checkout}>Proceed to checkout</button>
      </div>
      {/* the same look as a row of the game's player panel, as wide as the email */}
      <div className="account-stack">
        <aside className="panel" aria-label="Account">
          <ul className="players">
            <li>
              <span className="nm account-email">{user.email}</span>
              <span className="pill">Email</span>
            </li>
            {/* like a player's name and score in the game */}
            {([["Games Played", games.played], ["Games Won", games.won], ["Confetti Popped", popped]] as const).map(([label, n]) => (
              <li key={label}>
                <span className="nm">{label}</span>
                <span className="sc">{n.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </aside>
        <div className="panel">
          <button type="button" className="btn back leave" onClick={signOut}>Sign out</button>
          <button type="button" className="btn back leave" onClick={deleteAccount}>Delete account</button>
        </div>
      </div>
      </div>
    </main>
  );
}

/* ---------- Ad ("commercial") page: the host only, between creating a room (or playing again) and the lobby ---------- */

function AdPage({ code }: { code: string }) {
  return (
    <main className="wrap">
      <div className="ad-page">
        <div className="panel">
          {/* 16:9, the size of a Google AdSense video ad */}
          <div className="ad-slot">video advertisement</div>
        </div>
        <button type="button" className="btn" onClick={() => go("/subscribe")}>Don’t want to see ads?</button>
        <button type="button" className="btn" onClick={() => go(`/r/${code}`)}>Continue to game</button>
      </div>
    </main>
  );
}

/* ---------- Subscription page: reached from the ad page ---------- */

function Subscribe() {
  return (
    <main className="wrap">
      <div className="ad-page subscribe">
        <Step title="Don’t like ads?">
          Thanks for playing! Advertisements help us keep the site running, but we know how obnoxious they can be
          sometimes. So, if you pay $5, you can skip all ads for the next 500 games you play!
        </Step>
        {/* buying needs an account to keep the games on: sign-in comes first, and lands on the account page */}
        {me
          ? <button type="button" className="btn" onClick={checkout}>Proceed to checkout</button>
          : <a className="btn" href="/auth/google" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>Sign in with Google</a>}
        <button type="button" className="btn back leave" onClick={() => go("/")}>Back home</button>
      </div>
    </main>
  );
}

/* ---------- Privacy policy (linked from Google's consent screen) ---------- */

function Privacy() {
  return (
    <main className="wrap" style={{ paddingBottom: "var(--section-gap)" }}>
      <article className="card privacy" style={{ maxWidth: 720, margin: "0 auto" }}>
        <h2>Privacy policy</h2>
        <p>Last updated December 14, 2026.</p>
        <h3>Signing in (optional)</h3>
        <p>
          You can play Hit 95 without an account. If you sign in with Google, we receive only your Google account ID and email
          address. We keep them in a signed cookie in your browser for up to 30 days, or until you sign out. We don't get your
          name, photo, contacts or anything else from Google.
        </p>
        <h3>Playing a game</h3>
        <p>
          The name you enter, the words you pick, and the clues and guesses you send are stored with the game room so everyone
          in the room can see them. Clues and guesses are sent to OpenRouter, an AI service, to be scored. A random ID kept in
          your browser's local storage lets you rejoin a room.
        </p>
        <h3>Ads</h3>
        <p>
          We show ads from Google AdSense. Google and its partners use cookies to serve ads based on your visits to this and
          other sites. You can turn off personalized ads in <a href="https://myadcenter.google.com">Google's ad settings</a>;
          see <a href="https://policies.google.com/technologies/partner-sites">how Google uses data from sites that use its services</a>.
        </p>
        <h3>Payments</h3>
        <p>
          If you buy ad-free games, you pay on a page run by Stripe. Stripe gets your payment details and the email you signed in
          with; we never see your card. We keep only how many ad-free games you have left. Deleting your account removes it.
        </p>
        <h3>Hosting</h3>
        <p>The site runs on Cloudflare, which may log basic request data (such as IP address) to operate and protect the service.</p>
        <h3>What we don't do</h3>
        <p>We don't sell your data.</p>
        <h3>Contact</h3>
        <p>
          Questions or deletion requests: <a href="mailto:geohuntradmin@gmail.com">geohuntradmin@gmail.com</a>
        </p>
      </article>
    </main>
  );
}

/* ---------- Rewarded ads (Google's Ad Placement API, script tag in index.html) ---------- */

const pushAd = (o: object) => ((window as { adsbygoogle?: object[] }).adsbygoogle ??= []).push(o);
const adsReady = new Promise<void>((onReady) => pushAd({ preloadAdBreaks: "on", onReady }));

/* ---------- Landing (from the design artifact) ---------- */

function Landing() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showAd, setShowAd] = useState<(() => void) | null>(null);
  // shortcut: client-side gate, and no ad (blocker, no fill) means no gate; Google has no server check for web rewarded ads
  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error(await res.text());
      go(`/ad/${(await res.json()).code}`); // the host sees the ad page first; joiners go straight to /r/
    } catch (e) {
      setErr(`Couldn't start a room: ${(e as Error).message}`);
      setBusy(false);
    }
  };
  const offerAd = () =>
    pushAd({
      type: "reward",
      name: "create-room",
      beforeReward: (show: () => void) => setShowAd(() => show),
      adDismissed: () => setErr("Watch the whole ad to create a room."),
      adViewed: create,
      adBreakDone: ({ breakStatus }: { breakStatus: string }) => {
        setShowAd(null);
        if (breakStatus === "dismissed") offerAd();
      },
    });
  useEffect(() => {
    let mounted = true;
    adsReady.then(() => mounted && offerAd());
    return () => {
      mounted = false;
    };
  }, []);
  const c = code.toUpperCase();
  // The last code the server didn't say was missing. An unreachable server counts, so joining can report it.
  const [joinable, setJoinable] = useState("");
  useEffect(() => {
    setErr("");
    setJoinable("");
    if (!/^[A-Z0-9]{4}$/.test(c)) return;
    let stale = false;
    fetch(`/api/rooms/${c}`).catch(() => null).then((res) => {
      if (stale) return;
      if (res?.status === 404) setErr(`Room ${c} does not exist.`);
      else setJoinable(c);
    });
    return () => {
      stale = true;
    };
  }, [c]);
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    const res = await fetch(`/api/rooms/${c}`).catch(() => null);
    if (res?.ok) go(`/r/${c}`);
    else setErr(res?.status === 404 ? `Room ${c} does not exist.` : "Couldn't reach the server. Try again?");
  };
  return (
    <main>
      <section className="wrap hero" id="top">
        <div className="stack" style={{ gap: 22, textAlign: "center" }}>
          <h1>
            Can you
            <br />
            hit 95?
          </h1>
          <p className="lead">
            The Dealer picks a word and gives clues. The Dealer stops giving clues once they hit 95%. The players guess the
            word!
          </p>
        </div>
        <form className="panel join" onSubmit={join}>
          <label htmlFor="code">Have a room code?</label>
          <div className="row">
            <input id="code" className="field code" placeholder="KQ7P" autoComplete="off" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn" disabled={!c || joinable !== c}>Join</button>
          </div>
          <label htmlFor="new">Don’t have a code?</label>
          <button id="new" type="button" className="btn" onClick={showAd ?? create} disabled={busy}>
            {busy ? <span className="dots">Creating</span> : showAd ? "Watch an ad to create a room" : "Create a room"}
          </button>
          {err && <p className="toast" role="alert">{err}</p>}
        </form>
      </section>

      <section id="how" className="how">
        <div className="wrap section">
          <div className="stack" style={{ gap: 12 }}>
            <h2 style={{ color: "var(--accent)", textAlign: "center" }}>How to play?</h2>
          </div>
          <HowSteps />
        </div>
      </section>
    </main>
  );
}

function HowSteps() {
  return (
    <div className="steps">
      <Step title="1: Dealer time!">The Dealer is chosen! The Dealer is given 3 words and gets to pick their favorite!</Step>
      <Step title="2: Clue time!">
        The Dealer gives clues to their word. Clue Time ends once the Dealer gives a clue that hits 95% or more OR the
        Dealer runs out of clues - they only have 10! If the Dealer runs out, they lose and each player gets 2 points!
      </Step>
      <Step title="3: Guess time!">
        If the Dealer hits 95% or more, the players have to guess the Dealer’s word. Whoever guesses right gets 2 points and
        the Dealer’s turn ends. But if nobody guesses right, the Dealer wins AND goes back to Clue Time!
      </Step>
      <Step title="Dealer bonus?">
        If nobody guesses the Dealer’s word, the Dealer’s bonus increases. If the players fail once, the Dealer gets 1
        point. If they fail twice, the Dealer gets 2 points. If they fail 3 times, the Dealer gets 3 points and the
        Dealer’s turn ends.
      </Step>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function ClueCard({ clue }: { clue: { word: string; score: number } }) {
  const hit = clue.score >= STOP;
  return (
    <li className={`clue${hit ? " hit" : ""}`}>
      <span className="w">{clue.word}</span>
      <div className="bar"><div style={{ width: `${clue.score}%` }} /></div>
      <span className="pct">{clue.score}%</span>
    </li>
  );
}

/* ---------- Room ---------- */

function RoomGate({ code }: { code: string }) {
  const [name, setName] = useState(() => localStorage.getItem("nf-name") ?? "");
  const [ready, setReady] = useState(!!name);
  if (!ready)
    return (
      <main className="wrap">
        <form
          className="panel join"
          style={{ maxWidth: 500, margin: "0 auto" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            localStorage.setItem("nf-name", name.trim());
            setReady(true);
          }}
        >
          <h2 style={{ fontSize: "clamp(16px, 5vw, 30px)", whiteSpace: "nowrap", color: "var(--accent)" }}><label htmlFor="nm" style={{ font: "inherit", color: "inherit" }}>What’s your name?</label></h2>
          <input id="nm" className="field" style={{ flex: "none" }} maxLength={13} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={!name.trim()}>Join room {code}</button>
        </form>
      </main>
    );
  return <Room code={code} name={name} onRename={() => setReady(false)} />;
}

function useRoom(code: string, name: string) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState("");
  const ws = useRef<WebSocket | null>(null);
  useEffect(() => {
    let stop = false;
    let timer = 0;
    let last: View | null = null;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${location.host}/api/rooms/${code}/ws?token=${token()}&name=${encodeURIComponent(name)}`);
      ws.current = sock;
      sock.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "state") {
          if (last) playChange(last, m.view);
          last = m.view;
          setView(m.view);
        } else if (m.t === "error") {
          play("error");
          setError(m.msg);
        } else if (m.t === "fatal") {
          play("error");
          stop = true;
          setFatal(m.msg);
        }
      };
      sock.onclose = () => {
        if (!stop) timer = window.setTimeout(connect, 1000);
      };
    };
    connect();
    // a phone may drop the socket while the tab is hidden: reconnect at once when the player comes back
    const onVisible = () => {
      if (document.visibilityState !== "visible" || stop || ws.current?.readyState === WebSocket.OPEN || ws.current?.readyState === WebSocket.CONNECTING) return;
      clearTimeout(timer);
      connect();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      ws.current?.close();
    };
  }, [code, name]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 4000);
    return () => clearTimeout(t);
  }, [error]);
  const send = (m: object) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify(m));
  return { view, error, fatal, send };
}

type Send = (m: object) => void;

function Room({ code, name, onRename }: { code: string; name: string; onRename: () => void }) {
  const { view: v, error, fatal, send } = useRoom(code, name);
  if (fatal)
    return (
      <main className="wrap">
        <div className="panel join" style={{ width: "fit-content", maxWidth: "100%", margin: "0 auto" }}>
          <h2 role="alert" style={{ fontSize: "clamp(20px, 5vw, 28px)", color: "var(--accent)" }}>{fatal}</h2>
          {/taken/.test(fatal) && <button className="btn" onClick={onRename}>Pick another name</button>}
          <button className="btn back leave" onClick={() => go("/")}>Back home</button>
        </div>
      </main>
    );
  if (!v) return <main className="wrap"><p className="muted dots">Connecting</p></main>;
  const me = v.players.find((p) => p.id === v.me)!;
  const inGame = v.phase !== "lobby" && v.phase !== "over";
  return (
    <main
      className={`wrap room${inGame ? " game" : ""}${v.phase === "lobby" ? " in-lobby" : ""}`}
      style={v.phase === "over" ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined}
    >
      <div className="stack" style={{ gap: 20 }}>
        {inGame && <Progress v={v} />}
        {v.phase === "lobby" && <Lobby v={v} send={send} />}
        {v.phase === "picking" && <Picking v={v} me={me} send={send} />}
        {(v.phase === "clues" || v.phase === "guessing" || v.phase === "roundEnd") && <Table v={v} send={send} />}
        {v.phase === "over" && <Over v={v} send={send} />}
      </div>
      {v.phase !== "over" && <Sidebar v={v} send={send} />}
      {/* phones only: the player list is below the fold there */}
      {v.phase !== "over" && <div className="pops">{v.players.map((p) => <Score key={p.id} score={p.score} name={p.name} />)}</div>}
      {error && <div className="toast" role="alert">{error}</div>}
    </main>
  );
}

const nameOf = (v: View, id: string | null) => v.players.find((p) => p.id === id)?.name ?? "?";

/** Whether the dealer's word is shown to everyone. Otherwise the dealer goes again and the word stays hidden. */
function isRevealed(v: View) {
  const round = v.rounds[v.rounds.length - 1];
  return v.phase === "roundEnd" && !!round && (round.guesses.some((g) => g.correct) || round.failed || v.rounds.length >= MAX_ROUNDS);
}

/** A player's score. New points pop up as a "+1" that drops into the number; +3 is bigger, rainbow and throws confetti.
 * With a name, it's only the pop-up: "Ann +1". */
function Score({ score, name }: { score: number; name?: string }) {
  const was = useRef(score);
  const [gain, setGain] = useState(0);
  useLayoutEffect(() => {
    if (score > was.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) setGain(score - was.current);
    was.current = score;
  }, [score]);
  const burst = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "confetti";
    document.body.append(layer);
    for (const color of CONFETTI_COLORS.slice(0, 3)) explode(layer, (r.left + r.right) / 2, (r.top + r.bottom) / 2, color);
    setTimeout(() => layer.remove(), 1000);
  };
  const plus = gain > 0 && (
    <b
      className={`gain${gain >= 3 ? " big" : ""}`}
      aria-hidden="true"
      onAnimationStart={(e) => e.animationName === "gain" && gain >= 3 && burst(e.currentTarget)}
      onAnimationEnd={() => setGain(0)}
    >
      +{gain}
    </b>
  );
  if (name) return plus && <p aria-hidden="true"><span>{name}</span>{plus}</p>;
  return <span className="sc">{score - gain /* the old score, until the new points land */}{plus}</span>;
}

function Sidebar({ v, send }: { v: View; send: Send }) {
  const isCreator = v.me === v.creatorId;
  const ranked = v.phase === "lobby" ? v.players : [...v.players].sort((a, b) => b.score - a.score);
  const myName = v.players.find((p) => p.id === v.me)?.name;
  // Once the guesses are revealed, each guesser is labeled Correct or Wrong instead of Player.
  const results = v.phase === "roundEnd" ? new Map(v.rounds[v.rounds.length - 1]?.guesses.map((g) => [g.playerId, g.correct])) : undefined;
  // The name being edited; the editor closes itself once the server accepts a new name.
  const [editFrom, setEditFrom] = useState<string | null>(null);
  const editing = editFrom !== null && editFrom === myName;
  const [draft, setDraft] = useState("");
  // Remember the name the server accepted, so the next room starts with it.
  useEffect(() => {
    if (myName) localStorage.setItem("nf-name", myName);
  }, [myName]);
  // Slide each name panel from its old place to its new one when the score order changes.
  const list = useRef<HTMLUListElement>(null);
  const tops = useRef(new WeakMap<Element, number>());
  useLayoutEffect(() => {
    const ul = list.current!;
    for (const li of ul.children as HTMLCollectionOf<HTMLElement>) {
      const top = li.offsetTop - ul.offsetTop;
      const was = tops.current.get(li) ?? top;
      tops.current.set(li, top);
      if (was !== top && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        li.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 500, easing: "ease-in-out" });
    }
  });
  return (
    <div className="stack" style={{ gap: 20 }}>
      <aside className="panel" aria-label="Players">
        {v.phase === "lobby" && <div className="panel-head"><span>{`${v.players.length}/${MAX_PLAYERS} players`}</span></div>}
        <ul className="players" ref={list}>
          {ranked.map((p) => {
            // still looking at the last game's results counts as away in the lobby
            const away = !p.connected || (v.phase === "lobby" && v.onResults.includes(p.id));
            return (
            <li key={p.id} className={away ? "off" : ""}>
              <span className="nm">
                {p.name}
                {away && " is away"}
              </span>
              {/* the host can kick anyone, in the lobby or during the game; always left of the badges */}
              {isCreator && p.id !== v.me && v.phase !== "over" && (
                <button className="btn tiny danger" aria-label={`Kick ${p.name}`} onClick={() => send({ t: "kick", id: p.id })}>Kick</button>
              )}
              {p.id === v.hostId && <span className="pill acc">Dealer</span>}
              {v.phase === "lobby" && p.id === v.creatorId && <span className="pill acc">Host</span>}
              {v.phase === "guessing" && p.id !== v.hostId && <span className="pill">{p.guessed ? "Guessed" : "Thinking"}</span>}
              {p.id !== v.hostId && results?.has(p.id) && (results.get(p.id) ? <span className="pill good">Correct</span> : <span className="pill bad">Wrong</span>)}
              {/* everyone without another label is a plain player */}
              {p.id !== v.hostId && v.phase !== "guessing" && !results?.has(p.id) && !(v.phase === "lobby" && p.id === v.creatorId) && <span className="pill">Player</span>}
              {v.phase !== "lobby" && <Score score={p.score} />}
            </li>
            );
          })}
        </ul>
        {editing ? (
          <form
            className="row"
            style={{ flexWrap: "nowrap" }}
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim() && draft.trim() !== myName) send({ t: "rename", name: draft });
              else setEditFrom(null);
            }}
          >
            <label htmlFor="rename" className="sr" style={{ position: "absolute", left: -9999 }}>New name</label>
            <input id="rename" className="field" style={{ height: 44, fontSize: 16 /* under 16, iPhones zoom in on it */ }} maxLength={13} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditFrom(null)} />
            <button className="btn small" aria-label="Save name">
              {/* drawn, chunky like Kaph's letters; the -3px undoes the button's top padding, which is for Kaph text */}
              <svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true" style={{ display: "block", margin: "-3px auto 0" }}>
                <path d="M3.5 9.5 8.5 14 18.5 4" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
              </svg>
            </button>
          </form>
        ) : (
          <button className="btn small" onClick={() => (setDraft(myName ?? ""), setEditFrom(myName ?? null))}>
            Rename
          </button>
        )}
      </aside>
      {/* Leave gets a panel of its own under the players */}
      <div className="panel">
        <button className="btn small back leave" onClick={() => (v.phase === "lobby" && send({ t: "leave" }), go("/"))}>Leave</button>
      </div>
    </div>
  );
}

function Lobby({ v, send }: { v: View; send: Send }) {
  const isCreator = v.me === v.creatorId;
  const link = `${location.origin}/r/${v.code}`;
  const away = v.players.find((p) => !p.connected || v.onResults.includes(p.id)); // still on the results counts as away
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  // The room code starts hidden as a circle per letter, so it isn't shown to anyone watching the screen until asked for.
  const [shown, setShown] = useState(false);
  const qrDialog = useRef<HTMLDialogElement>(null);
  const [qr, setQr] = useState("");
  const showQr = () => {
    if (!qr) QRCode.toDataURL(link, { width: 512, margin: 2, color: { dark: "#282800", light: "#efdfbf" } /* --card-ink on --card */ }).then(setQr);
    qrDialog.current?.showModal();
  };
  return (
    <section className="stack lobby">
      {/* sized to fit both labels, so the button doesn't change width when toggled */}
      <button className="btn" onClick={() => setShown(!shown)} aria-pressed={shown} style={{ display: "inline-grid", placeItems: "center" }}>
        <span style={{ gridArea: "1 / 1", visibility: shown ? "hidden" : undefined }} aria-hidden={shown}>Show room code</span>
        <span style={{ gridArea: "1 / 1", visibility: shown ? undefined : "hidden" }} aria-hidden={!shown}>Hide room code</span>
      </button>
      <span className="code-big">
        {/* each letter sits over a circle, in a fixed-width cell so the hidden code gives nothing away; toggling just swaps one for the other */}
        <span className={`code-text${shown ? "" : " hidden"}`} aria-hidden={!shown}>
          {[...v.code].map((c, i) => (
            <span key={i} className="code-char">
              <i className="code-dot" aria-hidden="true" />
              <b>{c}</b>
            </span>
          ))}
        </span>
      </span>
      <div className="lobby-links">
        {/* both buttons share the column evenly, and Copy link is always sized to fit both labels, so "Copied!" doesn't change the width */}
        <button className="btn" onClick={copy} aria-live="polite" style={{ display: "inline-grid", placeItems: "center" }}>
          <span style={{ gridArea: "1 / 1", visibility: copied ? "hidden" : undefined }} aria-hidden={copied}>Copy link</span>
          <span style={{ gridArea: "1 / 1", visibility: copied ? undefined : "hidden" }} aria-hidden={!copied}>Copied!</span>
        </button>
        <button className="btn" onClick={showQr}>QR code</button>
      </div>
      <dialog ref={qrDialog} className="help qr" aria-label="QR code" onClick={(e) => e.target === e.currentTarget && qrDialog.current?.close()}>
        <button type="button" className="help-x" aria-label="Close" onClick={() => qrDialog.current?.close()}>×</button>
        <div className="stack" style={{ gap: 20, alignItems: "center" }}>
          {qr && <img src={qr} alt={`QR code for ${link}`} />}
        </div>
      </dialog>
      <div className="panel lobby-rounds">
        <div className="row" role="group" aria-labelledby="laps-label">
          {isCreator && (
            <button className="btn small back" aria-label="Fewer rounds" disabled={v.laps <= 1} onClick={() => send({ t: "laps", n: v.laps - 1 })}>−</button>
          )}
          <span className="sc" style={{ fontFamily: "var(--display)", fontSize: 28, minWidth: 40, textAlign: "center" }} aria-live="polite">{v.laps}</span>
          {isCreator && (
            <button className="btn small" aria-label="More rounds" disabled={v.laps >= MAX_LAPS} onClick={() => send({ t: "laps", n: v.laps + 1 })}>+</button>
          )}
          {/* sized to fit "Rounds!" always, so the − and + buttons don't shift when it becomes "Round!" */}
          <span id="laps-label" style={{ fontSize: 28, display: "inline-grid" }}>
            <span style={{ gridArea: "1 / 1", visibility: "hidden" }} aria-hidden="true">Rounds!</span>
            <span style={{ gridArea: "1 / 1", textAlign: "left" }}>{v.laps === 1 ? "Round!" : "Rounds!"}</span>
          </span>
        </div>
      </div>
      {isCreator ? (
        <>
          {/* everyone must be here and back from the last game's results before the game can start */}
          <button className="btn" disabled={v.players.length < 2 || !!away} onClick={() => send({ t: "start" })}>Start game</button>
        </>
      ) : (
        <p className="muted dots" style={{ color: "var(--accent)", textAlign: "center", fontSize: "clamp(15px, 1.8vw, 19px)" /* as big as the gameplay "Waiting on" note */ }}>Waiting on {nameOf(v, v.creatorId)}</p>
      )}
    </section>
  );
}

function Picking({ v, me, send }: { v: View; me: View["players"][number]; send: Send }) {
  if (v.me !== v.hostId)
    return (
      <section className="panel">
        <p className="thinking"><span className="dots">{nameOf(v, v.hostId)} is thinking</span></p>
      </section>
    );
  return (
    <section className="stack" style={{ gap: 24 }}>
      <div className="pick">
        {me.words.map((w) => (
          <button key={w} onClick={() => send({ t: "pick", word: w })}>{w}</button>
        ))}
      </div>
    </section>
  );
}

/** The row over the table: rounds, dealer bonus, clues and the hidden word. */
function Progress({ v }: { v: View }) {
  const round = v.rounds[v.rounds.length - 1]; // while the dealer picks: an empty first try
  const host = v.players.find((p) => p.id === v.hostId);
  const revealed = isRevealed(v);
  return (
    <div className="progress">
      <Tally label="Rounds" at={v.lap} of={v.laps} />
      {round && <Tally label="Dealer bonus" at={v.rounds.length} of={3} />}
      {round && <Tally label="Clues" at={round.clues.length} of={MAX_CLUES} />}
      {round && (
        <div className={`secret word${revealed ? " glow" : ""}`} role="status">
          <b>{host?.hidden ?? "???"}</b>
          <span>Hidden word{revealed && " revealed"}</span>
        </div>
      )}
    </div>
  );
}

function Tally({ label, at, of }: { label: string; at: number; of: number }) {
  return (
    <div className="tally" aria-label={`${label} ${at} of ${of}`}>
      <b>{at}<small>/{of}</small></b>
      <span>{label}</span>
    </div>
  );
}

function Table({ v, send }: { v: View; send: Send }) {
  const isHost = v.me === v.hostId;
  const host = v.players.find((p) => p.id === v.hostId)!;
  const round = v.rounds[v.rounds.length - 1];
  const past = v.rounds.slice(0, -1);
  const ending = v.phase === "roundEnd";
  return (
    <section className="stack" style={{ gap: 20 }}>
      <div className="panel">
        {(round.clues.length > 0 || (v.phase === "clues" && v.busy)) && (
          <ol className="clues" aria-label="Clues this try">
            {round.clues.map((c) => <ClueCard key={c.word} clue={c} />)}
            {v.phase === "clues" && v.busy && <li className="clue empty" aria-label="Scoring a clue" />}
          </ol>
        )}
        {v.phase === "clues" && !isHost && !v.busy && round.clues.length === 0 && <p className="thinking"><span className="dots">{host.name} is thinking</span></p>}
        {v.phase === "clues" && isHost && <ClueInput v={v} hidden={host.hidden!} send={send} />}
      </div>

      {/* one panel for guessing and the results, so your guess card stays put (and slides in once) when the round ends */}
      {(v.phase === "guessing" || (ending && round.guesses.length > 0)) && (
        <div className="panel">
          {ending ? (
            <Guesses v={v} round={round} stamped />
          ) : isHost ? (
            <p className="thinking"><span className="dots">The players are thinking</span></p>
          ) : v.myGuess ? (
            <Guesses v={v} round={{ clues: [], guesses: [{ playerId: v.me, guess: v.myGuess, correct: false }] }} />
          ) : (
            <GuessInput key={v.rounds.length} busy={v.busy} send={send} />
          )}
        </div>
      )}

      {(ending || past.length > 0) && (
        <div className="table-foot">
          {ending && (isHost
            ? <button className="btn small glow" onClick={() => send({ t: "next" })}>Continue</button>
            : <p className="banner big note"><span className="dots">Waiting on {host.name}</span></p>)}
          {past.length > 0 && (
            <details>
              <summary>Previous words</summary>
              <div className="stack">
                {past.map((r, i) => ({ r, n: i + 1 })).reverse().map(({ r, n }) => (
                  <div key={n} className="stack" style={{ gap: 10 }}>
                    <p className="eyebrow" style={{ fontFamily: "var(--display)", fontWeight: 400 }}>Turn {n}</p>
                    <ol className="clues">{r.clues.map((c) => <ClueCard key={c.word} clue={c} />)}</ol>
                    <Guesses v={v} round={r} stamped />
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

/** The guess cards. Stamped (the reveal), each gets a green check if right, or a red X and a tilt if wrong. */
function Guesses({ v, round, stamped }: { v: View; round: View["rounds"][number]; stamped?: boolean }) {
  return (
    <ul className="guesses" aria-label="Guesses">
      {round.guesses.map((g) => (
        <li key={g.playerId} className={`secret${stamped ? (g.correct ? " right" : " wrong") : ""}`}>
          <b>{g.guess}</b>
          <span>{g.playerId === v.me ? "You" : nameOf(v, g.playerId)}</span>
          {stamped && (
            <svg className="stamp" viewBox="0 0 48 48" role="img" aria-label={g.correct ? "Right" : "Wrong"}>
              <path d={g.correct ? "M9 25 19 35 39 12" : "M11 11 37 37M37 11 11 37"} fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </li>
      ))}
    </ul>
  );
}

function ClueInput({ v, hidden, send }: { v: View; hidden: string; send: Send }) {
  const [w, setW] = useState("");
  const err = badClue(w, hidden, v.rounds);
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (err || v.busy) return;
        send({ t: "clue", word: w });
        setW("");
      }}
    >
      <label htmlFor="clue" className="sr" style={{ position: "absolute", left: -9999 }}>Your clue</label>
      <input id="clue" className="field" placeholder="Your clue" maxLength={40} autoComplete="off" autoFocus value={w} onChange={(e) => setW(e.target.value)} />
      <button className="btn" disabled={v.busy || !!err}>Give clue</button>
      {w.trim() && err && <p className="toast" role="status">{err}</p>}
    </form>
  );
}

function GuessInput({ busy, send }: { busy: boolean; send: Send }) {
  const [w, setW] = useState("");
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (w.trim()) send({ t: "guess", word: w });
      }}
    >
      <label htmlFor="guess" style={{ position: "absolute", left: -9999 }}>Your guess</label>
      <input id="guess" className="field" placeholder="Your guess" maxLength={40} autoComplete="off" autoFocus value={w} onChange={(e) => setW(e.target.value)} disabled={busy} />
      <button className="btn" disabled={busy || !w.trim()}>Lock in guess</button>
    </form>
  );
}

function Over({ v, send }: { v: View; send: Send }) {
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  const names = v.winners.map((id) => nameOf(v, id));
  return (
    <section className="stack" style={{ gap: 24 }}>
      <Confetti />
      <h2 style={{ fontSize: "clamp(26px, 6vw, 64px)", color: "var(--accent)", textAlign: "center" }}>{names.join(" & ")} {names.length > 1 ? "tie!" : "wins!"}</h2>
      <section className="panel" aria-label="Final scores" style={{ width: "100%", maxWidth: 440, marginInline: "auto" }}>
        <div className="panel-head" style={{ justifyContent: "center" }}><span>Final scores</span></div>
        <ul className="players">
          {ranked.map((p) => (
            <li key={p.id} className={p.connected ? "" : "off"}>
              <span className="nm">{p.name}{!p.connected && " is away"}</span>
              <span className="sc">{p.score}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="row" style={{ justifyContent: "center" }}>
        {/* the room host sees the ad page first, whose "Continue to game" brings them back to this room's lobby */}
        <button className="btn" onClick={() => (send({ t: "again" }), v.me === v.creatorId && go(`/ad/${v.code}`))}>Play again</button>
        <button className="btn back leave" onClick={() => (send({ t: "leave" }), go("/"))}>Back home</button>
      </div>
    </section>
  );
}

/** Gives the logo a quick little shake before it settles back. */
function shake(el: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate(
    { transform: ["none", "translateX(-4px) rotate(-4deg)", "translateX(4px) rotate(4deg)", "translateX(-3px) rotate(-3deg)", "translateX(3px) rotate(2deg)", "translateX(-1px) rotate(-1deg)", "none"] },
    { duration: 450, easing: "ease-out" },
  );
}

const CONFETTI_COLORS = ["#f2b33d", "#f28b6b", "#5ec2a0", "#6fa8ff", "#e58bd0", "#efdfbf"];

// The layer pieces dropped by dropConfetti fall in. Made on the first drop; it ignores the pointer like the victory layer.
let dropLayer: HTMLDivElement | null = null;

/** Drops a single piece of victory confetti from the top of the screen at a random spot. It pops when pressed, just like on the victory screen. */
function dropConfetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const layer = confettiLayer();
  const span = document.createElement("span");
  Object.assign(span.style, { left: `${Math.random() * 100}%`, animationDuration: `${9 + Math.random() * 6}s`, animationIterationCount: "1" });
  const piece = document.createElement("i");
  piece.style.background = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
  span.append(piece);
  span.onanimationend = (e) => e.target === span && span.remove();
  layer.append(span);
}

/** The layer dropped confetti falls in, made on first use. */
function confettiLayer() {
  if (!dropLayer) {
    const layer = (dropLayer = document.createElement("div"));
    layer.className = "confetti";
    layer.setAttribute("aria-hidden", "true");
    document.body.append(layer);
    addEventListener("pointerdown", (e) => popConfetti(layer, e));
  }
  return dropLayer;
}

/** Pops every unpopped piece of confetti in the layer under the press into shards. */
function popConfetti(layer: HTMLElement, e: PointerEvent) {
  if ((e.target as Element).closest("a, button, dialog")) return;
  for (const el of layer.querySelectorAll("span:not(.popped)")) {
    const piece = el.firstElementChild as HTMLElement;
    const r = piece.getBoundingClientRect();
    // up to 10px off still counts: the pieces are small and moving
    if (e.clientX > r.left - 10 && e.clientX < r.right + 10 && e.clientY > r.top - 10 && e.clientY < r.bottom + 10) {
      el.classList.add("popped");
      countPop();
      play("pop", 1 + Math.random() * 0.12); // at or a little above normal pitch
      explode(layer, (r.left + r.right) / 2, (r.top + r.bottom) / 2, piece.style.background);
    }
  }
}

/** Throws little pieces of confetti out from a point in the layer. */
function explode(layer: HTMLElement, x: number, y: number, color: string) {
  for (let i = 0; i < 14; i++) {
    const shard = document.createElement("b");
    Object.assign(shard.style, { left: `${x - 2}px`, top: `${y - 2}px`, background: color });
    layer.append(shard);
    const angle = ((i + Math.random()) / 14) * 2 * Math.PI;
    const dist = 25 + Math.random() * 40;
    shard.animate(
      { transform: ["none", `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) rotate(${Math.random() * 720}deg)`], opacity: [1, 0] },
      { duration: 500 + Math.random() * 300, easing: "ease-out", fill: "forwards" },
    ).onfinish = () => shard.remove();
  }
}

/** Falling confetti that explodes into shards when pressed. The layer ignores the pointer, so buttons under it work as usual. */
function Confetti() {
  const layer = useRef<HTMLDivElement>(null);
  const [pieces] = useState(() =>
    Array.from({ length: 40 }, (_, i) => ({
      left: `${Math.random() * 100}%`,
      background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      fall: `${9 + Math.random() * 6}s`,
      delay: `${Math.random() * 10}s`,
    })),
  );
  useEffect(() => {
    const press = (e: PointerEvent) => popConfetti(layer.current!, e);
    addEventListener("pointerdown", press);
    return () => removeEventListener("pointerdown", press);
  }, []);
  return (
    <div className="confetti" ref={layer} aria-hidden="true">
      {pieces.map((p, i) => (
        // a popped piece comes back on its next fall
        <span key={i} style={{ left: p.left, animationDuration: p.fall, animationDelay: p.delay }} onAnimationIteration={(e) => e.target === e.currentTarget && e.currentTarget.classList.remove("popped")}>
          <i style={{ background: p.background }} />
        </span>
      ))}
    </div>
  );
}
