// One controller for all three "create" pages (<body data-mode="note|password|paste">).
import { TYPES, EXPIRY_HOURS, MAX_VIEWS_OPTIONS, MIN_LOCK_PASSWORD } from "./constants.js";
import { encrypt, generateRandomKey, normalizePassword } from "./crypto.js";
import { createNote, getStatus, friendlyError } from "./api.js";
import { SHARE_ORIGIN } from "./config.js";
import { drawQr } from "./qr.js";
import { $, el, bindPasswordToggle, bindStrengthMeter, copyToClipboard, generatePassword, formatTime } from "./ui.js";

const mode = document.body.dataset.mode;
const cfg = TYPES[mode];
if (!cfg) throw new Error("create-page: missing or invalid data-mode");

const messageEl = $("message"), passwordEl = $("password"), expiryEl = $("expiry");
const charCountEl = $("charCount"), errorAlert = $("errorAlert"), errorText = $("errorText");
const createBtn = $("createBtn"), createBtnText = $("createBtnText"), spinner = $("createSpinner");
const successBox = $("successBox"), linkDisplay = $("linkDisplay");
const noPasswordWarn = $("noPasswordWarn");

// ── extra controls (injected so all three pages share one source of truth)
const viewsSelect = el("select", { id: "maxViews" },
  ...MAX_VIEWS_OPTIONS.map((n) => el("option", { value: String(n) }, n === 1 ? "Once (burn after reading)" : `${n} times`)));
const chevron = expiryEl.parentElement.querySelector(".select-chevron")?.cloneNode(true);
expiryEl.closest(".field").after(el("div", { class: "field field--wide" },
  el("label", { for: "maxViews" }, "Can be opened"), el("div", { class: "select-wrap" }, viewsSelect, chevron)));

if (mode === "password") {
  const gen = el("button", { type: "button", class: "btn-ghost btn-gen" }, "Generate a strong password");
  gen.addEventListener("click", () => {
    messageEl.value = generatePassword(20);
    messageEl.dispatchEvent(new Event("input"));
    messageEl.focus();
  });
  messageEl.closest(".field").append(el("div", { class: "field-tools" }, gen));
}

const qrCanvas = el("canvas", { id: "qrCanvas", width: "1", height: "1", "aria-label": "QR code for the secure link" });
const qrWrap = el("div", { class: "qr-wrap hidden" }, qrCanvas,
  el("span", { class: "qr-caption" }, "Scan to open on a phone. The QR code contains the full link, so treat it like the link itself."));
const statusLine = el("p", { class: "status-line hidden", role: "status", "aria-live": "polite" });
linkDisplay.after(qrWrap);
qrWrap.after(statusLine);
errorAlert.setAttribute("role", "alert");

// ── form behaviour
messageEl.addEventListener("input", () => {
  charCountEl.textContent = `${messageEl.value.length} / ${cfg.maxChars}`;
  charCountEl.classList.toggle("char-count--warn", messageEl.value.length > cfg.maxChars * 0.9);
});
bindPasswordToggle($("togglePassword"), passwordEl, $("eyeIcon"));
bindStrengthMeter({
  input: passwordEl, pips: [$("pip1"), $("pip2"), $("pip3")], label: $("strengthLabel"),
  onChange: () => noPasswordWarn?.classList.toggle("hidden", passwordEl.value.length > 0),
});

const showError = (msg) => { errorText.textContent = msg; errorAlert.classList.remove("hidden"); };
const hideError = () => errorAlert.classList.add("hidden");
const BTN_LABEL = createBtnText.textContent;
function setLoading(on) {
  createBtn.disabled = on; spinner.classList.toggle("hidden", !on);
  createBtnText.textContent = on ? "Encrypting…" : BTN_LABEL;
}

// The success box says "destroyed the moment it is opened"; make that true for multi-view links.
const burnNotice = successBox.querySelector(".burn-notice");
const burnTextNode = burnNotice && [...burnNotice.childNodes].reverse().find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
const BURN_DEFAULT = burnTextNode?.textContent;
function setBurnText(maxViews) {
  if (!burnTextNode) return;
  burnTextNode.textContent = maxViews === 1 ? BURN_DEFAULT
    : `\n          This link can be opened ${maxViews} times, then it is permanently destroyed (or sooner if it expires).\n        `;
}

