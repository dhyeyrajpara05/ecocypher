import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { EFFECTS } from "../data/sounds";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MUTE_KEY = "ecocypher:muted";

export function isMuted() {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export function useMute(): [boolean, () => void] {
  const [muted, setMuted] = useState(isMuted);
  const toggle = () => {
    const next = !muted;
    setMuted(next);
    try { localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* storage blocked */ }
  };
  return [muted, toggle];
}

let ctx: AudioContext | null = null;

/**
 * A synthesised, falling "FAAAAAH": a breathy "f", then a sawtooth voice through two vowel
 * formants that slides down an octave and a half with a wobble. No audio file needed.
 */
let clip: HTMLAudioElement | null = null;

/** Plays the "FAAAAH" sound file. Falls back to a synthesised version if the file can't play. */
export function playFaaah() {
  if (isMuted()) return;
  try {
    clip ??= new Audio(`${import.meta.env.BASE_URL}sounds/faaah.mp3`);
    clip.currentTime = 0;
    clip.volume = 0.9;
    void clip.play().catch(synthFaaah);
  } catch { synthFaaah(); }
}

/** Warms up the sound file so the first wrong flag plays instantly. */
export function preloadFaaah() {
  try { clip ??= new Audio(`${import.meta.env.BASE_URL}sounds/faaah.mp3`); clip.preload = "auto"; } catch { /* no audio */ }
}

function synthFaaah() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ??= new AC();
    const ac = ctx;
    if (ac.state === "suspended") void ac.resume();
    const t = ac.currentTime + 0.02;
    const out = ac.createGain();
    out.gain.value = 0.55;
    out.connect(ac.destination);

    // "f": a short burst of filtered noise
    const len = Math.floor(ac.sampleRate * 0.22);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource();
    noise.buffer = buf;
    const hiss = ac.createBiquadFilter();
    hiss.type = "bandpass"; hiss.frequency.value = 4200; hiss.Q.value = 0.8;
    const nGain = ac.createGain();
    nGain.gain.setValueAtTime(0, t);
    nGain.gain.linearRampToValueAtTime(0.5, t + 0.05);
    nGain.gain.linearRampToValueAtTime(0, t + 0.22);
    noise.connect(hiss).connect(nGain).connect(out);
    noise.start(t); noise.stop(t + 0.23);

    // "aaaah": sawtooth voice, vowel formants, sliding down with vibrato
    const v0 = t + 0.14, end = v0 + 1.5;
    const voice = ac.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(430, v0);
    voice.frequency.exponentialRampToValueAtTime(330, v0 + 0.35);
    voice.frequency.exponentialRampToValueAtTime(130, end);
    const lfo = ac.createOscillator();
    lfo.frequency.value = 6.5;
    const lfoGain = ac.createGain();
    lfoGain.gain.setValueAtTime(4, v0);
    lfoGain.gain.linearRampToValueAtTime(18, end);
    lfo.connect(lfoGain).connect(voice.frequency);

    const vGain = ac.createGain();
    vGain.gain.setValueAtTime(0, v0);
    vGain.gain.linearRampToValueAtTime(0.9, v0 + 0.06);
    vGain.gain.setValueAtTime(0.9, end - 0.45);
    vGain.gain.exponentialRampToValueAtTime(0.001, end);
    for (const [f, q, g] of [[800, 6, 1], [1200, 8, 0.6], [2600, 10, 0.25]] as const) {
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q;
      const fg = ac.createGain(); fg.gain.value = g;
      voice.connect(bp).connect(fg).connect(vGain);
    }
    vGain.connect(out);
    voice.start(v0); lfo.start(v0);
    voice.stop(end + 0.05); lfo.stop(end + 0.05);
  } catch { /* audio unavailable: the pop-up still shows */ }
}

type Mood = "wrong" | "lastAttempt" | "outOfAttempts";

