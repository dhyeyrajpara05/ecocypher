/**
 * The EcoCypher server. Runs the exact same rules as the browser version (LocalBackend) but on the
 * server, against one shared database, so every player and the admin see the same event.
 * Flags are checked here; players only ever receive a filtered view (see data/view.ts).
 */
import { hashPassword, sameHash } from "../data/crypto";
import { BackendError, FILE_URL, fileMetaFor, KEY, LocalBackend, migrate, SESSION, soundMetaFor } from "../data/backend";
import { demoDB, freshDB } from "../data/seed";
import type { DB, User } from "../data/types";
import { publicView, viewChangeTimes } from "../data/view";
import type { KV } from "./kv";

export interface Env {
  SESSION_SECRET?: string;
  ADMIN_PASSWORD?: string;
  SEED?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  VITE_TURNSTILE_SITE_KEY?: string;
  /** Optional verifier override for tests. */
  verifyTurnstile?: (token: string, ip?: string | null) => Promise<boolean>;
}
export interface RpcContext { turnstileToken?: string | null; clientIp?: string | null }
export interface Reply { status: number; body?: unknown; raw?: { mime: string; bytes: Uint8Array; download?: string } }

/** Everything the browser may call. Anything else is refused. */
const METHODS = new Set([
  "login", "loginMember", "logout", "changePassword", "submitFlag", "unlockHint", "claimEasterEgg",
  "updateSettings", "startTimer", "extendTimer", "endEventNow", "resetTimer", "updateType", "addType",
  "postWave", "saveChallenge", "setRelease", "groupIntoWave", "splitWave", "addAttempts", "deleteChallenge",
  "createTeam", "importTeams", "renameTeam", "deleteTeam", "addMember", "resetPassword", "setPassword", "deleteUser",
  "postNotification", "deleteNotification", "clearAdminAlerts", "exportJSON", "importJSON", "startFresh", "loadDemo",
  "updateCue", "uploadSound", "deleteSound",
  "bulkChallenges", "uploadFile", "updateFinals", "publishFinals", "setGoldenAssignment",
]);
const ADMIN_ONLY = new Set(["loadDemo"]);
const TURNSTILE_METHODS = new Set(["login", "loginMember", "submitFlag"]);
const TOKEN_HOURS = 8;
/** Wrong-password limits and per-IP burst limits. Counters live apart from the main DB so guesses never rewrite event data. */
const LOCK_MS = 5 * 60_000;
const ACCOUNT_MAX_MISSES = 5;
const IP_WINDOW_MS = 60_000;
const IP_LIMITS: Record<string, number> = { login: 120, loginMember: 120, submitFlag: 180, changePassword: 30 };
const MUST_CHANGE_ALLOWED = new Set(["changePassword", "login", "loginMember", "logout"]);
const lockKey = (s: string) => `lock:${s.toLowerCase().replace(/[^a-z0-9._@-]/g, "_").slice(0, 80)}`;
const rateKey = (method: string, ip: string) => `rl:${method}:${ip.toLowerCase().replace(/[^a-z0-9.:_-]/g, "_").slice(0, 64)}`;
const turnstileSiteKey = (env: Env) =>
  (env.TURNSTILE_SECRET_KEY ? (env.TURNSTILE_SITE_KEY || env.VITE_TURNSTILE_SITE_KEY) : undefined) || undefined;

async function hitRateLimit(kv: KV, method: string, ip: string | null | undefined): Promise<Reply | null> {
  const limit = ip ? IP_LIMITS[method] : undefined;
  if (!limit || !ip) return null;
  const key = rateKey(method, ip);
  const now = Date.now();
  const raw = await kv.getBlob(key);
  const parsed = raw ? (JSON.parse(raw) as { n?: number; resetAt?: number }) : {};
  const n = parsed.n ?? 0;
  const resetAt = parsed.resetAt ?? 0;
  if (!resetAt || resetAt <= now) {
    await kv.putBlob(key, JSON.stringify({ n: 1, resetAt: now + IP_WINDOW_MS }));
    return null;
  }
  if (n >= limit) {
    const secs = Math.max(1, Math.ceil((resetAt - now) / 1000));
    return { status: 429, body: { error: `Too many requests from this network. Try again in ${secs} second${secs === 1 ? "" : "s"}.` } };
  }
  await kv.putBlob(key, JSON.stringify({ n: n + 1, resetAt }));
  return null;
}

