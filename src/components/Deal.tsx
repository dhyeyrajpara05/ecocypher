import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEAL_EFFECTS } from "../data/sounds";
import { isMuted, useOnBump } from "./Faaah";

let ctx: AudioContext | null = null;

/** A short synthesised "cha-ching": two bright bell notes and a coin shimmer. */
export function playDeal() {
  if (isMuted()) return;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ??= new AC();
    const ac = ctx;
    if (ac.state === "suspended") void ac.resume();
    const t0 = ac.currentTime + 0.02;
    const out = ac.createGain();
    out.gain.value = 0.35;
    out.connect(ac.destination);
    const bell = (freq: number, at: number, len: number) => {
      for (const [mult, g] of [[1, 1], [2.76, 0.35], [5.4, 0.12]] as const) {
        const o = ac.createOscillator();
        o.type = "sine";
        o.frequency.value = freq * mult;
        const gain = ac.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(g, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0008, at + len);
        o.connect(gain).connect(out);
        o.start(at); o.stop(at + len + 0.05);
      }
    };
    bell(1318.5, t0, 0.5);          // E6
    bell(1975.5, t0 + 0.11, 0.9);   // B6
    for (let i = 0; i < 6; i++) bell(2600 + i * 180, t0 + 0.25 + i * 0.045, 0.18);
  } catch { /* audio unavailable */ }
}

const PIECES = ["coin", "leaf", "coin", "coin", "leaf", "spark"] as const;

function Burst() {
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2" aria-hidden="true">
      {Array.from({ length: 30 }).map((_, i) => {
        const kind = PIECES[i % PIECES.length];
        const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.2;
        const r = 170 + (i % 5) * 45;
        return (
          <motion.span key={i} className="absolute block"
            initial={{ x: 0, y: 0, scale: 0.4, rotate: 0, opacity: 1 }}
            animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.75 + 60, scale: 1, rotate: (i % 2 ? 1 : -1) * 280, opacity: [1, 1, 0] }}
            transition={{ duration: 1.3, ease: [0.15, 0.8, 0.3, 1], delay: 0.18 }}>
            {kind === "coin" && <span className="grid h-6 w-6 place-items-center rounded-full border-2 border-brass-600 bg-brass text-[11px] font-black text-deep">₹</span>}
            {kind === "leaf" && <svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 20 C 4 8 12 3 21 3 C 21 13 15 20 4 20 Z" fill="#1F7A5C" /><path d="M4 20 L 15 9" stroke="#DCF1E8" strokeWidth="1.5" /></svg>}
            {kind === "spark" && <span className="block h-2.5 w-2.5 rotate-45 bg-aqua" />}
          </motion.span>
        );
      })}
    </div>
  );
}

let lastDeal = "";
/** The animation for this correct flag: the one chosen in the soundboard, or a random one (never the same twice in a row). */
export function pickDealEffect(choice?: string): string {
  if (choice && choice !== "random" && DEAL_EFFECTS.some((e) => e.id === choice)) return choice;
  const pool = DEAL_EFFECTS.map((e) => e.id).filter((id) => id !== lastDeal);
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  lastDeal = pool[r[0] % pool.length];
  return lastDeal;
}

/** Draws an SVG line from start to end. */
// (cast: this framer-motion version types pathLength oddly, but animates it fine)
const DRAW = { hide: { pathLength: 0 }, show: { pathLength: 1 } } as unknown as Variants;

/** Counts up from 0 to `to` over `secs` seconds. */
function useCount(to: number, secs: number, delay = 0) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay * 1000;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / (secs * 1000)));
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, secs, delay]);
  return n;
}

/** Repeatable pseudo-random number in [0, 1) for piece `i`, so layouts don't jump between renders. */
const rnd = (i: number, salt = 1) => { const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };

type DealFx = { headline: string; points: number; title: string; secs: number; reduce: boolean };

const Points = ({ points, delay = 0.4, className = "" }: { points: number; delay?: number; className?: string }) => (
  <motion.p className={`font-display text-[clamp(28px,6vw,52px)] font-black text-brass drop-shadow-[3px_3px_0_#0B2A3C] ${className}`}
    initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay, type: "spring", stiffness: 300, damping: 14 }}>
    +{points} points
  </motion.p>
);