/** Original cartoon shark in three moods: face-palming, sweating, knocked out. */
function MoodShark({ mood }: { mood: Mood }) {
  const body = mood === "outOfAttempts" ? "#4A5560" : "#5B7C99";
  return (
    <svg viewBox="0 0 160 120" width="150" height="112" aria-hidden="true">
      <motion.g animate={mood === "outOfAttempts" ? { rotate: [0, -8, -8] } : { rotate: [-3, 3, -3] }}
        transition={mood === "outOfAttempts" ? { duration: 0.8 } : { repeat: Infinity, duration: mood === "lastAttempt" ? 0.18 : 0.5 }}
        style={{ originX: "80px", originY: "80px" }}>
        <path d="M14 78 C 30 40, 110 30, 146 70 C 120 102, 40 108, 14 78 Z" fill={body} />
        <path d="M30 86 C 60 100, 110 98, 140 74 C 112 92, 60 96, 30 86 Z" fill="#E8EEF3" />
        <path d="M70 40 L 84 6 L 96 40 Z" fill={body} />
        <path d="M14 78 L 0 60 L 4 84 Z" fill={body} />
        {mood === "wrong" && <>
          <path d="M106 58 l 10 4 l -10 4" stroke="#0E2A3B" strokeWidth="3" fill="none" strokeLinecap="round" />
          <motion.path d="M112 70 q -4 8 0 12 q 4 -4 0 -12" fill="#7FD3E6" animate={{ y: [0, 14], opacity: [1, 0] }} transition={{ repeat: Infinity, duration: 0.9 }} />
          <ellipse cx="128" cy="80" rx="8" ry="10" fill="#0E2A3B" /><ellipse cx="128" cy="84" rx="5" ry="4" fill="#E86A5C" />
          <path d="M86 44 C 98 30, 118 34, 122 48 C 110 46, 98 50, 90 58 Z" fill="#456882" />
        </>}
        {mood === "lastAttempt" && <>
          <circle cx="112" cy="60" r="7" fill="#fff" /><circle cx="114" cy="61" r="3" fill="#0E2A3B" />
          <path d="M120 82 q 6 -5 12 0" stroke="#0E2A3B" strokeWidth="3" fill="none" strokeLinecap="round" />
          {[0, 1, 2].map((i) => (
            <motion.path key={i} d={`M${96 + i * 14} 36 q -3 6 0 9 q 3 -3 0 -9`} fill="#7FD3E6"
              animate={{ y: [0, 18], opacity: [1, 0] }} transition={{ repeat: Infinity, duration: 0.7, delay: i * 0.2 }} />
          ))}
        </>}
        {mood === "outOfAttempts" && <>
          <path d="M106 54 l 12 12 M118 54 l -12 12" stroke="#0E2A3B" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M120 84 q 6 3 12 0" stroke="#0E2A3B" strokeWidth="3" fill="none" strokeLinecap="round" />
          <motion.g animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.6, ease: "linear" }} style={{ originX: "112px", originY: "34px" }}>
            {[0, 120, 240].map((a) => <text key={a} x={112 + 16 * Math.cos((a * Math.PI) / 180)} y={38 + 8 * Math.sin((a * Math.PI) / 180)} fontSize="12" fill="#E2B13C">★</text>)}
          </motion.g>
        </>}
      </motion.g>
    </svg>
  );
}

const QUIPS: Record<Mood, string[]> = {
  wrong: [
    "The sharks are not investing in that flag.",
    "Bold pitch. Wrong answer.",
    "That flag just got recycled.",
    "Even the kelp is disappointed.",
    "I'm out. (every shark, just now)",
  ],
  lastAttempt: [
    "One attempt left. Make it count.",
    "Last chance. No pressure. (Lots of pressure.)",
    "One shot. Read the question again.",
  ],
  outOfAttempts: [
    "No attempts left on this one. Move on, champ.",
    "The sharks have left the room.",
    "This deal is closed. Try another challenge.",
  ],
};