async function verifyTurnstileToken(env: Env, token: string | null | undefined, clientIp: string | null | undefined): Promise<Reply | null> {
  if (!env.TURNSTILE_SECRET_KEY) return null;
  const clean = token?.trim();
  if (!clean) return { status: 400, body: { error: "Complete the verification check and try again." } };
  if (env.verifyTurnstile) {
    const ok = await env.verifyTurnstile(clean, clientIp);
    return ok ? null : { status: 400, body: { error: "Verification check failed. Please try again." } };
  }
  try {
    const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: clean });
    if (clientIp) form.set("remoteip", clientIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { status: 503, body: { error: "Verification service is temporarily unavailable. Try again." } };
    const data = (await res.json()) as { success?: boolean };
    return data.success ? null : { status: 400, body: { error: "Verification check failed. Please try again." } };
  } catch {
    return { status: 503, body: { error: "Verification service is temporarily unreachable. Try again." } };
  }
}

/** Minutes left on a lock (0 = not locked). */
async function lockedMinutes(kv: KV, key: string): Promise<number> {
  const raw = await kv.getBlob(key);
  if (!raw) return 0;
  const { until = 0 } = JSON.parse(raw) as { n: number; until?: number };
  return until > Date.now() ? Math.ceil((until - Date.now()) / 60_000) : 0;
}
async function recordMiss(kv: KV, key: string, max: number) {
  const raw = await kv.getBlob(key);
  let { n = 0, until = 0 } = raw ? (JSON.parse(raw) as { n: number; until?: number }) : {};
  if (until && until <= Date.now()) { n = 0; until = 0; } // an old lock has expired: start counting again
  n += 1;
  if (n >= max) until = Date.now() + LOCK_MS;
  await kv.putBlob(key, JSON.stringify({ n, until }));
}
const lockedReply = (mins: number): Reply => ({ status: 429, body: { error: `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` } });

class MemStorage implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

// ------------------------------------------------------------------ sessions (signed tokens)
const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
function secretOf(env: Env) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) throw new Error("SESSION_SECRET is not set (use at least 16 random characters).");
  return env.SESSION_SECRET;
}
/** The token is tied to the password, and for players to their active session id so a new login signs out older browsers. */
async function sign(env: Env, u: User) {
  const sid = u.role === "player" ? (u.sessionId ?? "") : "";
  const body = `${u.id}.${Date.now() + TOKEN_HOURS * 3600_000}.${u.passwordHash.slice(0, 12)}.${sid}`;
  return `${body}.${await hmac(secretOf(env), body)}`;
}
async function verify(env: Env, db: DB, token: string | null): Promise<User | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4 && parts.length !== 5) return null;
  const id = parts[0], exp = parts[1], fp = parts[2];
  const sid = parts.length === 5 ? parts[3] : "";
  const sig = parts.length === 5 ? parts[4] : parts[3];
  if (Number(exp) < Date.now()) return null;
  const payload = parts.length === 5 ? `${id}.${exp}.${fp}.${sid}` : `${id}.${exp}.${fp}`;
  const want = await hmac(secretOf(env), payload);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  const u = db.users.find((x) => x.id === id);
  if (!u || u.passwordHash.slice(0, 12) !== fp) return null;
  if (u.role === "admin") return u;
  return (u.sessionId ?? "") === sid ? u : null;
}

// ------------------------------------------------------------------ data
async function load(kv: KV, env: Env): Promise<{ db: DB; raw: string; v: number }> {
  const got = await kv.read();
  if (got.data) {
    // Data saved by an older version is upgraded on read; it is written back on the next change.
    const db = migrate(JSON.parse(got.data));
    if (!db) throw new Error("The saved event data couldn't be read.");
    return { db, raw: got.data, v: got.v };
  }
  let db: DB;
  if (env.SEED === "demo") db = await demoDB();
  else {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 8) throw new Error("ADMIN_PASSWORD is not set (at least 8 characters).");
    db = await freshDB({ username: "admin", password: env.ADMIN_PASSWORD });
  }
  const raw = JSON.stringify(db);
  if (await kv.write(got.v, raw, viewChangeTimes(db))) return { db, raw, v: got.v + 1 };
  return load(kv, env); // someone else created it first
}

