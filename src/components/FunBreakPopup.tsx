import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export interface FunBreak {
  id: "pacman" | "bongocat" | "papertoilet";
  url: string;
  badge: string;
  title: string;
  subtitle: string;
  cta: string;
}

export const FUN_BREAKS: FunBreak[] = [
  {
    id: "pacman",
    url: "https://pacmanjd.neocities.org/",
    badge: "Arcade Bonus",
    title: "Pac-Man Break!",
    subtitle: "Nice solve. Take a quick arcade chomp before the next flag.",
    cta: "Play Pac-Man",
  },
  {
    id: "bongocat",
    url: "https://bongo.cat/",
    badge: "Rhythm Bonus",
    title: "Bongo Cat Jam!",
    subtitle: "Drop a celebratory beat — you earned it.",
    cta: "Open Bongo Cat",
  },
  {
    id: "papertoilet",
    url: "https://papertoilet.com/",
    badge: "Chill Bonus",
    title: "Unroll & Unwind!",
    subtitle: "Quick brain-reset break before diving back into the tank.",
    cta: "Open Paper Toilet",
  },
];

/** Picks a fun break for ~40% of challenges deterministically so a few challenges unlock one. */
export function funBreakForChallenge(challengeId: string): FunBreak | null {
  let h = 0;
  for (let i = 0; i < challengeId.length; i++) h = (h * 31 + challengeId.charCodeAt(i)) >>> 0;
  if (h % 5 >= 2) return null;
  return FUN_BREAKS[h % FUN_BREAKS.length];
}

function BreakArt({ kind }: { kind: FunBreak["id"] }) {
  if (kind === "pacman") {
    return (
      <div className="mx-auto mb-3 flex items-center justify-center gap-3" aria-hidden="true">
        <motion.svg width="48" height="48" viewBox="0 0 48 48" animate={{ rotate: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 0.45 }}>
          <circle cx="24" cy="24" r="20" fill="#E2B13C" />
          <motion.path d="M24 24 L44 12 L44 36 Z" fill="#0B2A3C"
            animate={{ scaleY: [1, 0.15, 1] }} transition={{ repeat: Infinity, duration: 0.35 }} style={{ originY: "24px" }} />
        </motion.svg>
        {[0, 1, 2].map((i) => (
          <motion.span key={i} className="h-3 w-3 rounded-full bg-brass"
            animate={{ opacity: [0.3, 1, 0.3], scale: [0.8, 1.15, 0.8] }}
            transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.2 }} />
        ))}
      </div>
    );
  }
  if (kind === "bongocat") {
    return (
      <div className="mx-auto mb-3 flex flex-col items-center" aria-hidden="true">
        <motion.div animate={{ y: [0, -7, 0] }} transition={{ repeat: Infinity, duration: 0.5 }}
          className="flex items-end gap-2">
          <svg width="64" height="46" viewBox="0 0 64 46">
            <path d="M12 18 L18 4 L26 14 L38 14 L46 4 L52 18 C56 26, 52 40, 32 40 C12 40, 8 26, 12 18 Z" fill="#FFFFFF" stroke="#0B2A3C" strokeWidth="2.5" />
            <circle cx="24" cy="24" r="2.5" fill="#0B2A3C" />
            <circle cx="40" cy="24" r="2.5" fill="#0B2A3C" />
            <path d="M29 28 Q32 31 35 28" stroke="#0B2A3C" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        </motion.div>
        <div className="mt-1 flex gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <motion.span key={i} className="w-2 rounded-full bg-kelp-300"
              animate={{ height: [8, 20, 8] }} transition={{ repeat: Infinity, duration: 0.45, delay: i * 0.1 }} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto mb-3 flex flex-col items-center" aria-hidden="true">
      <motion.div className="h-11 w-14 rounded-xl border-2 border-deep bg-white shadow-[3px_3px_0_#0B2A3C]"
        animate={{ rotate: [0, -5, 5, 0] }} transition={{ repeat: Infinity, duration: 1.4 }} />
      <motion.div className="h-8 w-10 rounded-b-lg border-x-2 border-b-2 border-dashed border-deep/60 bg-foam"
        animate={{ scaleY: [0.6, 1.2, 0.6] }} transition={{ repeat: Infinity, duration: 1.1 }} style={{ originY: "0%" }} />
    </div>
  );
}

const VARIANTS = {
  pacman: { initial: { x: "-45vw", opacity: 0, rotate: -6 }, animate: { x: 0, opacity: 1, rotate: 0 }, exit: { x: "35vw", opacity: 0 } },
  bongocat: { initial: { scale: 0.35, y: 40, opacity: 0 }, animate: { scale: 1, y: 0, opacity: 1 }, exit: { scale: 0.7, opacity: 0 } },
  papertoilet: { initial: { y: "-35vh", scaleY: 0.5, opacity: 0 }, animate: { y: 0, scaleY: 1, opacity: 1 }, exit: { y: "25vh", opacity: 0 } },
} as const;

export function FunBreakPopup({
  trigger,
  item,
  delayMs = 0,
}: {
  trigger: number;
  item: FunBreak | null;
  delayMs?: number;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!trigger || !item) return;
    const t = setTimeout(() => setOpen(true), delayMs);
    return () => clearTimeout(t);
  }, [trigger, item, delayMs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!item) return null;
  const v = VARIANTS[item.id];

  const overlay = (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[85] grid place-items-center bg-deep/65 p-4 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label={item.title}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <motion.div
            className="w-full max-w-md rounded-3xl border-[3px] border-deep bg-white p-7 text-center shadow-[10px_10px_0_#0B2A3C]"
            initial={v.initial}
            animate={v.animate}
            exit={v.exit}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
          >
            <BreakArt kind={item.id} />
            <span className="inline-block rounded-full bg-brass-100 px-3 py-1 text-[12px] font-bold uppercase tracking-wider text-brass-600">
              {item.badge}
            </span>
            <h3 className="mt-3 font-display text-[26px] font-bold text-deep">{item.title}</h3>
            <p className="mt-1.5 text-[14.5px] text-deep/75">{item.subtitle}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="btn btn-kelp"
              >
                {item.cta} ↗
              </a>
              <button type="button" className="btn btn-line" onClick={() => setOpen(false)}>
                Keep solving
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}
