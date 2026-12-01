/** Local stand-in for Vercel: `npm run api:dev` serves /api on port 8787 with an in-memory database. */
import { createServer } from "node:http";
import { handle } from "./http";
import { MemoryKV } from "./kv";

const kv = new MemoryKV();
const env = {
  SESSION_SECRET: "local-dev-secret-not-for-production",
  SEED: process.env.SEED ?? "demo",
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  VITE_TURNSTILE_SITE_KEY: process.env.VITE_TURNSTILE_SITE_KEY,
};
createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url ?? "/", "http://localhost");
  const fwd = req.headers["x-forwarded-for"];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim() || req.socket.remoteAddress || null;
  const out = await handle(kv, env, { method: req.method ?? "GET", path: url.pathname, query: url.searchParams, auth: req.headers.authorization ?? null, body, clientIp: ip });
  if (out.raw) {
    const headers: Record<string, string> = { "Content-Type": out.raw.mime, "Cache-Control": out.raw.download !== undefined ? "private, no-store" : "public, max-age=31536000" };
    if (out.raw.download !== undefined) headers["Content-Disposition"] = `attachment; filename="${out.raw.download.replace(/[^\x20-\x7e]|["\\]/g, "_")}"`;
    res.writeHead(200, headers); res.end(Buffer.from(out.raw.bytes)); return;
  }
  res.writeHead(out.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(out.body === undefined ? "" : JSON.stringify(out.body));
}).listen(8787, () => console.log("EcoCypher API on http://localhost:8787 (in-memory, demo data)"));
