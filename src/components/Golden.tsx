import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RewardSet } from "../data/types";
import { useRun } from "./ui";
import { useBackend } from "../data/store";
import { isMuted, useOnBump } from "./Faaah";

const GOLD = "linear-gradient(135deg, #8A6414 0%, #E2B13C 22%, #FFF1B8 45%, #E2B13C 62%, #B88A1F 100%)";

/** Five-point star, used on the ticket and the card ribbon. */
export function Star({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor" />
    </svg>
  );
}

/** The team's reward files as download buttons. */
export function RewardFiles({ set }: { set: RewardSet }) {
  const be = useBackend();
  const run = useRun();
  return (
    <ul className="flex flex-wrap gap-2">
      {set.files.map((f) => (
        <li key={f.url}>
          <button type="button" onClick={() => run(be.downloadFile(f))}
            className="inline-flex items-center gap-2 rounded-full border-2 border-deep bg-white px-4 py-2 text-[14px] font-semibold text-deep shadow-[3px_3px_0_#0B2A3C] transition-transform hover:-translate-y-0.5">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>
            {f.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Gold panel inside a solved golden-ticket challenge: the team's reward, downloadable any time. */
export function GoldenPanel({ set }: { set: RewardSet | null }) {
  return (
    <div className="mt-6 rounded-2xl p-[2px]" style={{ background: GOLD }}>
      <div className="rounded-[14px] bg-brass-100 px-5 py-4">
        <p className="flex items-center gap-2 font-display text-[15px] font-bold text-brass-600"><Star size={16} />Your golden ticket</p>
        {set ? (
          <>
            <p className="mt-1 text-[14px] text-deep/80">Your team's reward: <b>{set.label}</b>. Only your team can download it.</p>
            <div className="mt-3"><RewardFiles set={set} /></div>
          </>
        ) : (
          <p className="mt-1 text-[14px] text-deep/80">Your team earned a golden ticket. An organiser will hand you your reward; it will appear here.</p>
        )}
      </div>
    </div>
  );
}

let audio: AudioContext | null = null;

/** One firework's sound: a soft bang and a fizzing crackle. Quiet enough to sit under the solve sound. */
function playBang(volume = 0.5) {
  if (isMuted()) return;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio ??= new AC();
    const ac = audio;
    if (ac.state === "suspended") void ac.resume();
    const t = ac.currentTime + 0.01;
    const noise = (len: number) => {
      const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * len), ac.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = b;
      return src;
    };
    // bang
    const bang = noise(0.6), lp = ac.createBiquadFilter(), g = ac.createGain();
    lp.type = "lowpass"; lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.5);
    g.gain.setValueAtTime(volume, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    bang.connect(lp).connect(g).connect(ac.destination); bang.start(t);
    // crackle: lots of tiny high clicks right after
    for (let i = 0; i < 14; i++) {
      const at = t + 0.12 + Math.random() * 0.6, c = noise(0.02), hp = ac.createBiquadFilter(), cg = ac.createGain();
      hp.type = "highpass"; hp.frequency.value = 3000;
      cg.gain.setValueAtTime(volume * 0.35, at); cg.gain.exponentialRampToValueAtTime(0.001, at + 0.02);
      c.connect(hp).connect(cg).connect(ac.destination); c.start(at);
    }
  } catch { /* audio unavailable */ }
}

const SPARK_COLOURS = ["#FFE7A3", "#E2B13C", "#FFFFFF", "#F59A7A", "#7FD3E6", "#7CC4A6", "#FFD34D"];
type Rocket = { x: number; y: number; vx: number; vy: number; ty: number; hue: string };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; hue: string; size: number };

/**
 * Full-screen fireworks on a canvas: rockets climb from the bottom and burst into gold and coloured sparks.
 * A big opening volley, then a steady show for as long as it is mounted. Each burst makes a bang (the first few).
 */
export function Fireworks({ sound = true }: { sound?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext("2d");
    if (!g) return;
    let w = 0, h = 0, raf = 0, last = performance.now(), next = 0, launched = 0, bangs = 0;
    const started = last;
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);
    const rockets: Rocket[] = [], sparks: Spark[] = [];
    const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    const launch = () => {
      const x = w * (0.12 + Math.random() * 0.76);
      rockets.push({ x, y: h + 10, vx: (Math.random() - 0.5) * 1.2, vy: -(h * 0.0105 + Math.random() * 2.5), ty: h * (0.12 + Math.random() * 0.33), hue: pick(SPARK_COLOURS) });
      launched++;
    };
    const burst = (r: Rocket) => {
      const n = 70 + Math.floor(Math.random() * 50), speed = 2.2 + Math.random() * 2.6, ring = Math.random() < 0.3;
      const second = pick(SPARK_COLOURS);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2, v = ring ? speed : speed * (0.3 + Math.random() * 0.7);
        const max = 55 + Math.random() * 35;
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, hue: i % 3 ? r.hue : second, size: 1.8 + Math.random() * 1.8 });
      }
      if (sound && bangs < 12) { bangs++; playBang(bangs <= 4 ? 0.45 : 0.25); }
    };
    const frame = (t: number) => {
      const dt = Math.min(6, (t - last) / 16.7);  // time-based, so slow screens still get a full show
      last = t;
      const age = (t - started) / 1000;
      if (t >= next) {
        launch();
        if (age < 1.2 && Math.random() < 0.6) launch();   // the opening volley
        next = t + (age < 6 ? 260 + Math.random() * 320 : 900 + Math.random() * 900);
      }
      g.clearRect(0, 0, w, h);
      g.globalCompositeOperation = "lighter";
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 0.035 * dt;
        g.fillStyle = r.hue;
        g.beginPath(); g.arc(r.x, r.y, 2.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(255,231,163,0.35)";
        g.beginPath(); g.arc(r.x - r.vx * 3, r.y - r.vy * 3, 1.6, 0, Math.PI * 2); g.fill();
        if (r.y <= r.ty || r.vy >= -0.5) { burst(r); rockets.splice(i, 1); }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        const px = p.x, py = p.y;
        p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.045 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        if (p.life <= 0) { sparks.splice(i, 1); continue; }
        const k = p.life / p.max;
        g.globalAlpha = Math.min(1, k * 1.6);
        g.strokeStyle = p.hue; g.lineWidth = p.size; g.lineCap = "round";
        g.beginPath(); g.moveTo(px - p.vx * 2, py - p.vy * 2); g.lineTo(p.x, p.y); g.stroke();
        if (k < 0.35 && Math.random() < 0.3) { g.fillStyle = "#fff"; g.fillRect(p.x, p.y, 1.5, 1.5); }  // twinkle as it dies
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); void launched; };
  }, [sound]);
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 h-full w-full" aria-hidden="true" />;
}

