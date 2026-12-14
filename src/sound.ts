// Sound effects, synthesized with Web Audio except for the button pop.
import popUrl from "./pop.wav"; // a mouth pop: CC0, trimmed from https://freesound.org/s/258269
import type { View } from "../worker/game";

/** One note: pitch (Hz), start and length (seconds), and optionally a pitch to slide to, a wave shape and a volume relative to the rest of its sound. */
type Note = { f: number; at?: number; len: number; to?: number; type?: OscillatorType; vol?: number };

/** Evenly spaced notes. */
const run = (freqs: number[], gap: number, len: number, type?: OscillatorType): Note[] =>
  freqs.map((f, i) => ({ f, at: i * gap, len, type }));

const SOUNDS = {
  type: [{ f: 900, len: 0.025, type: "triangle" }],
  join: run([440, 660], 0.09, 0.14),
  leave: run([520, 350], 0.09, 0.14),
  deal: run([392, 523, 659], 0.07, 0.12, "triangle"),
  scoring: [{ f: 300, to: 380, len: 0.12 }],
  guess: run([600, 800], 0.06, 0.08, "triangle"),
  hit: run([523, 659, 784, 1047, 784, 1047], 0.09, 0.16, "square"),
  win: run([523, 659, 784, 1047], 0.11, 0.25, "triangle"),
  lose: run([392, 349, 294], 0.16, 0.24, "triangle"),
  fanfare: [...run([523, 523, 523, 698, 880], 0.13, 0.18, "triangle"), ...[698, 880, 1047].map((f): Note => ({ f, at: 0.68, len: 0.8, type: "triangle", vol: 0.35 }))],
  error: run([180, 140], 0.11, 0.12, "sawtooth"),
  pop: [{ f: 900, to: 120, len: 0.12 }, ...run([1300, 1700, 1500], 0.035, 0.05, "triangle")],
} satisfies Record<string, Note[]>;

// Peak gains that make each sound about as loud as the button pop: matched on its loudest 100 ms, A-weighted.
const GAINS: Record<keyof typeof SOUNDS, number> = {
  type: 0.18, join: 0.062, leave: 0.069, deal: 0.068, scoring: 0.139, guess: 0.076,
  hit: 0.029, win: 0.049, lose: 0.093, fanfare: 0.05, error: 0.155, pop: 0.045,
};

let ac: AudioContext | undefined;
// When (on ac's clock) the last sound scheduled on it ends, so it's never thrown away mid-sound.
let endsAt = 0;
/** Notes that a sound on the current output lasts until `end` (on its clock). */
const busy = (end: number) => void (endsAt = Math.max(endsAt, end));
/** Seconds until everything playing now has finished. */
const left = () => (ac ? Math.max(0, endsAt - ac.currentTime) : 0);
// Read fresh each time, so muting also covers the game's other open tabs.
export const muted = () => localStorage.getItem("nf-mute") === "1";
export function setMuted(m: boolean) {
  localStorage.setItem("nf-mute", m ? "1" : "0");
  if (m) drop(true); // turning Sound off cuts off anything still playing
}

/** Throws the audio output away, so the next sound starts a fresh one.
 * Whatever is still playing on the old one gets to finish first, unless `now` (muting) says to cut it off. */
function drop(now = false) {
  const old = ac;
  const wait = now ? 0 : left();
  ac = undefined;
  endsAt = 0;
  if (!old) return;
  if (wait > 0) setTimeout(() => old.close().catch(() => {}), wait * 1000 + 100);
  else old.close().catch(() => {});
}

// Set on the first tap, click or key press. Older iPhones have no navigator.userActivation, so it can't be relied on alone.
let touched = false;

/** The audio output, or null if sound is off or not allowed yet. */
function audio() {
  // Browsers block sound until the first click; without this, earlier sounds would pile up and all play then.
  if (muted() || !(touched || navigator.userActivation?.hasBeenActive)) return null;
  if (!ac) {
    // Otherwise an iPhone's silent switch mutes the game; the Sound button is what turns it off.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
    ac = new AudioContext();
    endsAt = 0;
  }
  if (ac.state !== "running") {
    // A phone can leave the audio stuck ("interrupted" after a call or a trip to another app, or a resume refused outside a tap).
    // Throw a stuck one away so the next tap starts a fresh one instead of staying silent.
    const stuck = ac;
    stuck.resume().catch(() => {
      if (ac !== stuck || stuck.state === "running") return;
      stuck.close().catch(() => {});
      ac = undefined;
    });
  }
  return ac;
}

