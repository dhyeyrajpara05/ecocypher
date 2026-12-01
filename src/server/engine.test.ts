import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ADMIN, DEMO_PLAYER_PASSWORD } from "../data/seed";
import type { DB } from "../data/types";
import { getState, rpc, type Env } from "./engine";
import { MemoryKV } from "./kv";

const env: Env = { SESSION_SECRET: "test-secret-0123456789", SEED: "demo" };
let kv: MemoryKV;
beforeEach(() => { kv = new MemoryKV(); });

type Body = { v: number; now: number; me: string | null; view: DB; token?: string; result?: unknown; error?: string };
const call = async (token: string | null, method: string, ...args: unknown[]) => (await rpc(kv, env, token, method, args)) as { status: number; body: Body };
const state = async (token: string | null, v = 0, t = 0) => (await getState(kv, env, token, v, t)) as { status: number; body: Body };

async function adminToken() {
  const r = await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password);
  expect(r.status).toBe(200);
  // The demo admin starts on a temporary password, which the server makes you change before anything else.
  const c = await call(r.body.token!, "changePassword", DEMO_ADMIN.password, "Tidal-Kelp-7392");
  expect(c.status).toBe(200);
  return c.body.token!;
}
async function playerToken() {
  const r = await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD);
  return r.body.token!;
}

describe("server", () => {
  it("never sends flag hashes, password hashes, unreleased challenges or locked hints to players", async () => {
    const p = await playerToken();
    const { body } = await state(p);
    const text = JSON.stringify(body.view);
    expect(body.view.challenges.every((c) => !c.flagHash && !c.flagSalt)).toBe(true);
    expect(body.view.users.every((u) => !u.passwordHash)).toBe(true);
    expect(body.view.challenges.find((c) => c.id === "c6")).toBeUndefined();   // scheduled
    expect(body.view.challenges.find((c) => c.id === "c8")).toBeUndefined();   // draft
    expect(text).not.toContain("Ignore the haulier");                            // locked hint text
    expect(body.view.users.some((u) => u.role === "admin")).toBe(false);
  }, 30_000);

  it("removes secret fields entirely, for every kind of visitor", async () => {
    const a = await adminToken();
    const p = await playerToken();
    for (const tok of [null, p, a]) {
      const text = JSON.stringify((await state(tok)).body.view);
      for (const key of ["passwordHash", "passwordSalt", "flagHash", "flagSalt"]) expect(text).not.toContain(`"${key}"`);
    }
  }, 30_000);

  it("gives anonymous visitors only what the home, login and scoreboard pages need", async () => {
    const v = (await state(null)).body.view;
    expect(v.challenges.length).toBeGreaterThan(0);
    expect(v.challenges.every((c) => c.title === "" && c.description === "" && c.files.length === 0 && c.hints.length === 0)).toBe(true);
    expect(v.users.every((u) => Object.keys(u).sort().join() === "displayName,id,role,teamId")).toBe(true);
    expect(v.submissions.every((s) => s.correct && !("value" in s) && !("id" in s))).toBe(true);
    expect(v.hintUnlocks.every((h) => !("userId" in h))).toBe(true);
  }, 30_000);

  it("never sends a player another team's guesses or typed values", async () => {
    const p = await playerToken();                       // team t4
    const v = (await state(p)).body.view;
    const others = v.submissions.filter((s) => s.teamId !== "t4");
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((s) => s.correct && !("value" in s) && !("id" in s))).toBe(true);
    expect(v.users.filter((u) => u.id !== "t4-u1").every((u) => !("username" in u) && !("mustChangePassword" in u))).toBe(true);
    expect(v.waves.every((w) => v.challenges.some((c) => c.waveId === w.id))).toBe(true);
  }, 30_000);

  it("shows players and visitors no challenges until the event clock starts", async () => {
    const a = await adminToken();
    const p = await playerToken();
    await call(a, "resetTimer");
    expect((await state(p)).body.view.challenges).toHaveLength(0);
    expect((await state(null)).body.view.challenges).toHaveLength(0);
    expect((await state(a)).body.view.challenges.length).toBeGreaterThan(0);      // admins still see everything
    await call(a, "startTimer");
    expect((await state(p)).body.view.challenges.length).toBeGreaterThan(0);
  }, 30_000);

  it("an admin's change reaches a player on their next check", async () => {
    const a = await adminToken();
    const p = await playerToken();
    const before = await state(p);
    expect((await state(p, before.body.v, before.body.now)).status).toBe(204);  // nothing new
    await call(a, "resetTimer");
    const after = await state(p, before.body.v, before.body.now);
    expect(after.status).toBe(200);
    expect(after.body.view.settings.startsAt).toBeNull();
    await call(a, "startTimer");                                                  // challenges show only once it runs
    await call(a, "setRelease", "c8", new Date(Date.now() - 1000).toISOString());
    expect((await state(p, after.body.v, after.body.now)).body.view.challenges.some((c) => c.id === "c8")).toBe(true);
    await call(a, "setRelease", "c8", null);
    expect((await state(p)).body.view.challenges.some((c) => c.id === "c8")).toBe(false);
  }, 30_000);

  it("refreshes players when a scheduled challenge opens, even with no new writes", async () => {
    const a = await adminToken();
    const p = await playerToken();
    await call(a, "setRelease", "c8", new Date(Date.now() + 50).toISOString());
    const s = await state(p);
    expect(s.body.view.challenges.some((c) => c.id === "c8")).toBe(false);
    await new Promise((r) => setTimeout(r, 80));
    const s2 = await state(p, s.body.v, s.body.now);
    expect(s2.status).toBe(200);
    expect(s2.body.view.challenges.some((c) => c.id === "c8")).toBe(true);
  }, 30_000);

  it("checks flags on the server and refuses forged tokens and player admin calls", async () => {
    const p = await playerToken();
    expect((await call(p, "submitFlag", "c7", "ECO{wrong}")).body.result).toMatchObject({ correct: false });
    expect((await call(p, "startTimer")).body.error).toMatch(/Only admins/);
    expect((await call(p, "loadDemo")).status).toBe(403);
    const forged = p.replace(/^t4-u1/, "u-admin");
    expect((await call(forged, "startTimer")).body.error).toMatch(/Log in first/);
    expect((await call(p, "nope")).status).toBe(400);
  }, 30_000);

  it("keeps both changes when two admin actions race", async () => {
    const a = await adminToken();
    await Promise.all([call(a, "postNotification", "One", "", "info"), call(a, "postNotification", "Two", "", "info")]);
    const titles = (await state(a)).body.view.notifications.map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(["One", "Two"]));
  }, 30_000);
});

