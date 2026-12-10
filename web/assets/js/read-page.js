// One controller for all three "read" pages (<body data-mode="note|password|paste">).
//
// Flow:  peek (no burn) → locked screen → user clicks → consume (atomic server-side) → decrypt locally.
// The ciphertext is kept in memory after consumption so a mistyped password can be retried
// until the tab is closed; the server copy is already gone (or counted) at that point.
import { TYPES } from "./constants.js";
import { unseal, normalizePassword, DecryptError } from "./crypto.js";
import { peekNote, consumeNote, friendlyError, ApiError } from "./api.js";
import { renderCode, isKnownLanguage } from "./highlight.js";
import { formatBytes, safeFileName, downloadBytes } from "./files.js";
import { $, el, icon, bindPasswordToggle, copyToClipboard } from "./ui.js";

const mode = document.body.dataset.mode;
if (!TYPES[mode]) throw new Error("read-page: missing or invalid data-mode");

const AUTO_HIDE_SECONDS = 120;
const params = new URLSearchParams(location.search);
const noteId = params.get("id");
const linkKey = location.hash.slice(1) || null;

const STATES = ["Loading", "Locked", "Revealed", "Burned", "Error"];
function show(name) { STATES.forEach((s) => $(`state${s}`)?.classList.toggle("hidden", s !== name)); }
const fail = (msg) => { $("errorMsg").textContent = msg; show("Error"); };

const unlockBtn = $("unlockBtn"), pwInput = $("readerPassword"), wrongAlert = $("wrongPasswordAlert");
bindPasswordToggle($("toggleReaderPw"), pwInput, $("toggleReaderPw")?.querySelector("svg"));
wrongAlert?.setAttribute("role", "alert");

let meta = null, record = null, busy = false, hideTimer = null;
let currentText = "", currentFile = null;   // plaintext lives only here and in the DOM; both are wiped on auto-hide

async function init() {
  if (!noteId) return fail("This link is missing its note ID.");
  try {
    meta = await peekNote(noteId);
  } catch (e) {
    return e instanceof ApiError && e.status === 404 ? show("Burned") : fail(friendlyError(e));
  }
  if (meta.type !== mode) { // e.g. a password link opened on the notes page
    location.replace(`/${TYPES[meta.type].readPath}${location.search}${location.hash}`);
    return;
  }
  if (!meta.hasPassword && !linkKey) return fail("This link is incomplete — the part after # is missing. Ask the sender to share the full link.");

  $("passwordField")?.classList.toggle("hidden", !meta.hasPassword);
  const desc = $("lockedDesc");
  if (desc) {
    desc.textContent = meta.hasPassword
      ? "Enter the password the sender gave you. Opening this link uses it up, so keep this tab open until you have copied what you need."
      : "Click the button below to decrypt and reveal this message. Keep this tab open until you have copied what you need.";
    if (meta.hasAttachment) desc.textContent += ` It includes an attached file (about ${formatBytes(meta.attachmentBytes)}).`;
  }
  if (meta.viewsLeft > 1) {
    const span = $("stateLocked").querySelector(".alert-warn span");
    if (span) span.textContent = `This ${TYPES[mode].label} can be opened ${meta.viewsLeft} more times, then it is permanently deleted.`;
  }
  show("Locked");
}

async function unlock() {
  if (busy) return;
  wrongAlert?.classList.add("hidden");
  const password = normalizePassword(pwInput.value);
  if (meta.hasPassword && !password) return wrongAlert?.classList.remove("hidden");

  busy = true; unlockBtn.disabled = true; $("unlockSpinner")?.classList.remove("hidden");
  try {
    record ??= await consumeNote(noteId); // server counts the view / burns atomically (message AND file)
    const opened = await unseal({ type: mode, payload: record.payload, attachment: record.attachment, key: linkKey, password });
    reveal(opened, record.viewsLeft);
  } catch (e) {
    if (e instanceof DecryptError) {
      if (meta.hasPassword) wrongAlert?.classList.remove("hidden");
      else fail("Could not decrypt this note. The link may have been altered or truncated.");
    } else if (e instanceof ApiError && e.status === 404) show("Burned");
    else fail(friendlyError(e));
  } finally { busy = false; unlockBtn.disabled = false; $("unlockSpinner")?.classList.add("hidden"); }
}

