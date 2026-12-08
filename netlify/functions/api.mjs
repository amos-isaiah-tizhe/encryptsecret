// Netlify Function v2 — serves /api/* (see `config.path`). All MongoDB access lives here.
import { handleRequest } from "../../server/lib/handler.mjs";
import { createMongoStore } from "../../server/lib/mongo-store.mjs";

let storePromise; // reused across warm invocations
const getStore = () => (storePromise ??= createMongoStore({
  uri: process.env.MONGODB_URI,
  dbName: process.env.MONGODB_DB || "encryptsecret",
}).catch((e) => { storePromise = undefined; throw e; })); // don't cache a failed connect

export default async (req, context) => {
  try {
    const store = await getStore();
    // context.ip is set by Netlify's edge, not by the client.
    const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || undefined;
    return await handleRequest(req, { store, ip, env: process.env });
  } catch (err) {
    console.error("[api] store unavailable:", err?.name, err?.message);
    return new Response(JSON.stringify({ error: "unavailable", message: "Service temporarily unavailable." }), {
      status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
};

export const config = { path: "/api/*" };
