// EncryptSecret desktop shell. Serves the bundled site over a private `app://` scheme so the page
// code is fixed at install time; only /api requests go to the network (see scripts/build-app.mjs).
const { app, BrowserWindow, Menu, protocol, net, session, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const APP_DIR = path.join(__dirname, "app");
const ORIGIN = "app://encryptsecret";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2" };

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1000, height: 820, minWidth: 380, minHeight: 560, backgroundColor: "#0e1117",
    autoHideMenuBar: true, icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged },
  });
  // Blocks screenshots/screen-recording of the window on Windows. Opt out: ENCRYPTSECRET_ALLOW_CAPTURE=1
  if (process.env.ENCRYPTSECRET_ALLOW_CAPTURE !== "1") win.setContentProtection(true);

  // Only our own pages load in the window; everything else opens in the system browser (https only).
  const external = (url) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN + "/")) { e.preventDefault(); external(url); } });
  win.loadURL(`${ORIGIN}/index.html`);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel === "") rel = "/index.html";
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR + path.sep)) return new Response("Forbidden", { status: 403 });
    try {
      const res = await net.fetch(pathToFileURL(file).toString());
      if (!res.ok) throw new Error("not found");
      return new Response(res.body, { status: 200, headers: { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  // Deny every permission except writing to the clipboard (needed for "Copy").
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "clipboard-sanitized-write"));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "clipboard-sanitized-write");

  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("second-instance", () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
