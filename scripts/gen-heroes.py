#!/usr/bin/env python3
"""One-time/idempotent: (re)writes the hero section of every page from the definitions below."""
import re, os
W = os.path.join(os.path.dirname(__file__), "..", "web")
ic = lambda n: f'<svg class="icon" aria-hidden="true"><use href="#i-{n}"/></svg>'
dots = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>'
vanish = '<div class="mock-vanish">' + "<span></span>" * 5 + "</div>"
def bar(title, chip=None): return f'<div class="mock-bar">{dots}<span class="mock-title">{title}</span>' + (f'<span class="mock-chip">{chip}</span>' if chip else "") + "</div>"
def link(t): return f'<div class="mock-link">{ic("link")}<span>{t}</span>{ic("copy")}</div>'
def visual(inner): return f'<div class="hero-visual" aria-hidden="true">{inner}</div>'

V = {}
V["note"] = visual('<div class="mock">' + bar("New secret", ic("lock") + " encrypted") + '<div class="mock-body"><div class="mock-lines"><span class="ln w90"></span><span class="ln w75"></span><span class="ln w60"></span></div>'
  f'<div class="mock-row"><span class="mock-pill">{ic("clock")} 24 hours</span><span class="mock-pill mock-pill--amber">{ic("paperclip")} report.pdf</span><span class="mock-pill mock-pill--red">{ic("flame")} burn after reading</span></div>'
  + link("encryptsecret.app/read.html?id=Ck3x…#kR9m…") + vanish + "</div></div>" + f'<div class="mock-toast">{ic("flame")} Opened and destroyed</div>')
V["password"] = visual('<div class="mock">' + bar("One-time password", ic("key") + " 1 view") + '<div class="mock-body">'
  f'<div class="mock-field"><span>••••••••••••••••</span>{ic("eye")}</div><div class="mock-meter"><span class="seg on"></span><span class="seg on"></span><span class="seg on"></span></div>'
  f'<div class="mock-row"><span class="mock-pill">{ic("shield")} strong</span><span class="mock-pill">{ic("clock")} 1 hour</span><span class="mock-pill mock-pill--red">{ic("flame")} burns on open</span></div>'
  + link("encryptsecret.app/read-encryptpass.html?id=Zq7…") + vanish + "</div></div>" + f'<div class="mock-toast mock-toast--ok">{ic("check")} 20-char password generated</div>')
code = ('<pre class="mock-code"><span class="l"><span class="tok-kw">const</span> key = <span class="tok-kw">await</span> crypto.subtle.<span class="tok-fn">generateKey</span>(</span>'
  '<span class="l">  { name: <span class="tok-str">"AES-GCM"</span>, length: <span class="tok-num">256</span> },</span>'
  '<span class="l">  <span class="tok-lit">true</span>, [<span class="tok-str">"encrypt"</span>]</span><span class="l">);</span>'
  '<span class="l"><span class="tok-com">// vanishes after reading</span></span></pre>')
V["paste"] = visual('<div class="mock">' + bar("snippet.js", ic("lock") + " encrypted") + code +
  f'<div class="mock-body"><div class="mock-row"><span class="mock-pill">{ic("code")} JavaScript</span><span class="mock-pill">{ic("clock")} 24 hours</span><span class="mock-pill mock-pill--red">{ic("flame")} 1 view</span></div>' + link("encryptsecret.app/read-pastebin.html?id=Hn2…#aB4…") + "</div></div>")
V["support"] = visual('<div class="mock">' + bar("Help centre") + '<div class="mock-body">'
  f'<div class="mock-search">{ic("help-circle")}<span class="ln"></span></div>'
  f'<div class="mock-faq mock-faq--open"><div class="mock-faq-q"><span>Can you read my note?</span>{ic("chevron-down")}</div><div class="mock-faq-a"><span class="ln w90"></span><span class="ln w60"></span></div></div>'
  f'<div class="mock-faq"><div class="mock-faq-q"><span>What happens after it is opened?</span>{ic("chevron-down")}</div></div>'
  f'<div class="mock-faq"><div class="mock-faq-q"><span>Is there an app for my phone?</span>{ic("chevron-down")}</div></div></div></div>' + f'<div class="mock-toast mock-toast--ok">{ic("mail")} We read every message</div>')
V["download"] = visual('<div class="devices">'
  f'<div class="laptop"><div class="laptop-screen">{bar("EncryptSecret")}<div class="laptop-ui"><span class="ln w75"></span><span class="ln w90"></span><span class="ln w45"></span><span class="fake-btn"></span></div></div><div class="laptop-base"></div></div>'
  '<div class="phone"><div class="phone-ui"><span class="ln w60"></span><span class="ln w90"></span><span class="ln w75"></span><span class="ln w45"></span><span class="fake-btn"></span></div></div>'
  f'<div class="mock-toast mock-toast--ok">{ic("check")} SHA-256 verified</div></div>')
def checks(rows): return "".join(f'<div class="mock-check{" mock-check--no" if no else ""}">{ic("close" if no else "check")}<span>{t}</span><em>{e}</em></div>' for t, e, no in rows)
V["privacy"] = visual('<div class="mock">' + bar("What we store", ic("shield") + " private") + '<div class="mock-body">' +
  checks([("Encrypted note", "deleted after reading", 0), ("Rate-limit counter", "hashed · minutes", 0), ("Your IP address", "never stored", 1), ("Cookies &amp; analytics", "none", 1)]) + "</div></div>" + f'<div class="mock-toast mock-toast--ok">{ic("lock")} We can’t read it</div>')
