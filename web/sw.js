// EncryptSecret service worker.
// Strategy: NETWORK-FIRST for pages/scripts/styles so security fixes reach users immediately
// (the old cache-first worker could pin users to stale code); cache is only an offline fallback.
// Never touched: /api/*, and the read pages (their URLs contain note IDs and must not be stored).
const VERSION = "3.0.0";
const CACHE = `encryptsecret-${VERSION}`;
const SHELL = [
  "/", "/index.html", "/encryptpass.html", "/pastebin.html", "/support.html", "/download.html", "/404.html",
  "/assets/css/styles.css",
  "/assets/js/site.js", "/assets/js/config.js", "/assets/js/constants.js", "/assets/js/crypto.js", "/assets/js/api.js",
  "/assets/js/ui.js", "/assets/js/qr.js", "/assets/js/create-page.js", "/assets/js/read-page.js",
  "/assets/js/toggle.js", "/assets/js/pwa.js", "/assets/js/support.js", "/assets/js/menu.js", "/assets/js/files.js", "/assets/js/highlight.js", "/assets/js/download.js",
  "/assets/fonts/inter-400-latin.woff", "/assets/fonts/inter-500-latin.woff", "/assets/fonts/inter-600-latin.woff", "/assets/fonts/inter-700-latin.woff", "/assets/fonts/jetbrains-mono-400-latin.woff",
  "/assets/img/icon-192.png", "/assets/img/icon-512.png", "/assets/brand/mark-dark.svg", "/assets/brand/mark-light.svg", "/favicon.svg", "/site.webmanifest",
];
const NEVER_CACHE = [/^\/api\//, /^\/read(-[a-z]+)?(\.html)?$/];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;       // third parties: browser default
  if (NEVER_CACHE.some((re) => re.test(url.pathname))) return;               // straight to network, no caching
  // Cache key ignores the query string so unique URLs can't pile up in storage.
  const key = new Request(url.origin + url.pathname);
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === "basic") (await caches.open(CACHE)).put(key, res.clone());
      return res;
    } catch {
      return (await caches.match(key)) || (req.mode === "navigate" ? caches.match("/index.html") : Response.error());
    }
  })());
});
