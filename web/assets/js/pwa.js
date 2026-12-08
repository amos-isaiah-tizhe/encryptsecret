// PWA: service-worker registration + install banners (Chrome/Android/desktop + iOS tip).
// Only runs on the website; the Windows/Android apps bundle their own assets.
const DAY7 = 7 * 24 * 60 * 60 * 1000;
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const recentlyDismissed = (k) => Date.now() - Number(store.get(k) || 0) < DAY7;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function banner(id, subtitleNodes, { installable, dismissKey, onInstall }) {
  const wrap = document.createElement("div");
  wrap.id = id;
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const inner = mk("div", "pwa-banner-inner"), left = mk("div", "pwa-banner-left");
  const icon = mk("div", "pwa-banner-icon"), img = document.createElement("img");
  img.src = "/assets/img/icon-192.png"; img.alt = "EncryptSecret logo"; icon.append(img);
  const text = mk("div", "pwa-banner-text"), sub = mk("span"); sub.append(...subtitleNodes);
  text.append(mk("strong", "", "Install EncryptSecret"), sub); left.append(icon, text);
  const actions = mk("div", "pwa-banner-actions");
  const close = mk("button", "pwa-btn-dismiss", "✕"); close.setAttribute("aria-label", "Dismiss");
  const hide = () => { wrap.classList.remove("pwa-banner--visible"); setTimeout(() => wrap.remove(), 400); };
  close.addEventListener("click", () => { store.set(dismissKey, String(Date.now())); hide(); });
  if (installable) {
    const b = mk("button", "pwa-btn-install", "Install");
    b.addEventListener("click", async () => { await onInstall(); hide(); });
    actions.append(b);
  }
  actions.append(close); inner.append(left, actions); wrap.append(inner);
  document.body.append(wrap);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add("pwa-banner--visible")));
  return hide;
}

export function initPwa() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  let deferred = null, hide = () => {};
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); deferred = e;
    if (recentlyDismissed("pwa_dismissed") || isStandalone()) return;
    hide = banner("pwa-install-banner", ["Add to home screen for quick access"], {
      installable: true, dismissKey: "pwa_dismissed",
      onInstall: async () => { deferred?.prompt(); await deferred?.userChoice; deferred = null; },
    });
  });
  addEventListener("appinstalled", () => { deferred = null; hide(); });

  const ua = navigator.userAgent;
  const iosSafari = /iphone|ipad|ipod/i.test(ua) && /safari/i.test(ua) && !/chrome|crios|fxios/i.test(ua) && !isStandalone();
  if (iosSafari && !recentlyDismissed("pwa_ios_dismissed")) {
    setTimeout(() => {
      const b = (t) => { const n = document.createElement("b"); n.textContent = t; return n; };
      banner("pwa-ios-banner", ["Tap ", b("Share"), " ↑ then ", b("Add to Home Screen")], { installable: false, dismissKey: "pwa_ios_dismissed" });
    }, 3000);
  }
}