/** Removes secrets from anything sent back to the browser (except the admin's own backup). */
function scrub(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(scrub);
  if (x && typeof x === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) if (!["passwordHash", "passwordSalt", "flagHash", "flagSalt"].includes(k)) o[k] = scrub(v);
    return o;
  }
  return x;
}

/** GET /api/state?v=<version>&t=<ms of last fetch>. 204 if nothing this person can see has changed. */
export async function getState(kv: KV, env: Env, token: string | null, clientV: number, since: number): Promise<Reply> {
  if (clientV > 0) {
    const meta = await kv.meta();
    const now = Date.now();
    const timeChange = meta.times.some((t) => { const x = Date.parse(t); return x > since && x <= now; });
    if (meta.v === clientV && !timeChange) return { status: 204 };
  }
  const { db, v } = await load(kv, env);
  const me = await verify(env, db, token);
  const siteKey = turnstileSiteKey(env);
  return {
    status: 200,
    body: {
      v, now: Date.now(), me: me?.id ?? null, view: publicView(db, me), tokenValid: !token || !!me,
      ...(siteKey ? { turnstileSiteKey: siteKey } : {}),
    },
  };
}

/** GET /api/sound?id=… — an uploaded sound's audio. Sounds aren't secret; they're cached for a year. */
export async function getSound(kv: KV, id: string): Promise<{ status: number; mime?: string; bytes?: Uint8Array }> {
  if (!/^snd-[a-z0-9]+$/i.test(id)) return { status: 404 };
  const dataUrl = await kv.getBlob(`sound:${id}`);
  const m = dataUrl && /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!m) return { status: 404 };
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { status: 200, mime: m[1], bytes };
}