/** Gold paper strips and stars drifting down. */
function GoldRain() {
  return (
    <>
      {Array.from({ length: 36 }).map((_, i) => {
        const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * 100, d = 3.2 + ((i * 37) % 23) / 10, delay = ((i * 53) % 40) / 10;
        return (
          <motion.span key={i} className="absolute top-0 block" style={{ left: `${x}%` }}
            initial={{ y: "-6vh", rotate: 0, opacity: 0 }} animate={{ y: "106vh", rotate: (i % 2 ? 1 : -1) * 720, opacity: [0, 1, 1, 0.8] }}
            transition={{ duration: d, delay: delay * 0.6, repeat: Infinity, ease: "linear" }}>
            {i % 4 === 0
              ? <Star size={12 + (i % 3) * 5} className="text-brass" />
              : <span className="block h-3 w-1.5 rounded-[1px]" style={{ background: i % 3 ? "#E2B13C" : "#FFF1B8" }} />}
          </motion.span>
        );
      })}
    </>
  );
}

/**
 * Full-screen golden ticket reveal, shown instead of the usual "DEAL!" pop-up when a team solves a
 * golden-ticket challenge. It stays until closed, so the team can download its reward from it.
 */
export function GoldenReveal({ trigger, points, message, set }: { trigger: number; points: number; message: string; set: RewardSet | null }) {
  const [show, setShow] = useState(false);
  const reduce = useReducedMotion();
  useOnBump(trigger, () => setShow(true));
  useEffect(() => {
    if (!show) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setShow(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [show]);
  const overlay = (
    <AnimatePresence>
      {show && (
        <motion.div key={trigger} className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto overflow-x-hidden bg-deep/80 p-4 backdrop-blur-[3px]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}
          role="dialog" aria-modal="true" aria-label="Golden ticket" onMouseDown={(e) => e.target === e.currentTarget && setShow(false)}>
          {!reduce && (
            // Decorations live in their own clipped layer so they never add scrollbars.
            <div className="pointer-events-none fixed inset-0 grid place-items-center overflow-hidden" aria-hidden="true">
              <Fireworks />
              <GoldRain />
              <motion.div className="absolute h-[150vmax] w-[150vmax] opacity-30"
                style={{ background: "repeating-conic-gradient(from 0deg, #E2B13C 0deg 5deg, transparent 5deg 20deg)", maskImage: "radial-gradient(circle, black 0%, transparent 50%)", WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 50%)" }}
                initial={{ rotate: 0, scale: 0.5 }} animate={{ rotate: 360, scale: 1 }} transition={{ rotate: { duration: 40, ease: "linear", repeat: Infinity }, scale: { duration: 0.8 } }} />
              {Array.from({ length: 18 }).map((_, i) => {
                const a = (i / 18) * Math.PI * 2;
                return (
                  <motion.span key={i} className="absolute left-1/2 top-1/2 text-brass"
                    initial={{ x: 0, y: 0, scale: 0.2, opacity: 1, rotate: 0 }}
                    animate={{ x: Math.cos(a) * (220 + (i % 3) * 70), y: Math.sin(a) * (170 + (i % 4) * 40), scale: 1, opacity: [1, 1, 0], rotate: 220 }}
                    transition={{ duration: 1.6, delay: 0.25, ease: [0.15, 0.8, 0.3, 1] }}>
                    <Star size={14 + (i % 3) * 6} />
                  </motion.span>
                );
              })}
            </div>
          )}
          <motion.div className="relative w-full max-w-xl" style={{ perspective: 1200 }}
            initial={{ scale: 0.3, rotateY: reduce ? 0 : 540, rotate: -12, opacity: 0, y: 40 }} animate={{ scale: 1, rotateY: 0, rotate: -2, opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 120, damping: 16, mass: 1.1 }}>
            {!reduce && (
              <motion.div className="pointer-events-none absolute -inset-8 -z-10 rounded-[48px] blur-2xl" aria-hidden="true" style={{ background: "radial-gradient(circle, rgba(255,215,90,.75), transparent 70%)" }}
                animate={{ opacity: [0.5, 1, 0.5], scale: [0.95, 1.05, 0.95] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} />
            )}
            {/* the ticket */}
            <div className="relative rounded-[28px] p-[5px] shadow-[12px_12px_0_#0B2A3C]" style={{ background: GOLD }}>
              <div className="relative overflow-hidden rounded-[23px] px-7 pb-7 pt-6 text-center sm:px-10" style={{ background: "radial-gradient(circle at 50% 0%, #FFF8DC 0%, #FBF0D2 55%, #F3DE9C 100%)" }}>
                {/* punched notches */}
                <span className="absolute -left-4 top-1/2 h-8 w-8 -translate-y-1/2 rounded-full bg-deep/80" aria-hidden="true" />
                <span className="absolute -right-4 top-1/2 h-8 w-8 -translate-y-1/2 rounded-full bg-deep/80" aria-hidden="true" />
                {!reduce && (
                  <motion.span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 skew-x-[-20deg] bg-white/50" aria-hidden="true"
                    initial={{ x: "-100%" }} animate={{ x: "450%" }} transition={{ duration: 1.4, delay: 0.6, repeat: Infinity, repeatDelay: 2.2 }} />
                )}
                <p className="flex items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-[0.3em] text-brass-600"><Star size={14} />Admit one team<Star size={14} /></p>
                <p className="gold-foil mt-2 font-display text-[clamp(38px,9vw,68px)] font-black leading-[0.95] tracking-tight drop-shadow-[2px_3px_0_#0B2A3C]">
                  {message.trim() || "GOLDEN TICKET!"}
                </p>
                <p className="mt-3 font-display text-[22px] font-black text-brass-600 drop-shadow-[2px_2px_0_#0B2A3C]">+{points} points</p>
                <div className="mx-auto my-5 border-t-2 border-dashed border-brass-600/60" />
                {set ? (
                  <>
                    <p className="text-[15px] text-deep/85">The sharks are all in. Your team's reward: <b>{set.label}</b></p>
                    <p className="mt-1 text-[13px] text-deep/60">Download it now, or any time from this challenge.</p>
                    <div className="mt-4 flex justify-center"><RewardFiles set={set} /></div>
                  </>
                ) : (
                  <p className="text-[15px] text-deep/85">The sharks are all in. An organiser will hand your team its reward; it will appear in this challenge.</p>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-center">
              <button type="button" className="btn bg-white text-deep" onClick={() => setShow(false)}>Back to the challenges</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}