const popFile = fetch(popUrl).then((r) => r.arrayBuffer());
popFile.catch(() => {}); // a failed download only means silent buttons
let popClip: Promise<AudioBuffer> | undefined;
let popBuffer: AudioBuffer | undefined; // the decoded clip, once ready, so presses can play it right away

/** The pop for buttons and links. Its pitch varies: at or a little above normal, or for the low pop, at or a little below. */
async function bubble(low: boolean) {
  const ac = audio();
  if (!ac) return;
  if (popBuffer) return pop(ac, popBuffer, low); // straight away, while still inside the tap
  const buffer = await decodePop(ac).catch(() => undefined);
  if (!buffer) return play("pop"); // the clip isn't available: a synthesized pop instead of silence
  pop(audio() ?? ac, buffer, low);
}

/** Decodes the pop clip once. Decoding uses up the downloaded bytes, so it works on a copy; a failed decode is tried again next time. */
function decodePop(ac: AudioContext) {
  return (popClip ??= popFile.then((file) => ac.decodeAudioData(file.slice(0))).then(
    (b) => (popBuffer = b),
    (err) => {
      popClip = undefined;
      throw err;
    },
  ));
}

function pop(ac: AudioContext, buffer: AudioBuffer, low: boolean) {
  if (ac.state === "closed") return;
  const gain = new GainNode(ac, { gain: 0.15 });
  const clip = new AudioBufferSourceNode(ac, { buffer, playbackRate: low ? 0.8 - Math.random() * 0.1 : 1 + Math.random() * 0.12 });
  clip.connect(gain).connect(ac.destination);
  clip.start();
  busy(ac.currentTime + buffer.duration / clip.playbackRate.value);
}

/** A card sliding across the table: a short burst of noise swept upward. */
function swish() {
  const ac = audio();
  if (!ac) return;
  const len = 0.25;
  const buffer = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const t = ac.currentTime;
  const noise = new AudioBufferSourceNode(ac, { buffer });
  const filter = new BiquadFilterNode(ac, { type: "bandpass", Q: 1.2 });
  filter.frequency.setValueAtTime(700, t);
  filter.frequency.exponentialRampToValueAtTime(3500, t + len);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.22, t + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
  noise.connect(filter).connect(gain).connect(ac.destination);
  noise.start(t);
  busy(t + len);
}

/** A rubber stamp hitting the table: a low thud under a short, muffled smack. Made here, so there's no license to worry about.
 * Its peaks are set to sit at about the loudness of the other sounds. */
function stamp() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const len = 0.12;
  const buffer = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = new AudioBufferSourceNode(ac, { buffer });
  const filter = new BiquadFilterNode(ac, { type: "lowpass", frequency: 1800, Q: 0.7 });
  const smack = ac.createGain();
  smack.gain.setValueAtTime(0.16, t);
  smack.gain.exponentialRampToValueAtTime(0.0001, t + len);
  noise.connect(filter).connect(smack).connect(ac.destination);
  noise.start(t);
  busy(t + len);
  playNotes([{ f: 170, to: 55, len: 0.16 }], 0.3);
}

function playNotes(notes: Note[], volume: number, rate = 1) {
  const ac = audio();
  if (!ac) return;
  for (const { f, at = 0, len, to = f, type = "sine", vol = 1 } of notes) {
    const t = ac.currentTime + at;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f * rate, t);
    osc.frequency.exponentialRampToValueAtTime(to * rate, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume * vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + len);
    busy(t + len);
  }
}

export const play = (name: keyof typeof SOUNDS, rate?: number) => playNotes(SOUNDS[name], GAINS[name], rate);

