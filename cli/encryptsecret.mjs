#!/usr/bin/env node
// EncryptSecret CLI — same crypto module as the website, so links are fully interchangeable.
//   echo "db password" | encryptsecret send --expires 24
//   encryptsecret send --type paste --views 3 < script.sh
//   encryptsecret read "https://…/read.html?id=…#key"
import { parseArgs } from "node:util";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { seal, unseal, generateRandomKey, normalizePassword, DecryptError } from "../web/assets/js/crypto.js";
import { TYPES, EXPIRY_HOURS, MAX_VIEWS_OPTIONS, MIN_LOCK_PASSWORD, ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from "../web/assets/js/constants.js";
import { detectLanguage, isKnownLanguage } from "../web/assets/js/highlight.js";
import { safeFileName, formatBytes } from "../web/assets/js/files.js";

const DEFAULT_SERVER = "https://encryptsecret.onexportalhq.com";
const HELP = `EncryptSecret CLI

  encryptsecret send [text|-] [options]     Encrypt locally, upload ciphertext, print the share link
  encryptsecret read <link> [options]       Fetch, decrypt locally and print (this uses up a view!)

send options
  --type note|password|paste   (default: note)
  --expires <hours>            ${EXPIRY_HOURS.join(", ")} (default 24)
  --views <n>                  ${MAX_VIEWS_OPTIONS.join(", ")} (default 1 = burn after reading)
  --password-env <NAME>        read a lock password from that environment variable
  --password <pw>              lock password (visible in process lists: prefer --password-env)
  --file <path>                attach one file (note/paste only, up to ${formatBytes(MAX_ATTACHMENT_BYTES)}); encrypted with the message
  --lang <id|auto>             paste language for syntax highlighting (default: auto-detect)
read options
  --out <dir>                  where to save an attachment (default: current directory; existing files are never overwritten)
common
  --server <url>               default: $ENCRYPTSECRET_URL or ${DEFAULT_SERVER}
Text for "send" comes from the argument, or stdin when piped / given "-".`;

const die = (msg, code = 1) => { console.error(`error: ${msg}`); process.exit(code); };

async function api(server, path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(server.replace(/\/$/, "") + path, {
      method, headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000),
    });
  } catch { die(`could not reach ${server}`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 429) die(`rate limited — retry in ${res.headers.get("retry-after") ?? "?"}s`);
    if (res.status === 404) die("note not found — it was already read, has expired, or the link is wrong", 2);
    die(data.message || `server returned ${res.status}`);
  }
  return data;
}

async function readStdin() {
  const chunks = []; for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    type: { type: "string", default: "note" }, expires: { type: "string", default: "24" }, views: { type: "string", default: "1" },
    password: { type: "string" }, "password-env": { type: "string" }, file: { type: "string" }, lang: { type: "string", default: "auto" }, out: { type: "string", default: "." }, server: { type: "string" }, help: { type: "boolean", short: "h" },
  },
});
const [cmd, arg] = positionals;
const server = o.server || process.env.ENCRYPTSECRET_URL || DEFAULT_SERVER;
if (o.help || !cmd) { console.log(HELP); process.exit(cmd ? 0 : 1); }
const password = normalizePassword(o.password ?? (o["password-env"] ? process.env[o["password-env"]] : ""));

if (cmd === "send") {
  const type = o.type, expiryHours = Number(o.expires), maxViews = Number(o.views);
  if (!TYPES[type]) die(`--type must be one of: ${Object.keys(TYPES).join(", ")}`);
  if (!EXPIRY_HOURS.includes(expiryHours)) die(`--expires must be one of: ${EXPIRY_HOURS.join(", ")}`);
  if (!MAX_VIEWS_OPTIONS.includes(maxViews)) die(`--views must be one of: ${MAX_VIEWS_OPTIONS.join(", ")}`);
  if (password && password.length < MIN_LOCK_PASSWORD) die(`lock password must be at least ${MIN_LOCK_PASSWORD} characters`);
  let file;
  if (o.file) {
    if (!ATTACHMENT_TYPES.includes(type)) die(`attachments are only supported for: ${ATTACHMENT_TYPES.join(", ")}`);
    let bytes; try { bytes = readFileSync(o.file); } catch { die(`cannot read ${o.file}`); }
    if (bytes.length === 0) die("that file is empty");
    if (bytes.length > MAX_ATTACHMENT_BYTES) die(`file is ${formatBytes(bytes.length)}; the limit is ${formatBytes(MAX_ATTACHMENT_BYTES)}`);
    file = { name: path.basename(o.file), mime: "", bytes: new Uint8Array(bytes) };
  }
  const given = arg && arg !== "-" ? arg : (!process.stdin.isTTY || arg === "-") ? await readStdin() : (file ? "" : die("no text given (pass an argument or pipe stdin)"));
  const text = given;
  if (!text.trim() && !file) die("nothing to send");
  if (text.length > TYPES[type].maxChars) die(`too long: ${text.length} > ${TYPES[type].maxChars} characters for type "${type}"`);
  let lang;
  if (type === "paste") { lang = o.lang === "auto" ? detectLanguage(text) : o.lang; if (!isKnownLanguage(lang)) die(`unknown --lang "${lang}"`); }

  const key = password ? undefined : generateRandomKey();
  const sealed = await seal({ type, text, lang, file, key, password: password || undefined });
  const res = await api(server, "/api/notes", { method: "POST", body: { type, expiryHours, maxViews, hasPassword: Boolean(password), ...sealed } });
  console.log(`${server.replace(/\/$/, "")}/${TYPES[type].readPath}?id=${res.id}${key ? `#${key}` : ""}`);
  console.error(password ? "Share the password through a different channel." : "Anyone with this link can read it.");
} else if (cmd === "read") {
  if (!arg) die("usage: encryptsecret read <link>");
  let url; try { url = new URL(arg); } catch { die("that doesn't look like a link"); }
  const id = url.searchParams.get("id"), key = url.hash.slice(1) || undefined;
  if (!id) die("link has no ?id=");
  const base = o.server || process.env.ENCRYPTSECRET_URL || url.origin;
  const meta = await api(base, `/api/notes/${encodeURIComponent(id)}`);
  if (meta.hasPassword && !password) die("this note needs a password (--password-env NAME)");
  if (!meta.hasPassword && !key) die("link is incomplete: the #key part is missing");
  const rec = await api(base, `/api/notes/${encodeURIComponent(id)}/consume`, { method: "POST" });
  let opened;
  try { opened = await unseal({ type: rec.type, payload: rec.payload, attachment: rec.attachment, key, password: password || undefined }); }
  catch (e) { die(e instanceof DecryptError ? "decryption failed (wrong password/key). The note has been consumed." : e.message, 3); }
  if (opened.text) process.stdout.write(opened.text + "\n");
  if (opened.file) {                              // the note is already burned, so always save the file (never overwrite)
    mkdirSync(o.out, { recursive: true });
    const base = safeFileName(opened.file.name), ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    let dest = path.join(o.out, base);
    for (let n = 1; existsSync(dest); n++) dest = path.join(o.out, `${stem} (${n})${ext}`);
    writeFileSync(dest, opened.file.bytes, { flag: "wx" });
    console.error(`attachment saved: ${dest} (${formatBytes(opened.file.size)}). Files are not scanned: only open ones you trust.`);
  }
  if (rec.viewsLeft > 0) console.error(`(${rec.viewsLeft} view(s) left)`);
} else die(`unknown command "${cmd}"\n\n${HELP}`);
