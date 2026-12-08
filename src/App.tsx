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

export default function App() {
  const code = usePath().match(/^\/r\/([A-Za-z0-9]{4})$/)?.[1]?.toUpperCase();
  return (
    <>
      <Header />
      {code ? <RoomGate code={code} /> : <Landing />}
    </>
  );
}

function Header() {
  return (
    <header className="wrap top">
      <a className="brand" href="/" onClick={(e) => (e.preventDefault(), go("/"))}>
        <span className="chip">HIT</span>
        <span className="name">95</span>
      </a>
      <nav className="nav" aria-label="Main">
        <a href="/#how">How to play</a>
        <a href="/#scoring">Scoring</a>
      </nav>
    </header>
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
            The host picks a word, then they give clues. Each clue is given a % score. If a clue hits 95% or more, the
            host stops giving clues. The host wins by tricking the players, and the players win by guessing the word!
          </p>
          <form className="join" onSubmit={join}>
            <label htmlFor="code">Have a room code?</label>
            <div className="row">
              <input id="code" className="field code" placeholder="KQ7P" autoComplete="off" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn ghost">Join</button>
            </div>
            <label htmlFor="new">Don’t have a room code?</label>
            <button id="new" type="button" className="btn" style={{ height: 64, fontSize: 26 }} onClick={create} disabled={busy}>
              {busy ? "Starting…" : "Start a new game"}
            </button>
            {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
          </form>
        </div>
        <div className="panel" aria-label="Example round">
          <div className="panel-head">
            <span>Example</span>
            <span>5 of 10 clues</span>
          </div>
          <div className="row" style={{ gap: 12 }}>
            <div className="secret"><b>Water</b><span>Hidden word</span></div>
          </div>
          <p className="panel-note">If a clue hits 95%, the host stops giving clues!</p>
          <ol className="clues">
            {demo.map(([w, s]) => <ClueCard key={w} clue={{ word: w, score: s }} />)}
          </ol>
          <div className="banner big">Liquid hit 96%, write your guess!</div>
        </div>
      </section>

      <section id="how" className="how">
        <div className="wrap section">
          <div className="stack" style={{ gap: 12 }}>
            <p className="eyebrow">How to play</p>
            <h2>Everyone hosts once</h2>
            <p className="lead" style={{ maxWidth: "40em", fontSize: 17 }}>
              Each player is dealt 3 nouns and secretly picks one as their hidden word. Players take turns as host in a
              random order. A turn lasts up to 3 rounds.
            </p>
          </div>
          <div className="steps">
            <Step n={1} title="Pick your word">You’re dealt 3 nouns. Choose one to hide. Nobody else sees it.</Step>
            <Step n={2} title="Give clues">
              Up to 10 nouns, one at a time, that don’t contain your word. Everyone sees each clue’s score. Clues stop at
              the first one scoring 95% or more. If none does in 10, the host scores nothing, everyone else gets a point and the turn passes.
            </Step>
            <Step n={3} title="Everyone guesses">
              Players write a guess, then reveal together. Anyone right scores and the turn passes. If nobody gets it,
              the host scores and a new round begins with fresh clues.
            </Step>
          </div>
          <div className="row" style={{ gap: 20, alignItems: "stretch" }}>
            <div className="stack" style={{ flex: "1 1 280px", gap: 8 }}>
              <h3 style={{ fontSize: 20 }}>How the AI scores a clue</h3>
              <p className="muted">Each clue gets a similarity percentage from three signals:</p>
            </div>
            <ul className="signals" style={{ flex: "2 1 480px" }}>
              <li><strong>Meaning</strong><span className="muted">How much the words’ definitions and concepts overlap.</span></li>
              <li><strong>Co-occurrence</strong><span className="muted">How often the two words appear together in text.</span></li>
              <li><strong>Relationship</strong><span className="muted">How the two words are connected to each other.</span></li>
            </ul>
          </div>
        </div>
      </section>

      <section id="scoring" className="wrap scoring">
        <div className="stack" style={{ gap: 12 }}>
          <p className="eyebrow">Scoring</p>
          <h2 style={{ fontSize: "clamp(32px, 4.5vw, 48px)" }}>Stay hidden, stack points</h2>
          <p className="lead" style={{ fontSize: 17 }}>
            Host points add up each round your word survives. Never found? That’s 1 + 2 + 3 = <strong style={{ color: "var(--ink)" }}>6 points</strong>.
            After everyone has hosted, the highest score wins.
          </p>
        </div>
        <div className="sheet">
          <table>
            <caption>Score sheet</caption>
            <thead><tr><th scope="col">Event</th><th scope="col">Points</th></tr></thead>
            <tbody>
              <tr><td>Your guess is correct</td><td>+1</td></tr>
              <tr><td>Host’s 10 clues all miss 95%: everyone else</td><td>+1</td></tr>
              <tr><td>Host, nobody guessed after round 1</td><td>+1</td></tr>
              <tr><td>Host, nobody guessed after round 2</td><td>+2</td></tr>
              <tr><td style={{ border: 0 }}>Host, nobody guessed after round 3</td><td style={{ border: 0 }}>+3</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="wrap">
        <div className="cta">
          <div className="stack" style={{ gap: 8, flex: "1 1 320px" }}>
            <h2>Gather your table</h2>
            <p style={{ fontSize: 17, fontWeight: 500 }}>Start a room, share the code, and play from any phone or laptop.</p>
          </div>
          <button className="btn" onClick={create} disabled={busy}>Start a new game</button>
        </div>
      </section>

      <footer>
        <div className="wrap"><span>Hit 95</span><a href="#how">Rules</a></div>
      </footer>
    </main>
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

const Check = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12l3 3 5-6" />
  </svg>
);

function ClueCard({ clue, tilt = 0 }: { clue: { word: string; score: number }; tilt?: number }) {
  const hit = clue.score >= STOP;
  return (
    <li className={`clue${hit ? " hit" : ""}`} style={{ transform: `rotate(${tilt}deg)` }}>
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
      <main className="wrap" style={{ paddingTop: 40 }}>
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
      <main className="wrap stack" style={{ paddingTop: 40, maxWidth: 640 }}>
        <div className="banner bad" role="alert">{fatal}</div>
        <div className="row">
          {/taken/.test(fatal) && <button className="btn" onClick={onRename}>Pick another name</button>}
          <button className="btn ghost" onClick={() => go("/")}>Back home</button>
        </div>
      </main>
    );
  if (!v) return <main className="wrap"><p className="muted dots">Connecting</p></main>;
  const me = v.players.find((p) => p.id === v.me)!;
  return (
    <main className="wrap room">
      <div className="stack" style={{ gap: 24 }}>
        {v.phase === "lobby" && <Lobby v={v} send={send} />}
        {v.phase === "picking" && <Picking v={v} me={me} send={send} />}
        {(v.phase === "clues" || v.phase === "guessing" || v.phase === "roundEnd") && <Table v={v} send={send} />}
        {v.phase === "over" && <Over v={v} />}
      </div>
      <Sidebar v={v} send={send} />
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
              {p.id === v.me && " (you)"}
              {!p.connected && " · away"}
            </span>
            {p.id === v.hostId && <span className="pill acc">Host</span>}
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
        <button className="btn small ghost" onClick={() => (setDraft(myName ?? ""), setEditFrom(myName ?? null))}>
          Rename
        </button>
      )}
      {v.order.length > 0 && v.phase !== "over" && (
        <p className="muted" style={{ fontSize: 13 }}>
          {v.laps > 1 && `Lap ${v.lap} of ${v.laps} · `}Host order: {v.order.map((id, i) => (i === v.turn ? `▸ ${nameOf(v, id)}` : nameOf(v, id))).join(" · ")}
        </p>
      )}
      {isCreator && hostGone && (
        <button className="btn small ghost" onClick={() => send({ t: "skip" })}>
          Skip absent host’s turn
        </button>
      )}
    </aside>
  );
}

