import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Confetti } from "../components/Confetti";
import { Tank } from "../components/Tank";
import { BigTimer, useEventClock } from "../components/chrome";
import { CountUp, Logo } from "../components/ui";
import { scoreboard } from "../data/scoring";
import { useDB, useNow, useUser } from "../data/store";
import type { ScoreRow } from "../data/types";
import { clock, dateTime } from "../lib/format";

const SHARK_COLOURS = ["#E2B13C", "#7CC4A6", "#7FD3E6", "#F59A7A", "#A9DCD5", "#D9534F", "#8E4B7A", "#6A5ACD"];

function StageShark({ colour, leader }: { colour: string; leader: boolean }) {
  return (
    <svg viewBox="0 0 64 34" width="54" height="29" aria-hidden="true">
      {leader && (
        <motion.path d="M30 4 l4 -4 l3 5 l4 -5 l3 5 l4 -4 l-2 9 h-14 z" fill="#E2B13C" stroke="#B88A1F" strokeWidth="1"
          animate={{ rotate: [-6, 6, -6], y: [0, -1.5, 0] }} transition={{ repeat: Infinity, duration: 1.5 }} style={{ originX: "40px", originY: "10px" }} />
      )}
      <motion.path d="M2 20 L 10 12 L 9 20 L 10 28 Z" fill={colour} animate={{ rotate: [-14, 14, -14] }} transition={{ repeat: Infinity, duration: 0.42 }} style={{ originX: "10px", originY: "20px" }} />
      <path d="M9 20 C 16 10, 44 8, 62 20 C 46 30, 18 30, 9 20 Z" fill={colour} />
      <path d="M18 23 C 30 29, 48 28, 60 21 C 46 26, 30 26, 18 23 Z" fill="#fff" opacity=".88" />
      <path d="M30 13 L 36 4 L 40 13 Z" fill={colour} />
      <circle cx="51" cy="17" r="2" fill="#0B2A3C" />
      <path d="M52 22 l 2 2 l 2 -2 l 2 2" stroke="#0B2A3C" strokeWidth="1" fill="none" />
    </svg>
  );
}

const RANK_STYLE: Record<number, string> = {
  1: "border-brass/70 bg-brass/15 shadow-[0_0_24px_-8px_rgba(226,177,60,0.45)]",
  2: "border-aqua/45 bg-white/10",
  3: "border-kelp-300/45 bg-kelp/15",
};

const MEDAL: Record<number, string> = { 1: "👑", 2: "🥈", 3: "🥉" };

/**
 * Dedicated projector / stage view: displays only the event timer and live scoreboard,
 * layered over the living ocean tank with live solve celebrations and interactive sharks.
 */