const fromB64 = (b: string) => { const bin = atob(b); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/**
 * GET /api/file?id=… with the player's Bearer token.
 * A private handout is only served to the admin or a logged-in player who can currently see
 * a challenge that links to it, so handouts never leak before release and never sit in the public repo.
 */
export async function getFile(kv: KV, env: Env, token: string | null, id: string): Promise<Reply> {
  const notFound: Reply = { status: 404, body: { error: "That file isn't available." } };
  if (!/^f[a-z0-9]{8,20}$/.test(id)) return notFound;
  const { db } = await load(kv, env);
  const me = await verify(env, db, token);
  if (!me) return { status: 401, body: { error: "Log in to download challenge files." } };
  const url = FILE_URL + id;
  // Golden-ticket rewards: publicView only lists a team's own set, and only after it solved the challenge.
  const allowed = me.role === "admin" || publicView(db, me).challenges.some((c) =>
    c.files.some((f) => f.url === url) || !!c.golden?.sets.some((r) => r.files.some((f) => f.url === url)));
  if (!allowed) return notFound;
  const raw = await kv.getBlob(`file:${id}`);
  if (!raw) return notFound;
  const f = JSON.parse(raw) as { name: string; mime: string; b64: string };
  return { status: 200, raw: { mime: f.mime || "application/octet-stream", bytes: fromB64(f.b64), download: f.name } };
}

/** POST /api/rpc { method, args }. Runs one action as the logged-in person. */
export async function rpc(kv: KV, env: Env, token: string | null, method: string, args: unknown[], ctx: RpcContext = {}): Promise<Reply> {
  if (!METHODS.has(method) || !Array.isArray(args)) return { status: 400, body: { error: "Unknown action." } };
  const rateBlocked = await hitRateLimit(kv, method, ctx.clientIp);
  if (rateBlocked) return rateBlocked;
  // Logins: lock an account for a few minutes after repeated wrong passwords.
  if (method === "login" || method === "loginMember") {
    const key = lockKey(method === "login" ? `login:${String(args[0] ?? "").trim()}` : `member:${String(args[1] ?? "")}`);
    const mins = await lockedMinutes(kv, key);
    if (mins > 0) return lockedReply(mins);
    const tsErr = await verifyTurnstileToken(env, ctx.turnstileToken, ctx.clientIp);
    if (tsErr) return tsErr;
    const r = await rpcCore(kv, env, token, method, args);
    if (r.status === 400) await recordMiss(kv, key, ACCOUNT_MAX_MISSES);
    else if (r.status === 200) await kv.delBlob(key);
    return r;
  }
  if (TURNSTILE_METHODS.has(method)) {
    const tsErr = await verifyTurnstileToken(env, ctx.turnstileToken, ctx.clientIp);
    if (tsErr) return tsErr;
  }
  // Sounds: the audio goes into its own database entry; only its details go into the main data.
  if (method === "uploadSound" || method === "deleteSound") {
    const { db } = await load(kv, env);
    const me = await verify(env, db, token);
    if (me?.role !== "admin") return { status: 403, body: { error: "Only admins can do that." } };
    if (me.mustChangePassword) return { status: 403, body: { error: "Change your temporary password first." } };
    if (method === "uploadSound") {
      let meta;
      try { meta = soundMetaFor(String(args[0] ?? ""), String(args[1] ?? "")); }
      catch (e) { if (e instanceof BackendError) return { status: 400, body: { error: e.message } }; throw e; }
      await kv.putBlob(`sound:${meta.id}`, String(args[1]));
      const r = await rpcCore(kv, env, token, "registerSound", [meta]);
      if (r.status === 200) (r.body as { result: unknown }).result = meta;
      return r;
    }
    const r = await rpcCore(kv, env, token, "deleteSound", args);
    if (r.status === 200) await kv.delBlob(`sound:${String(args[0])}`);
    return r;
  }
  // Private handouts: the file goes into its own database entry; the challenge only keeps its link.
  if (method === "uploadFile") {
    const { db, v } = await load(kv, env);
    const me = await verify(env, db, token);
    if (me?.role !== "admin") return { status: 403, body: { error: "Only admins can do that." } };
    if (me.mustChangePassword) return { status: 403, body: { error: "Change your temporary password first." } };
    let meta;
    try { meta = fileMetaFor(String(args[0] ?? ""), String(args[1] ?? "")); }
    catch (e) { if (e instanceof BackendError) return { status: 400, body: { error: e.message } }; throw e; }
    const b64 = String(args[1]).slice(String(args[1]).indexOf(",") + 1);
    await kv.putBlob(`file:${meta.id}`, JSON.stringify({ name: meta.name, mime: meta.mime, b64 }));
    return { status: 200, body: { result: { name: meta.name, url: FILE_URL + meta.id }, v, now: Date.now(), me: me.id, view: publicView(db, me) } };
  }
  return rpcCore(kv, env, token, method, args);
}

async function rpcCore(kv: KV, env: Env, token: string | null, method: string, args: unknown[]): Promise<Reply> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { db, raw, v } = await load(kv, env);
    const me = await verify(env, db, token);
    if (ADMIN_ONLY.has(method) && me?.role !== "admin") return { status: 403, body: { error: "Only admins can do that." } };
    // A temporary password must be changed before anything else works (the page enforces this too).
    if (me?.mustChangePassword && !MUST_CHANGE_ALLOWED.has(method)) return { status: 403, body: { error: "Change your temporary password first." } };

    const mem = new MemStorage();
    mem.setItem(KEY, raw);
    if (me) mem.setItem(SESSION, me.id);
    const be = new LocalBackend(mem);
    await be.ready();
    let result: unknown;
    try {
      result = await (be as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args);
    } catch (e) {
      if (e instanceof BackendError) return { status: 400, body: { error: e.message } };
      throw e;
    }
    await be.flushed();
    const next = be.db();
    const nextRaw = JSON.stringify(next);
    let nv = v;
    if (nextRaw !== JSON.stringify(db)) {
      if (!(await kv.write(v, nextRaw, viewChangeTimes(next)))) continue; // another change landed first: redo on fresh data
      nv = v + 1;
    }
    const sid = mem.getItem(SESSION);
    const who = next.users.find((u) => u.id === sid) ?? null;
    const newToken = sid !== (me?.id ?? null) || method.startsWith("login") || method === "changePassword" ? (who ? await sign(env, who) : "") : undefined;
    const siteKey = turnstileSiteKey(env);
    return { status: 200, body: {
      result: method === "exportJSON" ? result : scrub(result),
      v: nv, now: Date.now(), me: who?.id ?? null, view: publicView(next, who), token: newToken,
      ...(siteKey ? { turnstileSiteKey: siteKey } : {}),
    } };
  }
  return { status: 503, body: { error: "The server is busy. Try again in a moment." } };
}