function Lobby({ v, send }: { v: View; send: Send }) {
  const isCreator = v.me === v.creatorId;
  const link = `${location.origin}/r/${v.code}`;
  return (
    <section className="stack" style={{ gap: 24 }}>
      <p className="eyebrow">Waiting room</p>
      <div><span className="code-big">{v.code}</span></div>
      <p className="lead">
        Share the code or this link: <a href={link}>{link}</a>
      </p>
      <p className="muted">2 to 10 players. {v.players.length < 2 ? `Need ${2 - v.players.length} more.` : "Ready when you are."}</p>
      <div className="stack" style={{ gap: 8 }}>
        <span id="laps-label" style={{ fontSize: 14, fontWeight: 600 }}>Laps around the table</span>
        <div className="row" role="group" aria-labelledby="laps-label">
          {isCreator && (
            <button className="btn small ghost" aria-label="Fewer laps" disabled={v.laps <= 1} onClick={() => send({ t: "laps", n: v.laps - 1 })}>−</button>
          )}
          <span className="sc" style={{ fontFamily: "var(--display)", fontSize: 28, minWidth: 40, textAlign: "center" }} aria-live="polite">{v.laps}</span>
          {isCreator && (
            <button className="btn small ghost" aria-label="More laps" disabled={v.laps >= MAX_LAPS} onClick={() => send({ t: "laps", n: v.laps + 1 })}>+</button>
          )}
        </div>
        <p className="muted" style={{ fontSize: 14 }}>
          Each lap, everyone hosts once with a fresh set of words. Scores carry over between laps.
        </p>
      </div>
      <div className="row">
        {isCreator ? (
          <button className="btn" disabled={v.players.length < 2} onClick={() => send({ t: "start" })}>Start game</button>
        ) : (
          <p className="muted">Waiting for {nameOf(v, v.creatorId)} to start…</p>
        )}
        <button className="btn ghost small" onClick={() => (send({ t: "leave" }), go("/"))}>Leave</button>
      </div>
    </section>
  );
}

