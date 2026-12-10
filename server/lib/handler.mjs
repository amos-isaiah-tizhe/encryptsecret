// Framework-free API handler: (Request, ctx) → Response.
// Used by the Netlify function, the self-host server and the tests.
//
//   POST /api/notes                create   → { id, statusToken, expiresAt }
//   GET  /api/notes/:id            peek     → metadata only (never ciphertext, never burns)
//   POST /api/notes/:id/consume    consume  → ciphertext; counts a view / burns atomically
//   GET  /api/notes/:id/status     sender receipt (header X-Status-Token)
//   GET  /api/health
import { randomBytes, createHmac, createHash, timingSafeEqual } from "node:crypto";
import {
  TYPES, EXPIRY_HOURS, MAX_VIEWS_OPTIONS, PAYLOAD_VERSION, ATTACHMENT_TYPES,
  PBKDF2_MIN_ITER, PBKDF2_MAX_ITER, maxCipherBase64Length, maxAttachmentBase64Length,
} from "../../web/assets/js/constants.js";
import { ipKey } from "./ip.mjs";

const ID_RE   = /^[A-Za-z0-9_-]{22}$/;
const B64_RE  = /^[A-Za-z0-9+/]+={0,2}$/;
const IV_RE   = /^[A-Za-z0-9+/]{16}$/;
const SALT_RE = /^[A-Za-z0-9+/]{22}==$/;
// largest legal request = biggest paste ciphertext + biggest attachment ciphertext + JSON overhead
export const MAX_BODY_BYTES = maxCipherBase64Length("paste") + maxAttachmentBase64Length() + 16_384;
const DEFAULT_ALLOWED = ["app://encryptsecret", "https://localhost", "capacitor://localhost"];

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export function limitsFromEnv(env = {}) {
  return {
    create: [
      { name: "cmin",  windowMs: 60_000,    max: num(env.RATE_LIMIT_CREATE_PER_MIN, 3) },
      { name: "chour", windowMs: 3_600_000, max: num(env.RATE_LIMIT_CREATE_PER_HOUR, 40) },
    ],
    read: [{ name: "rmin", windowMs: 60_000, max: num(env.RATE_LIMIT_READ_PER_MIN, 60) }],
    // files are heavy (up to ~4 MB each), so they get their own, stricter allowance on top of the create limits
    attach: [{ name: "ahour", windowMs: 3_600_000, max: num(env.RATE_LIMIT_ATTACH_PER_HOUR, 10) }],
  };
}

class HttpError extends Error {
  constructor(status, code, message, headers) { super(message ?? code); this.status = status; this.code = code; this.headers = headers; }
}

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function allowedOrigins(env) {
  return [...DEFAULT_ALLOWED, ...String(env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
}

// CORS is a browser-side guard, not authentication — rate limiting is the real abuse control.
function corsHeaders(req, env) {
  const origin = req.headers.get("origin");
  if (!origin) return {};
  const sameOrigin = origin === new URL(req.url).origin;
  if (!sameOrigin && !allowedOrigins(env).includes(origin)) throw new HttpError(403, "forbidden_origin", "Origin not allowed");
  return sameOrigin ? {} : {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Expose-Headers": "Retry-After",
    Vary: "Origin",
  };
}

function respond(status, data, cors = {}, extra = {}) {
  return new Response(data === null ? null : JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...cors, ...extra } });
}

async function readJson(req) {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json"))
    throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json");
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY_BYTES) throw new HttpError(413, "too_large", "Request too large");
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new HttpError(413, "too_large", "Request too large");
  try { return JSON.parse(text); } catch { throw new HttpError(400, "invalid_json", "Body is not valid JSON"); }
}

const isPlainObject = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const onlyKeys = (o, keys) => Object.keys(o).every((k) => keys.includes(k));
const bad = (msg) => new HttpError(400, "invalid_request", msg);

