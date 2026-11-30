// Hashing helpers (Web Crypto, works in browsers and Node 18+).
//
// Flags and passwords are never stored. Only salted PBKDF2-SHA256 hashes are kept, so even someone
// who reads the stored data cannot turn a hash back into the flag; guessing is slowed to a few
// guesses per second per CPU core.

const enc = new TextEncoder();
export const FLAG_ITERATIONS = 150_000;
export const PASSWORD_ITERATIONS = 150_000;

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomId(prefix = ""): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return prefix + [...a].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 12);
}

export function randomSalt(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return hex(a.buffer);
}

/** Letters and digits that can't be confused when read off a sheet (no 0/O, 1/l/I). */
const PW_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** One unbiased random index below n (rejection sampling, no modulo bias). */
export function randomBelow(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n, a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= limit);
  return a[0] % n;
}

/**
 * Random temporary password, e.g. "Kp7w-Qx3n-hT9r-Ma4z": 16 characters from 57, about 93 bits,
 * always with upper case, lower case and a digit. Hyphens only make it easier to read out.
 */
export function tempPassword(): string {
  for (;;) {
    const s = Array.from({ length: 16 }, () => PW_CHARS[randomBelow(PW_CHARS.length)]).join("");
    if (/[A-Z]/.test(s) && /[a-z]/.test(s) && /[2-9]/.test(s)) return s.match(/.{4}/g)!.join("-");
  }
}

const COMMON = ["password", "passw0rd", "qwerty", "letmein", "welcome", "admin", "iloveyou", "abc123", "123456", "12345678", "111111", "ecocypher", "deakin", "monkey", "dragon", "football", "sunshine", "princess"];

/** Why a chosen password is too weak, or null if it's fine. */
export function passwordProblem(pw: string, username = ""): string | null {
  if (typeof pw !== "string" || pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 200) return "That password is too long.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use both letters and numbers.";
  const low = pw.toLowerCase();
  if (username && username.length >= 3 && low.includes(username.toLowerCase())) return "Don't put your username in your password.";
  if (COMMON.some((c) => low.replace(/[^a-z0-9]/g, "").includes(c))) return "That's a commonly guessed password. Pick something less predictable.";
  if (/^(.)\1+$/.test(pw) || new Set(pw).size < 5) return "Use more different characters.";
  return null;
}

async function pbkdf2(secret: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations }, key, 256);
  return hex(bits);
}

export function hashPassword(password: string, salt: string): Promise<string> {
  return pbkdf2(password, salt, PASSWORD_ITERATIONS);
}

export function normaliseFlag(value: string, caseSensitive: boolean): string {
  const v = value.trim();
  return caseSensitive ? v : v.toLowerCase();
}

export function hashFlag(value: string, salt: string, caseSensitive: boolean): Promise<string> {
  return pbkdf2(normaliseFlag(value, caseSensitive), `flag:${salt}`, FLAG_ITERATIONS);
}

/** Constant-time string comparison for hashes. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
