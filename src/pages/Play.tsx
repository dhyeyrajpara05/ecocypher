import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { AgentNotice } from "../components/AgentNotice";
import { EasterEggs } from "../components/EasterEggs";
import { HiddenPearl } from "../components/HiddenPearl";
import { PythonWorkspace } from "../python/PythonWorkspace";
import { DealPopup, pickDealEffect, playDeal } from "../components/Deal";
import { FunBreakPopup, funBreakForChallenge, type FunBreak } from "../components/FunBreakPopup";
import { GoldenPanel, GoldenReveal, Star } from "../components/Golden";
import { MemePopup, pickEffect, playSound, preloadSound, useMute } from "../components/Faaah";
import { cueFor, CUE_KEYS } from "../data/sounds";
import type { CueKey } from "../data/types";
import { BigTimer, Footer, useEventClock } from "../components/chrome";
import { SiteHeader } from "../components/SiteHeader";
import { THEME_INFO, ThemeArt } from "../components/themes";
import { TurnstileWidget } from "../components/Turnstile";
import { CountUp, Empty, Modal, TypeChip, useToast, useRun } from "../components/ui";
import { attemptsLeft, eventStatus, scoreboard, solveCounts, solves, unlockedHints, visibleChallenges, wrongAttempts } from "../data/scoring";
import { useBackend, useDB, useNow, useUser } from "../data/store";
import type { Challenge, RewardSet } from "../data/types";
import { ago, clock } from "../lib/format";

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

/** Turns http/https URLs in challenge descriptions into clickable links opening in a new tab. */
function linkify(text: string) {
  return text.split(URL_RE).map((part, i) => {
    if (i % 2 === 0) return part;
    const match = /^(.*?)([.,!?;:)\]]*)$/.exec(part);
    const url = match?.[1] || part;
    const trail = match?.[2] || "";
    return (
      <span key={i}>
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="font-medium text-kelp underline decoration-kelp/40 underline-offset-2 break-all hover:text-deep">
          {url}
        </a>
        {trail}
      </span>
    );
  });
}

function Coins() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden="true">
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return (
          <motion.span key={i} className="absolute left-1/2 top-1/2 h-3 w-3 rounded-full bg-brass shadow"
            initial={{ x: 0, y: 0, opacity: 1, scale: .6 }} animate={{ x: Math.cos(a) * 110, y: Math.sin(a) * 70 - 20, opacity: 0, scale: 1 }}
            transition={{ duration: .9, ease: "easeOut" }} />
        );
      })}
    </div>
  );
}