export function validateCreate(body) {
  if (!isPlainObject(body) || !onlyKeys(body, ["type", "expiryHours", "maxViews", "hasPassword", "payload", "attachment"])) throw bad("Unexpected fields");
  const { type, expiryHours, hasPassword, payload } = body;
  const maxViews = body.maxViews ?? 1;
  if (!Object.hasOwn(TYPES, type)) throw bad("Invalid type");
  if (!EXPIRY_HOURS.includes(expiryHours)) throw bad("Invalid expiry");
  if (!MAX_VIEWS_OPTIONS.includes(maxViews)) throw bad("Invalid view limit");
  if (typeof hasPassword !== "boolean") throw bad("Invalid hasPassword");

  if (!isPlainObject(payload) || !onlyKeys(payload, ["v", "kdf", "salt", "iter", "iv", "cipher"])) throw bad("Invalid payload");
  if (payload.v !== PAYLOAD_VERSION) throw bad("Unsupported payload version");
  const { cipher, iv, kdf, salt, iter } = payload;
  if (typeof cipher !== "string" || !B64_RE.test(cipher) || cipher.length < 32 || cipher.length > maxCipherBase64Length(type)) throw bad("Invalid ciphertext");
  if (typeof iv !== "string" || !IV_RE.test(iv)) throw bad("Invalid IV");
  if (hasPassword) {
    if (kdf !== "pbkdf2-sha256") throw bad("Invalid kdf");
    if (typeof salt !== "string" || !SALT_RE.test(salt)) throw bad("Invalid salt");
    if (!Number.isInteger(iter) || iter < PBKDF2_MIN_ITER || iter > PBKDF2_MAX_ITER) throw bad("Invalid iterations");
  } else if (kdf !== "raw" || salt !== undefined || iter !== undefined) {
    throw bad("Invalid kdf");
  }
  const clean = { v: PAYLOAD_VERSION, kdf, iv, cipher };
  if (hasPassword) { clean.salt = salt; clean.iter = iter; }

  let attachment;
  if (body.attachment !== undefined) {
    if (!ATTACHMENT_TYPES.includes(type)) throw bad("Attachments are not allowed for this type");
    const a = body.attachment;
    if (!isPlainObject(a) || !onlyKeys(a, ["v", "iv", "cipher"]) || a.v !== PAYLOAD_VERSION) throw bad("Invalid attachment");
    if (typeof a.iv !== "string" || !IV_RE.test(a.iv)) throw bad("Invalid attachment IV");
    if (typeof a.cipher !== "string" || a.cipher.length < 32 || a.cipher.length > maxAttachmentBase64Length()
        || a.cipher.length % 4 !== 0 || !B64_RE.test(a.cipher)) throw bad("Invalid attachment");
    attachment = { v: a.v, iv: a.iv, cipher: a.cipher };
  }
  return { type, expiryHours, maxViews, hasPassword, payload: clean, attachment };
}

