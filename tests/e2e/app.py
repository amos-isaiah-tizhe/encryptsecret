# Browser end-to-end test of the Windows/Android app bundle talking cross-origin to the API (see tests/e2e/run.sh).
import sys
from playwright.sync_api import sync_playwright
APP="http://localhost:8901"; fails=[]; viol=[]; errs=[]
def check(n,c,x=""):
    print(("PASS " if c else "FAIL ")+n+(f" [{x}]" if x and not c else "")); 
    if not c: fails.append(n)
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context()
    def watch(pg):
        pg.on("console", lambda m: viol.append(m.text) if ("Content Security Policy" in m.text or "CORS" in m.text) else None)
        pg.on("pageerror", lambda e: errs.append(str(e)))
    pg=ctx.new_page(); watch(pg); pg.goto(APP+"/index.html"); pg.fill("#message","from the app: P@ss<1>"); pg.click("#createBtn")
    pg.wait_for_selector("#successBox:not(.hidden)",timeout=15000); link=pg.inner_text("#linkDisplay")
    check("app creates a note via cross-origin API", True)
    check("share link uses the public SITE_URL, not the app origin", link.startswith("http://localhost:8899/read.html?id="), link)
    # read it INSIDE the app bundle (same id/key, app origin)
    inapp=link.replace("http://localhost:8899",APP)
    r=ctx.new_page(); watch(r); r.goto(inapp); r.wait_for_selector("#stateLocked:not(.hidden)",timeout=15000); r.click("#unlockBtn"); r.wait_for_selector("#stateRevealed:not(.hidden)",timeout=15000)
    check("app reads + decrypts via cross-origin API", r.inner_text("#messageBox")=="from the app: P@ss<1>")
    sw=ctx.new_page(); sw.goto(APP+"/index.html"); sw.wait_for_timeout(500)
    check("app bundle registers NO service worker", sw.evaluate("navigator.serviceWorker.getRegistrations().then(r=>r.length)")==0)
    # a disallowed origin must be refused by the API (server started WITHOUT allowing :8902)
    import http.server, threading, functools
    d=http.server.ThreadingHTTPServer(("127.0.0.1",8902), functools.partial(http.server.SimpleHTTPRequestHandler, directory="dist/app")); threading.Thread(target=d.serve_forever,daemon=True).start()
    bad=ctx.new_page(); res=[]; bad.on("response", lambda x: res.append((x.url,x.status)) if "/api/notes" in x.url else None)
    bad.on("console", lambda m: None); bad.goto("http://localhost:8902/index.html"); bad.fill("#message","x"); bad.click("#createBtn"); bad.wait_for_selector("#errorAlert:not(.hidden)",timeout=10000)
    check("non-allow-listed origin is blocked and the user sees a clear error", "reach the server" in bad.inner_text("#errorText"), bad.inner_text("#errorText"))
    b.close()
real=[v for v in viol if "Access-Control" not in v and "CORS" not in v]
print("CSP violations:", real or "none"); print("JS errors:", errs or "none")
sys.exit(1 if fails or real or errs else 0)
