# Browser tests for v4: attachments, syntax highlighting, mobile drawer, responsive layout, XSS, zero third-party requests.
# Run via tests/e2e/run.sh (needs the server on :8899).
import os, sys, tempfile, random
from playwright.sync_api import sync_playwright
B = "http://localhost:8899"; fails = []; viol = []; errs = []; external = []; dialogs = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
    if not cond: fails.append(name)
PAGES = ["index", "encryptpass", "pastebin", "support", "download", "privacy", "terms", "read", "read-encryptpass", "read-pastebin"]
random.seed(3); BLOB = bytes(random.getrandbits(8) for _ in range(200_000))

with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(permissions=["clipboard-read", "clipboard-write"], accept_downloads=True)
    def watch(pg):
        pg.on("console", lambda m: viol.append(m.text) if ("Content Security Policy" in m.text or "Refused" in m.text) else (errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None))
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
        pg.on("request", lambda r: external.append(r.url) if not (r.url.startswith(B) or r.url.startswith("data:") or r.url.startswith("blob:")) else None)
    def page(path="/index.html", w=1280, h=900):
        pg = ctx.new_page(); pg.set_viewport_size({"width": w, "height": h}); watch(pg); pg.goto(B + path); return pg
    def create(path, text="", password=None, file=None, lang=None, views=None):
        pg = page(path); pg.wait_for_selector("#createBtn")
        if text: pg.fill("#message", text)
        if password: pg.fill("#password", password)
        if file: pg.set_input_files("#fileInput", file)
        if lang: pg.select_option("#lang", lang)
        if views: pg.select_option("#maxViews", views)
        posts = []; pg.on("request", lambda r: posts.append(r.post_data) if r.method == "POST" and r.url.endswith("/api/notes") else None)
        pg.click("#createBtn"); pg.wait_for_selector("#successBox:not(.hidden)", timeout=30000)
        return pg, pg.inner_text("#linkDisplay"), posts[0] if posts else ""
    def open_link(link, password=None):
        pg = ctx.new_page(); watch(pg); pg.goto(link); pg.wait_for_selector("#stateLocked:not(.hidden), #stateBurned:not(.hidden), #stateError:not(.hidden)", timeout=15000)
        if pg.is_visible("#stateLocked"):
            if password: pg.fill("#readerPassword", password)
            pg.click("#unlockBtn"); pg.wait_for_selector("#stateRevealed:not(.hidden), #wrongPasswordAlert:not(.hidden), #stateError:not(.hidden)", timeout=30000)
        return pg

    # ── 1. attachment round trip: bytes identical, name/type/size never sent in the clear
    name = "Q3 report — final (v2).pdf"
    tmp = tempfile.mkdtemp(); fpath = os.path.join(tmp, name); open(fpath, "wb").write(BLOB)
    sp, link, body = create("/index.html", "see attached", file=fpath)
    import json as _json
    obj = _json.loads(body)
    clear = _json.dumps({k: v for k, v in obj.items() if k not in ("payload", "attachment")})   # everything the server could read in the clear
    check("only opaque blobs carry data: payload/attachment hold nothing but v, kdf, iv, cipher",
          set(obj["payload"]) <= {"v", "kdf", "iv", "cipher"} and set(obj["attachment"]) == {"v", "iv", "cipher"})
    check("file name, extension and MIME type are not in the request in the clear",
          all(t not in body for t in ("Q3 report", "final (v2)", "application/pdf")) and all(t not in clear for t in ("Q3", "report", "pdf")), clear)
    check("share link has a key fragment and read.html path", "#" in link and "/read.html?id=" in link)
    rp = ctx.new_page(); watch(rp); rp.goto(link); rp.wait_for_selector("#stateLocked:not(.hidden)")
    check("locked screen announces the attachment (about size)", "attached file" in rp.inner_text("#lockedDesc"))
    rp.click("#unlockBtn"); rp.wait_for_selector("#stateRevealed:not(.hidden)", timeout=30000)
    check("message text revealed", rp.inner_text("#messageBox") == "see attached")
    check("attachment card shows the (sanitised) file name and size", name in rp.inner_text("#attachmentCard") and "195 KB" in rp.inner_text("#attachmentCard"), rp.inner_text("#attachmentCard"))
    check("malware warning is shown next to the file", "scan" in rp.inner_text("#attachmentWarn"))
    with rp.expect_download() as dl: rp.click(".att-btn")
    d = dl.value; out = os.path.join(tmp, "dl.bin"); d.save_as(out)
    check("downloaded bytes are identical to the original file", open(out, "rb").read() == BLOB)
    check("download name is the original name", d.suggested_filename == name, d.suggested_filename)
    rp.click(".autohide-note + .note-box ~ .btn-ghost, button:has-text('Hide now')")
    check("'Hide now' disables the download button and clears the file from memory", rp.locator(".att-btn").is_disabled() and "Cleared" in rp.inner_text(".att-size"))
    check("the note (and its file) is burned after one read", open_link(link).is_visible("#stateBurned"))
    sp.wait_for_selector('.status-line:has-text("destroyed")', timeout=35000)
    check("sender receipt also works for notes with files", True)

    # ── 2. file-only note, password-protected note with a file
    fo = os.path.join(tmp, "only.bin"); open(fo, "wb").write(b"\x00\x01\x02binary\xff")
    _, l2, _ = create("/index.html", "", file=fo)
    r2 = open_link(l2)
    check("file-only note: text box hidden, attachment shown", r2.locator("#messageBox").is_hidden() and r2.locator("#attachmentCard").is_visible())
    _, l3, b3 = create("/index.html", "pw note", password="Correct Horse 9!", file=fo)
    r3 = open_link(l3, password="wrong password!")
    check("password+file: wrong password refused, still locked", r3.is_visible("#wrongPasswordAlert"))
    r3.fill("#readerPassword", "Correct Horse 9!"); r3.click("#unlockBtn"); r3.wait_for_selector("#stateRevealed:not(.hidden)", timeout=30000)
    with r3.expect_download() as dl3: r3.click(".att-btn")
    p3 = os.path.join(tmp, "d3"); dl3.value.save_as(p3)
    check("password+file: file decrypts after a retry in the same tab", open(p3, "rb").read() == b"\x00\x01\x02binary\xff")

    # ── 3. client-side validation
    v = page("/index.html"); v.wait_for_selector("#fileInput", state="attached")
    big = os.path.join(tmp, "big.bin"); open(big, "wb").write(b"0" * (3 * 1024 * 1024 + 1)); v.set_input_files("#fileInput", big)
    check("file over 3 MB is rejected with a clear message and no chip", "limit is 3.0 MB" in v.inner_text("#errorText") and v.locator("#fileChip").is_hidden(), v.inner_text("#errorText"))
    emp = os.path.join(tmp, "empty"); open(emp, "wb").write(b""); v.set_input_files("#fileInput", emp)
    check("empty file is rejected", "empty" in v.inner_text("#errorText"))
    v.set_input_files("#fileInput", fo); v.click(".file-remove")
    check("remove button clears the chip and brings back the dropzone", v.locator("#fileChip").is_hidden() and v.locator("#dropzone").is_visible())
    v.click("#createBtn"); check("empty note without a file is refused", "enter a note" in v.inner_text("#errorText").lower())
    check("EncryptPass has no attachment field (short secrets only)", page("/encryptpass.html").locator("#dropzone").count() == 0)
    check("Pastebin offers both a language picker and an attachment", page("/pastebin.html").locator("#lang").count() == 1 and page("/pastebin.html").locator("#dropzone").count() == 1)

    # ── 4. syntax highlighting
    js = 'function add(a, b) {\n  // sum\n  return a + b; /* ok */\n}\nconst s = "x" + 42;\n'
    _, pl, pb = create("/pastebin.html", js)
    check("language never leaves the browser in the clear", "javascript" not in pb.lower())
    pr = open_link(pl)
    kinds = {k: pr.locator(f".code-view .tok-{k}").count() for k in ("kw", "fn", "com", "str", "num")}
    check("auto-detect picked JavaScript: keywords, functions, comments, strings, numbers coloured", all(kinds[k] >= 1 for k in kinds), str(kinds))
    check("line numbers: one .code-line per line", pr.locator(".code-line").count() == 6, str(pr.locator(".code-line").count()))
    first = pr.eval_on_selector(".code-line", "e => getComputedStyle(e, '::before').content")
    check("line numbers come from a CSS counter, so they are not part of the text", first == "counter(ln)" and pr.locator(".code-line").first.inner_text() == "function add(a, b) {", first)
    pr.click("#copyMsgBtn"); pr.wait_for_timeout(300)
    check("Copy button copies the exact raw text (no line numbers)", pr.evaluate("navigator.clipboard.readText()") == js)
    _, pl2, _ = create("/pastebin.html", "def f():\n    return None  # c\n", lang="python")
    check("explicit language: Python keywords + literal None coloured", open_link(pl2).locator(".code-view .tok-kw").count() >= 2)
    _, pl3, _ = create("/pastebin.html", "const x = 1; // not highlighted", lang="plain")
    check("'Plain text' renders without colour tokens", open_link(pl3).locator(".code-view [class^=tok-]").count() == 0)

    # ── 5. hostile content is rendered as inert text
    evil = '<script>window.__pwn=1;alert(1)</script><img src=x onerror="window.__pwn=1;alert(2)">'
    _, el_, _ = create("/pastebin.html", evil, lang="html")
    er = open_link(el_)
    check("HTML/script in a paste is shown as text and never executed", er.evaluate("window.__pwn") is None and not dialogs and er.locator(".code-box script, .code-box img").count() == 0, str(dialogs))
    evname = os.path.join(tmp, "x.txt"); open(evname, "wb").write(b"hi")
    _, ln, _ = create("/index.html", "n", file=evname)  # normal name; hostile name tested through the helper unit tests
    check("hostile text in a note is shown as text", open_link(create("/index.html", evil)[1]).evaluate("window.__pwn") is None)

    # ── 6. mobile drawer + responsive layout on every page
    m = page("/index.html", 390, 800)
    check("mobile: hamburger visible, desktop nav hidden", m.is_visible("#menuToggle") and not m.is_visible(".site-nav"))
    m.click("#menuToggle"); m.wait_for_timeout(450)
    check("drawer opens, is exposed to AT, body scroll locked", m.get_attribute("#menuToggle", "aria-expanded") == "true" and m.get_attribute("#mobileMenu", "inert") is None and "menu-open" in m.get_attribute("body", "class"))
    m.keyboard.press("Tab"); m.keyboard.press("Shift+Tab")
    check("focus stays trapped inside the open drawer", m.evaluate("document.getElementById('mobileMenu').contains(document.activeElement)"))
    m.click(".drawer-link:has-text('EncryptPass')"); m.wait_for_url("**/encryptpass.html")
    check("a drawer link navigates", m.url.endswith("/encryptpass.html"))
    m.click("#menuToggle"); m.wait_for_timeout(400); m.mouse.click(20, 400); m.wait_for_timeout(400)
    check("tapping the overlay closes the drawer", m.get_attribute("#menuToggle", "aria-expanded") == "false")
    m.click("#menuToggle"); m.wait_for_timeout(400); m.set_viewport_size({"width": 1100, "height": 800}); m.wait_for_timeout(500)
    check("resizing to desktop closes the drawer and shows the nav", m.get_attribute("#menuToggle", "aria-expanded") == "false" and m.is_visible(".site-nav"))
    for w in (360, 390, 768, 1280):
        bad = []
        for n in PAGES:
            pg = page(f"/{n}.html", w, 900); pg.wait_for_timeout(150)
            ov = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            if ov > 1: bad.append(f"{n}(+{ov})")
            pg.close()
        check(f"no horizontal overflow on any page at {w}px", not bad, ", ".join(bad))
    for n in PAGES:
        pg = page(f"/{n}.html", 1280, 900)
        check(f"{n}: hero has copy left + visual right on desktop", pg.locator(".hero-copy").is_visible() and pg.locator(".hero-visual").is_visible())
        pg.close()
    mr = page("/read.html", 390, 900); check("read pages: compact hero hides its mockup on phones", mr.locator(".hero-visual").is_hidden() and mr.locator(".hero-title").is_visible())
    mi = page("/index.html", 390, 900); check("home hero stacks: mockup is below the copy on phones", mi.evaluate("document.querySelector('.hero-visual').getBoundingClientRect().top > document.querySelector('.hero-copy').getBoundingClientRect().bottom - 2"))
    ft = page("/index.html", 390, 900); check("footer: 2-column link grid on phones", ft.evaluate("getComputedStyle(document.querySelector('.footer-grid')).gridTemplateColumns.split(' ').length") == 2)

    # ── 7. nothing third-party, ever
    for n in PAGES + ["404"]:
        page(f"/{n}.html").wait_for_timeout(250)
    check("no request left our own origin (fonts + icons are self-hosted)", not external, ", ".join(sorted(set(external))[:5]))
    fonts_ok = page("/index.html"); fonts_ok.wait_for_timeout(500)
    check("self-hosted Inter is the font actually in use", fonts_ok.evaluate("document.fonts.check('16px Inter') && [...document.fonts].some(f => f.family.includes('Inter') && f.status === 'loaded')"))
    br.close()
print("\nCSP violations:", viol or "none"); print("JS errors:", errs or "none"); print("dialogs:", dialogs or "none")
sys.exit(1 if fails or viol or errs or dialogs else 0)
