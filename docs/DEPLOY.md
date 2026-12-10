# Deploying with MongoDB Atlas + Netlify

The API runs as a Netlify Function (`netlify/functions/api.mjs`) and is the **only** thing that talks to MongoDB.

## 1. MongoDB Atlas
1. **Create a cluster.** The free **M0** tier works (it supports TTL indexes).
2. **Database Access → Add New Database User**
   - Authentication: password (use the generator; save it).
   - Privileges: *Specific Privileges* → role `readWrite` on database `encryptsecret` **only**. Don't use "Atlas admin".
3. **Network Access → Add IP Address.** Netlify Functions don't have fixed outbound IPs on standard plans, so you must allow `0.0.0.0/0`.
   This is the usual trade-off for serverless: it is acceptable here because the connection is TLS-only, the user is least-privilege with a random password, and the database holds only ciphertext. For a strict allow-list use a host with static egress IPs or Atlas private endpoints.
4. **Connect → Drivers** → copy the `mongodb+srv://…` string and put your user/password in it (URL-encode special characters in the password).

## 2. Netlify
1. *Add new site → Import from Git* and pick the repo. `netlify.toml` already sets the publish dir (`web`), functions dir and Node 22. The build runs `npm test`, so a failing test blocks the deploy.
2. **Site settings → Environment variables:**

| Variable | Value |
|---|---|
| `MONGODB_URI` | your Atlas connection string |
| `MONGODB_DB` | *(optional)* database name; defaults to `encryptsecret`, so you can simply leave it unset |
| `IP_HASH_SECRET` | output of `openssl rand -hex 32` |
| `ALLOWED_ORIGINS` | *(optional)* extra browser origins allowed to call the API |

3. Deploy, then check `https://<your-site>/api/health` → `{"ok":true,"store":"mongodb"}`.
4. In Atlas → **Browse Collections** you'll see `notes`, `receipts`, `rate_limits` after first use, each with a TTL index on `expiresAt`/`purgeAt` (created automatically on first request).

If you change `SITE_URL`/domain, update `web/assets/js/config.js` (`SITE_URL`) and the URLs in the HTML meta tags and `sitemap.xml`.

### If the build fails with "Secrets scanning found secrets"
Netlify fails a build when the *value* of any environment variable appears in your repo. `MONGODB_DB=encryptsecret` always matches (it is also the project name), so `netlify.toml` sets `SECRETS_SCAN_OMIT_KEYS = "MONGODB_DB"`. That is safe: it is a database name, not a secret. If the scan ever reports `MONGODB_URI` or `IP_HASH_SECRET`, that is real: a secret was committed. Rotate it immediately (new Atlas password, new `openssl rand -hex 32`) and remove it from git history.

### Attachments and Netlify limits
Netlify caps a synchronous function request at about 6 MB. The 3 MB file limit (≈ 4.2 MB once encrypted and base64-encoded) is chosen to stay safely under it, so don't raise `MAX_ATTACHMENT_BYTES` in `web/assets/js/constants.js` on Netlify. Self-hosting has no such cap, but Atlas M0 has 512 MB of storage: attachments live in MongoDB and are deleted by the TTL index when the note expires. `RATE_LIMIT_ATTACH_PER_HOUR` (default 10) bounds how fast anyone can fill it.

## 3. Cutting over from Supabase
Old notes use a different format and aren't migrated. Stop sharing new Supabase links, wait for existing ones to expire (≤ 8 days) or accept they will fail, deploy this version, then **delete the Supabase project** (or rotate its keys) so the old public anon key stops being a target.

## 4. Operations
- **Rate limits** default to 3/min and 40/hour per client for creation, 60/min for reads. Tune with `RATE_LIMIT_*` variables (see `.env.example`).
- **Alerts:** enable Atlas alerts for connection spikes and storage.
- **Backups aren't needed**: data is ephemeral by design.
- **Rotate `IP_HASH_SECRET`** any time; it only resets rate-limit counters.