describe("soundboard on the server", () => {
  it("keeps uploaded audio out of the polled data and serves it on its own", async () => {
    const a = await adminToken();
    const audio = "data:audio/mpeg;base64," + btoa("ID3" + "x".repeat(3000));
    const up = await call(a, "uploadSound", "airhorn.mp3", audio);
    expect(up.status).toBe(200);
    const meta = up.body.result as { id: string };
    expect(JSON.stringify(up.body.view)).not.toContain(audio.slice(30, 60));            // not in the view
    expect(JSON.stringify((await state(null)).body.view)).not.toContain("eHh4eHh4");
    const { getSound } = await import("./engine");
    const s = await getSound(kv, meta.id);
    expect(s.status).toBe(200);
    expect(s.mime).toBe("audio/mpeg");
    const p = await playerToken();
    expect((await call(p, "uploadSound", "x", audio)).status).toBe(403);
    expect((await call(a, "deleteSound", meta.id)).status).toBe(200);
    expect((await getSound(kv, meta.id)).status).toBe(404);
  }, 30_000);
});

describe("upgrading live data", () => {
  it("serves data saved by the previous version without an admin action first", async () => {
    const old = JSON.parse(JSON.stringify((await state(null)).body.view));    // just to make sure the DB exists
    expect(old).toBeTruthy();
    const raw = JSON.parse(kv.data!);
    delete raw.soundboard; raw.version = 3;
    kv.data = JSON.stringify(raw);
    const v = (await state(null)).body.view;
    expect(v.version).toBe(4);
    expect(v.soundboard.cues.lastAttempt.sound).toBe("builtin:abhi-maza");
  }, 30_000);
});

describe("database settings", () => {
  it("finds the Upstash keys whatever prefix Vercel gave them", async () => {
    const { kvFromEnv, UpstashKV } = await import("./kv");
    const kv = kvFromEnv({ STORAGE_KV_REST_API_URL: "https://x.upstash.io", STORAGE_KV_REST_API_READ_ONLY_TOKEN: "ro", STORAGE_KV_REST_API_TOKEN: "rw" });
    expect(kv).toBeInstanceOf(UpstashKV);
    expect((kv as unknown as { token: string }).token).toBe("rw");
    expect(() => kvFromEnv({})).toThrow(/No database variables found/);
    const viaRedisUrl = kvFromEnv({ STORAGE_URL: "rediss://default:AbC123@funny-cat-1234.upstash.io:6379" }) as unknown as { url: string; token: string };
    expect(viaRedisUrl.url).toBe("https://funny-cat-1234.upstash.io");
    expect(viaRedisUrl.token).toBe("AbC123");
    const viaPair = kvFromEnv({ STORAGE_URL: "https://funny-cat-1234.upstash.io", STORAGE_TOKEN: "tok" }) as unknown as { token: string };
    expect(viaPair.token).toBe("tok");
    expect(() => kvFromEnv({ STORAGE_THING: "x" })).toThrow(/found: STORAGE_THING/);
  });
});