/** The original: rays, a burst of coins and leaves, and a DEAL! stamp slamming down. */
function FxStamp({ headline, points, title, secs, reduce }: DealFx) {
  return (
    <>
      {!reduce && (
        <motion.div className="absolute h-[140vmax] w-[140vmax] opacity-30"
          style={{ background: "repeating-conic-gradient(from 0deg, #E2B13C 0deg 6deg, transparent 6deg 24deg)", maskImage: "radial-gradient(circle, black 0%, transparent 55%)", WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 55%)" }}
          initial={{ rotate: 0, scale: 0.6 }} animate={{ rotate: 40, scale: 1 }} transition={{ duration: secs, ease: "linear" }} />
      )}
      <div className="relative flex flex-col items-center text-center">
        {!reduce && <Burst />}
        <motion.div className="relative rounded-[28px] border-[6px] border-kelp-600 bg-white px-10 py-5 shadow-[10px_10px_0_#0B2A3C]"
          initial={{ scale: 3, rotate: -18, opacity: 0 }} animate={{ scale: [3, 0.92, 1], rotate: [-18, -6, -8], opacity: 1 }}
          transition={{ duration: 0.45, times: [0, 0.75, 1], ease: "easeIn" }}>
          <p className="font-display text-[clamp(56px,13vw,132px)] font-black leading-none tracking-tight text-kelp-600">{headline || "DEAL!"}</p>
        </motion.div>
        <Points points={points} className="mt-6" />
        <motion.p className="mt-3 rounded-full bg-deep px-4 py-1.5 text-[15px] font-semibold text-white"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}>
          The sharks invested in {title}
        </motion.p>
      </div>
    </>
  );
}

/** One arm reaching in from the side: suit sleeve, white cuff, open hand. */
function Arm({ flip }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 300 120" className="h-[clamp(70px,14vw,130px)] w-auto" style={flip ? { transform: "scaleX(-1)" } : undefined} aria-hidden="true">
      <rect x="0" y="30" width="178" height="60" rx="10" fill={flip ? "#1F7A5C" : "#0B2A3C"} />
      <rect x="168" y="26" width="26" height="68" rx="6" fill="#fff" stroke="#0B2A3C" strokeWidth="4" />
      <rect x="190" y="36" width="96" height="48" rx="24" fill="#F2C9A0" stroke="#0B2A3C" strokeWidth="4" />
      <ellipse cx="226" cy="34" rx="22" ry="11" fill="#F2C9A0" stroke="#0B2A3C" strokeWidth="4" transform="rotate(-18 226 34)" />
      <path d="M246 50 h30 M246 62 h32 M246 74 h28" stroke="#0B2A3C" strokeWidth="3" strokeLinecap="round" opacity="0.45" />
    </svg>
  );
}

/** Two arms swing in from both sides and shake on it. */
function FxHandshake({ headline, points, title, secs, reduce }: DealFx) {
  const pumps = Math.max(1, Math.floor((secs - 1.2) / 0.5));
  const pump = reduce ? {} : { y: [0, -14, 10, 0] };
  const pumpT = { delay: 0.5, duration: 0.5, repeat: pumps - 1, ease: "easeInOut" as const };
  return (
    <div className="relative flex w-full flex-col items-center text-center">
      <motion.p className="font-display text-[clamp(48px,11vw,116px)] font-black leading-none tracking-tight text-white drop-shadow-[5px_5px_0_#0B2A3C]"
        initial={{ scale: 0.2, opacity: 0, rotate: -6 }} animate={{ scale: 1, opacity: 1, rotate: -3 }} transition={{ delay: 0.45, type: "spring", stiffness: 260, damping: 12 }}>
        {headline || "IT'S A DEAL!"}
      </motion.p>
      <div className="relative mt-6 flex h-[clamp(80px,15vw,140px)] w-full items-center justify-center">
        {!reduce && (
          <motion.span className="absolute h-40 w-40 rounded-full border-[6px] border-brass" aria-hidden="true"
            initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 2.6], opacity: [0, 1, 0] }} transition={{ delay: 0.42, duration: 0.7 }} />
        )}
        <motion.div className="absolute right-1/2 mr-[-34px]" initial={{ x: "-70vw" }} animate={{ x: 0, ...pump }}
          transition={{ x: { duration: 0.45, ease: [0.3, 1.4, 0.6, 1] }, y: pumpT }}><Arm /></motion.div>
        <motion.div className="absolute left-1/2 ml-[-34px]" initial={{ x: "70vw" }} animate={{ x: 0, ...pump }}
          transition={{ x: { duration: 0.45, ease: [0.3, 1.4, 0.6, 1] }, y: pumpT }}><Arm flip /></motion.div>
      </div>
      <Points points={points} delay={0.6} className="mt-6" />
      <motion.p className="mt-3 rounded-full bg-deep px-4 py-1.5 text-[15px] font-semibold text-white"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.75 }}>
        Handshake done on {title}
      </motion.p>
    </div>
  );
}

