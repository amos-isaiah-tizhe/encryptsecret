// One controller for all three "read" pages (<body data-mode="note|password|paste">).
//
// Flow:  peek (no burn) → locked screen → user clicks → consume (atomic server-side) → decrypt locally.
// The ciphertext is kept in memory after consumption so a mistyped password can be retried
// until the tab is closed; the server copy is already gone (or counted) at that point.
import { TYPES } from "./constants.js";
import { decrypt, normalizePassword, DecryptError } from "./crypto.js";
import { peekNote, consumeNote, friendlyError, ApiError } from "./api.js";
import { $, bindPasswordToggle, copyToClipboard } from "./ui.js";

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
  if (desc) desc.textContent = meta.hasPassword
    ? "Enter the password the sender gave you. Opening this link uses it up, so keep this tab open until you have copied what you need."
    : "Click the button below to decrypt and reveal this message. Keep this tab open until you have copied what you need.";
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
    record ??= await consumeNote(noteId); // server counts the view / burns atomically
    const text = await decrypt(record.payload, { type: mode, key: linkKey, password });
    reveal(text, record.viewsLeft);
  } catch (e) {
    if (e instanceof DecryptError) {
      if (meta.hasPassword) wrongAlert?.classList.remove("hidden");
      else fail("Could not decrypt this note. The link may have been altered or truncated.");
    } else if (e instanceof ApiError && e.status === 404) show("Burned");
    else fail(friendlyError(e));
  } finally { busy = false; unlockBtn.disabled = false; $("unlockSpinner")?.classList.add("hidden"); }
}

function reveal(text, viewsLeft) {
  const box = $("messageBox");
  box.textContent = text;
  record = null;                                   // drop ciphertext; plaintext lives only in the DOM
  // Fully consumed → the key is useless now, so remove it from the address bar/history.
  // (With views remaining we keep it, otherwise a page reload could never open the link again.)
  if (viewsLeft === 0) history.replaceState(null, "", location.pathname + location.search);
  const info = $("viewCountInfo");
  if (viewsLeft > 0) {
    const msg = `${viewsLeft} view${viewsLeft === 1 ? "" : "s"} left on this link.`;
    if (info) info.textContent = msg;
    $("stateRevealed").querySelector(".burn-notice")?.classList.add("hidden");
    const p = $("stateRevealed").querySelector("h2 + p");
    if (p) p.textContent = "Decrypted entirely in your browser.";
  }
  show("Revealed");
  startAutoHide(box);
}

function startAutoHide(box) {
  let left = AUTO_HIDE_SECONDS;
  const note = document.createElement("p");
  note.className = "autohide-note"; note.setAttribute("role", "status");
  const hideNow = document.createElement("button");
  hideNow.type = "button"; hideNow.className = "btn-ghost"; hideNow.textContent = "Hide now";
  box.before(note);
  $("copyMsgBtn").after(hideNow);
  const wipe = () => {
    clearInterval(hideTimer);
    box.textContent = "Hidden for your security. This note can't be shown again.";
    box.classList.add("is-hidden-secret");
    $("copyMsgBtn").disabled = true; hideNow.remove();
    note.textContent = "";
  };
  const tick = () => { note.textContent = `Hides automatically in ${left}s.`; if (left-- <= 0) wipe(); };
  hideNow.addEventListener("click", wipe);
  tick(); hideTimer = setInterval(tick, 1000);
}

$("copyMsgBtn")?.addEventListener("click", async () => {
  const text = $("messageBox").textContent;
  const t = $("copyMsgText");
  if (!(await copyToClipboard(text, { clearAfterMs: 30_000 }))) return window.prompt("Copy the message:", text);
  t.textContent = "Copied! (clipboard clears in 30s)"; setTimeout(() => { t.textContent = "Copy Message"; }, 2500);
});
unlockBtn.addEventListener("click", unlock);
pwInput.addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });
init();
