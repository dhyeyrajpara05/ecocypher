import { useState } from "react";
import { Star } from "../../components/Golden";
import { useRun, useToast } from "../../components/ui";
import type { ChallengeInput } from "../../data/backend";
import { useBackend, useDB } from "../../data/store";
import type { ChallengeFile, RewardSet } from "../../data/types";

type Golden = NonNullable<ChallengeInput["golden"]>;

/** "Team01_brief.pdf", "set 3 - two page.pdf" -> "Set 01" / "Set 03". Files without a number get their own set. */
export function setLabelFor(fileName: string): string {
  const m = /(?:set|team|group|pack)[\s_-]*0*(\d{1,3})/i.exec(fileName) ?? /(?:^|[^0-9])0*(\d{1,3})(?=[^0-9]|$)/.exec(fileName);
  return m ? `Set ${m[1].padStart(2, "0")}` : fileName.replace(/\.[^.]+$/, "").slice(0, 60);
}

const readAsDataUrl = (file: File) => new Promise<string>((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => bad(new Error(`"${file.name}" couldn't be read.`));
  r.readAsDataURL(file);
});

/**
 * Golden-ticket settings for one challenge: on/off, the reveal line, and the reward sets (each a label
 * plus private files). With `challengeId`, also the team-by-team assignments, which save straight away.
 */