const STYLE: Record<Mood, { overlay: string; text: string; pill: string }> = {
  wrong: { overlay: "bg-coral/15", text: "text-coral", pill: "bg-deep text-white" },
  lastAttempt: { overlay: "bg-brass/20", text: "text-brass", pill: "bg-coral text-white" },
  outOfAttempts: { overlay: "bg-deep/70", text: "text-fin-200", pill: "bg-white text-deep" },
};
export const DEFAULT_TEXT: Record<Mood, string> = { wrong: "FAAAAAA!!!!!!!!", lastAttempt: "ABHI MAZA AAYEGA!", outOfAttempts: "GAME OVER" };

/** Calls `fn` only when `trigger` goes up after the component has mounted, never on (re)mount. */
export function useOnBump(trigger: number, fn: () => void | (() => void)) {
  const last = useRef(trigger);
  useEffect(() => {
    if (trigger <= last.current) { last.current = trigger; return; }
    last.current = trigger;
    return fn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);
}

/** A random wrong-flag animation, never the same one twice in a row. */
let lastEffect = "";
export function pickEffect(choice?: string): string {
  if (choice && choice !== "random" && EFFECTS.some((e) => e.id === choice)) return choice;
  const pool = EFFECTS.map((e) => e.id).filter((id) => id !== lastEffect);
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  lastEffect = pool[r[0] % pool.length];
  return lastEffect;
}

type FxProps = { mood: Mood; text: string; quip: string; secs: number; reduce: boolean };
const Title = ({ mood, text, className = "" }: { mood: Mood; text: string; className?: string }) => (
  <p className={`faaah font-display text-[clamp(40px,10vw,112px)] font-black leading-none ${STYLE[mood].text} ${className}`}>{text}</p>
);
const Quip = ({ mood, quip }: { mood: Mood; quip: string }) => (
  <p className={`mt-3 rounded-full px-4 py-1.5 text-[15px] font-semibold ${STYLE[mood].pill}`}>{quip}</p>
);

/** 1. The original: a cartoon shark and a shaking title. */
function FxShark({ mood, text, quip }: FxProps) {
  return (
    <motion.div className="flex flex-col items-center px-4 text-center"
      initial={{ scale: 0.3, rotate: -12 }}
      animate={mood === "outOfAttempts" ? { scale: [0.3, 1.1, 1], rotate: [-12, 0, 0], y: [0, 0, 8] } : { scale: [0.3, 1.15, 1], rotate: [-12, 6, -2], x: [0, -14, 14, -10, 10, -6, 6, 0] }}
 transition={{ duration: 0.7, x: { duration: 0.6, delay: 0.25 } }}>
      <MoodShark mood={mood} />
      <Title mood={mood} text={text} />
      <Quip mood={mood} quip={quip} />
    </motion.div>
  );
}

const Teeth = ({ flip }: { flip?: boolean }) => (
  <svg viewBox="0 0 400 40" preserveAspectRatio="none" className={`block h-[9vh] w-full ${flip ? "rotate-180" : ""}`} aria-hidden="true">
    <path d={"M0 0 " + Array.from({ length: 16 }, (_, i) => `L${i * 25 + 12.5} 38 L${(i + 1) * 25} 0`).join(" ") + " Z"} fill="#F4FAF9" stroke="#CCDADF" strokeWidth="1.5" />
  </svg>
);
/** 2. Shark bite: two jaws slam shut on the screen, chomp, and let the title out. */
function FxBite({ mood, text, quip, secs, reduce }: FxProps) {
  const chomp = reduce ? {} : { y: [0, 0, -6, 0, -6, 0] };
  const jaw = (top: boolean) => (
    <motion.div className={`absolute inset-x-0 ${top ? "top-0" : "bottom-0"} flex ${top ? "flex-col" : "flex-col-reverse"}`}
      initial={{ y: top ? "-100%" : "100%" }}
      animate={{ y: top ? ["-100%", "0%", "-30%"] : ["100%", "0%", "30%"] }}

      transition={{ duration: 0.75, times: [0, 0.4, 1], ease: "easeOut" }}>
      <div className="h-[22vh] bg-[#5B7C99]" />
      <Teeth flip={!top} />
    </motion.div>
  );
  return (
    <>
      {jaw(true)}{jaw(false)}
      <motion.div className="relative flex flex-col items-center px-4 text-center"
        initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.25, 1], opacity: 1, ...chomp }}
        transition={{ delay: 0.45, duration: 0.5, y: { delay: 0.9, duration: 0.6, repeat: Math.max(0, Math.floor((secs - 1.6) / 0.9)) } }}>
        <p className="mb-1 text-[44px]" aria-hidden="true">🦈</p>
        <Title mood={mood} text={text} />
        <Quip mood={mood} quip={quip} />
      </motion.div>
    </>
  );
}

