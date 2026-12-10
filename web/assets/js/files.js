// Small file helpers shared by the create and read pages.
export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Turns an attacker-controlled name into one that is safe to hand to the OS as a download name. */
export function safeFileName(name, fallback = "attachment") {
  let s = String(name ?? "").normalize("NFC")
    // control chars + bidi overrides/isolates (stops "invoice‮fdp.exe" looking like "invoiceexe.pdf")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[\\/:*?"<>|]/g, "_")        // path separators and Windows-illegal characters
    .replace(/^[.\s]+/, "")               // no hidden/relative names (".bashrc", "..")
    .replace(/[.\s]+$/, "");              // Windows strips trailing dots/spaces
  if (WIN_RESERVED.test(s)) s = "_" + s;
  if (s.length > 120) {
    const ext = (s.match(/(\.[A-Za-z0-9]{1,10})$/) || [""])[0];
    s = s.slice(0, 120 - ext.length) + ext;
  }
  return s || fallback;
}

export async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

/** Hands bytes to the browser as a download. Always octet-stream, so the file is never rendered/executed in-page. */
export function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url; a.download = safeFileName(name); a.rel = "noopener";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