export default function LiveBoard() {
  const db = useDB();
  const user = useUser();
  const now = useNow(1000);
  const clockState = useEventClock();
  const isAdmin = user?.role === "admin";
  const frozen = db.settings.freezeAt && !isAdmin ? new Date(db.settings.freezeAt) : undefined;
  const isFrozen = !!(frozen && frozen < now);
  const hidden = !db.settings.scoreboardVisible && !isAdmin;
  const rows = scoreboard(db, { until: isFrozen ? frozen : undefined });

  const [celebrate, setCelebrate] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [splash, setSplash] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const colourOf = (id: string) => SHARK_COLOURS[Math.max(0, db.teams.findIndex((t) => t.id === id)) % SHARK_COLOURS.length];

  // Track rank shifts and live solves to trigger celebratory confetti & stage callouts.
  const totalSolves = rows.reduce((sum, r) => sum + r.solves, 0);
  const leader = rows[0]?.score ? rows[0] : null;
  const prevRef = useRef<{ solves: number; leaderId: string | null; ranks: Record<string, number> } | null>(null);
  const [rankDelta, setRankDelta] = useState<Record<string, number>>({});

  useEffect(() => {
    const currentRanks = Object.fromEntries(rows.map((r) => [r.teamId, r.rank]));
    const prev = prevRef.current;
    if (!prev) {
      prevRef.current = { solves: totalSolves, leaderId: leader?.teamId ?? null, ranks: currentRanks };
      return;
    }
    const delta: Record<string, number> = {};
    for (const r of rows) {
      if (prev.ranks[r.teamId] && prev.ranks[r.teamId] !== r.rank) delta[r.teamId] = prev.ranks[r.teamId] - r.rank;
    }
    if (Object.keys(delta).length) setRankDelta(delta);

    if (leader && prev.leaderId && leader.teamId !== prev.leaderId) {
      setCelebrate((n) => n + 1);
      setBanner(`New leader in the tank: ${leader.teamName} (${leader.score} pts)`);
    } else if (totalSolves > prev.solves) {
      setCelebrate((n) => n + 1);
      const latestTeam = [...rows].sort((a, b) => Date.parse(b.lastSolveAt ?? "") - Date.parse(a.lastSolveAt ?? ""))[0];
      if (latestTeam) setBanner(`Deal closed! ${latestTeam.teamName} just scored (${latestTeam.score} pts)`);
    }
    prevRef.current = { solves: totalSolves, leaderId: leader?.teamId ?? null, ranks: currentRanks };
  }, [rows, totalSolves, leader]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 5000);
    return () => clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    const sync = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch { /* fullscreen denied */ }
  }

  const maxScore = Math.max(1, ...rows.map((r) => r.score));
  const statusBadge = isFrozen
    ? { label: `Frozen · ${dateTime(db.settings.freezeAt)}`, tone: "bg-brass text-deep" }
    : clockState.status === "live"
      ? { label: "Live", tone: "bg-kelp text-white" }
      : clockState.status === "ended"
        ? { label: "Finished", tone: "bg-coral text-white" }
        : { label: "Standby", tone: "bg-white/15 text-aqua" };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#071d29] text-white">
      <Tank surface={20} />
      {/* Subtle dark veil so scoreboard typography stays high-contrast on projectors */}
      <div className="pointer-events-none absolute inset-0 bg-[#071d29]/45" aria-hidden="true" />
      <Confetti fire={celebrate} />

      <header className="relative z-10 mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-8">
        <div className="flex items-center gap-3">
          <Logo light />
          <span className="hidden text-sm font-medium text-aqua/75 sm:inline">· {db.settings.eventName}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold uppercase tracking-wider ${statusBadge.tone}`}>
            {clockState.status === "live" && !isFrozen && <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />}
            {statusBadge.label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-sm btn-ghost-light" onClick={() => setCelebrate((n) => n + 1)}>
            Release fish confetti
          </button>
          <button type="button" className="btn btn-sm btn-ghost-light" onClick={toggleFullscreen}>
            {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
          <Link to="/scoreboard" className="btn btn-sm btn-ghost-light">Back</Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-5 py-6 sm:px-8">
        {/* Hero Timer + Leader Spotlight */}
        <section className="grid gap-5 rounded-3xl border border-white/15 bg-deep/75 p-6 backdrop-blur-md lg:grid-cols-[1.15fr_1fr] lg:items-center">
          <BigTimer dark />
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 px-5 py-4">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-aqua/75">Leading the tank</p>
              {hidden ? (
                <p className="mt-1 font-display text-[22px] font-bold text-brass">Scores hidden</p>
              ) : leader ? (
                <>
                  <p className="mt-1 font-display text-[26px] font-bold text-brass">{leader.teamName}</p>
                  <p className="text-[14px] text-aqua/80">{leader.score.toLocaleString("en-IN")} points · {leader.solves} solved</p>
                </>
              ) : (
                <p className="mt-1 font-display text-[22px] font-bold text-aqua">Waiting for first solve</p>
              )}
            </div>
            <div className="flex items-center gap-6 text-right">
              <div>
                <p className="text-[12px] text-aqua/70">Teams</p>
                <p className="font-display text-[26px] font-bold tabular">{rows.length}</p>
              </div>
              <div>
                <p className="text-[12px] text-aqua/70">Total solves</p>
                <p className="font-display text-[26px] font-bold tabular text-kelp-300">{hidden ? "–" : totalSolves}</p>
              </div>
            </div>
          </div>
        </section>

        <AnimatePresence>
          {banner && (
            <motion.div role="status" aria-live="polite"
              initial={{ y: -14, opacity: 0, scale: 0.97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -10, opacity: 0 }}
              className="rounded-2xl border-2 border-brass bg-brass px-5 py-3 text-center font-display text-[17px] font-bold text-deep shadow-lg">
              {banner}
            </motion.div>
          )}
        </AnimatePresence>

        {hidden ? (
          <div className="my-auto rounded-3xl border border-white/15 bg-deep/75 px-8 py-14 text-center backdrop-blur-md">
            <p className="font-display text-[28px] font-bold text-brass">Scoreboard hidden for suspense</p>
            <p className="mt-2 text-[16px] text-aqua/80">Keep cracking challenges — the organisers will reveal standings soon.</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="my-auto rounded-3xl border border-white/15 bg-deep/75 px-8 py-14 text-center backdrop-blur-md">
            <p className="font-display text-[26px] font-bold">No teams in the tank yet</p>
            <p className="mt-2 text-[15px] text-aqua/80">Teams appear here automatically once added.</p>
          </div>
        ) : (
          <>
            {/* Top 3 podium */}
            <section aria-label="Top teams" className="grid gap-4 md:grid-cols-3">
              {rows.slice(0, 3).map((r) => (
                <motion.div key={r.teamId} layout transition={{ type: "spring", stiffness: 320, damping: 28 }}
                  className={`relative overflow-hidden rounded-2xl border px-5 py-4 backdrop-blur-md ${RANK_STYLE[r.rank] ?? "border-white/15 bg-deep/70"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold uppercase tracking-wider text-aqua/75">
                        {MEDAL[r.rank] ?? ""} Rank #{r.rank}
                      </p>
                      <p className="mt-1 truncate font-display text-[20px] font-bold text-white">{r.teamName}</p>
                      <p className="mt-0.5 text-[13px] text-aqua/75">{r.solves} solved{r.lastSolveAt ? ` · ${clock(r.lastSolveAt)}` : ""}</p>
                    </div>
                    <div className="text-right">
                      <CountUp value={r.score} className="font-display text-[30px] font-black text-brass" />
                      <span className="block text-[11px] uppercase tracking-wider text-aqua/65">points</span>
                    </div>
                  </div>
                </motion.div>
              ))}
            </section>

            {/* Full live shark ladder */}
            <section aria-label="Scoreboard" className="rounded-3xl border border-white/15 bg-deep/75 p-4 backdrop-blur-md sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-[18px] font-bold text-white">Live standings</h2>
                <span className="text-[12.5px] text-aqua/70">Click any shark to make it splash</span>
              </div>
              <LayoutGroup>
                <ol className={`grid gap-2.5 ${rows.length > 8 ? "xl:grid-cols-2" : ""}`}>
                  {rows.map((r: ScoreRow) => {
                    const pct = r.score > 0 ? Math.max(4, Math.round((r.score / maxScore) * 100)) : 0;
                    const delta = rankDelta[r.teamId] ?? 0;
                    return (
                      <motion.li key={r.teamId} layout transition={{ type: "spring", stiffness: 360, damping: 32 }}
                        className={`relative overflow-hidden rounded-2xl border px-4 py-3 ${RANK_STYLE[r.rank] ?? "border-white/10 bg-white/5"}`}>
                        <div className="flex items-center gap-3">
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full font-display text-[14px] font-bold ${r.rank === 1 && r.score > 0 ? "bg-brass text-deep" : "bg-white/10 text-white"}`}>
                            {r.rank}
                          </span>
                          <span className="w-8 shrink-0 text-center text-[12px] font-bold tabular">
                            {delta > 0 ? <span className="text-kelp-300">▲{delta}</span> : delta < 0 ? <span className="text-coral">▼{-delta}</span> : <span className="text-white/25">–</span>}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-[15.5px] font-semibold text-white">{r.teamName}</span>
                              <span className="shrink-0 font-display text-[20px] font-bold tabular text-brass">{r.score.toLocaleString("en-IN")}</span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                                <motion.div className="h-full rounded-full" style={{ background: colourOf(r.teamId) }}
                                  initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ type: "spring", stiffness: 80, damping: 18 }} />
                              </div>
                              <motion.button type="button" className="shrink-0 cursor-pointer"
                                animate={{ y: splash === r.teamId ? [-12, 0] : [0, -2, 0] }}
                                transition={splash === r.teamId ? { duration: 0.38 } : { repeat: Infinity, duration: 1.8 + (r.rank % 3) * 0.25 }}
                                onClick={() => { setSplash(r.teamId); setTimeout(() => setSplash(null), 420); }}
                                aria-label={`Splash ${r.teamName} shark`}>
                                <StageShark colour={colourOf(r.teamId)} leader={r.rank === 1 && r.score > 0} />
                              </motion.button>
                            </div>
                          </div>
                        </div>
                      </motion.li>
                    );
                  })}
                </ol>
              </LayoutGroup>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