/** 3. Tidal wave: a wave crashes across and leaves the title bobbing on the water. */
function FxWave({ mood, text, quip, reduce }: FxProps) {
  const bob = reduce ? {} : { y: [0, -10, 0, 8, 0], rotate: [-3, 2, -2, 3, -3] };
  return (
    <>
      <motion.svg viewBox="0 0 1200 400" preserveAspectRatio="none" className="absolute left-0 top-[18%] h-[70vh] w-[160vw]" aria-hidden="true"
        initial={{ x: "-110%" }} animate={{ x: ["-110%", "0%", "-20%"] }}
        transition={{ duration: 1.1, times: [0, 0.6, 1], ease: "easeOut" }}>
        <path d="M0 400 L0 180 C 150 60, 300 40, 420 120 C 470 155, 520 110, 500 70 C 560 120, 640 200, 760 170 C 900 135, 1050 210, 1200 170 L1200 400 Z" fill="#1E5B7A" opacity="0.85" />
        <path d="M0 400 L0 240 C 200 180, 380 260, 600 230 C 820 200, 1000 260, 1200 230 L1200 400 Z" fill="#164863" />
        <path d="M420 120 C 470 155, 520 110, 500 70 C 530 95, 545 120, 560 125" stroke="#F4FAF9" strokeWidth="10" fill="none" strokeLinecap="round" />
      </motion.svg>
      <motion.div className="relative flex flex-col items-center px-4 text-center"
        initial={{ x: "-60vw", opacity: 0 }} animate={{ x: 0, opacity: 1, ...bob }}
        transition={{ duration: 0.8, delay: 0.35, ease: "easeOut", y: { delay: 1.1, duration: 1.6, repeat: Infinity }, rotate: { delay: 1.1, duration: 1.6, repeat: Infinity } }}>
        <p className="mb-1 text-[44px]" aria-hidden="true">🌊</p>
        <Title mood={mood} text={text} className="drop-shadow-[0_4px_0_rgba(244,250,249,0.6)]" />
        <Quip mood={mood} quip={quip} />
      </motion.div>
    </>
  );
}