export function GoldenFields({ value, onChange, challengeId }: { value: ChallengeInput; onChange: (v: ChallengeInput) => void; challengeId?: string }) {
  const be = useBackend();
  const toast = useToast();
  const g: Golden = value.golden ?? { enabled: false, message: "", sets: [] };
  const set = (patch: Partial<Golden>) => onChange({ ...value, golden: { ...g, ...patch } });
  const [busy, setBusy] = useState("");

  async function upload(files: File[]) {
    if (!files.length) return;
    let sets = [...g.sets];
    let done = 0;
    try {
      for (const file of files.sort((a, b) => a.name.localeCompare(b.name))) {
        setBusy(`Uploading ${done + 1} of ${files.length}…`);
        const f: ChallengeFile = await be.uploadFile(file.name, await readAsDataUrl(file));
        const label = setLabelFor(file.name);
        const i = sets.findIndex((s) => s.label === label);
        sets = i >= 0 ? sets.map((s, j) => (j === i ? { ...s, files: [...s.files, f] } : s)) : [...sets, { id: "", label, files: [f] }];
        done++;
      }
      toast(`${done} file${done === 1 ? "" : "s"} uploaded into ${new Set(files.map((f) => setLabelFor(f.name))).size} set(s). Save the challenge to keep them.`, "ok");
    } catch (e) {
      toast(`${(e as Error).message} (${done} of ${files.length} uploaded; save to keep those.)`, "bad");
    } finally {
      onChange({ ...value, golden: { ...g, enabled: true, sets: sets.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) } });
      setBusy("");
    }
  }
  const editSet = (i: number, patch: Partial<RewardSet>) => set({ sets: g.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <div className="sm:col-span-6 rounded-xl border-2 border-brass/60 bg-brass-100/40 px-4 py-3">
      <label className="flex items-center gap-2 text-[14px] font-semibold">
        <input type="checkbox" checked={g.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <Star size={16} className="text-brass-600" />Golden ticket
      </label>
      <p className="mt-1 text-[13px] text-deep/65">
        Solving this also hands the team ONE reward set (for example its Shark Tank brief), with a gold reveal instead of the usual "DEAL!".
        No two teams get the same set: a team gets the set you fix for it below, or else a random unused one when it first solves.
        Each team can only ever download its own set.
      </p>
      {g.enabled && (
        <div className="mt-3 space-y-4">
          <div>
            <label className="label" htmlFor="golden-msg">Reveal line (optional)</label>
            <input id="golden-msg" className="field" maxLength={80} placeholder="GOLDEN TICKET!" value={g.message} onChange={(e) => set({ message: e.target.value })} />
          </div>
          <div>
            <p className="label">Reward sets ({g.sets.length})</p>
            {g.sets.length === 0 && <p className="mb-2 text-[13px] text-deep/60">No sets yet. Upload the reward files below; files are grouped by the number in their name (Team01…, Set 2…).</p>}
            <ul className="space-y-2">
              {g.sets.map((s, i) => (
                <li key={s.id || `new-${i}`} className="rounded-lg bg-white px-3 py-2.5 ring-1 ring-brass/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="field w-40 py-1.5" value={s.label} aria-label={`Set ${i + 1} label`} onChange={(e) => editSet(i, { label: e.target.value })} />
                    <span className="text-[12.5px] text-deep/60">{s.files.length} file{s.files.length === 1 ? "" : "s"}</span>
                    <button type="button" className="btn btn-line btn-sm ml-auto" onClick={() => set({ sets: g.sets.filter((_, j) => j !== i) })}>Remove set</button>
                  </div>
                  {s.files.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {s.files.map((f, k) => (
                        <li key={f.url} className="chip gap-1.5 bg-foam text-[12.5px] text-deep/80">
                          {f.name}
                          <button type="button" aria-label={`Remove ${f.name}`} className="text-deep/50 hover:text-coral" onClick={() => editSet(i, { files: s.files.filter((_, j) => j !== k) })}>×</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <label className={`btn btn-brass btn-sm mt-3 cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
              {busy || "Upload reward files (pick many at once)"}
              <input type="file" multiple className="sr-only" disabled={!!busy} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void upload(files); }} />
            </label>
            <p className="mt-1.5 text-[13px] text-deep/60">Private uploads, up to 3 MB each. Give files in the same set the same number and different names (e.g. Set01_One-page.pdf, Set01_Two-page.pdf).</p>
          </div>
          {challengeId ? <Assignments challengeId={challengeId} /> : <p className="text-[13px] text-deep/60">Save the challenge first; then you can fix which team gets which set (optional) from its Edit window.</p>}
        </div>
      )}
    </div>
  );
}

/** Which team holds (or will get) which set. Uses the saved challenge and saves each change straight away. */
function Assignments({ challengeId }: { challengeId: string }) {
  const db = useDB();
  const be = useBackend();
  const run = useRun();
  const golden = db.challenges.find((c) => c.id === challengeId)?.golden;
  if (!golden) return <p className="text-[13px] text-deep/60">Save the challenge to start assigning sets to teams.</p>;
  const solvedAt = (teamId: string) => db.submissions.find((s) => s.correct && s.teamId === teamId && s.challengeId === challengeId)?.at;
  const owner = (setId: string) => Object.entries(golden.assigned).find(([, s]) => s === setId)?.[0];
  const free = golden.sets.filter((s) => !owner(s.id)).length;
  return (
    <div>
      <p className="label">Teams and their sets</p>
      <p className="mb-2 text-[13px] text-deep/60">
        Leave a team on "Random when they solve" for a fair draw, or fix its set now (e.g. from random_assignment.py). Changes save straight away.
        {" "}{free} of {golden.sets.length} saved sets still free.{golden.sets.length < db.teams.length && <b className="text-coral"> Fewer sets than teams: late solvers will get no set until you assign one.</b>}
      </p>
      <div className="overflow-x-auto rounded-lg bg-white ring-1 ring-brass/40">
        <table className="w-full text-left text-[13.5px]">
          <thead className="text-[12px] text-deep/60"><tr><th className="px-3 py-2">Team</th><th className="px-3 py-2">Solved</th><th className="px-3 py-2">Set</th></tr></thead>
          <tbody>
            {db.teams.map((t) => {
              const at = solvedAt(t.id);
              const mine = golden.assigned[t.id] ?? "";
              return (
                <tr key={t.id} className="border-t border-fin-200/60">
                  <td className="px-3 py-2 font-semibold">{t.name}</td>
                  <td className="px-3 py-2 text-deep/70">{at ? new Date(at).toLocaleTimeString() : "Not yet"}</td>
                  <td className="px-3 py-2">
                    <select className="field py-1.5" aria-label={`Set for ${t.name}`} value={mine}
                      onChange={(e) => run(be.setGoldenAssignment(challengeId, t.id, e.target.value || null), e.target.value ? `Set fixed for ${t.name}` : `${t.name} will get a random set`)}>
                      <option value="">{at ? "No set (none was free)" : "Random when they solve"}</option>
                      {golden.sets.map((s) => {
                        const o = owner(s.id);
                        return <option key={s.id} value={s.id} disabled={!!o && o !== t.id}>{s.label}{o && o !== t.id ? ` (${db.teams.find((x) => x.id === o)?.name ?? "taken"})` : ""}</option>;
                      })}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