describe("login and testing-password limits", () => {
  it("locks an account for a few minutes after 5 wrong passwords, even for the right one", async () => {
    for (let i = 0; i < 5; i++) expect((await call(null, "login", DEMO_ADMIN.username, "wrong-guess")).status).toBe(400);
    const locked = await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password);
    expect(locked.status).toBe(429);
    expect(locked.body.error).toMatch(/Too many wrong passwords/);
    // other accounts are not affected
    expect((await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD)).status).toBe(200);
  }, 60_000);

  it("a correct login resets the miss count", async () => {
    for (let i = 0; i < 4; i++) await call(null, "login", DEMO_ADMIN.username, "wrong-guess");
    expect((await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await call(null, "login", DEMO_ADMIN.username, "wrong-guess")).status).toBe(400);
  }, 60_000);

  it("refuses everything but a password change while the password is temporary", async () => {
    const r = await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password);
    const t = r.body.token!;
    expect((await call(t, "startTimer")).status).toBe(403);
    expect((await call(t, "changePassword", DEMO_ADMIN.password, "Tidal-Kelp-7392")).status).toBe(200);
  }, 60_000);

  it("has no testing page: its actions are refused", async () => {
    const a = await adminToken();
    for (const m of ["setTesterPassword", "testerChallenges", "testerCheckFlag"]) expect((await call(a, m, "a-long-testing-password")).status).toBe(400);
  }, 60_000);
});

