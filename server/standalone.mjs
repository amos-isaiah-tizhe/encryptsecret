// Self-host / local-dev server: API + static site in one process.
//   npm run dev                      → in-memory store, nothing to install or configure
//   MONGODB_URI=... npm start        → MongoDB (Atlas or your own)
// Behind a reverse proxy set TRUST_PROXY=1 so the real client IP is read from X-Forwarded-For.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleRequest, MAX_BODY_BYTES } from "./lib/handler.mjs";
import { createMemoryStore } from "./lib/memory-store.mjs";
import { SECURITY_HEADERS, READ_PAGES } from "./lib/security-headers.mjs";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");
const PORT = Number(process.env.PORT || 8888);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".ico": "image/x-icon" };
const CLEAN = { "/read": "/read.html", "/read-encryptpass": "/read-encryptpass.html", "/read-pastebin": "/read-pastebin.html" };

const env = { ...process.env };
if (!env.IP_HASH_SECRET) {
  env.IP_HASH_SECRET = randomBytes(32).toString("hex");
  console.warn("[warn] IP_HASH_SECRET not set — using a random per-process secret (fine for dev; set it in production).");
}

let store;
if (env.MONGODB_URI) {
  const { createMongoStore } = await import("./lib/mongo-store.mjs"); // lazy: dev mode doesn't need the driver
  store = await createMongoStore({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB || "encryptsecret" });
} else {
  store = createMemoryStore();
  console.warn("[warn] MONGODB_URI not set — using the in-memory store. Data is lost on restart.");
}

const clientIp = (req) =>
  env.TRUST_PROXY === "1" ? (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress;

// Returns null when the body exceeds the API's own cap (same constant the handler enforces) → we answer 413.
// Over the cap we stop *storing* but keep draining (up to a hard ceiling), so the client reliably receives the 413
// instead of a connection reset; beyond the ceiling we drop the connection.
const DRAIN_CEILING = 64 * 1024 * 1024;
async function readBody(req, limit = MAX_BODY_BYTES) {
  const chunks = []; let size = 0, over = false;
  for await (const c of req) {
    size += c.length;
    if (size > DRAIN_CEILING) { req.destroy(); return null; }
    if (over) continue;
    if (size > limit) { over = true; chunks.length = 0; continue; }
    chunks.push(c);
  }
  return over ? null : Buffer.concat(chunks);
}

async function serveStatic(urlPath, res, method) {
  let p = CLEAN[urlPath] ?? urlPath;
  if (p.endsWith("/")) p += "index.html";
  const file = path.resolve(WEB, "." + decodeURIComponent(p));
  let status = 200, target = file;
  const inside = file.startsWith(WEB + path.sep);
  const ok = inside && (await stat(file).then((s) => s.isFile()).catch(() => false));
  if (!ok) { status = 404; target = path.join(WEB, "404.html"); }
  const headers = { ...SECURITY_HEADERS, "Content-Type": MIME[path.extname(target)] ?? "application/octet-stream" };
  if (READ_PAGES.includes(p)) { headers["Cache-Control"] = "no-store"; headers["X-Robots-Tag"] = "noindex, nofollow"; }
  res.writeHead(status, headers);
  res.end(method === "HEAD" ? undefined : await readFile(target));
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const body = hasBody ? await readBody(req) : undefined;
      if (body === null) {
        res.writeHead(413, { "Content-Type": "application/json", "Cache-Control": "no-store", Connection: "close" });
        return res.end(JSON.stringify({ error: "too_large", message: "Request too large" }));
      }
      const r = await handleRequest(
        new Request(url, { method: req.method, headers: req.headers, body }),
        { store, ip: clientIp(req), env });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405); return res.end(); }
    await serveStatic(url.pathname, res, req.method);
  } catch (e) {
    console.error("[server]", e?.message);
    res.writeHead(500); res.end("Internal error");
  }
}).listen(PORT, () => console.log(`EncryptSecret (${store.kind}) → http://localhost:${PORT}`));
