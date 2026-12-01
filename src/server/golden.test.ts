import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ADMIN, DEMO_PLAYER_PASSWORD } from "../data/seed";
import type { Challenge, ChallengeFile, DB, SubmitResult } from "../data/types";
import { getFile, getState, rpc, type Env } from "./engine";
import { MemoryKV } from "./kv";

const env: Env = { SESSION_SECRET: "test-secret-0123456789", SEED: "demo" };
let kv: MemoryKV;
beforeEach(() => { kv = new MemoryKV(); });

type Body = { v: number; view: DB; token?: string; result?: unknown; error?: string };
const call = async (token: string | null, method: string, ...args: unknown[]) => (await rpc(kv, env, token, method, args)) as { status: number; body: Body };
const view = async (token: string | null) => ((await getState(kv, env, token, 0, 0)) as { body: Body }).body.view;
const admin = async () => {
  const t = (await call(null, "login", DEMO_ADMIN.username, DEMO_ADMIN.password)).body.token!;
  return (await call(t, "changePassword", DEMO_ADMIN.password, "Tidal-Kelp-7392")).body.token!;
};
const member = async (team: string) => (await call(null, "loginMember", team, `${team}-u1`, DEMO_PLAYER_PASSWORD)).body.token!;
const fileId = (f: ChallengeFile) => f.url.split("=")[1];

/** A live golden-ticket challenge with `n` reward sets of one file each. */
async function setup(n: number) {
  const a = await admin();
  const typeId = (await view(a)).types[0].id;
  const sets = [];
  for (let i = 1; i <= n; i++) {
    const f = (await call(a, "uploadFile", `brief-${i}.pdf`, `data:application/pdf;base64,${btoa(`set ${i}`)}`)).body.result as ChallengeFile;
    sets.push({ id: "", label: `Set ${i}`, files: [f] });
  }
  const c = (await call(a, "saveChallenge", null, {
    typeId, theme: "climate", title: "All Sharks In", description: "Find the deal", points: 500, flag: "SHARK{gold}", caseSensitive: false,
    files: [], hints: [], maxAttempts: 0, hidden: false, golden: { enabled: true, message: "Golden ticket!", sets },
  }, null)).body.result as Challenge;
  await call(a, "startTimer");
  await call(a, "bulkChallenges", "release", [c.id]);
  return { a, c: (await view(a)).challenges.find((x) => x.id === c.id)! };
}

describe("golden ticket", () => {
  it("hands each solving team a different set, and players only ever see their own", async () => {
    const { a, c } = await setup(4);
    expect(c.golden!.sets).toHaveLength(4);
    const p1 = await member("t1");
    // Before solving: the player knows it is a golden ticket, but sees no set and no assignment.
    const before = (await view(p1)).challenges.find((x) => x.id === c.id)!;
    expect(before.golden).toEqual({ enabled: true, message: "Golden ticket!", sets: [], assigned: {} });
    for (const f of c.golden!.sets.flatMap((s) => s.files)) expect((await getFile(kv, env, p1, fileId(f))).status).toBe(404);

    const got: string[] = [];
    for (const team of ["t1", "t2", "t3"]) {
      const p = team === "t1" ? p1 : await member(team);
      const r = (await call(p, "submitFlag", c.id, "shark{gold}")).body.result as SubmitResult;
      expect(r.correct).toBe(true);
      expect(r.golden?.message).toBe("Golden ticket!");
      const set = r.golden!.set!;
      got.push(set.id);
      const mine = (await view(p)).challenges.find((x) => x.id === c.id)!.golden!;
      expect(mine.sets.map((s) => s.id)).toEqual([set.id]);
      expect(Object.keys(mine.assigned)).toEqual([team]);
      expect((await getFile(kv, env, p, fileId(set.files[0]))).status).toBe(200);
      // Every other set's file stays locked for this team.
      for (const s of c.golden!.sets.filter((s) => s.id !== set.id)) expect((await getFile(kv, env, p, fileId(s.files[0]))).status).toBe(404);
    }
    expect(new Set(got).size).toBe(3);
    // Solving again doesn't draw a second set.
    const again = (await call(p1, "submitFlag", c.id, "SHARK{gold}")).body.result as SubmitResult;
    expect(again.alreadySolved).toBe(true);
    const assigned = (await view(a)).challenges.find((x) => x.id === c.id)!.golden!.assigned;
    expect(Object.keys(assigned).sort()).toEqual(["t1", "t2", "t3"]);
  }, 60_000);

  it("uses a set an admin fixed in advance, hides it until the solve, and says so when none are left", async () => {
    const { a, c } = await setup(1);
    const setId = c.golden!.sets[0].id;
    expect((await call(a, "setGoldenAssignment", c.id, "t2", setId)).status).toBe(200);
    expect((await call(a, "setGoldenAssignment", c.id, "t1", setId)).body.error).toMatch(/already belongs/);
    expect((await call(await member("t1"), "setGoldenAssignment", c.id, "t1", null)).body.error).toMatch(/Only admins/);
    const p2 = await member("t2");
    expect((await view(p2)).challenges.find((x) => x.id === c.id)!.golden!.sets).toEqual([]);
    // t1 solves first, but the only set is reserved for t2.
    const r1 = (await call(await member("t1"), "submitFlag", c.id, "SHARK{gold}")).body.result as SubmitResult;
    expect(r1.golden).toEqual({ message: "Golden ticket!", set: null });
    const r2 = (await call(p2, "submitFlag", c.id, "SHARK{gold}")).body.result as SubmitResult;
    expect(r2.golden!.set!.id).toBe(setId);
    // The admin can still hand t1 a set later (here: move it), and an edit of the challenge keeps assignments.
    await call(a, "setGoldenAssignment", c.id, "t2", null);
    await call(a, "setGoldenAssignment", c.id, "t1", setId);
    const live = (await view(a)).challenges.find((x) => x.id === c.id)!;
    const { flagHash: _h, flagSalt: _s, golden, ...rest } = live as Challenge & { flagHash?: string; flagSalt?: string };
    await call(a, "saveChallenge", c.id, { ...rest, flag: "", golden: { enabled: true, message: golden!.message, sets: golden!.sets } });
    expect((await view(a)).challenges.find((x) => x.id === c.id)!.golden!.assigned).toEqual({ t1: setId });
    expect((await view(await member("t1"))).challenges.find((x) => x.id === c.id)!.golden!.sets.map((s) => s.id)).toEqual([setId]);
  }, 60_000);

  it("anonymous visitors and ordinary challenges carry no golden data", async () => {
    const { c } = await setup(2);
    expect((await view(null)).challenges.find((x) => x.id === c.id)!.golden).toBeUndefined();
    const p = await member("t3");
    expect((await view(p)).challenges.filter((x) => x.id !== c.id).every((x) => x.golden === undefined)).toBe(true);
  }, 60_000);
});