function reveal({ text, lang, file }, viewsLeft) {
  const box = $("messageBox");
  currentText = text; currentFile = file;
  if (mode === "paste") {
    box.classList.add("code-box");
    renderCode(box, text, isKnownLanguage(lang) ? lang : "plain");
  } else box.textContent = text;
  if (!text) { box.classList.add("hidden"); $("copyMsgBtn").classList.add("hidden"); }
  record = null;                                   // drop ciphertext; plaintext lives only in memory/DOM
  // Fully consumed → the key is useless now, so remove it from the address bar/history.
  // (With views remaining we keep it, otherwise a page reload could never open the link again.)
  if (viewsLeft === 0) history.replaceState(null, "", location.pathname + location.search);
  const info = $("viewCountInfo");
  if (viewsLeft > 0) {
    const msg = `${viewsLeft} view${viewsLeft === 1 ? "" : "s"} left on this link.`;
    if (info) info.textContent = msg;
    $("stateRevealed").querySelector(".burn-notice")?.classList.add("hidden");
    const p = $("stateRevealed").querySelector(".hero-desc, h2 + p");
    if (p && p.classList.contains("hero-desc") === false) p.textContent = "Decrypted entirely in your browser.";
  }
  const att = file ? attachmentCard(file) : null;
  show("Revealed");
  startAutoHide(box, att);
}

function attachmentCard(file) {
  const name = safeFileName(file.name);
  const btn = el("button", { type: "button", class: "btn-primary att-btn" }, icon("download"), " Download");
  btn.addEventListener("click", () => { if (currentFile) downloadBytes(currentFile.bytes, currentFile.name); });
  const card = el("div", { class: "attachment-card", id: "attachmentCard" }, icon("file", "att-icon"),
    el("span", { class: "att-meta" }, el("span", { class: "att-name" }, name), el("span", { class: "att-size" }, formatBytes(file.size))), btn);
  const warn = el("p", { class: "att-warn", id: "attachmentWarn" }, icon("alert-triangle"),
    "We can’t scan files for malware. Only open attachments from someone you trust.");
  $("messageBox").after(card, warn);
  return { card, warn, btn };
}

function startAutoHide(box, att) {
  let left = AUTO_HIDE_SECONDS;
  const note = document.createElement("p");
  note.className = "autohide-note"; note.setAttribute("role", "status");
  const hideNow = document.createElement("button");
  hideNow.type = "button"; hideNow.className = "btn-ghost"; hideNow.textContent = "Hide now";
  box.before(note);
  $("copyMsgBtn").after(hideNow);
  const wipe = () => {
    clearInterval(hideTimer);
    currentText = ""; currentFile = null;          // forget the plaintext and the file bytes
    box.classList.remove("code-box", "hidden"); box.classList.add("is-hidden-secret");
    box.textContent = "Hidden for your security. This note can't be shown again.";
    $("copyMsgBtn").disabled = true; hideNow.remove();
    if (att) { att.btn.disabled = true; att.card.querySelector(".att-size").textContent = "Cleared from memory"; att.warn.remove(); }
    note.textContent = "";
  };
  const tick = () => { note.textContent = `Hides automatically in ${left}s.`; if (left-- <= 0) wipe(); };
  hideNow.addEventListener("click", wipe);
  tick(); hideTimer = setInterval(tick, 1000);
}

$("copyMsgBtn")?.addEventListener("click", async () => {
  const t = $("copyMsgText");
  if (!(await copyToClipboard(currentText, { clearAfterMs: 30_000 }))) return window.prompt("Copy the message:", currentText);
  t.textContent = "Copied! (clipboard clears in 30s)"; setTimeout(() => { t.textContent = "Copy Message"; }, 2500);
});
unlockBtn.addEventListener("click", unlock);
pwInput.addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });
init();
