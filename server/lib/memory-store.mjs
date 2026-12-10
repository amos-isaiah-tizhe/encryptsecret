// In-memory store: used by tests, `npm run dev`, and the CLI e2e check.
// Mirrors the semantics of mongo-store.mjs (atomic consume, TTL, fixed-window limits).
export function createMemoryStore({ clock = () => new Date() } = {}) {
  const notes = new Map();
  const receipts = new Map();
  const windows = new Map();
  const live = (n, now) => n && n.expiresAt > now && n.views < n.maxViews;

  return {
    kind: "memory",
    async init() {},

    async createNote(note, receipt) {
      if (notes.has(note._id)) throw Object.assign(new Error("duplicate"), { code: 11000 });
      notes.set(note._id, { ...note, views: 0 });
      receipts.set(receipt._id, { ...receipt, views: 0, openedAt: null });
    },

    async peek(id, now = clock()) {
      const n = notes.get(id);
      if (!live(n, now)) return null;
      const { payload, attachment, ...meta } = n; // never return ciphertext (message or file) from peek
      return meta;
    },

    // Atomic: increments views and returns the doc only if still readable.
    async consume(id, now = clock()) {
      const n = notes.get(id);
      if (!live(n, now)) return null;
      n.views += 1;
      const snapshot = { ...n };
      const r = receipts.get(id);
      if (r) { r.views = n.views; r.openedAt = now; }
      if (n.views >= n.maxViews) notes.delete(id);
      return snapshot;
    },

    async getReceipt(id) { return receipts.get(id) ?? null; },

    async hit(key, windowMs, max, now = clock()) {
      const start = Math.floor(now.getTime() / windowMs) * windowMs;
      const k = `${key}:${start}`;
      const count = (windows.get(k) ?? 0) + 1;
      windows.set(k, count);
      for (const [wk] of windows) if (Number(wk.split(":").pop()) + windowMs * 2 < now.getTime()) windows.delete(wk);
      return { allowed: count <= max, retryAfterSec: Math.max(1, Math.ceil((start + windowMs - now.getTime()) / 1000)) };
    },

    _debug: { notes, receipts },
  };
}
