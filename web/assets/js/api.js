// Thin client for the EncryptSecret API (see server/lib/handler.mjs).
// Browsers never talk to MongoDB — only to these endpoints.
import { API_BASE } from "./config.js";

export class ApiError extends Error {
  constructor(status, code, message, retryAfter = 0) {
    super(message || code); this.name = "ApiError"; this.status = status; this.code = code; this.retryAfter = retryAfter;
  }
}

async function request(path, { method = "GET", body, headers, timeoutMs = 20_000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_BASE.replace(/\/$/, "") + path, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: ctrl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error body */ }
    if (!res.ok) throw new ApiError(res.status, data?.error ?? "http_error", data?.message, Number(res.headers.get("retry-after")) || 0);
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "network", "Could not reach the server. Check your connection and try again.");
  } finally { clearTimeout(timer); }
}

export const createNote  = (note) => request("/api/notes", { method: "POST", body: note, timeoutMs: 120_000 }); // files can be ~4 MB on a slow link
export const peekNote    = (id)   => request(`/api/notes/${encodeURIComponent(id)}`);
export const consumeNote = (id)   => request(`/api/notes/${encodeURIComponent(id)}/consume`, { method: "POST" });
export const getStatus   = (id, token) => request(`/api/notes/${encodeURIComponent(id)}/status`, { headers: { "X-Status-Token": token } });

export function friendlyError(e) {
  if (e instanceof ApiError) {
    if (e.code === "rate_limited") return `You're going a bit fast. Please try again in ${e.retryAfter || 60} seconds.`;
    if (e.code === "network") return e.message;
    if (e.status === 413) return "That is too large for the server. Try a smaller file.";
    if (e.status >= 500) return "The service is temporarily unavailable. Please try again shortly.";
    return e.message;
  }
  return "Something went wrong. Please try again.";
}