/** A giant cheque slides up, signs itself and gets an APPROVED stamp. */
function FxCheque({ headline, points, title, secs, reduce }: DealFx) {
  const signAt = Math.min(0.55, secs * 0.2), stampAt = Math.min(1.35, secs * 0.45);
  const amount = useCount(points, Math.max(0.4, stampAt - 0.3), 0.35);
  return (
    <motion.div className="relative w-[min(680px,92vw)] rounded-[22px] border-[5px] border-deep bg-[#F4FBF7] p-5 text-left shadow-[12px_12px_0_#0B2A3C] sm:p-7"
      style={{ backgroundImage: "repeating-linear-gradient(135deg, rgba(31,122,92,.06) 0 10px, transparent 10px 20px)" }}
      initial={{ y: "70vh", rotate: 8, opacity: 0 }} animate={{ y: 0, rotate: -3, opacity: 1 }} transition={{ duration: 0.5, ease: [0.2, 1.2, 0.4, 1] }}>
      <div className="flex items-center justify-between gap-3 border-b-2 border-dashed border-kelp/40 pb-3">
        <p className="font-display text-[clamp(18px,3.4vw,26px)] font-black text-kelp-600">Shark Tank Bank</p>
        <p className="font-mono text-[13px] text-deep/60">No. {String(points).padStart(6, "0")}</p>
      </div>
      <p className="mt-4 text-[14px] text-deep/70">Pay to the order of</p>
      <p className="font-display text-[clamp(20px,4vw,30px)] font-bold text-deep">Your startup</p>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <p className="min-w-0 text-[14px] text-deep/70">For: <b className="text-deep">{title}</b></p>
        <p className="rounded-xl border-[3px] border-deep bg-white px-4 py-1 font-display text-[clamp(24px,5vw,40px)] font-black text-kelp-600">{amount} pts</p>
      </div>
      <div className="mt-4 flex justify-end">
        <svg viewBox="0 0 260 70" className="h-14 w-56" aria-hidden="true">
          <motion.path d="M6 50 C 26 8, 40 8, 44 40 S 70 62, 82 30 S 104 6, 112 44 C 118 64, 140 24, 156 34 S 186 56, 204 30 S 236 26, 254 40"
            fill="none" stroke="#0B2A3C" strokeWidth="4" strokeLinecap="round"
            variants={DRAW} initial={reduce ? "show" : "hide"} animate="show" transition={{ delay: signAt, duration: Math.max(0.3, stampAt - signAt - 0.15), ease: "easeInOut" }} />
          <line x1="0" y1="64" x2="260" y2="64" stroke="#0B2A3C" strokeWidth="2" opacity=".4" />
        </svg>
      </div>
      <motion.p className="absolute -right-3 -top-6 rotate-[10deg] rounded-2xl border-[5px] border-coral bg-white/90 px-4 py-1 font-display text-[clamp(30px,7vw,60px)] font-black text-coral shadow-[6px_6px_0_#0B2A3C] sm:-right-8"
        initial={{ scale: 3, opacity: 0 }} animate={{ scale: [3, 0.9, 1], opacity: 1 }} transition={{ delay: stampAt, duration: 0.35, times: [0, 0.75, 1], ease: "easeIn" }}>
        {headline || "APPROVED!"}
      </motion.p>
    </motion.div>
  );
}

/** Coins and notes pour down while the headline bounces in. */
function FxCashRain({ headline, points, title, secs, reduce }: DealFx) {
  const total = useCount(points, Math.min(1.2, secs * 0.5), 0.3);
  return (
    <>
      {!reduce && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 34 }).map((_, i) => {
            const note = i % 3 === 0, dur = secs * (0.55 + rnd(i, 2) * 0.35), delay = rnd(i, 3) * Math.max(0.1, secs - dur - 0.1);
            return (
              <motion.span key={i} className="absolute top-0 block" style={{ left: `${rnd(i) * 96}%` }}
                initial={{ y: "-12vh", rotate: rnd(i, 4) * 180 }} animate={{ y: "112vh", rotate: rnd(i, 4) * 180 + (i % 2 ? 540 : -540) }}
                transition={{ duration: dur, delay, ease: "easeIn" }}>
                {note
                  ? <span className="grid h-7 w-14 place-items-center rounded-[4px] border-2 border-kelp-600 bg-kelp-300 font-display text-[12px] font-black text-kelp-600 shadow-[2px_2px_0_#0B2A3C]">₹</span>
                  : <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-brass-600 bg-brass text-[12px] font-black text-deep">₹</span>}
              </motion.span>
            );
          })}
        </div>
      )}
      <div className="relative flex flex-col items-center text-center">
        <motion.p className="font-display text-[clamp(44px,10.5vw,112px)] font-black leading-none tracking-tight text-brass drop-shadow-[5px_5px_0_#0B2A3C]"
          initial={{ y: -260, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 180, damping: 9 }}>
          {headline || "SHARKS ARE IN!"}
        </motion.p>
        <motion.p className="mt-5 rounded-2xl border-[4px] border-deep bg-white px-6 py-2 font-display text-[clamp(28px,6vw,52px)] font-black text-kelp-600 shadow-[6px_6px_0_#0B2A3C]"
          initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.3, type: "spring", stiffness: 300, damping: 13 }}>
          +{total} points
        </motion.p>
        <motion.p className="mt-3 rounded-full bg-deep px-4 py-1.5 text-[15px] font-semibold text-white" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.55 }}>
          Money's raining on {title}
        </motion.p>
      </div>
    </>
  );
}