/** 4. Bubble pop: the title floats up inside a wobbly bubble that pops right as the sound ends. */
function FxBubble({ mood, text, quip, secs, reduce }: FxProps) {
  const popAt = Math.max(0.6, secs - 0.4), total = popAt + 0.35;
  const t = (x: number) => Math.min(1, x / total);
  return (
    <motion.div className="relative grid place-items-center"
      initial={{ y: "60vh", scale: 0.6 }}
      animate={{ y: ["60vh", "0vh", "0vh", "0vh"], scale: [0.6, 1, reduce ? 1 : 1.04, 1.6], opacity: [1, 1, 1, 0] }}
      transition={{ duration: total, times: [0, t(0.7), t(popAt), 1], ease: "easeOut" }}>
      <motion.div className="grid aspect-square w-[min(80vw,520px)] place-items-center rounded-full border-4 border-aqua/80 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.75),rgba(211,238,234,0.25)_35%,rgba(30,91,122,0.25))] shadow-[inset_0_0_60px_rgba(255,255,255,0.4)]"
        animate={reduce ? {} : { scaleX: [1, 1.05, 0.96, 1], scaleY: [1, 0.95, 1.04, 1] }} transition={{ duration: 1.2, repeat: Infinity }}>
        <div className="flex flex-col items-center px-8 text-center">
          <Title mood={mood} text={text} className="!text-[clamp(32px,7vw,80px)]" />
          <Quip mood={mood} quip={quip} />
        </div>
      </motion.div>
      {/* the pop: droplets fly out at the end */}
      {Array.from({ length: 14 }).map((_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return (
          <motion.span key={i} className="absolute h-4 w-4 rounded-full border-2 border-aqua bg-white/40" aria-hidden="true"
            initial={{ opacity: 0 }} animate={{ x: [0, 0, Math.cos(a) * 340], y: [0, 0, Math.sin(a) * 340], opacity: [0, 0, 1, 0] }}
            transition={{ duration: total, times: [0, t(popAt), t(popAt + 0.15), 1] }} />
        );
      })}
    </motion.div>
  );
}

/** 5. Sinking anchor: the flag gets tied to an anchor and sinks; a depth gauge counts down. */
function FxAnchor({ mood, text, quip, secs, reduce }: FxProps) {
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const id = setInterval(() => setDepth(Math.round(Math.min(1, (performance.now() - start) / 1000 / secs) * 200)), 60);
    return () => clearInterval(id);
  }, [secs]);
  return (
    <>
      <motion.div className="absolute inset-0 bg-[#061722]" initial={{ opacity: 0 }} animate={{ opacity: 0.55 }} transition={{ duration: secs, ease: "linear" }} />
      <motion.div className="absolute left-1/2 top-0 flex -translate-x-1/2 flex-col items-center" aria-hidden="true"
        initial={{ y: "-30vh" }} animate={{ y: reduce ? "10vh" : ["-30vh", "62vh"] }} transition={{ duration: secs, ease: "easeIn" }}>
        <div className="h-[30vh] w-1 bg-fin-200" />
        <svg viewBox="0 0 64 80" width="90" height="112"><circle cx="32" cy="10" r="7" fill="none" stroke="#CCDADF" strokeWidth="5" /><path d="M32 17 V70 M14 30 H50 M6 52 C 10 70, 26 76, 32 70 C 38 76, 54 70, 58 52" stroke="#CCDADF" strokeWidth="6" fill="none" strokeLinecap="round" /></svg>
        {[0, 1, 2, 3].map((i) => (
          <motion.span key={i} className="absolute top-[34vh] h-3 w-3 rounded-full border-2 border-aqua" style={{ left: 10 + i * 14 }}
            animate={{ y: [-10, -260], opacity: [1, 0] }} transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.3 }} />
        ))}
      </motion.div>
      <motion.div className="relative flex flex-col items-center px-4 text-center"
        initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5 }}>
        <Title mood={mood} text={text} />
        <Quip mood={mood} quip={quip} />
        <p className="mt-3 font-mono text-[15px] font-semibold text-aqua">depth −{depth} m</p>
      </motion.div>
    </>
  );
}

const FX: Record<string, (p: FxProps) => JSX.Element> = { shark: FxShark, bite: FxBite, wave: FxWave, bubble: FxBubble, anchor: FxAnchor };

/**
 * Full-screen meme pop-up for a wrong flag, shown once per trigger. It stays up for exactly `seconds`
 * (pass how long the sound lasts), so the animation and the sound end together.
 */
