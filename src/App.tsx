import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { View } from "../worker/game";

const MAX_CLUES = 10;
const MAX_LAPS = 10;
const STOP = 95;

const token = () => {
  let t = localStorage.getItem("nf-token");
  if (!t) localStorage.setItem("nf-token", (t = crypto.randomUUID()));
  return t;
};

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
      {code ? <RoomGate code={code} /> : path === "/signin" ? <SignIn /> : path === "/privacy" ? <Privacy /> : <Landing />}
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
        {inGame ? (
          <button type="button" className="linkish" onClick={() => help.current?.showModal()}>How to play</button>
        ) : (
          <a href="/#how">How to play</a>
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
            <h2 id="help-title" style={{ color: "var(--accent)" }}>How to play</h2>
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
      <div className="panel stack" style={{ gap: 16, maxWidth: 420, margin: "0 auto" }}>
        <h2>Sign in</h2>
        <p>Optional. Every game works without an account.</p>
        {failed && <p role="alert" style={{ color: "var(--bad)" }}>Google sign-in didn’t finish. Try again?</p>}
        <a className="btn" href="/auth/google" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>Continue with Google</a>
        <button type="button" className="btn small" onClick={() => go("/")}>Skip, just play</button>
        <a href="/privacy" onClick={(e) => (e.preventDefault(), go("/privacy"))}>Privacy policy</a>
      </div>
    </main>
  );
}

/* ---------- Privacy policy (linked from Google's consent screen) ---------- */

function Privacy() {
  return (
    <main className="wrap">
      <article className="panel stack" style={{ gap: 14, maxWidth: 720, margin: "0 auto" }}>
        <h2>Privacy policy</h2>
        <p>Last updated December 9, 2026.</p>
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
        <h3>Payments</h3>
        <p>Stripe handles all payments. We never see or store your card details. See Stripe's privacy policy for what it collects.</p>
        <h3>Hosting</h3>
        <p>The site runs on Cloudflare, which may log basic request data (such as IP address) to operate and protect the service.</p>
        <h3>What we don't do</h3>
        <p>We don't sell your data, show ads, or use tracking cookies.</p>
        <h3>Contact</h3>
        <p>
          Questions or deletion requests: <a href="mailto:geohuntradmin@gmail.com">geohuntradmin@gmail.com</a>
        </p>
      </article>
    </main>
  );
}

/* ---------- Landing (from the design artifact) ---------- */