/** A stock chart shoots up, with a ticker tape running underneath. */
function FxTicker({ headline, points, title, secs, reduce }: DealFx) {
  const draw = Math.min(1, secs * 0.35);
  const tape = `ECO ▲ +${points}   ·   ${title.toUpperCase()} ▲ DEAL   ·   SHARKS BUYING   ·   VALUATION ▲   ·   `;
  return (
    <>
      <div className="absolute inset-0 bg-deep/80" aria-hidden="true" />
      <div className="relative flex w-full flex-col items-center px-4 text-center">
        <svg viewBox="0 0 400 180" className="w-[min(640px,92vw)]" aria-hidden="true">
          {[40, 80, 120, 160].map((y) => <line key={y} x1="0" x2="400" y1={y} y2={y} stroke="#7FD3E6" strokeOpacity=".15" />)}
          <motion.path d="M0 168 L40 150 L70 158 L110 120 L150 132 L190 92 L230 104 L270 60 L310 72 L350 26 L392 12 L392 180 L0 180 Z" fill="#1F7A5C" fillOpacity=".35"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: draw * 0.7, duration: 0.4 }} />
          <motion.path d="M0 168 L40 150 L70 158 L110 120 L150 132 L190 92 L230 104 L270 60 L310 72 L350 26 L392 12" fill="none" stroke="#7CC4A6" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round"
            variants={DRAW} initial={reduce ? "show" : "hide"} animate="show" transition={{ duration: draw, ease: "easeIn" }} />
          <motion.path d="M376 4 L398 10 L384 28 Z" fill="#7CC4A6" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: draw, duration: 0.2 }} />
        </svg>
        <motion.p className="mt-2 font-display text-[clamp(40px,9vw,96px)] font-black leading-none tracking-tight text-kelp-300 drop-shadow-[4px_4px_0_#000]"
          initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: draw, type: "spring", stiffness: 320, damping: 12 }}>
          {headline || "VALUATION UP!"}
        </motion.p>
        <Points points={points} delay={draw + 0.15} className="mt-4" />
      </div>
      <div className="absolute inset-x-0 bottom-[12vh] overflow-hidden border-y-4 border-brass bg-deep py-2" aria-hidden="true">
        <motion.p className="whitespace-nowrap font-mono text-[clamp(16px,2.6vw,24px)] font-bold text-brass"
          initial={{ x: "0%" }} animate={{ x: reduce ? "0%" : "-50%" }} transition={{ duration: Math.max(2, secs * 1.2), ease: "linear" }}>
          {tape.repeat(6)}
        </motion.p>
      </div>
    </>
  );
}

const DEAL_FX: Record<string, (p: DealFx) => JSX.Element> = { stamp: FxStamp, handshake: FxHandshake, cheque: FxCheque, cashrain: FxCashRain, ticker: FxTicker };
const BACKDROP: Record<string, string> = { stamp: "bg-kelp/20", handshake: "bg-kelp/35", cheque: "bg-aqua/25", cashrain: "bg-kelp/25", ticker: "" };

/**
 * Full-screen celebration, shown once per correct flag. `effect` is one of DEAL_EFFECTS (already picked, see
 * pickDealEffect). It stays up exactly as long as the correct-flag sound plays.
 */
export function DealPopup({ trigger, points, title, text, effect = "stamp", seconds = 2.6 }: { trigger: number; points: number; title: string; text?: string; effect?: string; seconds?: number }) {
  const [show, setShow] = useState(false);
  const reduce = !!useReducedMotion();
  const started = useRef(0);
  useOnBump(trigger, () => { started.current = performance.now(); setShow(true); });
  useEffect(() => {
    if (!show) return;
    const id = setTimeout(() => setShow(false), Math.max(0, seconds * 1000 - (performance.now() - started.current) - 400));
    return () => clearTimeout(id);
  }, [show, seconds, trigger]);
  const Fx = DEAL_FX[effect] ?? FxStamp;
  const overlay = (
    <AnimatePresence>
      {show && (
        <motion.div key={trigger} className={`pointer-events-none fixed inset-0 z-[80] grid place-items-center overflow-hidden backdrop-blur-[1px] ${BACKDROP[effect] ?? BACKDROP.stamp}`}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }} role="status" aria-live="polite" data-effect={effect}>
          <Fx headline={text?.trim() ?? ""} points={points} title={title} secs={seconds} reduce={reduce} />
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}