function Picking({ v, me, send }: { v: View; me: View["players"][number]; send: Send }) {
  const turn = `${v.laps > 1 ? `Lap ${v.lap} of ${v.laps} · ` : ""}Turn ${v.turn + 1} of ${v.order.length}`;
  if (v.me !== v.hostId)
    return (
      <section className="stack" style={{ gap: 24 }}>
        <p className="eyebrow">{turn}</p>
        <h2 style={{ fontSize: "clamp(32px, 4.5vw, 48px)" }}>{nameOf(v, v.hostId)} is hosting</h2>
        <p className="lead dots">They’re picking a hidden word</p>
      </section>
    );
  return (
    <section className="stack" style={{ gap: 24 }}>
      <p className="eyebrow">{turn} · You host</p>
      <h2 style={{ fontSize: "clamp(32px, 4.5vw, 48px)" }}>Choose one to hide</h2>
      <p className="lead">Nobody else sees it. You’ll give clues for it next.</p>
      <div className="pick">
        {me.words.map((w) => (
          <button key={w} onClick={() => send({ t: "pick", word: w })}>{w}</button>
        ))}
      </div>
    </section>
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
          <span>{v.laps > 1 && `Lap ${v.lap}/${v.laps} · `}Round {v.rounds.length} · {isHost ? "You host" : `${host.name} hosts`}</span>
          <span>{round.clues.length} of {MAX_CLUES} clues</span>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div className="secret">
            <b>{host.hidden ?? "?"}</b>
            <span>Hidden word</span>
          </div>
          <p className="muted" style={{ fontSize: 14 }}>
            {isHost
              ? "Give noun clues that don’t contain your word. Clues stop at the first one scoring 95%+. If none does in 10, you score nothing and everyone else gets a point."
              : "Watch the clues. When they stop, write your guess."}
          </p>
        </div>
        <ol className="clues" aria-label="Clues this round">
          {round.clues.map((c, i) => <ClueCard key={c.word} clue={c} tilt={[-2, 1.5, -1, 2, -1.5][i % 5]} />)}
          {v.phase === "clues" && v.busy && <li className="clue empty"><span className="muted dots">Scoring</span></li>}
        </ol>

        {v.phase === "clues" && isHost && <ClueInput disabled={v.busy} send={send} />}
        {v.phase === "clues" && !isHost && <div className="banner info">{v.busy ? <span className="dots">Scoring a clue</span> : `Waiting for ${host.name}’s next clue…`}</div>}
        {v.phase === "guessing" && last && (
          <div className="banner"><Check /> {last.word.toUpperCase()} hit {last.score}%. Clues stop.</div>
        )}
        {v.phase === "guessing" && !isHost && <GuessInput key={v.rounds.length} done={me.guessed} busy={v.busy} send={send} />}
        {v.phase === "guessing" && (isHost || me.guessed) && (
          <p className="muted">{v.busy ? <span className="dots">Checking guesses</span> : "Guesses are revealed together once everyone has written one."}</p>
        )}

        {v.phase === "roundEnd" && (
          <div className="stack" style={{ gap: 12 }}>
            <div className={`banner${found ? "" : " info"}`}>
              {round.failed
                ? `No clue hit 95% in ${MAX_CLUES}. ${isHost ? "You score" : `${host.name} scores`} nothing this round, and everyone else gets +1.`
                : found
                  ? `Found! ${round.guesses.filter((g) => g.correct).map((g) => nameOf(v, g.playerId)).join(", ")} +1 each.`
                  : `Nobody found it. ${host.name} scores +${v.rounds.length}.`}
              {turnOver && host.hidden && ` The word was ${host.hidden.toUpperCase()}.`}
            </div>
            <Guesses v={v} round={round} />
            <div>
              <button className="btn" onClick={() => send({ t: "next" })}>
                {!turnOver ? `Start round ${v.rounds.length + 1}` : isLastTurn ? "See final scores" : v.turn >= v.order.length - 1 ? `Lap ${v.lap + 1}: ${nameOf(v, nextHost)} hosts` : `Next host: ${nameOf(v, nextHost)}`}
              </button>
            </div>
          </div>
        )}
      </div>

      {past.length > 0 && (
        <details>
          <summary>Earlier rounds this turn</summary>
          <div className="stack">
            {past.map((r, i) => (
              <div key={i} className="stack" style={{ gap: 10 }}>
                <p className="eyebrow" style={{ fontSize: 12 }}>Round {i + 1}</p>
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

function Guesses({ v, round }: { v: View; round: View["rounds"][number] }) {
  return (
    <ul className="guesses" aria-label="Guesses">
      {round.guesses.map((g) => (
        <li key={g.playerId} className={g.correct ? "ok" : ""}>
          {nameOf(v, g.playerId)}: {g.guess} {g.correct ? "✓" : "✗"}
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

function Over({ v }: { v: View }) {
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  const names = v.winners.map((id) => nameOf(v, id));
  return (
    <section className="stack" style={{ gap: 24 }}>
      <p className="eyebrow">Game over</p>
      <h2 style={{ fontSize: "clamp(36px, 6vw, 64px)" }}>{names.length > 1 ? `${names.join(" & ")} tie!` : `${names[0]} wins!`}</h2>
      <div className="sheet" style={{ transform: "none" }}>
        <table>
          <caption>Final scores</caption>
          <thead><tr><th scope="col">Player · last hidden word</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {ranked.map((p) => (
              <tr key={p.id}><td>{p.name} · {p.hidden ?? "skipped"}</td><td>{p.score}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div><button className="btn" onClick={() => go("/")}>Back home</button></div>
    </section>
  );
}
