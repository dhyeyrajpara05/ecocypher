import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useBackend, useDB, useUser } from "../data/store";
import { Confetti } from "./Confetti";
import { useToast } from "./ui";

/**
 * Hidden Pearl Easter egg on the challenges page: tucked quietly at the bottom-left.
 * Clicking it while the event is live awards +10 bonus points once per team.
 */
export function HiddenPearl() {
  const be = useBackend();
  const db = useDB();
  const user = useUser();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [party, setParty] = useState(0);
  const [banner, setBanner] = useState(false);

  if (!user || user.role !== "player" || !user.teamId) return null;
  const claimed = (db.eggClaims ?? []).some((e) => e.teamId === user.teamId);

  async function claim() {
    if (busy || !be.claimEasterEgg) return;
    setBusy(true);
    try {
      const r = await be.claimEasterEgg();
      if (r.awarded) {
        setParty((n) => n + 1);
        setBanner(true);
        setTimeout(() => setBanner(false), 4500);
        toast(r.message, "ok");
      } else {
        toast(r.message, "info");
      }
    } catch (err) {
      toast((err as Error).message, "bad");
    } finally {
      setBusy(false);
    }
  }

  const node = (
    <>
      <Confetti fire={party} />
      <motion.button
        type="button"
        onClick={claim}
        disabled={busy}
        aria-label={claimed ? "Hidden Pearl claimed (+10 points)" : "A tiny pearl shell"}
        title={claimed ? "Hidden Pearl claimed (+10 pts)" : "…"}
        className={`fixed bottom-3 left-3 z-[55] cursor-pointer rounded-full p-1.5 transition-opacity ${
          claimed ? "opacity-80" : "opacity-30 hover:opacity-100"
        }`}
        whileHover={{ scale: 1.15, rotate: -6 }}
        whileTap={{ scale: 0.92 }}
      >
        <svg width="26" height="24" viewBox="0 0 32 28" aria-hidden="true">
          <path d="M4 18 C 6 8, 26 8, 28 18 C 24 24, 8 24, 4 18 Z" fill={claimed ? "#E2B13C" : "#7CC4A6"} stroke="#0B2A3C" strokeWidth="1.6" />
          <path d="M7 18 C 10 13, 22 13, 25 18" fill="none" stroke="#0B2A3C" strokeWidth="1.2" opacity=".45" />
          <circle cx="16" cy="14" r="4.2" fill={claimed ? "#FFF8DC" : "#F4FAF9"} stroke="#0B2A3C" strokeWidth="1.3" />
          {claimed && <circle cx="14.7" cy="12.7" r="1.1" fill="#E2B13C" />}
        </svg>
      </motion.button>
      <AnimatePresence>
        {banner && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ y: -50, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -40, opacity: 0 }}
            className="pointer-events-none fixed inset-x-0 top-6 z-[90] flex justify-center px-4"
          >
            <p className="rounded-full border-2 border-deep bg-brass px-5 py-2.5 font-display text-[15px] font-bold text-deep shadow-[4px_4px_0_#0B2A3C]">
              Hidden Pearl found! +10 bonus points for your team
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
