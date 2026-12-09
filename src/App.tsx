import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MAX_PLAYERS, MAX_TARGET, clueTotal, type View } from "../worker/game";

const MAX_CLUES = 10;
const MAX_LAPS = 10;

const token = () => {
  let t = localStorage.getItem("nf-token");
  if (!t) localStorage.setItem("nf-token", (t = crypto.randomUUID()));
  return t;
};

const SITE = "https://hit-ninety-five.com"; // also in public/robots.txt and sitemap.xml

function go(path: string) {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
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

type User = { email: string } | null;

export default function App() {
  const path = usePath();
  const code = path.match(/^\/r\/([A-Za-z0-9]{4})$/)?.[1]?.toUpperCase();
  return (
    <>
      <Header inGame={!!code} />
      {code || path === "/signin"
        ? <meta name="robots" content="noindex" />
        : <link rel="canonical" href={`${SITE}${path === "/privacy" ? "/privacy" : "/"}`} />}
      {code ? <RoomGate code={code} /> : path === "/signin" ? <SignIn /> : path === "/privacy" ? <Privacy /> : <Landing />}
      {!code && <footer className="foot"><a href="/privacy">Privacy policy</a></footer>}
    </>
  );
}

function Header({ inGame }: { inGame: boolean }) {
  const help = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<User>(null);
  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then(setUser, () => {});
  }, []);
  const signOut = async () => {
    await fetch("/auth/signout", { method: "POST" });
    setUser(null);
  };
  return (
    <header className="wrap top">
      <a className="brand" href="/" onClick={(e) => (e.preventDefault(), go("/"))}>
        <span className="chip">HIT</span>
        <span className="name">95</span>
      </a>
      <nav className="nav" aria-label="Main">
        {inGame && (
          <button type="button" className="linkish" onClick={() => help.current?.showModal()}>How to play?</button>
        )}
        {user ? (
          <>
            <span>{user.email}</span>
            <button type="button" className="linkish" onClick={signOut}>Sign out</button>
          </>
        ) : (
          !inGame && <a href="/signin" onClick={(e) => (e.preventDefault(), go("/signin"))}>Sign in</a>
        )}
      </nav>
      {inGame && (
        <dialog ref={help} className="help" aria-labelledby="help-title" onClick={(e) => e.target === e.currentTarget && help.current?.close()}>
          <button type="button" className="help-x" aria-label="Close" onClick={() => help.current?.close()}>×</button>
          <div className="stack" style={{ gap: 20 }}>
            <h2 id="help-title" style={{ color: "var(--accent)" }}>How to play?</h2>
            <HowSteps />
            <ScoreSheet />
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
        {failed && <p role="alert" style={{ color: "var(--bad)" }}>Google sign-in didn’t finish. Try again?</p>}
        <a className="btn" href="/auth/google" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>Continue with Google</a>
        <button type="button" className="btn small" onClick={() => go("/")}>Back home</button>
      </div>
    </main>
  );
}

/* ---------- Privacy policy (linked from Google's consent screen) ---------- */

function Privacy() {
  return (
    <main className="wrap">
      <article className="panel stack" style={{ gap: 14, maxWidth: 720, margin: "0 auto" }}>
        <h2 style={{ color: "var(--accent)" }}>Privacy policy</h2>
        <p>Last updated December 9, 2026.</p>
        <h3 style={{ color: "var(--accent)" }}>Signing in (optional)</h3>
        <p>
          You can play Hit 95 without an account. If you sign in with Google, we receive only your Google account ID and email
          address. We keep them in a signed cookie in your browser for up to 30 days, or until you sign out. We don't get your
          name, photo, contacts or anything else from Google.
        </p>
        <h3 style={{ color: "var(--accent)" }}>Playing a game</h3>
        <p>
          The name you enter, the words you pick, and the clues and guesses you send are stored with the game room so everyone
          in the room can see them. Clues and guesses are sent to OpenRouter, an AI service, to be scored. A random ID kept in
          your browser's local storage lets you rejoin a room.
        </p>
        <h3 style={{ color: "var(--accent)" }}>Payments</h3>
        <p>Stripe handles all payments. We never see or store your card details. See Stripe's privacy policy for what it collects.</p>
        <h3 style={{ color: "var(--accent)" }}>Ads</h3>
        <p>
          We show ads from Google AdSense. Google and its partners use cookies to serve ads based on your visits to this and
          other sites. You can turn off personalized ads in <a href="https://myadcenter.google.com">Google's ad settings</a>;
          see <a href="https://policies.google.com/technologies/partner-sites">how Google uses data from sites that use its services</a>.
        </p>
        <h3 style={{ color: "var(--accent)" }}>Hosting</h3>
        <p>The site runs on Cloudflare, which may log basic request data (such as IP address) to operate and protect the service.</p>
        <h3 style={{ color: "var(--accent)" }}>What we don't do</h3>
        <p>We don't sell your data.</p>
        <h3 style={{ color: "var(--accent)" }}>Contact</h3>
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
      go(`/r/${(await res.json()).code}`);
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
  const tip = async () => {
    setErr("");
    try {
      const res = await fetch("/api/checkout", { method: "POST" });
      if (!res.ok) throw new Error(await res.text());
      location.href = (await res.json()).url;
    } catch (e) {
      setErr(`Couldn't open checkout: ${(e as Error).message}`);
    }
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(c)) return setErr("Room codes are 4 letters or digits.");
    setErr("");
    const res = await fetch(`/api/rooms/${c}`).catch(() => null);
    if (res?.ok) go(`/r/${c}`);
    else setErr(res?.status === 404 ? `Room ${c} does not exist.` : "Couldn't reach the server. Try again?");
  };
  const demo: [string, number][] = [["sky", 62], ["animal", 72], ["cold", 77], ["ocean", 94], ["liquid", 99]];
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
            The Dealer picks a word and gives clues. Once the clue scores add up to the target, the players guess the
            word!
          </p>
        </div>
        <form className="panel join" onSubmit={join}>
          <label htmlFor="code">Have a room code?</label>
          <div className="row">
            <input id="code" className="field code" placeholder="KQ7P" autoComplete="off" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn">Join</button>
          </div>
          <label htmlFor="new">Don’t have a code?</label>
          <button id="new" type="button" className="btn" onClick={showAd ?? create} disabled={busy}>
            {busy ? "Creating…" : showAd ? "Watch an ad to create a room" : "Create a room"}
          </button>
          {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
          {new URLSearchParams(location.search).get("tip") === "thanks" && <p role="status">Thanks for the tip!</p>}
          <button type="button" className="btn small" onClick={tip}>Tip $5</button>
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

      <section className="wrap" style={{ paddingBottom: "var(--section-gap)" }}>
        <div className="panel" aria-label="Example round">
          <div className="panel-head">
            <span>Example Dealer</span>
            <span>404/400 · 5/10 clues</span>
          </div>
          <div className="clues">
            <div className="secret"><b>Water</b><span>Hidden word</span></div>
          </div>
          <ol className="clues">
            {demo.map(([w, s]) => <ClueCard key={w} clue={{ word: w, score: s }} />)}
          </ol>
          <HitBanner total={404} />
        </div>
      </section>

      <section id="scoring" className="wrap scoring">
        <ScoreSheet />
      </section>

    </main>
  );
}

function HowSteps() {
  return (
    <div className="steps">
      <Step n={1} title="Pick a word!">The devious Dealer is given 3 words and picks their favorite!</Step>
      <Step n={2} title="Clue time!">
        The Dealer gives clues to their word. Each clue's score is added to the total. Clue Time ends once the
        total reaches the target score OR the Dealer runs out of clues - they only have 10! If the Dealer runs out, they lose and each player gets a point!
      </Step>
      <Step n={3} title="Guess time!">
        If the Dealer reaches the target score, the players have to guess the Dealer’s word. Whoever guesses right gets a point,
        but if nobody guesses right, the Dealer gets a point AND goes back to Clue Time!
      </Step>
      <Step n={4} title="Switcheroo!">
        Once the Dealer’s turn ends, a new Dealer is chosen. Have fun and trick your friends!
      </Step>
    </div>
  );
}

function ScoreSheet() {
  return (
    <div className="sheet">
      <table>
        <caption>Score sheet</caption>
        <tbody>
          <tr><td>If your guess is correct, you get…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer loses, all players get…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer wins round 1, they get…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer wins round 2, they get…</td><td>+2 points!</td></tr>
          <tr><td style={{ border: 0 }}>If the Dealer wins round 3, they get…</td><td style={{ border: 0 }}>+3 points!</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function HitBanner({ total, prompt = true }: { total: number; prompt?: boolean }) {
  return (
    <div className="banner big" role="status" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2, background: "none", padding: 0, color: "var(--accent)" }}>
      <span style={{ fontSize: "1.5em", lineHeight: 1.05 }}>Clues hit {total}!</span>
      {prompt && <span style={{ fontSize: "0.8em", letterSpacing: "0.08em" }}>Write your guess!</span>}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="card">
      <h3>{n}: {title}</h3>
      <p>{children}</p>
    </div>
  );
}

function ClueCard({ clue }: { clue: { word: string; score: number } }) {
  return (
    <li className="clue">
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
          <h2 style={{ fontSize: "clamp(20px, 6vw, 32px)", whiteSpace: "nowrap", color: "var(--accent)" }}><label htmlFor="nm" style={{ font: "inherit", color: "inherit" }}>What’s your name?</label></h2>
          <input id="nm" className="field" style={{ flex: "none" }} maxLength={20} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn">Join room {code}</button>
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
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${location.host}/api/rooms/${code}/ws?token=${token()}&name=${encodeURIComponent(name)}`);
      ws.current = sock;
      sock.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "state") setView(m.view);
        else if (m.t === "error") setError(m.msg);
        else if (m.t === "fatal") {
          stop = true;
          setFatal(m.msg);
        }
      };
      sock.onclose = () => {
        if (!stop) timer = window.setTimeout(connect, 1000);
      };
    };
    connect();
    return () => {
      stop = true;
      clearTimeout(timer);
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
          <button className="btn" onClick={() => go("/")}>Back home</button>
        </div>
      </main>
    );
  if (!v) return <main className="wrap"><p className="muted dots">Connecting</p></main>;
  const me = v.players.find((p) => p.id === v.me)!;
  return (
    <main
      className="wrap room"
      style={v.phase === "over" ? { gridTemplateColumns: "1fr" } : undefined}
    >
      {v.phase !== "lobby" && v.phase !== "over" && (
        <div style={{ gridColumn: "1 / -1" }}>
          <Progress v={v} round={v.phase === "picking" ? undefined : v.rounds.length} />
        </div>
      )}
      <div className="stack" style={{ gap: 24 }}>
        {v.phase === "lobby" && <Lobby v={v} send={send} />}
        {v.phase === "picking" && <Picking v={v} me={me} send={send} />}
        {(v.phase === "clues" || v.phase === "guessing" || v.phase === "roundEnd") && <Table v={v} send={send} />}
        {v.phase === "over" && <Over v={v} send={send} />}
      </div>
      {v.phase !== "over" && <Sidebar v={v} send={send} />}
      {error && <div className="toast" role="alert">{error}</div>}
    </main>
  );
}

const nameOf = (v: View, id: string | null) => v.players.find((p) => p.id === id)?.name ?? "?";

function Sidebar({ v, send }: { v: View; send: Send }) {
  const isCreator = v.me === v.creatorId;
  const hostGone = v.hostId && !v.players.find((p) => p.id === v.hostId)?.connected;
  const ranked = v.phase === "lobby" ? v.players : [...v.players].sort((a, b) => b.score - a.score);
  const myName = v.players.find((p) => p.id === v.me)?.name;
  // The name being edited; the editor closes itself once the server accepts a new name.
  const [editFrom, setEditFrom] = useState<string | null>(null);
  const editing = editFrom !== null && editFrom === myName;
  const [draft, setDraft] = useState("");
  // Remember the name the server accepted, so the next room starts with it.
  useEffect(() => {
    if (myName) localStorage.setItem("nf-name", myName);
  }, [myName]);
  return (
    <aside className="panel" aria-label="Players">
      <div className="panel-head"><span>Room {v.code}</span><span>{v.players.length}/{MAX_PLAYERS} players</span></div>
      <ul className="players">
        {ranked.map((p) => (
          <li key={p.id} className={p.connected ? "" : "off"}>
            <span className="nm">
              {p.name}
              {!p.connected && " · away"}
            </span>
            {p.id === v.hostId && <span className="pill acc">Dealer</span>}
            {v.phase === "lobby" && p.id === v.creatorId && <span className="pill">Creator</span>}
            {v.phase === "guessing" && p.id !== v.hostId && <span className="pill">{p.guessed ? "Guessed" : "Thinking"}</span>}
            {v.phase !== "lobby" && <span className="sc">{p.score}</span>}
          </li>
        ))}
      </ul>
      {editing ? (
        <form
          className="row"
          style={{ gap: 6 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() && draft.trim() !== myName) send({ t: "rename", name: draft });
            else setEditFrom(null);
          }}
        >
          <label htmlFor="rename" className="sr" style={{ position: "absolute", left: -9999 }}>New name</label>
          <input id="rename" className="field" style={{ height: 44, fontSize: 15 }} maxLength={20} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditFrom(null)} />
          <button className="btn small">Save</button>
        </form>
      ) : (
        <button className="btn small" onClick={() => (setDraft(myName ?? ""), setEditFrom(myName ?? null))}>
          Rename
        </button>
      )}
      {isCreator && hostGone && (
        <button className="btn small" onClick={() => send({ t: "skip" })}>
          Skip absent dealer’s turn
        </button>
      )}
    </aside>
  );
}

function Lobby({ v, send }: { v: View; send: Send }) {
  const isCreator = v.me === v.creatorId;
  const link = `${location.origin}/r/${v.code}`;
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return (
    <section className="stack lobby" style={{ gap: 24 }}>
      <div className="row" style={{ gap: 20 }}>
        <span className="code-big">{v.code}</span>
        <button className="btn" onClick={copy} aria-live="polite">{copied ? "Copied!" : "Copy link"}</button>
      </div>
      <div className="row" role="group" aria-labelledby="laps-label">
        {isCreator && (
          <button className="btn small" aria-label="Fewer laps" disabled={v.laps <= 1} onClick={() => send({ t: "laps", n: v.laps - 1 })}>−</button>
        )}
        <span className="sc" style={{ fontFamily: "var(--display)", fontSize: 28, minWidth: 40, textAlign: "center" }} aria-live="polite">{v.laps}</span>
        {isCreator && (
          <button className="btn small" aria-label="More laps" disabled={v.laps >= MAX_LAPS} onClick={() => send({ t: "laps", n: v.laps + 1 })}>+</button>
        )}
        <span id="laps-label" style={{ fontSize: 28 }}>Laps around the table!</span>
      </div>
      <div className="row" role="group" aria-labelledby="target-label">
        {isCreator ? (
          <>
            {[100, 400].map((n) => (
              <button key={n} className="btn small" disabled={v.target === n} onClick={() => send({ t: "target", n })}>{n}</button>
            ))}
            <input
              key={v.target}
              className="field"
              style={{ flex: "0 0 110px", height: 44 }}
              type="number"
              required
              min={1}
              max={MAX_TARGET}
              aria-labelledby="target-label"
              defaultValue={v.target}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={(e) => {
                if (!e.target.checkValidity()) e.target.value = String(v.target);
                else if (Number(e.target.value) !== v.target) send({ t: "target", n: Number(e.target.value) });
              }}
            />
          </>
        ) : (
          <span className="sc" style={{ fontFamily: "var(--display)", fontSize: 28, minWidth: 40, textAlign: "center" }} aria-live="polite">{v.target}</span>
        )}
        <span id="target-label" style={{ fontSize: 28 }}>Target score!</span>
      </div>
      <div className="row">
        {isCreator ? (
          <button className="btn" disabled={v.players.length < 2} onClick={() => send({ t: "start" })}>Start game</button>
        ) : (
          <p className="muted dots">Waiting for {nameOf(v, v.creatorId)} to start</p>
        )}
        <button className="btn small" onClick={() => (send({ t: "leave" }), go("/"))}>Leave</button>
      </div>
    </section>
  );
}

function Picking({ v, me, send }: { v: View; me: View["players"][number]; send: Send }) {
  if (v.me !== v.hostId)
    return (
      <section className="stack" style={{ gap: 24 }}>
        <h2 style={{ fontSize: "clamp(32px, 4.5vw, 48px)", color: "var(--accent)" }}>{nameOf(v, v.hostId)} is dealing</h2>
        <p className="banner big note dots">They’re picking a hidden word</p>
      </section>
    );
  return (
    <section className="stack" style={{ gap: 24 }}>
      <h2 style={{ fontSize: "clamp(32px, 4.5vw, 48px)", color: "var(--accent)" }}>Choose one</h2>
      <div className="pick">
        {me.words.map((w) => (
          <button key={w} onClick={() => send({ t: "pick", word: w })}>{w}</button>
        ))}
      </div>
    </section>
  );
}

function Progress({ v, round }: { v: View; round?: number }) {
  return (
    <div className="progress">
      {v.laps > 1 && <Tally label="Lap" at={v.lap} of={v.laps} />}
      <Tally label="Turn" at={v.turn + 1} of={v.order.length} />
      {round && <Tally label="Round" at={round} of={3} />}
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
  const me = v.players.find((p) => p.id === v.me)!;
  const host = v.players.find((p) => p.id === v.hostId)!;
  const round = v.rounds[v.rounds.length - 1];
  const past = v.rounds.slice(0, -1);
  const total = clueTotal(round);
  const found = round.guesses.some((g) => g.correct);
  const turnOver = v.phase === "roundEnd" && (found || round.failed || v.rounds.length >= 3);
  const isLastTurn = v.turn >= v.order.length - 1 && v.lap >= v.laps;
  const nextHost = v.order[(v.turn + 1) % v.order.length];
  return (
    <section className="stack" style={{ gap: 20 }}>
      <div className="panel">
        <div className="panel-head">
          <span>{isHost ? "You deal" : `${host.name} deals`}</span>
          <span>{total}/{v.target} · {round.clues.length}/{MAX_CLUES} clues</span>
        </div>
        <div className="clues">
          <div className="secret" role="status">
            <b>{host.hidden ?? "???"}</b>
            <span>Hidden word</span>
          </div>
        </div>
        <ol className="clues" aria-label="Clues this round">
          {round.clues.map((c) => <ClueCard key={c.word} clue={c} />)}
          {v.phase === "clues" && v.busy && <li className="clue empty"><span className="muted dots">Scoring</span></li>}
        </ol>

        {v.phase === "clues" && isHost && <ClueInput disabled={v.busy} send={send} />}
        {v.phase === "clues" && !isHost && <div className="banner big note">{v.busy ? <span className="dots">Scoring a clue</span> : <span className="dots">Waiting for {host.name}’s next clue</span>}</div>}
        {v.phase === "guessing" && (
          <HitBanner total={total} prompt={!isHost && !me.guessed} />
        )}
        {v.phase === "guessing" && !isHost && (v.myGuess ? (
          <div role="status">
            <ul className="guesses">
              <li>
                <span className="who">You guessed</span>
                <span className="what">{v.myGuess}</span>
              </li>
            </ul>
          </div>
        ) : (
          <GuessInput key={v.rounds.length} busy={v.busy} send={send} />
        ))}
        {v.phase === "guessing" && (isHost || me.guessed) && v.busy && <p className="muted dots">Checking guesses</p>}

        {v.phase === "roundEnd" && (
          <div className="stack" style={{ gap: 12 }}>
            {found && (
              <div className="banner big" role="status" style={{ flexDirection: "column", alignItems: "flex-start", background: "none", padding: "20px 0", color: "var(--accent)" }}>
                <Points v={v} ids={round.guesses.filter((g) => g.correct).map((g) => g.playerId)} pts={1} />
              </div>
            )}
            {!found && (
              <div className="banner big" role="status" style={{ flexDirection: "column", alignItems: "flex-start", background: "none", padding: "20px 0", color: "var(--accent)" }}>
                {round.failed
                  ? (
                    <>
                      <span style={{ fontSize: "1.6em", lineHeight: 1 }}>Out of clues!</span>
                      <Points v={v} ids={v.players.filter((p) => p.id !== v.hostId).map((p) => p.id)} pts={1} />
                    </>
                  )
                  : (
                    <>
                      <span style={{ fontSize: "1.6em", lineHeight: 1 }}>Nobody found it!</span>
                      <Points v={v} ids={[host.id]} pts={v.rounds.length} />
                    </>
                  )}
              </div>
            )}
            <Guesses v={v} round={round} />
            <div>
              {!isHost ? (
                <p className="banner big note dots">Waiting for {host.name} to continue</p>
              ) : (
              <button className="btn" onClick={() => send({ t: "next" })}>
                {!turnOver ? `Start round ${v.rounds.length + 1}` : isLastTurn ? "See final scores" : v.turn >= v.order.length - 1 ? `Lap ${v.lap + 1}: ${nameOf(v, nextHost)} deals` : `Next dealer: ${nameOf(v, nextHost)}`}
              </button>
              )}
            </div>
          </div>
        )}
      </div>

      {past.length > 0 && (
        <details>
          <summary>Earlier rounds this turn</summary>
          <div className="stack">
            {past.map((r, i) => ({ r, n: i + 1 })).reverse().map(({ r, n }) => (
              <div key={n} className="stack" style={{ gap: 10 }}>
                <p className="eyebrow" style={{ fontSize: 12 }}>Round {n}</p>
                <ol className="clues">{r.clues.map((c) => <ClueCard key={c.word} clue={c} />)}</ol>
                <Guesses v={v} round={r} />
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

/** Who scored this round, e.g. "EVAN +1", in white under the yellow result. */
function Points({ v, ids, pts }: { v: View; ids: string[]; pts: number }) {
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 24px", marginTop: 10, color: "var(--ink)" }}>
      {ids.map((id) => (
        <span key={id}>{id === v.me ? "You" : nameOf(v, id)} +{pts}</span>
      ))}
    </span>
  );
}

function Guesses({ v, round }: { v: View; round: View["rounds"][number] }) {
  return (
    <ul className="guesses" aria-label="Guesses">
      {round.guesses.map((g) => (
        <li key={g.playerId} className={g.correct ? "ok" : ""}>
          <span className="who">{g.playerId === v.me ? "You" : nameOf(v, g.playerId)}</span>
          <span className="what">{g.guess}</span>
        </li>
      ))}
    </ul>
  );
}

function ClueInput({ disabled, send }: { disabled: boolean; send: Send }) {
  const [w, setW] = useState("");
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (!w.trim() || disabled) return;
        send({ t: "clue", word: w });
        setW("");
      }}
    >
      <label htmlFor="clue" className="sr" style={{ position: "absolute", left: -9999 }}>Your clue</label>
      <input id="clue" className="field" placeholder="Your clue" maxLength={40} autoComplete="off" autoFocus value={w} onChange={(e) => setW(e.target.value)} />
      <button className="btn" disabled={disabled}>Give clue</button>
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
      <button className="btn" disabled={busy}>Lock in guess</button>
    </form>
  );
}

function Over({ v, send }: { v: View; send: Send }) {
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  const names = v.winners.map((id) => nameOf(v, id));
  return (
    <section className="stack" style={{ gap: 24 }}>
      <h2 style={{ fontSize: "clamp(36px, 6vw, 64px)", color: "var(--accent)" }}>{names.join(" & ")} {names.length > 1 ? "tie!" : "wins!"}</h2>
      <div className="sheet" style={{ transform: "none" }}>
        <table>
          <caption>Final scores</caption>
          <tbody>
            {ranked.map((p) => (
              <tr key={p.id}><td>{p.name}</td><td>{p.score}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn" onClick={() => send({ t: "again" })}>Play again</button>
        <button className="btn" onClick={() => go("/")}>Back home</button>
      </div>
    </section>
  );
}
