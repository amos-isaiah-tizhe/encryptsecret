// Small shared UI helpers. All dynamic text goes through textContent — never innerHTML.
export const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.filter((c) => c != null));
  return node;
}

/** Builds an <svg> that references a symbol of the inline icon sprite (see src/partials/icons.html). */
export function icon(name, cls = "") {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
  svg.setAttribute("class", ("icon " + cls).trim()); svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#i-${name}`); svg.append(use);
  return svg;
}

const EYE = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';

export function bindPasswordToggle(button, input, svg) {
  button?.addEventListener("click", () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    if (svg) svg.innerHTML = hidden ? EYE_OFF : EYE; // static markup, no user data
  });
}

/** 0 = empty, 1 = weak, 2 = fair, 3 = strong. Advisory only (length is enforced separately). */
export function passwordStrength(pw) {
  if (!pw) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 14 && classes >= 3) return 3;
  if (pw.length >= 10 && classes >= 2) return 2;
  return 1;
}

export function bindStrengthMeter({ input, pips, label, onChange }) {
  const names = ["", "weak", "fair", "strong"], text = ["", "Weak", "Fair", "Strong"];
  const render = () => {
    const s = passwordStrength(input.value);
    pips.forEach((p, i) => { p.className = "strength-pip" + (i < s ? ` s-${names[s]}` : ""); });
    if (label) { label.textContent = text[s]; label.className = "strength-label" + (s ? ` is-${names[s]}` : ""); }
    onChange?.(s);
  };
  input.addEventListener("input", render); render();
}

/** Copies text; optionally tries to clear the clipboard later (best-effort, needs page focus). */
export async function copyToClipboard(text, { clearAfterMs = 0 } = {}) {
  try {
    await navigator.clipboard.writeText(text);
    if (clearAfterMs) setTimeout(() => {
      if (document.hasFocus()) navigator.clipboard.writeText(" ").catch(() => {});
    }, clearAfterMs);
    return true;
  } catch { return false; }
}

const SETS = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%^&*-_=+?"];
function randomInt(max) { // unbiased (rejection sampling)
  const limit = Math.floor(0x100000000 / max) * max, buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}
/** Cryptographically random password containing at least one char from each class. */
export function generatePassword(length = 20) {
  const all = SETS.join("");
  for (;;) {
    const out = Array.from({ length }, () => all[randomInt(all.length)]).join("");
    if (SETS.every((s) => [...s].some((c) => out.includes(c)))) return out;
  }
}

export function formatTime(date) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
