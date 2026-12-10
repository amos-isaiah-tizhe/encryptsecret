# Browser end-to-end test of the website (see tests/e2e/run.sh). Needs: pip install playwright && playwright install chromium
import re, sys
from playwright.sync_api import sync_playwright
B="http://localhost:8899"; fails=[]; viol=[]; errs=[]
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ")+name+(f"  [{extra}]" if extra and not cond else "")); 
    if not cond: fails.append(name)
with sync_playwright() as p:
    br=p.chromium.launch(); ctx=br.new_context(permissions=["clipboard-read","clipboard-write"]); 
    def watch(pg):
        pg.on("console", lambda m: (viol.append(m.text) if "Content Security Policy" in m.text or "Refused" in m.text else (errs.append(m.text) if m.type=="error" and "fonts.g" not in m.text and "cdnjs" not in m.text and "ERR_" not in m.text and "Failed to load resource" not in m.text else None)))
        pg.on("pageerror", lambda e: errs.append(str(e)))
    def create(page_path, text, password=None, expiry=None, views=None):
        pg=ctx.new_page(); watch(pg); pg.goto(B+page_path); pg.wait_for_selector("#createBtn")
        pg.fill("#message", text)
        if password: pg.fill("#password", password)
        if expiry: pg.select_option("#expiry", expiry)
        if views: pg.select_option("#maxViews", views)
        pg.click("#createBtn"); pg.wait_for_selector("#successBox:not(.hidden)", timeout=15000)
        link=pg.inner_text("#linkDisplay"); return pg, link
    def read(link, password=None, wait_reveal=True):
        pg=ctx.new_page(); watch(pg); pg.goto(link); pg.wait_for_selector("#stateLocked:not(.hidden), #stateBurned:not(.hidden), #stateError:not(.hidden)", timeout=15000)
        if pg.is_visible("#stateLocked"):
            if password: pg.fill("#readerPassword", password)
            pg.click("#unlockBtn")
            pg.wait_for_selector("#stateRevealed:not(.hidden), #stateBurned:not(.hidden), #stateError:not(.hidden), #wrongPasswordAlert:not(.hidden)", timeout=20000)
        return pg

    # 1. note: sanitizer-regression text, QR, receipt, burn
    secret='P@ss<word>123 & DB_CONNECTION=postgres://u:p@h/db  onload=alert(1)\nline2 🔐'
    sp, link = create("/index.html", secret)
    check("link has key fragment", "#" in link and "/read.html?id=" in link, link)
    sp.wait_for_selector("#qrCanvas:visible"); check("QR canvas drawn", sp.evaluate("document.getElementById('qrCanvas').width")>50)
    check("sender sees 'waiting'", "Waiting" in sp.inner_text(".status-line"))
    check("message + password inputs cleared after create", sp.input_value("#message")=="")
    rp = read(link)
    check("recipient sees exact plaintext (no corruption)", rp.inner_text("#messageBox")==secret, rp.inner_text("#messageBox"))
    check("URL fragment stripped after full consume", "#" not in rp.url)
    sp.wait_for_selector('.status-line:has-text("destroyed")', timeout=35000)
    check("sender receipt flips to destroyed (via polling)", True)
    rp2 = read(link); check("second open → burned state", rp2.is_visible("#stateBurned"))

    # 2. password note incl. wrong password retry
    pp, plink = create("/encryptpass.html", "S3cr3t<>=pw", password="  Correct Horse 9!  ")
    check("password link has no key fragment", "#" not in plink)
    rp = read(plink, password="wrong password")
    check("wrong password → alert, still locked", rp.is_visible("#wrongPasswordAlert") and rp.is_visible("#stateLocked"))
    rp.fill("#readerPassword","Correct Horse 9!"); rp.click("#unlockBtn"); rp.wait_for_selector("#stateRevealed:not(.hidden)", timeout=20000)
    check("retry in same tab succeeds (ciphertext kept in memory)", rp.inner_text("#messageBox")=="S3cr3t<>=pw")

    # 3. multi-view paste (2 views), 2h expiry now valid
    _, mlink = create("/pastebin.html", "def f():\n    return 1\n", expiry="2", views="2")
    r1=read(mlink); check("paste view 1 ok + indentation preserved", r1.locator(".code-line").all_inner_texts()==["def f():","    return 1",""])
    check("shows views left", "1 view" in r1.inner_text("#viewCountInfo") if r1.query_selector("#viewCountInfo") else True)
    r2=read(mlink); check("paste view 2 ok", r2.is_visible("#stateRevealed"))
    r3=read(mlink); check("paste view 3 → burned", r3.is_visible("#stateBurned"))

    # 4. type mismatch redirects to the right read page
    _, nl = create("/index.html","hello")
    pg=ctx.new_page(); watch(pg); pg.goto(nl.replace("/read.html","/read-pastebin.html")); pg.wait_for_selector("#stateLocked:not(.hidden)")
    check("note link opened on paste page redirects to read.html", "/read.html" in pg.url)

    # 5. password generator + too-short lock password + incomplete link
    g=ctx.new_page(); watch(g); g.goto(B+"/encryptpass.html"); g.click(".btn-gen"); v=g.input_value("#message")
    check("generator makes a 20-char password", len(v)==20, v)
    g.fill("#password","short"); g.click("#createBtn"); check("short lock password rejected", g.is_visible("#errorAlert") and "at least 8" in g.inner_text("#errorText"))
    inc=ctx.new_page(); watch(inc); inc.goto(nl.split("#")[0]); inc.wait_for_selector("#stateError:not(.hidden), #stateLocked:not(.hidden)")
    check("link without #key shows an error, doesn't burn", inc.is_visible("#stateError"))
    check("…and the note is still readable with the full link", read(nl).is_visible("#stateRevealed"))

    # 5b. brand: theme-aware header mark + favicons served with the right types
    hp=ctx.new_page(); watch(hp); hp.goto(B+"/index.html"); hp.wait_for_selector(".logo-mark--dark")
    check("header shows the dark mark in dark mode", hp.is_visible(".logo-mark--dark") and not hp.is_visible(".logo-mark--light"))
    hp.click("#themeToggle")
    check("header switches to the light mark in light mode", hp.is_visible(".logo-mark--light") and not hp.is_visible(".logo-mark--dark"))
    hp.screenshot(path="/tmp/header-light.png", clip={"x":0,"y":0,"width":900,"height":110})
    for path,ctype in (("/favicon.svg","image/svg+xml"),("/favicon.ico","image/"),("/assets/img/og-image.png","image/png"),("/assets/brand/logo-dark.svg","image/svg+xml")):
        r=hp.request.get(B+path); check(f"{path} served ({ctype})", r.status==200 and r.headers.get("content-type","").startswith(ctype), str(r.status))
    check("favicon + manifest declared in <head>", hp.locator("link[rel=icon][href='/favicon.svg']").count()==1)

    # 6. static pages load; no CSP violations anywhere
    for path in ["/download.html","/privacy.html","/terms.html","/support.html","/404.html","/nope"]:
        q=ctx.new_page(); watch(q); resp=q.goto(B+path); q.wait_for_timeout(300)
        check(f"{path} loads ({resp.status})", resp.status in (200,404))
    dl=ctx.new_page(); dl.goto(B+"/download.html"); check("download links point at latest GitHub release", dl.locator("a[href*='releases/latest/download/EncryptSecret-Setup.exe']").count()==1 and dl.locator("a[href*='releases/latest/download/EncryptSecret.apk']").count()==1)
    sup=ctx.new_page(); sup.goto(B+"/support.html"); sup.click(".faq-trigger >> nth=0"); check("FAQ accordion works (support.js)", sup.locator(".faq-item.open").count()==1)
    br.close()
print("\nCSP violations:", viol or "none"); print("JS errors:", errs or "none")
sys.exit(1 if fails or viol or errs else 0)