function Landing() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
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
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (/^[A-Za-z0-9]{4}$/.test(code.trim())) go(`/r/${code.trim().toUpperCase()}`);
    else setErr("Room codes are 4 letters or digits.");
  };
  const demo: [string, number][] = [["river", 58], ["thirst", 71], ["rain", 79], ["ocean", 87], ["liquid", 96]];
  return (
    <main>
      <section className="wrap hero" id="top">
        <div className="stack" style={{ gap: 22 }}>
          <h1>
            Can you
            <br />
            hit 95?
          </h1>
          <p className="lead">
            The Dealer picks a word and gives clues. The Dealer stops giving clues once they hit a score of 95%. Trick the
            players as the Dealer or guess the word!
          </p>
          <form className="panel join" onSubmit={join}>
            <label htmlFor="code">Have a room code?</label>
            <div className="row">
              <input id="code" className="field code" placeholder="KQ7P" autoComplete="off" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn">Join</button>
            </div>
            <label htmlFor="new">Don’t have a room code?</label>
            <button id="new" type="button" className="btn" onClick={create} disabled={busy}>
              {busy ? "Starting…" : "Start a new game"}
            </button>
            {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
            {new URLSearchParams(location.search).get("tip") === "thanks" && <p role="status">Thanks for the tip!</p>}
            <button type="button" className="btn small" onClick={tip}>Tip $5</button>
          </form>
        </div>
        <div className="panel" aria-label="Example round">
          <div className="panel-head">
            <span>Example Dealer</span>
            <span>5 of 10 clues</span>
          </div>
          <div className="row" style={{ gap: 12 }}>
            <div className="secret"><b>Water</b><span>Hidden word</span></div>
          </div>
          <ol className="clues">
            {demo.map(([w, s]) => <ClueCard key={w} clue={{ word: w, score: s }} />)}
          </ol>
          <HitBanner word="Liquid" score={96} />
        </div>
      </section>

      <section id="how" className="how">
        <div className="wrap section">
          <div className="stack" style={{ gap: 12 }}>
            <h2 style={{ color: "var(--accent)" }}>How to play</h2>
          </div>
          <HowSteps />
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
      <Step n={1} title="Pick a word">The devious Dealer is given 3 words, then picks their favorite!</Step>
      <Step n={2} title="Give clues">
        As the Dealer, you’ll give clues to your word, and every clue has a score. Clues stop once one hits 95% or more
        OR the Dealer runs out of clues - they only have 10! If the Dealer runs out of clues, they lose and the players
        each get a point!
      </Step>
      <Step n={3} title="Guessing time!">
        If the Dealer doesn’t run out of clues, players have to guess the Dealer’s word. Anyone who guesses right gets a
        point, but if nobody guesses right, the Dealer gets a point, AND gets to go again, giving even more clues!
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
          <tr><td>If your guess is correct you get…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer runs out of clues, every player gets…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer tricks everyone on round 1, they get…</td><td>+1 point!</td></tr>
          <tr><td>If the Dealer tricks everyone on round 2, they get…</td><td>+2 points!</td></tr>
          <tr><td style={{ border: 0 }}>If the Dealer tricks everyone on round 3, they get…</td><td style={{ border: 0 }}>+3 points!</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function HitBanner({ word, score, prompt = true }: { word: string; score: number; prompt?: boolean }) {
  return (
    <div className="banner big" role="status" style={{ flexDirection: "column", textAlign: "center", gap: 2, background: "none", padding: 0, color: "var(--accent)" }}>
      <span style={{ fontSize: "1.5em", lineHeight: 1.05 }}>{word} hit {score}%!</span>
      {prompt && <span style={{ fontSize: "0.8em", letterSpacing: "0.08em" }}>Write your guess!</span>}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="card">
      <span className="n">{n}</span>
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
          style={{ maxWidth: 520 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            localStorage.setItem("nf-name", name.trim());
            setReady(true);
          }}
        >
          <p className="eyebrow">Room {code}</p>
          <h2 style={{ fontSize: 32 }}>What should we call you?</h2>
          <label htmlFor="nm">Your name</label>
          <input id="nm" className="field" maxLength={20} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn">Join room</button>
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
      <main className="wrap stack" style={{ maxWidth: 640 }}>
        <div className="banner bad" role="alert">{fatal}</div>
        <div className="row">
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
      <div className="panel-head"><span>Room {v.code}</span><span>{v.players.length} players</span></div>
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
      <p className="muted">2 to 10 players. {v.players.length < 2 ? `Need ${2 - v.players.length} more.` : "Ready when you are."}</p>
      <div className="stack" style={{ gap: 8 }}>
        <span id="laps-label" style={{ fontSize: 14, fontWeight: 600 }}>Laps around the table</span>
        <div className="row" role="group" aria-labelledby="laps-label">
          {isCreator && (
            <button className="btn small" aria-label="Fewer laps" disabled={v.laps <= 1} onClick={() => send({ t: "laps", n: v.laps - 1 })}>−</button>
          )}
          <span className="sc" style={{ fontFamily: "var(--display)", fontSize: 28, minWidth: 40, textAlign: "center" }} aria-live="polite">{v.laps}</span>
          {isCreator && (
            <button className="btn small" aria-label="More laps" disabled={v.laps >= MAX_LAPS} onClick={() => send({ t: "laps", n: v.laps + 1 })}>+</button>
          )}
        </div>
        <p className="muted" style={{ fontSize: 14 }}>
          Each lap, everyone deals once with a fresh set of words. Scores carry over between laps.
        </p>
      </div>
      <div className="row">
        {isCreator ? (
          <button className="btn" disabled={v.players.length < 2} onClick={() => send({ t: "start" })}>Start game</button>
        ) : (
          <p className="muted">Waiting for {nameOf(v, v.creatorId)} to start…</p>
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
  const last = round.clues[round.clues.length - 1];
  const found = round.guesses.some((g) => g.correct);
  const turnOver = v.phase === "roundEnd" && (found || round.failed || v.rounds.length >= 3);
  const isLastTurn = v.turn >= v.order.length - 1 && v.lap >= v.laps;
  const nextHost = v.order[(v.turn + 1) % v.order.length];
  return (
    <section className="stack" style={{ gap: 20 }}>
      <div className="panel">
        <div className="panel-head">
          <span>{isHost ? "You deal" : `${host.name} deals`}</span>
          <span>{round.clues.length} of {MAX_CLUES} clues</span>
        </div>
        {isHost && (
          <div className="row" style={{ gap: 12 }}>
            <div className="secret">
              <b>{host.hidden}</b>
              <span>Hidden word</span>
            </div>
          </div>
        )}
        <ol className="clues" aria-label="Clues this round">
          {round.clues.map((c) => <ClueCard key={c.word} clue={c} />)}
          {v.phase === "clues" && v.busy && <li className="clue empty"><span className="muted dots">Scoring</span></li>}
        </ol>

        {v.phase === "clues" && isHost && <ClueInput disabled={v.busy} send={send} />}
        {v.phase === "clues" && !isHost && <div className="banner big note">{v.busy ? <span className="dots">Scoring a clue</span> : `Waiting for ${host.name}’s next clue…`}</div>}
        {v.phase === "guessing" && last && (
          <HitBanner word={last.word} score={last.score} prompt={!isHost} />
        )}
        {v.phase === "guessing" && !isHost && <GuessInput key={v.rounds.length} done={me.guessed} busy={v.busy} send={send} />}
        {v.phase === "guessing" && (isHost || me.guessed) && v.busy && <p className="muted dots">Checking guesses</p>}

        {v.phase === "roundEnd" && (
          <div className="stack" style={{ gap: 12 }}>
            {found && (
              <div className="banner big" role="status" style={{ flexDirection: "column", textAlign: "center", background: "none", padding: "20px 0", color: "var(--accent)" }}>
                <span>The word was</span>
                <span style={{ fontSize: "1.6em", lineHeight: 1 }}>{host.hidden}!</span>
                <Points v={v} ids={round.guesses.filter((g) => g.correct).map((g) => g.playerId)} pts={1} />
              </div>
            )}
            {!found && (
              <div className="banner big" role="status" style={{ flexDirection: "column", textAlign: "center", background: "none", padding: "20px 0", color: "var(--accent)" }}>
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
    <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "4px 24px", marginTop: 10, color: "#fff" }}>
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
      <input id="clue" className="field" placeholder="A noun clue" maxLength={40} autoComplete="off" autoFocus value={w} onChange={(e) => setW(e.target.value)} />
      <button className="btn" disabled={disabled}>Give clue</button>
    </form>
  );
}

function GuessInput({ done, busy, send }: { done: boolean; busy: boolean; send: Send }) {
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
      <button className="btn" disabled={busy}>{done ? "Change guess" : "Lock in guess"}</button>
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
