import { useState } from "react";
import { Empty, Modal, useToast, useRun } from "../../components/ui";
import type { Credential } from "../../data/backend";
import { passwordProblem, tempPassword } from "../../data/crypto";
import type { User } from "../../data/types";
import { scoreboard } from "../../data/scoring";
import { useBackend, useDB } from "../../data/store";
import { downloadText, toCSV } from "../../lib/format";
import { PageHead } from "./Admin";

function CredentialSheet({ creds, onClose }: { creds: Credential[] | null; onClose: () => void }) {
  return (
    <Modal open={!!creds} onClose={onClose} title="Login details" wide>
      <p className="text-[14.5px] text-deep/75">Download or print these now. You can also look them up later under Teams &amp; members, until a member picks their own password.</p>
      <div className="mt-4 max-h-80 overflow-y-auto rounded-2xl border border-fin-200">
        <table className="w-full text-[14px]">
          <thead className="sticky top-0 bg-foam"><tr className="text-left text-[12.5px] text-deep/60"><th className="px-4 py-2 font-medium">Team</th><th className="font-medium">Member</th><th className="font-medium">Username</th><th className="font-medium">Password</th></tr></thead>
          <tbody>{creds?.map((c) => <tr key={c.username} className="border-t border-fin-200/60"><td className="px-4 py-2">{c.team}</td><td>{c.displayName}</td><td className="font-mono">{c.username}</td><td className="font-mono">{c.password}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn btn-line" onClick={() => window.print()}>Print</button>
        <button className="btn btn-kelp" onClick={() => downloadText("ecocypher-logins.csv", toCSV([["team", "member", "username", "temporary_password"], ...(creds ?? []).map((c) => [c.team, c.displayName, c.username, c.password])]), "text/csv")}>Download CSV</button>
      </div>
    </Modal>
  );
}

/** Admin picks (or generates) a new password for someone who forgot theirs. */
function SetPasswordModal({ user, onClose, onDone }: { user: User | null; onClose: () => void; onDone: (c: Credential) => void }) {
  const be = useBackend();
  const db = useDB();
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [must, setMust] = useState(true);
  const [seen, setSeen] = useState<string | null>(null);
  if (user && seen !== user.id) { setSeen(user.id); setPw(tempPassword()); setMust(db.settings.forcePasswordChange !== false); }
  const problem = user ? passwordProblem(pw, user.username) : null;
  return (
    <Modal open={!!user} onClose={() => { setSeen(null); onClose(); }} title={`New password for ${user?.displayName ?? ""}`}>
      <p className="text-[14px] text-deep/70">They're signed out on every device and log in with this password. You can look it up later under their name.</p>
      <label className="label mt-4" htmlFor="setpw">Password</label>
      <div className="flex gap-2">
        <input id="setpw" className="field font-mono" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="button" className="btn btn-line btn-sm shrink-0" onClick={() => setPw(tempPassword())}>Generate</button>
      </div>
      {pw && problem && <p className="mt-1.5 text-[13px] text-coral">{problem}</p>}
      <label className="mt-3 flex items-center gap-2 text-[14px]">
        <input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} />
        Ask them to choose their own password after logging in
      </label>
      {must && <p className="mt-1 text-[12.5px] text-deep/60">Once they do, you won't be able to see it any more (only set a new one).</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn btn-line" onClick={onClose}>Cancel</button>
        <button className="btn btn-kelp" disabled={!!problem} onClick={async () => {
          try { const c = await be.setPassword(user!.id, pw, must); setSeen(null); onDone(c); }
          catch (e) { toast((e as Error).message, "bad"); }
        }}>Save password</button>
      </div>
    </Modal>
  );
}

/** A member's admin-issued password, hidden until shown; or a note that they chose their own. */
function PasswordCell({ u, showAll }: { u: User; showAll: boolean }) {
  const toast = useToast();
  const [show, setShow] = useState(false);
  if (!u.issuedPassword) return <span className="text-[12.5px] text-deep/50" title="Members' own passwords are stored only as a one-way hash, so nobody can read them. Use New password if they forgot it.">Chose their own</span>;
  const visible = show || showAll;
  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="rounded-md bg-foam px-1.5 py-0.5 font-mono text-[12.5px]">{visible ? u.issuedPassword : "••••-••••-••••"}</code>
      <button className="text-[12px] font-semibold text-kelp underline" onClick={() => setShow(!show)} aria-label={`${visible ? "Hide" : "Show"} ${u.displayName}'s password`}>{visible ? "Hide" : "Show"}</button>
      <button className="text-[12px] font-semibold text-kelp underline" aria-label={`Copy ${u.displayName}'s password`}
        onClick={() => navigator.clipboard?.writeText(u.issuedPassword!).then(() => toast("Password copied", "ok"), () => toast("Couldn't copy; select it instead", "bad"))}>Copy</button>
    </span>
  );
}

export default function Teams() {
  const be = useBackend();
  const db = useDB();
  const toast = useToast();
  const run = useRun();
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [creds, setCreds] = useState<Credential[] | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [settingPw, setSettingPw] = useState<User | null>(null);
  const [showAll, setShowAll] = useState(false);
  const force = db.settings.forcePasswordChange !== false;
  const players = db.users.filter((u) => u.role === "player");
  const rows = scoreboard(db);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const c = await be.createTeam(name, members);
      setCreds(c); setName(""); setMembers([]);
    } catch (err) { toast((err as Error).message, "bad"); }
  }

  return (
    <div>
      <PageHead title="Teams & members" actions={<button className="btn btn-line" onClick={() => setCsvOpen(true)}>Import teams from CSV</button>}>
        Register each team with its members. Members log in by picking their team and their name.
      </PageHead>
      <section className="panel mb-6 p-5">
        <h2 className="text-[17px] font-semibold">Passwords</h2>
        <p className="mt-1 text-[14px] text-deep/70">
          New logins get a random 16-character password. You can see every password you gave out until that member picks their own,
          and you can set a new one for anyone who forgets theirs.
        </p>
        <label className="mt-3 flex items-start gap-2 text-[14px]">
          <input type="checkbox" className="mt-1" checked={force} onChange={(e) => run(be.updateSettings({ forcePasswordChange: e.target.checked }), e.target.checked ? "Members will choose their own password at first login" : "Members will keep the password you give them")} />
          <span><b>Members choose their own password at first login.</b> Turn this off to let members keep the password you give them, so you can always look it up. Applies to new logins and resets.</span>
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-line btn-sm" disabled={!players.some((u) => u.issuedPassword)} onClick={() => setShowAll(!showAll)}>{showAll ? "Hide all passwords" : "Show all passwords"}</button>
          <button className="btn btn-line btn-sm" disabled={!players.length} onClick={() => downloadText("ecocypher-logins.csv", toCSV([["team", "member", "username", "password"],
            ...players.map((u) => [db.teams.find((t) => t.id === u.teamId)?.name ?? "", u.displayName, u.username, u.issuedPassword ?? "(chose their own)"])]), "text/csv")}>Download all logins (CSV)</button>
        </div>
      </section>

      <form onSubmit={create} className="panel mb-8 p-5">
        <h2 className="text-[17px] font-semibold">Register a team</h2>
        <p className="mt-1 text-[14px] text-deep/70">Each team has up to {db.settings.teamSize} members. Every member gets their own login and plays for the team.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-[1fr_2fr]">
          <div><label className="label" htmlFor="tn">Team name</label><input id="tn" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kelp Capital" required /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: db.settings.teamSize }).map((_, i) => (
              <div key={i}><label className="label" htmlFor={`m${i}`}>Member {i + 1}</label>
                <input id={`m${i}`} className="field" value={members[i] ?? ""} placeholder="Full name" required={i === 0}
                  onChange={(e) => setMembers((m) => { const x = [...m]; x[i] = e.target.value; return x; })} /></div>
            ))}
          </div>
        </div>
        <button className="btn btn-kelp mt-4">Register team</button>
      </form>

      {db.teams.length === 0 ? <Empty title="No teams yet">Create a team above, or import them all from a CSV.</Empty> : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {db.teams.map((t) => {
            const r = rows.find((x) => x.teamId === t.id);
            const users = db.users.filter((u) => u.teamId === t.id);
            return (
              <li key={t.id} className="panel p-5">
                <div className="flex items-start justify-between gap-3">
                  <input className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 font-display text-[17px] font-semibold hover:border-fin-200 focus:border-kelp focus:outline-none"
                    defaultValue={t.name} aria-label="Team name" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) { try { void run(be.renameTeam(t.id, v), "Team renamed"); } catch (err) { toast((err as Error).message, "bad"); } } }} />
                  <span className="text-right text-[13px] text-deep/60"><b className="font-display text-[18px] text-deep">{r?.score ?? 0}</b> pts<br />rank {r?.rank ?? "-"}</span>
                </div>
                <table className="mt-3 w-full text-[14px]">
                  <tbody>
                    {users.map((u) => {
                      const m = r?.members.find((x) => x.userId === u.id);
                      return (
                        <tr key={u.id} className="border-t border-fin-200/60">
                          <td className="py-2">{u.displayName}<span className="block font-mono text-[12px] text-deep/55">{u.username}{u.mustChangePassword && " (must change at login)"}</span>
                            <span className="mt-0.5 block"><PasswordCell u={u} showAll={showAll} /></span></td>
                          <td className="tabular whitespace-nowrap text-right">{m?.points ?? 0} pts</td>
                          <td className="whitespace-nowrap pl-3 text-right">
                            <button className="btn btn-line btn-sm" onClick={() => setSettingPw(u)}>New password</button>{" "}
                            <button className="btn btn-danger btn-sm" aria-label={`Remove ${u.displayName}`} onClick={() => { if (confirm(`Remove ${u.displayName}? Their solves stay with the team.`)) void run(be.deleteUser(u.id), `${u.displayName} removed`); }}>Remove</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="btn btn-line btn-sm" onClick={async () => { const n = prompt("New member's name"); if (n?.trim()) setCreds([await be.addMember(t.id, n)]); }}>Add member</button>
                  <button className="btn btn-danger btn-sm ml-auto" onClick={() => { if (confirm(`Delete ${t.name}, its members and all its submissions?`)) void run(be.deleteTeam(t.id), "Team deleted"); }}>Delete team</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={csvOpen} onClose={() => { setCsvOpen(false); setCsvErrors([]); }} title="Import teams from CSV" wide>
        <p className="text-[14.5px] text-deep/75">One team per row: <code className="font-mono">team,member1,member2,member3</code>. A header row is optional. Teams can have more or fewer than three members.</p>
        <label className="btn btn-line btn-sm mt-4 cursor-pointer">Choose a file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} /></label>
        <textarea className="field mt-3 h-44 font-mono text-[13px]" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"team,member1,member2,member3\nKelp Capital,Aarav Shah,Meera Iyer,Kabir Rao"} aria-label="Teams CSV" />
        {csvErrors.length > 0 && <ul className="mt-3 list-disc rounded-xl bg-brass-100 py-3 pl-8 pr-4 text-[14px]">{csvErrors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn btn-line" onClick={() => setCsvOpen(false)}>Cancel</button>
          <button className="btn btn-kelp" disabled={!csv.trim()} onClick={async () => {
            const r = await be.importTeams(csv);
            setCsvErrors(r.errors);
            if (r.credentials.length) { setCreds(r.credentials); setCsv(""); if (!r.errors.length) setCsvOpen(false); }
          }}>Import teams</button>
        </div>
      </Modal>
      <CredentialSheet creds={creds} onClose={() => setCreds(null)} />
      <SetPasswordModal user={settingPw} onClose={() => setSettingPw(null)} onDone={(c) => { setSettingPw(null); setCreds([c]); toast(`New password saved for ${c.displayName}`, "ok"); }} />
    </div>
  );
}