export function MemePopup({ trigger, mood, text, effect = "shark", seconds = 2.5 }: { trigger: number; mood: Mood; text?: string; effect?: string; seconds?: number }) {
  const [show, setShow] = useState(false);
  const started = useRef(0);
  const reduce = !!useReducedMotion();
  useOnBump(trigger, () => { started.current = performance.now(); setShow(true); });
  // (Re)arm the close timer whenever the length becomes known: the pop-up ends exactly when the sound does.
  useEffect(() => {
    if (!show) return;
    const left = Math.max(0, seconds * 1000 - (performance.now() - started.current) - 300); // 0.3 s exit animation
    const id = setTimeout(() => setShow(false), left);
    return () => clearTimeout(id);
  }, [show, seconds, trigger]);
  const quip = QUIPS[mood][trigger % QUIPS[mood].length];
  const Fx = FX[effect] ?? FxShark;
  const overlay = (
    <AnimatePresence>
      {show && (
        <motion.div key={trigger} className={`pointer-events-none fixed inset-0 z-[80] grid place-items-center overflow-hidden ${STYLE[mood].overlay}`}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} role="alert" aria-live="assertive" data-effect={effect}>
          <Fx mood={mood} text={text?.trim() || DEFAULT_TEXT[mood]} quip={quip} secs={seconds} reduce={reduce} />
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}

/** Kept for older call sites: the wrong-flag pop-up. */
export function FaaahPopup({ trigger }: { trigger: number }) {
  return <MemePopup trigger={trigger} mood="wrong" />;
}

// ---------------------------------------------------------------- cue playback
const clips = new Map<string, HTMLAudioElement>();
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let playing: HTMLAudioElement | null = null;

/** Loads a clip ahead of time so it starts instantly. */
export function preloadSound(src: string | null) {
  if (!src || clips.has(src)) return;
  try { const a = new Audio(src); a.preload = "auto"; clips.set(src, a); } catch { /* no audio */ }
}

/** Seconds a clip lasts (its real length, at most `cap`). Waits briefly for the file's details if needed. */
export async function clipSeconds(src: string | null, cap: number): Promise<number> {
  const max = Math.max(1, cap);
  if (!src) return max;
  let a = clips.get(src);
  if (!a) { try { a = new Audio(src); a.preload = "metadata"; clips.set(src, a); } catch { return max; } }
  const el = a;
  if (!Number.isFinite(el.duration) || el.duration <= 0) {
    await new Promise<void>((done) => {
      const t = setTimeout(done, 1500);
      el.addEventListener("loadedmetadata", () => { clearTimeout(t); done(); }, { once: true });
      el.addEventListener("error", () => { clearTimeout(t); done(); }, { once: true });
    });
  }
  return Number.isFinite(el.duration) && el.duration > 0 ? Math.min(el.duration, max) : max;
}

/**
 * Plays a sound for at most `seconds`, fading out so it ends exactly then. `src` null means a generated
 * sound (`synth`) or nothing. Respects the player's mute switch. Stops whatever was playing before.
 * Resolves with how long the sound lasts, so a pop-up can stay up for exactly that long (also when muted).
 */
export function playSound(src: string | null, seconds: number, synth?: () => void): Promise<number> {
  const length = clipSeconds(src, seconds);
  if (playing) { playing.pause(); playing = null; }
  if (stopTimer) clearTimeout(stopTimer);
  if (isMuted()) return length;
  if (!src) { synth?.(); return length; }
  try {
    let a = clips.get(src);
    if (!a) { a = new Audio(src); clips.set(src, a); }
    a.currentTime = 0;
    a.volume = 0.9;
    playing = a;
    void a.play().catch(() => synth?.());
    const el = a;
    void length.then((len) => {
      if (playing !== el) return;
      // Fade over the last 0.3 s so the sound stops on the same beat as the pop-up.
      stopTimer = setTimeout(() => {
        let v = el.volume;
        const fade = setInterval(() => {
          v -= 0.15;
          if (v <= 0.05) { clearInterval(fade); el.pause(); } else el.volume = v;
        }, 40);
      }, Math.max(0, len - 0.3) * 1000);
    });
  } catch { synth?.(); }
  return length;
}