/** Plays whatever changed between two room states. */
export function playChange(was: View, now: View) {
  const round = now.rounds[now.rounds.length - 1];
  if (now.phase !== was.phase) {
    if (now.phase === "guessing") return play("hit");
    if (now.phase === "over") return play("fanfare");
    if (now.phase === "clues" && was.phase === "picking") return; // the dealer locking in their word is silent
    if (now.phase !== "roundEnd") return play("deal");
    const found = round.guesses.some((g) => g.correct);
    const dealer = now.me === now.hostId;
    const good = round.failed ? !dealer : found ? round.guesses.some((g) => g.correct && g.playerId === now.me) : dealer;
    return play(good ? "win" : "lose");
  }
  if (now.turn !== was.turn || now.lap !== was.lap) return play("deal"); // a skipped turn
  const here = (v: View) => v.players.filter((p) => p.connected).length;
  if (here(now) !== here(was)) play(here(now) > here(was) ? "join" : "leave");
  const guesses = (v: View) => v.players.filter((p) => p.guessed).length;
  if (guesses(now) > guesses(was)) play("guess");
  const clues = (v: View) => v.rounds[v.rounds.length - 1]?.clues ?? [];
  if (clues(now).length > clues(was).length) {
    // the higher the score, the higher the slide
    playNotes([{ f: 220, to: 220 + clues(now).at(-1)!.score * 7, len: 0.35, type: "triangle" }], 0.12);
  } else if (now.busy && !was.busy) play("scoring");
}

// When the last press woke or used the audio. A phone can leave an idle audio output "running" but silent, so a long-idle one is replaced.
let lastPress = 0;
const IDLE_MS = 30_000;

// Phones only let sound start inside a tap, so wake the audio (with a silent blip, which iPhones need) on every press while it's asleep.
function unlock() {
  touched = true;
  const now = Date.now();
  const idle = now - lastPress > IDLE_MS;
  lastPress = now;
  if (ac?.state === "running" && !idle) return;
  // the same fix as turning Sound off and on: a fresh output instead of one that may have gone quiet
  if (ac && idle) drop();
  const out = audio();
  if (!out) return;
  // the pop clip's first decode takes a moment, so start it now and the first button press isn't late or lost
  decodePop(out).catch(() => {});
  const blip = new AudioBufferSourceNode(out, { buffer: out.createBuffer(1, 1, out.sampleRate) });
  blip.connect(out.destination);
  blip.start();
}
for (const type of ["pointerdown", "touchend", "keydown", "click"])
  document.addEventListener(type, unlock, { capture: true, passive: true });

// Phones often leave the audio silent (while still saying "running") after a trip to another app, a locked screen or a call.
// Throw it away on the way out, so the first tap back starts a fresh one, just like turning Sound off and on.
document.addEventListener("visibilitychange", () => document.hidden && drop());
addEventListener("pagehide", () => drop(true));

// Every button and link pops (X, minus, Leave and Back home buttons lower), and every text box ticks.
document.addEventListener("click", (e) => {
  const pressed = (e.target as Element).closest("a, button, summary");
  if (!pressed) return;
  bubble(pressed.matches(".help-x, .back")).catch(() => {});
  // A link that leaves the page (like Sign in with Google) would cut its pop short, so it waits for the pop to finish.
  const wait = left();
  if (wait > 0 && pressed instanceof HTMLAnchorElement && pressed.href && !e.defaultPrevented && e.button === 0
    && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && (!pressed.target || pressed.target === "_self") && !pressed.hasAttribute("download")) {
    e.preventDefault();
    const href = pressed.href;
    setTimeout(() => location.assign(href), wait * 1000);
  }
});
document.addEventListener("input", () => play("type", 1 - Math.random() * 0.15));

// Cards swish as they slide in (the slide-in animation in index.css); several at once make one swish.
let swished = -Infinity;
document.addEventListener("animationstart", (e) => {
  if (e.animationName !== "slide-in" || e.timeStamp - swished < 100) return;
  swished = e.timeStamp;
  swish();
});

// Guess cards get stamped right or wrong at the reveal (the stamp animation in index.css); several at once make one thud.
let stamped = -Infinity;
document.addEventListener("animationstart", (e) => {
  if (!e.animationName.startsWith("stamp") || e.timeStamp - stamped < 100) return;
  stamped = e.timeStamp;
  stamp();
});

// In development, editing this file would leave the old copy's listeners playing alongside the new ones.
import.meta.hot?.dispose(() => location.reload());
