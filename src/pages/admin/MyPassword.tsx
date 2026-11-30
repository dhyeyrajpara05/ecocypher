import { useState } from "react";
import { useBackend } from "../../data/store";
import { PageHead } from "./Admin";

/** Admin changes their own password. Always asks for the current one first. */
export default function MyPassword() {
  const be = useBackend();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setDone(false);
    if (next !== again) return setError("The new passwords don't match.");
    if (next === cur) return setError("Choose a different password from the current one.");
    setBusy(true);
    try {
      await be.changePassword(cur, next);
      setCur(""); setNext(""); setAgain("");
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md">
      <PageHead title="My password">Change the admin password. You need your current password to set a new one.</PageHead>
      <form onSubmit={submit} className="panel space-y-4 p-6" data-testid="password-form">
        <div><label className="label" htmlFor="mp-c">Current password</label><input id="mp-c" className="field" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></div>
        <div><label className="label" htmlFor="mp-n">New password (10+ characters, letters and numbers)</label><input id="mp-n" className="field" type="password" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required /></div>
        <div><label className="label" htmlFor="mp-a">New password again</label><input id="mp-a" className="field" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required /></div>
        {error && <p role="alert" className="rounded-xl bg-coral-100 px-3.5 py-2.5 text-[14px] text-coral">{error}</p>}
        {done && <p role="status" className="rounded-xl bg-kelp-100 px-3.5 py-2.5 text-[14px] text-kelp">Password changed. Use the new one next time you log in.</p>}
        <button className="btn btn-kelp w-full" disabled={busy}>Save password</button>
      </form>
    </div>
  );
}
