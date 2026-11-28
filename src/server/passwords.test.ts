import { beforeEach, describe, expect, it } from "vitest";
import { passwordProblem, tempPassword } from "../data/crypto";
import { DEMO_ADMIN, DEMO_PLAYER_PASSWORD } from "../data/seed";
import type { DB } from "../data/types";
import { getState, rpc, type Env } from "./engine";
import { MemoryKV } from "./kv";

const env: Env = { SESSION_SECRET: "test-secret-0123456789", SEED: "demo" };
let kv: MemoryKV;
beforeEach(() => { kv = new MemoryKV(); });
type Body = { view: DB; token?: string; result?: unknown; error?: string };
const call = async (token: string | null, method: string, ...args: unknown[]) => (await rpc(kv, env, token, method, args)) as { status: number; body: Body };
const view = async (token: string | null) => ((await getState(kv, env, token, 0, 0)) as { body: Body }).body.view;
const admin = async () => {
  const t = (await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password)).body.token!;
  return (await call(t, "changePassword", DEMO_ADMIN.password, "Tidal-Kelp-7392")).body.token!;
};

describe("passwords", () => {
  it("generates long random temporary passwords", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const p = tempPassword();
      expect(p).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/);
      expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[a-z]/); expect(p).toMatch(/[2-9]/);
      seen.add(p);
    }
    expect(seen.size).toBe(300);
  });

  it("rejects weak chosen passwords", () => {
    expect(passwordProblem("short1")).toMatch(/10 characters/);
    expect(passwordProblem("onlyletterslong")).toMatch(/letters and numbers/);
    expect(passwordProblem("Password12345")).toMatch(/commonly guessed/);
    expect(passwordProblem("kelp-capital-1-x9", "kelp-capital-1")).toMatch(/username/);
    expect(passwordProblem("Tidal-Kelp-7392")).toBeNull();
  });

  it("lets the admin see issued passwords, set a new one, and hides them from everyone else", async () => {
    const a = await admin();
    const team = (await view(a)).teams[0];
    const creds = (await call(a, "addMember", team.id, "Nova Rao")).body.result as { username: string; password: string } | undefined;
    // demo teams may be full; fall back to a fresh team
    const c = creds ?? ((await call(a, "createTeam", "Fresh Fins", ["Nova Rao"])).body.result as { username: string; password: string }[])[0];
    const u = (await view(a)).users.find((x) => x.username === c.username)!;
    expect(u.issuedPassword).toBe(c.password);
    // the member logs in, sees no issuedPassword in their own view, and nobody else does either
    const p = (await call(null, "loginMember", u.teamId, u.id, c.password)).body.token!;
    for (const tok of [null, p]) expect(JSON.stringify(await view(tok))).not.toContain(c.password);
    // picking their own clears it for the admin
    const p2 = (await call(p, "changePassword", c.password, "Mangrove-Swim-5521")).body.token!;
    expect((await view(a)).users.find((x) => x.id === u.id)!.issuedPassword).toBeNull();
    // forgot it: admin sets a new one; old sessions stop working; admin can read it again
    expect((await call(a, "setPassword", u.id, "weak", false)).body.error).toMatch(/10 characters/);
    await call(a, "setPassword", u.id, "Lagoon-Reef-8810", false);
    expect((await view(a)).users.find((x) => x.id === u.id)!.issuedPassword).toBe("Lagoon-Reef-8810");
    expect((await getState(kv, env, p2, 0, 0) as { body: { me: string | null } }).body.me).toBeNull();
    expect((await call(null, "loginMember", u.teamId, u.id, "Lagoon-Reef-8810")).status).toBe(200);
    // a player can't set passwords
    expect((await call((await call(null, "loginMember", "t4", "t4-u1", DEMO_PLAYER_PASSWORD)).body.token!, "setPassword", u.id, "Lagoon-Reef-9999", false)).status).not.toBe(200);
  }, 60_000);

  it("keeps the given password when forced change is off", async () => {
    const a = await admin();
    await call(a, "updateSettings", { forcePasswordChange: false });
    const c = ((await call(a, "createTeam", "No Change Crew", ["Ira Sen"])).body.result as { username: string; password: string }[])[0];
    const u = (await view(a)).users.find((x) => x.username === c.username)!;
    expect(u.mustChangePassword).toBe(false);
    expect(u.issuedPassword).toBe(c.password);
  }, 30_000);
});