// ── sender receipt polling (token kept in memory only)
let pollTimer = null;
const stopPolling = () => { clearInterval(pollTimer); pollTimer = null; };
function renderStatus(s) {
  const left = s.maxViews - s.views;
  const text = {
    waiting:   "Waiting for the recipient to open it…",
    opened:    `Opened ${s.openedAt ? formatTime(new Date(s.openedAt)) : ""}. ${left} view${left === 1 ? "" : "s"} left.`,
    destroyed: `Opened ${s.openedAt ? formatTime(new Date(s.openedAt)) : ""} and permanently destroyed.`,
    expired:   "Expired without being opened. It has been deleted.",
  }[s.status];
  statusLine.textContent = text;
  if (s.status === "destroyed" || s.status === "expired") stopPolling();
}
function startPolling(id, token) {
  stopPolling();
  const started = Date.now();
  const tick = async () => {
    try { renderStatus(await getStatus(id, token)); } catch (e) { if (e.status === 404) stopPolling(); }
  };
  tick();
  pollTimer = setInterval(() => {
    if (document.hidden) return;
    if (Date.now() - started > 2 * 3_600_000) return stopPolling();
    tick();
  }, 15_000);
}

// ── create
createBtn.addEventListener("click", async () => {
  hideError();
  const message = messageEl.value;
  const password = normalizePassword(passwordEl.value);
  const expiryHours = Number(expiryEl.value), maxViews = Number(viewsSelect.value);

  if (!message.trim()) return showError(`Please enter a ${cfg.label}.`);
  if (message.length > cfg.maxChars) return showError(`Maximum ${cfg.maxChars} characters.`);
  if (passwordEl.value && password.length < MIN_LOCK_PASSWORD) return showError(`Lock password must be at least ${MIN_LOCK_PASSWORD} characters.`);
  if (!EXPIRY_HOURS.includes(expiryHours) || !MAX_VIEWS_OPTIONS.includes(maxViews)) return showError("Invalid option selected.");

  setLoading(true);
  try {
    const key = password ? null : generateRandomKey();
    const payload = await encrypt(message, { type: mode, ...(password ? { password } : { key }) });
    const res = await createNote({ type: mode, expiryHours, maxViews, hasPassword: Boolean(password), payload });

    const origin = SHARE_ORIGIN || location.origin;
    const link = `${origin}/${cfg.readPath}?id=${res.id}${key ? `#${key}` : ""}`;
    linkDisplay.textContent = link;
    try { drawQr(qrCanvas, link, { scale: 4 }); qrWrap.classList.remove("hidden"); } catch { qrWrap.classList.add("hidden"); }
    statusLine.classList.remove("hidden");
    setBurnText(maxViews);
    successBox.classList.remove("hidden");
    messageEl.value = ""; passwordEl.value = ""; messageEl.dispatchEvent(new Event("input")); passwordEl.dispatchEvent(new Event("input"));
    startPolling(res.id, res.statusToken);
  } catch (e) {
    showError(friendlyError(e));
  } finally { setLoading(false); }
});

$("copyLinkBtn")?.addEventListener("click", async () => {
  const ok = await copyToClipboard(linkDisplay.textContent);
  const t = $("copyBtnText");
  if (!ok) { window.prompt("Copy this link:", linkDisplay.textContent); return; }
  t.textContent = "Copied!"; setTimeout(() => { t.textContent = "Copy Link"; }, 2000);
});

$("newNoteBtn")?.addEventListener("click", () => {
  stopPolling();
  successBox.classList.add("hidden");
  linkDisplay.textContent = "";
  qrCanvas.getContext("2d")?.clearRect(0, 0, qrCanvas.width, qrCanvas.height);
  statusLine.textContent = "";
  hideError(); messageEl.focus();
});
