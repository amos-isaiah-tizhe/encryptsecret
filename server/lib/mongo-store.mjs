// MongoDB Atlas store. Browsers never talk to Atlas — only server code does.
// Collections:
//   notes        { _id, type, hasPassword, payload, maxViews, views, createdAt, expiresAt }   (TTL on expiresAt)
//   receipts     { _id, tokenHash, maxViews, views, openedAt, noteExpiresAt, purgeAt }         (TTL on purgeAt)
//   rate_limits  { _id: "<hmac>:<bucket>:<windowStart>", count, expiresAt }                    (TTL on expiresAt)
// No IP address is ever stored in plaintext (rate-limit keys are HMACs).
import { MongoClient } from "mongodb";

const NOT_EXHAUSTED = { $expr: { $lt: ["$views", "$maxViews"] } };
const OPTS = { returnDocument: "after", includeResultMetadata: false };

export async function createMongoStore({ uri, dbName = "encryptsecret" }) {
  if (!uri) throw new Error("MONGODB_URI is not set");
  const client = new MongoClient(uri, {
    appName: "encryptsecret",
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5000,
    retryWrites: true,
  });
  await client.connect();
  const db = client.db(dbName);
  const notes = db.collection("notes");
  const receipts = db.collection("receipts");
  const limits = db.collection("rate_limits");

  const store = {
    kind: "mongodb",

    async init() {
      // Idempotent. `expireAfterSeconds: 0` = delete when the date in the field has passed
      // (Atlas's TTL monitor runs about once a minute; reads also enforce expiry themselves).
      await Promise.all([
        notes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        receipts.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
        limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    },

    async createNote(note, receipt) {
      await receipts.insertOne({ ...receipt, views: 0, openedAt: null });
      try {
        await notes.insertOne({ ...note, views: 0 });
      } catch (e) {
        await receipts.deleteOne({ _id: receipt._id }).catch(() => {});
        throw e;
      }
    },

    // Metadata only — neither the message ciphertext nor the (up to ~4 MB) attachment is read or returned by peek.
    async peek(id, now = new Date()) {
      return notes.findOne(
        { _id: id, expiresAt: { $gt: now }, ...NOT_EXHAUSTED },
        { projection: { payload: 0, attachment: 0 } }, // metadata only: never load the ciphertext or the file
      );
    },

    // Atomic read-and-count: two concurrent callers can never both receive the last view.
    async consume(id, now = new Date()) {
      const doc = await notes.findOneAndUpdate(
        { _id: id, expiresAt: { $gt: now }, ...NOT_EXHAUSTED },
        { $inc: { views: 1 } },
        OPTS,
      );
      if (!doc) return null;
      await receipts.updateOne({ _id: id }, { $set: { views: doc.views, openedAt: now } }).catch(() => {});
      if (doc.views >= doc.maxViews) {
        // Even if this delete fails, NOT_EXHAUSTED already blocks further reads; TTL cleans up.
        await notes.deleteOne({ _id: id, views: { $gte: doc.maxViews } }).catch(() => {});
      }
      return doc;
    },

    async getReceipt(id) { return receipts.findOne({ _id: id }); },

    // Fixed-window counter, atomic via upsert + $inc.
    async hit(key, windowMs, max, now = new Date()) {
      const start = Math.floor(now.getTime() / windowMs) * windowMs;
      const _id = `${key}:${start}`;
      const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start + windowMs * 2) } };
      let doc;
      try {
        doc = await limits.findOneAndUpdate({ _id }, update, { ...OPTS, upsert: true });
      } catch (e) {
        if (e?.code !== 11000) throw e; // two first-hits raced on the upsert: retry once
        doc = await limits.findOneAndUpdate({ _id }, update, { ...OPTS, upsert: true });
      }
      return { allowed: doc.count <= max, retryAfterSec: Math.max(1, Math.ceil((start + windowMs - now.getTime()) / 1000)) };
    },

    async close() { await client.close(); },
  };

  await store.init();
  return store;
}