describe("turnstile and rate limiting", () => {
  it("exposes turnstileSiteKey only when Turnstile is configured", async () => {
    expect((await state(null)).body).not.toHaveProperty("turnstileSiteKey");
    const tsEnv: Env = { ...env, TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret-key" };
    expect((await getState(kv, tsEnv, null, 0, 0) as { body: Body & { turnstileSiteKey?: string } }).body.turnstileSiteKey).toBe("1x00000000000000000000AA");
  });

  it("requires a valid Turnstile token on login, loginMember, and submitFlag when enabled", async () => {
    const tsEnv: Env = {
      ...env,
      TURNSTILE_SITE_KEY: "site-key",
      TURNSTILE_SECRET_KEY: "secret-key",
      verifyTurnstile: async (tok) => tok === "good-token",
    };
    // Missing or bad token is rejected before touching account lockouts
    expect((await rpc(kv, tsEnv, null, "loginMember", ["t4", "t4-u1", DEMO_PLAYER_PASSWORD])).status).toBe(400);
    expect((await rpc(kv, tsEnv, null, "loginMember", ["t4", "t4-u1", DEMO_PLAYER_PASSWORD], { turnstileToken: "bad-token" })).status).toBe(400);
    const login = await rpc(kv, tsEnv, null, "loginMember", ["t4", "t4-u1", DEMO_PLAYER_PASSWORD], { turnstileToken: "good-token" }) as { status: number; body: Body };
    expect(login.status).toBe(200);
    const tok = login.body.token!;
    // submitFlag also requires Turnstile
    expect((await rpc(kv, tsEnv, tok, "submitFlag", ["c7", "ECO{wrong}"])).status).toBe(400);
    expect((await rpc(kv, tsEnv, tok, "submitFlag", ["c7", "ECO{wrong}"], { turnstileToken: "good-token" })).status).toBe(200);
    // Repeated bad Turnstile checks did not lock the account
    expect((await rpc(kv, tsEnv, null, "login", [DEMO_ADMIN.username, DEMO_ADMIN.password], { turnstileToken: "good-token" })).status).toBe(200);
  }, 60_000);

  it("rate-limits excessive requests per client IP while isolating other IPs", async () => {
    const { handle } = await import("./http");
    for (let i = 0; i < 30; i++) {
      const r = await handle(kv, env, {
        method: "POST",
        path: "/api/rpc",
        query: new URLSearchParams(),
        auth: null,
        body: JSON.stringify({ method: "changePassword", args: ["a", "b"] }),
        clientIp: "203.0.113.10",
      });
      expect(r.status).toBe(400); // not logged in, but allowed through rate limit
    }
    const blocked = await handle(kv, env, {
      method: "POST",
      path: "/api/rpc",
      query: new URLSearchParams(),
      auth: null,
      body: JSON.stringify({ method: "changePassword", args: ["a", "b"] }),
      clientIp: "203.0.113.10",
    });
    expect(blocked.status).toBe(429);
    expect((blocked.body as { error: string }).error).toMatch(/Too many requests/);
    const otherIp = await handle(kv, env, {
      method: "POST",
      path: "/api/rpc",
      query: new URLSearchParams(),
      auth: null,
      body: JSON.stringify({ method: "changePassword", args: ["a", "b"] }),
      clientIp: "203.0.113.11",
    });
    expect(otherIp.status).toBe(400);
  }, 30_000);
});

describe("single-session enforcement", () => {
  it("invalidates the earlier session on concurrent login, alerts admin only, and allows clean re-login after logout", async () => {
    const a = await adminToken();
    // 1. First login works
    const tok1 = (await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD)).body.token!;
    expect((await state(tok1)).body.me).toBe("t4-u1");

    // 2. Second login without logging out kicks out tok1 and logs an adminAlert
    const tok2 = (await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD)).body.token!;
    expect(tok2).not.toBe(tok1);
    const oldState = (await state(tok1)).body as Body & { tokenValid?: boolean };
    expect(oldState.me).toBeNull();
    expect(oldState.tokenValid).toBe(false);
    expect((await call(tok1, "submitFlag", "c7", "ECO{wrong}")).status).toBe(400);
    expect((await state(tok2)).body.me).toBe("t4-u1");

    // Alert is visible to admin, hidden from players & visitors
    const adminView = (await state(a)).body.view;
    expect(adminView.adminAlerts?.length).toBe(1);
    expect(adminView.adminAlerts?.[0].userId).toBe("t4-u1");
    expect((await state(tok2)).body.view.adminAlerts).toBeUndefined();
    expect((await state(null)).body.view.adminAlerts).toBeUndefined();

    // Players cannot clear admin alerts; admin can
    expect((await call(tok2, "clearAdminAlerts")).status).toBe(400);
    expect((await call(a, "clearAdminAlerts")).status).toBe(200);
    expect((await state(a)).body.view.adminAlerts).toHaveLength(0);

    // 3. Explicit logout clears session so next login triggers no alert
    expect((await call(tok2, "logout")).status).toBe(200);
    expect((await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD)).status).toBe(200);
    expect((await state(a)).body.view.adminAlerts).toHaveLength(0);

    // 4. Other players and multiple admin sessions remain logged in unaffected
    const otherPlayer = (await call(null, "loginMember", "t4", "t4-u2", DEMO_PLAYER_PASSWORD)).body.token!;
    const a2 = (await call(null, "login", DEMO_ADMIN.username, "Tidal-Kelp-7392")).body.token!;
    expect((await state(a)).body.me).toBe("u-admin");
    expect((await state(a2)).body.me).toBe("u-admin");
    expect((await state(otherPlayer)).body.me).toBe("t4-u2");
    expect((await state(a)).body.view.adminAlerts).toHaveLength(0);
  }, 60_000);
});

describe("hidden pearl easter egg", () => {
  it("awards +10 bonus points once per team while live", async () => {
    const { scoreboard } = await import("../data/scoring");
    const a = await adminToken();
    const p1 = await playerToken(); // t4-u1
    const before = scoreboard((await state(p1)).body.view).find((r) => r.teamId === "t4")!.score;

    const first = await call(p1, "claimEasterEgg");
    expect(first.status).toBe(200);
    expect(first.body.result).toMatchObject({ awarded: true, points: 10 });
    expect(scoreboard((await state(p1)).body.view).find((r) => r.teamId === "t4")!.score).toBe(before + 10);

    // Second claim by a teammate gives no extra points
    const p2 = (await call(null, "loginMember", "t4", "t4-u2", DEMO_PLAYER_PASSWORD)).body.token!;
    const second = await call(p2, "claimEasterEgg");
    expect(second.status).toBe(200);
    expect(second.body.result).toMatchObject({ awarded: false, points: 0 });
    expect(scoreboard((await state(p2)).body.view).find((r) => r.teamId === "t4")!.score).toBe(before + 10);

    // Admins cannot claim, and claiming when not live is refused
    expect((await call(a, "claimEasterEgg")).status).toBe(400);
    await call(a, "resetTimer");
    const p3 = (await call(null, "loginMember", "t3", "t3-u1", DEMO_PLAYER_PASSWORD)).body.token!;
    expect((await call(p3, "claimEasterEgg")).status).toBe(400);
  }, 60_000);
});