const sha256hex = (s) => createHash("sha256").update(s).digest("hex");
function safeEqualHex(a, b) {
  const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

async function enforceLimits(store, rules, key, now) {
  for (const r of rules) {
    const res = await store.hit(`${key}:${r.name}`, r.windowMs, r.max, now);
    if (!res.allowed) throw new HttpError(429, "rate_limited", "Too many requests. Please slow down.", { "Retry-After": String(res.retryAfterSec) });
  }
}

/**
 * @param {Request} req
 * @param {{ store: object, ip?: string, env?: Record<string,string|undefined>, now?: () => Date }} ctx
 */
export async function handleRequest(req, { store, ip, env = {}, now = () => new Date() }) {
  let cors = {};
  try {
    cors = corsHeaders(req, env);
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "");

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...cors,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Status-Token",
        "Access-Control-Max-Age": "600" } });
    }
    if (path === "/api/health") return respond(200, { ok: true, store: store.kind }, cors);

    const m = path.match(/^\/api\/notes(?:\/([^/]+)(?:\/(consume|status))?)?$/);
    if (!m) throw new HttpError(404, "not_found", "Not found");
    const [, id, action] = m;
    const t = now();

    // IP is only ever used as an HMAC'd rate-limit key and is never stored or logged.
    const secret = env.IP_HASH_SECRET;
    if (!secret) throw new HttpError(500, "misconfigured", "Server is not configured");
    const key = createHmac("sha256", secret).update(ipKey(ip)).digest("hex").slice(0, 32);
    const limits = limitsFromEnv(env);

    // ── CREATE
    if (!id && req.method === "POST") {
      await enforceLimits(store, limits.create, key, t);
      const v = validateCreate(await readJson(req));
      if (v.attachment) await enforceLimits(store, limits.attach, key, t);
      const noteId = randomBytes(16).toString("base64url");
      const statusToken = randomBytes(24).toString("base64url");
      const expiresAt = new Date(t.getTime() + v.expiryHours * 3_600_000);
      await store.createNote(
        { _id: noteId, type: v.type, hasPassword: v.hasPassword, payload: v.payload, maxViews: v.maxViews, createdAt: t, expiresAt,
          ...(v.attachment ? { attachment: v.attachment, attachmentBytes: Math.floor((v.attachment.cipher.length * 3) / 4) } : {}) },
        { _id: noteId, tokenHash: sha256hex(statusToken), maxViews: v.maxViews, noteExpiresAt: expiresAt, purgeAt: new Date(expiresAt.getTime() + 86_400_000) },
      );
      return respond(201, { id: noteId, statusToken, expiresAt: expiresAt.toISOString() }, cors);
    }

    if (!id) throw new HttpError(405, "method_not_allowed", "Method not allowed", { Allow: "POST, OPTIONS" });
    await enforceLimits(store, limits.read, key, t);
    if (!ID_RE.test(id)) throw new HttpError(404, "not_found", "Note not found");

    // ── PEEK
    if (!action && req.method === "GET") {
      const n = await store.peek(id, t);
      if (!n) throw new HttpError(404, "not_found", "Note not found");
      return respond(200, { type: n.type, hasPassword: n.hasPassword, expiresAt: n.expiresAt.toISOString(), viewsLeft: n.maxViews - n.views,
        hasAttachment: Boolean(n.attachmentBytes), attachmentBytes: n.attachmentBytes ?? 0 }, cors);
    }

    // ── CONSUME (POST only, so link-preview bots and prefetchers can't burn notes)
    if (action === "consume" && req.method === "POST") {
      const n = await store.consume(id, t);
      if (!n) throw new HttpError(404, "not_found", "Note not found");
      return respond(200, { type: n.type, hasPassword: n.hasPassword, payload: n.payload, ...(n.attachment ? { attachment: n.attachment } : {}),
        expiresAt: n.expiresAt.toISOString(), viewsLeft: n.maxViews - n.views }, cors);
    }

    // ── STATUS (sender only)
    if (action === "status" && req.method === "GET") {
      const token = req.headers.get("x-status-token") || "";
      const r = await store.getReceipt(id);
      if (!r || !token || !safeEqualHex(sha256hex(token), r.tokenHash)) throw new HttpError(404, "not_found", "Not found");
      let status = "waiting";
      if (r.views > 0) status = r.views >= r.maxViews ? "destroyed" : "opened";
      else if (t > r.noteExpiresAt) status = "expired";
      return respond(200, { status, views: r.views, maxViews: r.maxViews, openedAt: r.openedAt ? new Date(r.openedAt).toISOString() : null }, cors);
    }

    throw new HttpError(405, "method_not_allowed", "Method not allowed");
  } catch (err) {
    if (err instanceof HttpError) return respond(err.status, { error: err.code, message: err.message }, cors, err.headers);
    console.error("[api] unhandled error:", err?.name, err?.message); // never log request bodies or IPs
    return respond(500, { error: "server_error", message: "Something went wrong." }, cors);
  }
}