V["terms"] = visual('<div class="mock">' + bar("Terms of Use", ic("file") + " plain language") + '<div class="mock-body"><span class="ln w45 ln--accent"></span>' +
  checks([("Use it lawfully", "§1", 0), ("Keep your own copy", "§2", 0), ("Provided “as is”", "§3", 0), ("Open source · MIT", "§4", 0)]) + "</div></div>" + f'<div class="mock-toast mock-toast--ok">{ic("check")} Short &amp; readable</div>')
def sealed(icon, pill): return visual('<div class="mock"><div class="mock-body mock-center">' + f'<span class="mock-seal">{ic(icon)}</span><span class="ln w60"></span><span class="ln w45"></span>' +
  f'<div class="mock-row"><span class="mock-pill mock-pill--red">{ic("flame")} {pill}</span><span class="mock-pill">{ic("lock")} end-to-end encrypted</span></div></div></div>')
V["r-note"], V["r-pass"], V["r-paste"] = sealed("lock", "opens once"), sealed("key", "opens once"), sealed("code", "opens once")

def hero(badge_icon, badge, title, tagline, desc, points, vis, compact=False):
    pts = "".join(f"<li>{ic('check')} {p}</li>" for p in (points or []))
    return (f'<section class="hero{" hero--compact" if compact else ""}">\n      <div class="hero-copy">\n        <div class="hero-badge">{ic(badge_icon)} {badge}</div>\n'
            f'        <h1 class="hero-title">{title}</h1>\n        <p class="hero-tagline">{tagline}</p>\n        <p class="hero-desc">{desc}</p>\n'
            + (f'        <ul class="hero-points">{pts}</ul>\n' if points else "") + f'      </div>\n      {vis}\n    </section>')
H = lambda s: f'<span class="hero-highlight">{s}</span>'
PAGES = {
 "index.html": hero("lock", "End-to-end encrypted note", f"Secrets that {H('vanish after reading')}", "Write it. Share the link. It’s gone.",
    "Your message is encrypted <em>in your browser</em> before it ever touches our servers. Nobody, not even us, can read it. Add a password, a view limit or an attached file.",
    ["AES-256-GCM", "No account", "Files up to 3 MB"], V["note"]),
 "encryptpass.html": hero("key", "One-time password sharing", f"Share passwords {H('that self-destruct')}", "Stop leaving passwords in chat history.",
    "Encrypt it here, share the link, and it destroys itself after they read it. Need a strong one? Generate it in a click.", ["Built-in generator", "Burns after 1 view", "No account"], V["password"]),
 "pastebin.html": hero("code", "Encrypted private pastebin", f"Share code {H('privately and securely')}", "Syntax-highlighted. Encrypted. Gone after reading.",
    "Paste code, logs or configs, pick a language (that is encrypted too), set an expiry and share one link.", ["16 languages", "Line numbers", "No account"], V["paste"]),
 "support.html": hero("help-circle", "Help &amp; Support", f"How can we {H('help you?')}", "Answers about security, links and apps.",
    "Find answers to common questions, learn how EncryptSecret works, or reach out directly if something isn’t right.", None, V["support"]),
 "download.html": hero("download", "Windows &amp; Android apps", f"Get EncryptSecret {H('on your device')}", "Signed builds with published checksums.",
    "The apps bundle the same code as the website, so the page logic can’t change between visits. Free and open source.", ["Windows 10/11", "Android", "Screenshot-protected"], V["download"]),
 "privacy.html": hero("shield", "Privacy Policy", f"Your secrets {H('stay yours')}", "We can’t read what you send.",
    "A plain-language policy: what we store, for how long, and what we never see. Last updated 10 December 2026.", None, V["privacy"]),
 "terms.html": hero("file", "Terms of Use", f"Simple, {H('fair terms')}", "Use it responsibly.",
    "Short and readable. Notes can’t be recovered once read or expired, so keep your own copy of anything important. Last updated 10 December 2026.", None, V["terms"]),
 "read.html": hero("lock", "Secure message", f"You’ve received {H('a secret')}", "Opening it uses it up.",
    "Opening decrypts the message in your browser, then removes it from our servers.", None, V["r-note"], True),
 "read-encryptpass.html": hero("key", "One-time password", f"You’ve received {H('a password')}", "Opening it uses it up.",
    "Enter the password the sender gave you to decrypt it in your browser.", None, V["r-pass"], True),
 "read-pastebin.html": hero("code", "Private paste", f"You’ve received {H('a private paste')}", "Opening it uses it up.",
    "Opening decrypts the code in your browser, then removes it from our servers.", None, V["r-paste"], True),
}
for f, h in PAGES.items():
    p = os.path.join(W, f); s = open(p, encoding="utf-8").read()
    if re.search(r'<section class="hero[^"]*">', s):                               # re-run: replace existing
        s = re.sub(r'<section class="hero[^"]*">.*?</section>', lambda m: h, s, count=1, flags=re.S)
    elif '<!-- HERO -->' in s and 'help-hero' in s:                                 # support (old markup)
        s = re.sub(r'<!-- HERO -->\s*<div class="help-hero">.*?</p>\s*</div>', lambda m: h, s, count=1, flags=re.S)
    else:                                                                           # pages whose h1 lived inside <main>
        s = re.sub(r'\s*<h1>[^<]*</h1>\s*<p class="updated">.*?</p>', "", s, count=1, flags=re.S)
        s = re.sub(r'(<!-- /partial:header -->\s*)(<main)', lambda m: m.group(1) + h + "\n    " + m.group(2), s, count=1)
        if f == "download.html": s = s.replace('<main class="legal">', '<main class="dl-main">', 1)
    open(p, "w", encoding="utf-8").write(s)
print("heroes written:", ", ".join(PAGES))