function ChallengeModal({ c, now, onClose }: { c: Challenge | null; now: Date; onClose: () => void }) {
  const be = useBackend();
  const db = useDB();
  const user = useUser()!;
  const toast = useToast();
  const run = useRun();
  const clockState = useEventClock();
  const siteKey = be.turnstileSiteKey?.() ?? null;
  const [flag, setFlag] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [confirmHint, setConfirmHint] = useState<number | null>(null);
  const [celebrate, setCelebrate] = useState(0);
  const [meme, setMeme] = useState<{ n: number; mood: "wrong" | "lastAttempt" | "outOfAttempts"; text: string; effect: string; seconds: number }>({ n: 0, mood: "wrong", text: "", effect: "shark", seconds: 2.5 });
  const [dealSecs, setDealSecs] = useState(2.6);
  const [won, setWon] = useState(0);
  const [wonPoints, setWonPoints] = useState(0);
  const [dealText, setDealText] = useState("");
  const [dealEffect, setDealEffect] = useState("stamp");
  const [golden, setGolden] = useState<{ n: number; message: string; set: RewardSet | null }>({ n: 0, message: "", set: null });
  const [funBreak, setFunBreak] = useState<{ n: number; item: FunBreak | null; delayMs: number }>({ n: 0, item: null, delayMs: 2600 });
  // Load this challenge's meme sounds as soon as it opens, so they play without delay.
  useEffect(() => {
    setTurnstileToken(null);
    if (c) for (const k of CUE_KEYS) preloadSound(be.soundSrc(cueFor(db.soundboard, c.cues, k).sound));
  }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Plays a moment's sound; returns its cue and how long the sound will last (for the pop-up). */
  const fire = (key: CueKey) => {
    const cue = cueFor(be.db().soundboard, c?.cues, key);
    const length = playSound(be.soundSrc(cue.sound), cue.seconds, cue.sound === "builtin:deal" ? playDeal : undefined);
    return { cue, length };
  };
  const [muted, toggleMute] = useMute();
  const type = db.types.find((t) => t.id === c?.typeId);
  const wave = db.waves.find((w) => w.id === c?.waveId);
  const solve = c && solves(db).find((s) => s.teamId === user.teamId && s.challengeId === c.id);
  const solver = solve && db.users.find((u) => u.id === solve.userId);
  const attempts = c ? wrongAttempts(db, user.teamId!, c.id) : 0;
  const left = c ? attemptsLeft(db, user.teamId!, c) : Infinity;
  const opened = c ? unlockedHints(db, user.teamId!, c.id) : new Set<number>();
  const opener = (i: number) => {
    const h = c && db.hintUnlocks.find((x) => x.teamId === user.teamId && x.challengeId === c.id && x.index === i);
    const who = h && db.users.find((u) => u.id === h.userId);
    return who ? (who.id === user.id ? "you" : who.displayName.split(" ")[0]) : "your team";
  };

  async function openHint(i: number) {
    if (!c) return;
    try {
      await be.unlockHint(c.id, i);
      setConfirmHint(null);
      const cost = c.hints[i].cost;
      toast(cost ? `Hint opened. ${cost} points came off your team's score.` : "Hint opened.", "ok");
    } catch (err) { toast((err as Error).message, "bad"); setConfirmHint(null); }
  }
  const theme = c ? THEME_INFO[c.theme] : null;

  const spm = db.settings.submissionsPerMinute;
  const recentSubs = c ? db.submissions.filter((s) => s.teamId === user.teamId && s.challengeId === c.id && Date.parse(s.at) > now.getTime() - 60_000) : [];
  const rateLimited = recentSubs.length >= spm;
  const spmWaitSecs = rateLimited
    ? Math.max(1, Math.ceil((Math.min(...recentSubs.map((s) => Date.parse(s.at))) + 60_000 - now.getTime()) / 1000))
    : 0;
  const lastSubAt = c
    ? db.submissions
        .filter((s) => s.teamId === user.teamId && s.challengeId === c.id)
        .reduce((max, s) => Math.max(max, Date.parse(s.at)), 0)
    : 0;
  const spamWaitSecs = lastSubAt ? Math.max(0, Math.ceil((lastSubAt + 10_000 - now.getTime()) / 1000)) : 0;
  const waitSecs = Math.max(spmWaitSecs, spamWaitSecs);
  const blocked = rateLimited || spamWaitSecs > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!c) return;
    if (siteKey && !turnstileToken) {
      setMsg({ tone: "bad", text: "Complete the verification check first." });
      return;
    }
    setBusy(true);
    try {
      const r = await be.submitFlag(c.id, flag, turnstileToken ?? undefined);
      setMsg({ tone: r.correct ? "ok" : "bad", text: r.message });
      if (r.correct && !r.alreadySolved) {
        setCelebrate((x) => x + 1); setFlag(""); setWonPoints(r.points ?? c.points);
        const f = fire("correct");
        // A golden ticket gets its own gold reveal (which stays up for the downloads) instead of the usual "DEAL!".
        if (r.golden) { const g = r.golden; setGolden((x) => ({ n: x.n + 1, message: g.message, set: g.set })); }
        else {
          setDealText(f.cue.text); setDealEffect(pickDealEffect(f.cue.effect)); setDealSecs(f.cue.seconds); void f.length.then(setDealSecs); setWon((x) => x + 1);
          const fb = funBreakForChallenge(c.id);
          if (fb) setFunBreak((x) => ({ n: x.n + 1, item: fb, delayMs: Math.round(f.cue.seconds * 1000) }));
        }
        toast(`${c.title}: +${r.points} points for your team`, "ok");
      }
      if (r.ok && !r.correct) {
        // Which moment is it? Uses the fresh data the server just sent back.
        const fresh = be.db().challenges.find((x) => x.id === c.id) ?? c;
        const leftNow = attemptsLeft(be.db(), user.teamId!, fresh);
        const mood = fresh.maxAttempts > 0 && leftNow <= 0 ? "outOfAttempts" : fresh.maxAttempts > 0 && leftNow === 1 ? "lastAttempt" : "wrong";
        const { cue, length } = fire(mood);
        const n = meme.n + 1;
        // A random animation each time (unless the admin locked one), lasting exactly as long as the sound.
        setMeme({ n, mood, text: cue.text, effect: pickEffect(cue.effect), seconds: cue.seconds });
        void length.then((s) => setMeme((m) => (m.n === n ? { ...m, seconds: s } : m)));
      }
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
      if (siteKey) { setTurnstileToken(null); setTurnstileReset((n) => n + 1); }
    }
  }

  return (
    <>
      <Modal open={!!c} onClose={() => { setMsg(null); setFlag(""); setConfirmHint(null); onClose(); }} title={c?.title ?? ""} wide>
        {c && theme && (
          <div>
          <AgentNotice />
          <div className={`-mx-6 -mt-2 mb-5 flex items-center gap-4 px-6 py-4 sm:-mx-8 sm:px-8 ${c.golden?.enabled ? "golden-shine relative overflow-hidden" : ""}`}
            style={{ background: c.golden?.enabled ? "linear-gradient(120deg, #FFF8DC 0%, #F6DE8E 50%, #E2B13C 100%)" : theme.tint }}>
            {c.golden?.enabled
              ? <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-[3px] border-deep bg-brass text-deep shadow-[3px_3px_0_#0B2A3C]"><Star size={26} /></span>
              : <ThemeArt theme={c.theme} size={48} />}
            <div className="text-[13.5px]">
              <p className="font-semibold" style={{ color: c.golden?.enabled ? "#0B2A3C" : theme.ink }}>{c.golden?.enabled ? "Golden ticket challenge" : theme.label}</p>
              <p className="text-deep/70">{theme.fact}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <TypeChip type={type} />
            <span className="chip bg-brass-100 text-brass-600">{c.points} points</span>
            <span className="text-deep/60">{wave ? `Wave ${wave.number}` : "Single challenge"}</span>
          </div>
          <div className="mt-5 whitespace-pre-line text-[15.5px] leading-relaxed text-deep/90">{c.description ? linkify(c.description) : "No description yet."}</div>
          {c.files.length > 0 && (
            <div className="mt-5">
              <p className="label">Files</p>
              <ul className="flex flex-wrap gap-2">{c.files.map((f) => <li key={f.url}><button type="button" className="btn btn-line btn-sm" onClick={() => run(be.downloadFile(f))}>{f.name}</button></li>)}</ul>
            </div>
          )}
          {c.python?.enabled && <PythonWorkspace key={c.id} c={c} />}
          {c.golden?.enabled && solve && <GoldenPanel set={c.golden.sets[0] ?? null} />}
          {c.golden?.enabled && !solve && (
            <p className="mt-5 flex items-center gap-2 rounded-2xl border border-brass/50 bg-brass-100/70 px-4 py-3 text-[14px] text-deep/85">
              <Star size={16} className="shrink-0 text-brass-600" /><span><b>Golden ticket.</b> Solving this also unlocks a reward for your team, not just points.</span>
            </p>
          )}
          {c.hints.length > 0 && (
            <div className="mt-6">
              <p className="label">Hints</p>
              {!solve && clockState.status !== "live" && (
                <p className="mb-2 text-[13px] text-deep/60">{clockState.status === "ended" ? "Time's up, so hints can no longer be opened." : "Hints can be opened once the event clock starts."}</p>
              )}
              <ul className="space-y-2">
                {c.hints.map((h, i) => (
                  <li key={i}>
                    {opened.has(i) ? (
                      <motion.div initial={{ rotateX: 90, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} className="rounded-xl bg-aqua-200 px-4 py-3 text-[14.5px]">
                        <b>Hint {i + 1}:</b> {h.text}
                        <span className="mt-1 block text-[12.5px] text-deep/60">Opened by {opener(i)}{h.cost ? `, cost ${h.cost} points` : ""}</span>
                      </motion.div>
                    ) : confirmHint === i ? (
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-coral/40 bg-coral-100/50 px-4 py-3 text-[14px]">
                        <span className="flex-1">{h.cost ? <>Take <b>{h.cost} points</b> off your team's score to open hint {i + 1}? Everyone on your team will see it.</> : <>Open hint {i + 1}? It's free.</>}</span>
                        <button className="btn btn-sm btn-kelp" onClick={() => openHint(i)}>Open hint</button>
                        <button className="btn btn-sm btn-line" onClick={() => setConfirmHint(null)}>Keep it closed</button>
                      </div>
                    ) : (
                      <button className="flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-fin-200 px-4 py-3 text-left text-[14px] hover:border-deep/40 disabled:opacity-50"
                        disabled={!!solve || clockState.status !== "live"} onClick={() => setConfirmHint(i)}>
                        <span className="font-semibold">Hint {i + 1} (locked)</span>
                        <span className={`chip ${h.cost ? "bg-coral-100 text-coral" : "bg-kelp-100 text-kelp-600"}`}>{h.cost ? `Costs ${h.cost} points` : "Free"}</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="relative mt-7 border-t border-fin-200/70 pt-6">
            {celebrate > 0 && <Coins key={celebrate} />}
            {solve ? (
              <motion.div initial={{ scale: .95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-2xl bg-kelp-100 px-4 py-3 text-[15px] text-kelp-600">
                <p><b>Deal done.</b> {solver?.id === user.id ? "You" : solver?.displayName ?? "Your team"} solved this {ago(solve.at)} for {c.points} points.</p>
                {(() => {
                  const fb = funBreakForChallenge(c.id);
                  return fb ? (
                    <p className="mt-1.5 text-[13.5px]">
                      Bonus break unlocked:{" "}
                      <a href={fb.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">{fb.cta} ↗</a>
                    </p>
                  ) : null;
                })()}
              </motion.div>
            ) : clockState.status !== "live" ? (
              <p className="rounded-2xl border border-brass/40 bg-brass-100/60 px-4 py-3 text-[15px] text-deep/80">{clockState.status === "ended" ? <><b>Time's up.</b> Flags can no longer be submitted.</> : <><b>The flag box opens when the event clock starts.</b> The organisers start it at kickoff; this page updates by itself.</>}</p>
            ) : left <= 0 ? (
              <p className="rounded-2xl bg-coral-100/60 px-4 py-3 text-[15px] text-deep/80"><b>Out of attempts.</b> Your team used all {c.maxAttempts} on this one. An organiser can add more if they choose.</p>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <label htmlFor="flag" className="sr-only">Flag</label>
                  <input id="flag" className="field font-mono" placeholder="SHARK{...}" value={flag} onChange={(e) => setFlag(e.target.value)} autoComplete="off" spellCheck={false} />
                  <button className="btn btn-kelp shrink-0" disabled={busy || !flag.trim() || blocked || (!!siteKey && !turnstileToken)}>
                    {busy ? "Checking…" : blocked ? `Wait ${waitSecs}s` : siteKey && !turnstileToken ? "Verifying…" : "Submit flag"}
                  </button>
                </div>
                {siteKey && <TurnstileWidget key={c.id} siteKey={siteKey} action="submit_flag" resetKey={turnstileReset} onToken={setTurnstileToken} />}
                {blocked && (
                  <p role="status" className="text-[13px] font-medium text-coral">
                    {rateLimited
                      ? `Rate limit reached (${spm}/min per challenge) — try again in ${waitSecs}s.`
                      : `Cooldown active — wait ${waitSecs}s before submitting again.`}
                  </p>
                )}
              </form>
            )}
            <AnimatePresence>
              {msg && !solve && (
                <motion.p key={msg.text + attempts} initial={{ opacity: 0, x: msg.tone === "bad" ? -8 : 0 }} animate={{ opacity: 1, x: 0 }}
                  transition={msg.tone === "bad" ? { type: "spring", stiffness: 600, damping: 12 } : undefined}
                  role="status" className={`mt-3 text-[14px] font-medium ${msg.tone === "ok" ? "text-kelp" : "text-coral"}`}>{msg.text}</motion.p>
              )}
            </AnimatePresence>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-deep/60">
              <span>
                {!solve && (c.maxAttempts > 0
                  ? <><b className={left <= 2 ? "text-coral" : "text-deep"}>{Math.max(0, left)} of {c.maxAttempts}</b> attempts left for your team</>
                  : attempts > 0 ? `Your team has tried ${attempts} wrong flag${attempts === 1 ? "" : "s"} here. Unlimited attempts.` : "Unlimited attempts")}
              </span>
              <button type="button" className="underline-offset-4 hover:underline" onClick={toggleMute} aria-pressed={muted}>{muted ? "Sound off" : "Sound on"}</button>
            </div>
          </div>
        </div>
        )}
      </Modal>
      <MemePopup trigger={meme.n} mood={meme.mood} text={meme.text} effect={meme.effect} seconds={meme.seconds} />
      <DealPopup trigger={won} points={wonPoints} title={c?.title ?? "this challenge"} text={dealText} effect={dealEffect} seconds={dealSecs} />
      <FunBreakPopup trigger={funBreak.n} item={funBreak.item} delayMs={funBreak.delayMs} />
      <GoldenReveal trigger={golden.n} points={wonPoints} message={golden.message} set={golden.set} />
    </>
  );
}

function Card({ c, solved, solvedBy, onOpen, fresh }: { c: Challenge; solved: boolean; solvedBy: number; onOpen: () => void; fresh: boolean }) {
  if (c.golden?.enabled) return <GoldenCard c={c} solved={solved} solvedBy={solvedBy} onOpen={onOpen} fresh={fresh} />;
  const db = useDB();
  const user = useUser()!;
  const left = attemptsLeft(db, user.teamId!, c);
  const opened = unlockedHints(db, user.teamId!, c.id).size;
  const type = db.types.find((t) => t.id === c.typeId);
  const th = THEME_INFO[c.theme];
  return (
    <button onClick={onOpen}
      className={`group relative flex h-full w-full flex-col overflow-hidden rounded-[22px] border text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 ${c.golden?.enabled ? "border-2 border-brass shadow-[0_0_0_3px_#FBF0D2]" : solved ? "border-kelp/50" : "border-fin-200/80 hover:border-deep/30"}`}
      style={{ background: solved ? "#DCF1E8" : "#fff" }}>
      <span className="relative flex items-start justify-between gap-2 px-5 pb-3 pt-5" style={{ background: solved ? "transparent" : th.tint }}>
        <span>
          {c.golden?.enabled
            ? <span className="inline-flex items-center gap-1 rounded-full bg-brass px-2 py-0.5 text-[11.5px] font-bold text-deep shadow-[2px_2px_0_#0B2A3C]"><Star size={11} />Golden ticket</span>
            : <span className="block text-[12.5px] font-semibold" style={{ color: th.ink }}>{th.label}</span>}
          <span className="mt-1.5 block text-[17px] font-semibold leading-snug text-deep">{c.title}</span>
        </span>
        <span className="shrink-0 opacity-90 transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105"><ThemeArt theme={c.theme} size={56} /></span>
        {/* wave edge between the illustrated band and the card body */}
        <svg className="absolute -bottom-px left-0 h-3 w-full" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 6 Q 25 0 50 6 T 100 6 T 150 6 T 200 6 V12 H0Z" fill={solved ? "#DCF1E8" : "#fff"} />
        </svg>
      </span>
      <span className="flex flex-1 flex-col px-5 pb-5 pt-2">
        <span className="flex items-center justify-between gap-2"><TypeChip type={type} /><span className="font-display text-[20px] font-bold text-deep">{c.points}</span></span>
        <span className="mt-auto pt-4 text-[13px] text-deep/60">
          {solved ? <span className="inline-flex items-center gap-1.5 font-semibold text-kelp-600"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m5 12 5 5L20 7" /></svg>Solved by your team</span>
            : `${solvedBy} team${solvedBy === 1 ? "" : "s"} solved`}
        </span>
        {!solved && (c.hints.length > 0 || c.maxAttempts > 0) && (
          <span className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
            {c.hints.length > 0 && <span className="chip bg-aqua-200/70 text-deep/75">{opened}/{c.hints.length} hints open</span>}
            {c.maxAttempts > 0 && <span className={`chip ${left <= 0 ? "bg-coral text-white" : left <= 2 ? "bg-coral-100 text-coral" : "bg-foam text-deep/70"}`}>{left <= 0 ? "No attempts left" : `${left} attempt${left === 1 ? "" : "s"} left`}</span>}
          </span>
        )}
      </span>
      {fresh && !solved && <span className="absolute right-3 top-3 rounded-full bg-coral px-2 py-0.5 text-[11px] font-bold text-white">New</span>}
    </button>
  );
}

/** A golden-ticket challenge's card: gold foil, a slow glow, a light sweep and twinkling stars. */
function GoldenCard({ c, solved, solvedBy, onOpen, fresh }: { c: Challenge; solved: boolean; solvedBy: number; onOpen: () => void; fresh: boolean }) {
  const db = useDB();
  const user = useUser()!;
  const left = attemptsLeft(db, user.teamId!, c);
  const opened = unlockedHints(db, user.teamId!, c.id).size;
  const type = db.types.find((t) => t.id === c.typeId);
  const sparkles = [[8, 70], [46, 18], [62, 78], [88, 36], [28, 44]];
  return (
    <button onClick={onOpen} data-golden="true"
      className="golden-card group relative flex h-full w-full flex-col overflow-hidden rounded-[22px] text-left transition-transform duration-200 hover:-translate-y-1">
      <span className="golden-shine relative flex items-start justify-between gap-2 overflow-hidden px-5 pb-3 pt-5"
        style={{ background: "radial-gradient(circle at 85% 20%, #FFF8DC 0%, #F6DE8E 45%, #E2B13C 100%)" }}>
        {sparkles.map(([x, y], i) => (
          <span key={i} className="golden-twinkle pointer-events-none absolute text-white" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.37}s` }} aria-hidden="true"><Star size={i % 2 ? 10 : 14} /></span>
        ))}
        <span className="relative">
          <span className="inline-flex items-center gap-1 rounded-full bg-deep px-2.5 py-0.5 text-[11.5px] font-bold text-brass shadow-[2px_2px_0_#B88A1F]"><Star size={11} />Golden ticket</span>
          <span className="mt-1.5 block font-display text-[19px] font-black leading-snug text-deep">{c.title}</span>
        </span>
        <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-full border-[3px] border-deep bg-brass text-deep shadow-[3px_3px_0_#0B2A3C] transition-transform duration-300 group-hover:rotate-[-10deg] group-hover:scale-110">
          <Star size={30} />
        </span>
        <svg className="absolute -bottom-px left-0 h-3 w-full" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 6 Q 25 0 50 6 T 100 6 T 150 6 T 200 6 V12 H0Z" fill="#FBF0D2" />
        </svg>
      </span>
      <span className="flex flex-1 flex-col px-5 pb-5 pt-2">
        <span className="flex items-center justify-between gap-2"><TypeChip type={type} /><span className="gold-foil font-display text-[24px] font-black drop-shadow-[1px_1px_0_#0B2A3C]">{c.points}</span></span>
        <span className="mt-auto pt-4 text-[13px] text-deep/70">
          {solved ? <span className="inline-flex items-center gap-1.5 font-semibold text-brass-600"><Star size={14} />Golden ticket claimed by your team</span>
            : <>Solve it to win your team's golden ticket. {solvedBy} team{solvedBy === 1 ? "" : "s"} solved.</>}
        </span>
        {!solved && (c.hints.length > 0 || c.maxAttempts > 0) && (
          <span className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
            {c.hints.length > 0 && <span className="chip bg-white/70 text-deep/75">{opened}/{c.hints.length} hints open</span>}
            {c.maxAttempts > 0 && <span className={`chip ${left <= 0 ? "bg-coral text-white" : left <= 2 ? "bg-coral-100 text-coral" : "bg-white/70 text-deep/70"}`}>{left <= 0 ? "No attempts left" : `${left} attempt${left === 1 ? "" : "s"} left`}</span>}
          </span>
        )}
      </span>
      {fresh && !solved && <span className="absolute right-3 top-3 rounded-full bg-coral px-2 py-0.5 text-[11px] font-bold text-white">New</span>}
    </button>
  );
}

export default function Play() {
  const db = useDB();
  const user = useUser()!;
  const now = useNow(1000);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unsolved" | "solved">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const team = db.teams.find((t) => t.id === user.teamId);
  const board = scoreboard(db);
  const row = board.find((r) => r.teamId === user.teamId);
  const counts = solveCounts(db);
  const mySolved = new Set(solves(db).filter((s) => s.teamId === user.teamId).map((s) => s.challengeId));
  const liveVisible = visibleChallenges(db, now);
  const solvedCount = liveVisible.filter((c) => mySolved.has(c.id)).length;
  const unsolvedCount = liveVisible.length - solvedCount;
  const visible = liveVisible.filter((c) =>
    (typeFilter === "all" || c.typeId === typeFilter) &&
    (statusFilter === "all" || (statusFilter === "solved" ? mySolved.has(c.id) : !mySolved.has(c.id)))
  );
  const clockStatus = eventStatus(db, now);
  const current = db.challenges.find((c) => c.id === openId) ?? null;
  const waves = [...db.waves].sort((a, b) => b.number - a.number);
  const singles = visible.filter((c) => !c.waveId).sort((a, b) => Date.parse(b.releaseAt!) - Date.parse(a.releaseAt!));
  const isFresh = (c: Challenge) => now.getTime() - Date.parse(c.releaseAt!) < 15 * 60_000;
  const recentSolves = solves(db)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 8);
  const teamNames = new Map(db.teams.map((t) => [t.id, t.name]));
  const chById = new Map(db.challenges.map((c) => [c.id, c]));
  const tyById = new Map(db.types.map((t) => [t.id, t]));
  const grid = (list: Challenge[]) => (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((c) => <li key={c.id}><Card c={c} solved={mySolved.has(c.id)} solvedBy={counts.get(c.id) ?? 0} onOpen={() => setOpenId(c.id)} fresh={isFresh(c)} /></li>)}
    </ul>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <AgentNotice />
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8">
        <section className="relative overflow-hidden rounded-3xl bg-deep px-6 py-7 text-white sm:px-8">
          <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr] lg:items-center">
            <div>
              <p className="text-[13px] text-aqua/80">Your startup</p>
              <h1 className="mt-1 text-[28px] font-bold leading-tight">{team?.name ?? "No team"}</h1>
              <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
                <div data-egg="valuation" className="select-none"><p className="text-[13px] text-aqua/80">Team valuation</p><CountUp value={row?.score ?? 0} className="font-display text-[30px] font-bold text-brass" /></div>
                <div><p className="text-[13px] text-aqua/80">Rank</p><p className="font-display text-[30px] font-bold">{row ? `${row.rank} of ${board.length}` : "-"}</p></div>
              </div>
              <ul className="mt-5 flex flex-wrap gap-2" aria-label="Team members">
                {row?.members.map((m) => (
                  <li key={m.userId} className={`rounded-full px-3 py-1 text-[13px] ${m.userId === user.id ? "bg-brass text-deep" : "bg-white/10 text-aqua"}`}>
                    {m.name.split(" ")[0]}{m.userId === user.id && " (you)"} <b className="tabular">{m.points}</b>
                  </li>
                ))}
              </ul>
            </div>
            <BigTimer />
          </div>
        </section>

        {db.notifications[0] && (
          <a href="#/notifications" className={`mt-6 block rounded-2xl border px-5 py-3.5 text-[14.5px] ${db.notifications[0].level === "important" ? "border-coral/40 bg-coral-100/60" : "border-brass/40 bg-brass-100/60"}`}>
            <b className="tabular">{clock(db.notifications[0].at)}</b> <b>{db.notifications[0].title}</b> {db.notifications[0].body}
            <span className="ml-2 font-semibold text-kelp">All notifications</span>
          </a>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by challenge type">
            <button className={`chip px-3.5 py-1.5 text-[13px] ${typeFilter === "all" ? "bg-deep text-white" : "bg-white text-deep ring-1 ring-fin-200"}`} onClick={() => setTypeFilter("all")}>All types</button>
            {db.types.map((t) => (
              <button key={t.id} className={`chip px-3.5 py-1.5 text-[13px] ${typeFilter === t.id ? "text-white" : "bg-white ring-1 ring-fin-200"}`}
                style={typeFilter === t.id ? { background: t.colour } : { color: t.colour }} onClick={() => setTypeFilter(t.id)}>{t.name}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by solve status">
            {([
              ["all", "All"],
              ["unsolved", `Unsolved (${unsolvedCount})`],
              ["solved", `Solved (${solvedCount})`],
            ] as const).map(([key, label]) => (
              <button key={key} aria-pressed={statusFilter === key}
                className={`chip px-3.5 py-1.5 text-[13px] ${statusFilter === key ? (key === "solved" ? "bg-kelp text-white" : "bg-deep text-white") : "bg-white text-deep ring-1 ring-fin-200"}`}
                onClick={() => setStatusFilter(key)}>{label}</button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="mt-8">{liveVisible.length > 0 ? (
            <Empty title="No challenges match these filters">
              <p>Try switching the type or solve-status filter to see more challenges.</p>
              <button type="button" className="btn btn-line btn-sm mt-4" onClick={() => { setTypeFilter("all"); setStatusFilter("all"); }}>Show all challenges</button>
            </Empty>
          ) : clockStatus === "not-started"
            ? <Empty title="Challenges unlock when the event starts">Nothing is shown until the organisers start the event clock. Get your team ready; this page updates on its own the moment it begins.</Empty>
            : <Empty title="No challenges are live yet">New challenges appear here the moment the organisers post them. This page updates on its own.</Empty>}</div>
        ) : (
          <>
            {singles.length > 0 && (
              <section className="mt-10">
                <div className="mb-4 flex flex-wrap items-baseline gap-3"><h2 className="text-[20px] font-bold">Single challenges</h2><span className="text-[13.5px] text-deep/60">Posted one at a time, newest first</span></div>
                {grid(singles)}
              </section>
            )}
            {waves.map((w) => {
              const waveAll = liveVisible.filter((c) => c.waveId === w.id);
              const list = visible.filter((c) => c.waveId === w.id).sort((a, b) => a.points - b.points);
              if (!list.length) return null;
              return (
                <section key={w.id} className="mt-10">
                  <div className="mb-4 flex flex-wrap items-baseline gap-3"><h2 className="text-[20px] font-bold">Wave {w.number}</h2><span className="text-[13.5px] text-deep/60">{waveAll.filter((c) => mySolved.has(c.id)).length} of {waveAll.length} solved</span></div>
                  {grid(list)}
                </section>
              );
            })}
          </>
        )}

        {db.settings.scoreboardVisible && recentSolves.length > 0 && (
          <section className="panel mt-12 p-5" aria-label="Live solves in the tank">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold">Live solves in the tank</h2>
              <a href="#/scoreboard" className="text-[13px] font-semibold text-kelp underline-offset-4 hover:underline">Full scoreboard</a>
            </div>
            <ul className="divide-y divide-fin-200/60">
              {recentSolves.map((s) => {
                const ch = chById.get(s.challengeId);
                const ty = ch ? tyById.get(ch.typeId) : undefined;
                const mine = s.teamId === user.teamId;
                return (
                  <li key={`${s.teamId}:${s.challengeId}:${s.at}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[14px]">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-kelp" aria-hidden="true" />
                      <b className={mine ? "text-kelp-600" : "text-deep"}>{teamNames.get(s.teamId) ?? "Team"}{mine ? " (you)" : ""}</b>
                      <span className="text-deep/70">solved</span>
                      <b>{ch?.title ?? "Challenge"}</b>
                      {ty && <TypeChip type={ty} />}
                      {ch && <span className="tabular text-[13px] font-semibold text-brass-600">+{ch.points} pts</span>}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-deep/55 tabular">{ago(s.at, now)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
      <Footer />
      <ChallengeModal c={current} now={now} onClose={() => setOpenId(null)} />
      <EasterEggs />
      <HiddenPearl />
    </div>
  );
}
