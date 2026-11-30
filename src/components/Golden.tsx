import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";
import type { RewardSet } from "../data/types";
import { useRun } from "./ui";
import { useBackend } from "../data/store";
import { useOnBump } from "./Faaah";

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
  return (
    <AnimatePresence>
      {show && (
        <motion.div key={trigger} className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto overflow-x-hidden bg-deep/80 p-4 backdrop-blur-[3px]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}
          role="dialog" aria-modal="true" aria-label="Golden ticket" onMouseDown={(e) => e.target === e.currentTarget && setShow(false)}>
          {!reduce && (
            // Decorations live in their own clipped layer so they never add scrollbars.
            <div className="pointer-events-none fixed inset-0 grid place-items-center overflow-hidden" aria-hidden="true">
              <motion.div className="absolute h-[150vmax] w-[150vmax] opacity-40"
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
          <motion.div className="relative w-full max-w-xl"
            initial={{ scale: 0.3, rotate: -12, opacity: 0, y: 40 }} animate={{ scale: 1, rotate: -2, opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 220, damping: 15 }}>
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
                <p className="mt-2 font-display text-[clamp(38px,9vw,68px)] font-black leading-[0.95] tracking-tight text-deep">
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
}
