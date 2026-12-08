#!/usr/bin/env python3
"""Generates every brand asset (SVG + PNG + ICO) for EncryptSecret, in dark and light variants.
   Source of truth = the mark geometry below; run:  python3 scripts/build-brand.py
   Needs: fonttools, pillow, playwright (+ chromium). Wordmark text is converted to vector outlines
   using Inter (SIL OFL), so the SVGs never depend on installed fonts."""
import os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BRAND, IMG = f"{ROOT}/web/assets/brand", f"{ROOT}/web/assets/img"
for d in (BRAND, IMG, f"{ROOT}/docs/brand", f"{ROOT}/desktop/build", f"{ROOT}/mobile/assets"): os.makedirs(d, exist_ok=True)

# ── project palette (from web/assets/css/styles.css)
PURPLE, PURPLE2, LAV = "#906fe5", "#a07cff", "#e6deff"
BG_D, CARD_D, BORDER_D, MUTED_D = "#0e1117", "#2e2c33", "#45424c", "#a19bb2"
BG_L, INK_L, MUTED_L, BORDER_L = "#f0f2f5", "#1a1f2e", "#5a6380", "#d8dce8"
FONTS = "/usr/share/fonts/opentype/inter"

def mark(theme):
    lines = BG_D if theme == "dark" else "#ffffff"
    sq = PURPLE2 if theme == "dark" else PURPLE
    return (f'<path fill="{PURPLE}" d="M18 8h24a8 8 0 0 1 8 8v14H38a4 4 0 0 0-4 4v14H18a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8Z"/>'
            f'<path d="M18 20h24M18 28h14" fill="none" stroke="{lines}" stroke-width="3.2" stroke-linecap="round"/>'
            f'<g fill="{sq}"><rect x="40" y="35" width="7" height="7" rx="1.5"/><rect x="49" y="35" width="5" height="5" rx="1" opacity=".6"/>'
            f'<rect x="40" y="44" width="5" height="5" rx="1" opacity=".6"/><rect x="47" y="45" width="4" height="4" rx="1" opacity=".35"/>'
            f'<rect x="36" y="52" width="4" height="4" rx="1" opacity=".3"/></g>')

# ── text → outlines
_f = {}
def _font(name):
    if name not in _f:
        t = TTFont(f"{FONTS}/{name}.otf"); _f[name] = (t, t.getGlyphSet(), t.getBestCmap(), t["head"].unitsPerEm)
    return _f[name]
def measure(txt, name, size, tracking=0.0):
    t, _, cmap, upm = _font(name)
    return sum(t["hmtx"][cmap[ord(c)]][0] * size / upm + tracking * size for c in txt)
def text(txt, name, size, x, y, fill, tracking=0.0):
    t, gs, cmap, upm = _font(name); sc = size / upm; cx = x; d = []
    for c in txt:
        g = cmap[ord(c)]; pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        gs[g].draw(TransformPen(pen, (sc, 0, 0, -sc, cx, y))); d.append(pen.getCommands())
        cx += t["hmtx"][g][0] * sc + tracking * size
    return f'<path fill="{fill}" d="{"".join(d)}"/>'
def cap(name, size): t, _, _, upm = _font(name); return t["OS/2"].sCapHeight * size / upm
def wrap(txt, name, size, maxw):
    lines, cur = [], ""
    for w in txt.split():
        trial = (cur + " " + w).strip()
        if measure(trial, name, size) <= maxw: cur = trial
        else: lines.append(cur); cur = w
    return lines + [cur]

def svg(w, h, body, extra="", label="EncryptSecret"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{label}"{extra}>{body}</svg>')

def theme_colors(theme):
    return dict(text=LAV if theme == "dark" else INK_L, accent=PURPLE2 if theme == "dark" else PURPLE,
                muted=MUTED_D if theme == "dark" else MUTED_L, bg=BG_D if theme == "dark" else BG_L)

# ── SVG: mark, lockup, tile icons, adaptive favicon
def mark_svg(theme): return svg(64, 64, mark(theme))
def lockup_svg(theme):
    c = theme_colors(theme); fn, size = "InterDisplay-Bold", 40; base = 32 + cap(fn, size) / 2
    wE = measure("Encrypt", fn, size, -0.02); wS = measure("Secret", fn, size, -0.02); x0 = 76
    body = mark(theme) + text("Encrypt", fn, size, x0, base, c["text"], -0.02) + text("Secret", fn, size, x0 + wE, base, c["accent"], -0.02)
    return svg(round(x0 + wE + wS + 14), 64, body)
def tile_svg(theme, kind="any"):  # any = rounded with edge, maskable = full-bleed
    bg = BG_D if theme == "dark" else BG_L; edge = CARD_D if theme == "dark" else BORDER_L
    s = 5.6 if kind == "maskable" else 6.0; t = 256 - 32 * s
    base = (f'<rect width="512" height="512" fill="{bg}"/>' if kind == "maskable"
            else f'<rect x="2" y="2" width="508" height="508" rx="110" fill="{bg}" stroke="{edge}" stroke-width="4"/>')
    return svg(512, 512, base + f'<g transform="translate({t} {t}) scale({s})">{mark(theme)}</g>')
def favicon_adaptive():
    css = (f'.b{{fill:{PURPLE}}}.l{{stroke:#fff}}.s{{fill:{PURPLE}}}'
           f'@media (prefers-color-scheme:dark){{.l{{stroke:{BG_D}}}.s{{fill:{PURPLE2}}}}}')
    body = (f'<style>{css}</style><path class="b" d="M18 8h24a8 8 0 0 1 8 8v14H38a4 4 0 0 0-4 4v14H18a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8Z"/>'
            '<path class="l" d="M18 20h24M18 28h14" fill="none" stroke-width="3.2" stroke-linecap="round"/>'
            '<g class="s"><rect x="40" y="35" width="7" height="7" rx="1.5"/><rect x="49" y="35" width="5" height="5" rx="1" opacity=".6"/>'
            '<rect x="40" y="44" width="5" height="5" rx="1" opacity=".6"/><rect x="47" y="45" width="4" height="4" rx="1" opacity=".35"/>'
            '<rect x="36" y="52" width="4" height="4" rx="1" opacity=".3"/></g>')
    return svg(64, 64, body).replace('viewBox="0 0 64 64"', 'viewBox="4 4 56 56"')
def favicon_mark(theme):  # transparent mark, tight crop, for PNG/ICO favicons
    return svg(64, 64, mark(theme)).replace('viewBox="0 0 64 64"', 'viewBox="4 4 56 56"')

# ── social preview
def og_svg(theme, w=1200, h=630):
    c = theme_colors(theme); k = w / 1200; dy = (h - 630 * k) / 2; Y = lambda v: v * k + dy; X = lambda v: v * k
    ms = 6.6 * k; mx, my = X(900) - 32 * ms, h / 2 - 32 * ms        # large mark, right column
    glow = 0.38 if theme == "dark" else 0.22
    body = (f'<defs><radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="{PURPLE}" stop-opacity="{glow}"/>'
            f'<stop offset="1" stop-color="{PURPLE}" stop-opacity="0"/></radialGradient></defs>'
            f'<rect width="{w}" height="{h}" fill="{c["bg"]}"/><circle cx="{X(900)}" cy="{h/2}" r="{X(380)}" fill="url(#g)"/>'
            f'<g transform="translate({mx} {my}) scale({ms})">{mark(theme)}</g>')
    fn, sz = "InterDisplay-Bold", 34 * k; base = Y(98) + cap(fn, sz) / 2           # small lockup
    body += f'<g transform="translate({X(76)} {Y(66)}) scale({0.9 * k})">{mark(theme)}</g>'
    xe = X(76 + 66); wE = measure("Encrypt", fn, sz, -0.02)
    body += text("Encrypt", fn, sz, xe, base, c["text"], -0.02) + text("Secret", fn, sz, xe + wE, base, c["accent"], -0.02)
    hsz = 76 * k
    for i, (line, col) in enumerate([("Secrets that", c["text"]), ("vanish after", c["accent"]), ("reading.", c["accent"])]):
        body += text(line, "InterDisplay-Bold", hsz, X(80), Y(268 + i * 84), col, -0.025)
    for i, line in enumerate(wrap("End-to-end encrypted notes, passwords and pastes. Open source.", "Inter-Regular", 27 * k, X(520))):
        body += text(line, "Inter-Regular", 27 * k, X(80), Y(500 + i * 38), c["muted"])
    body += text("encryptsecret.onexportalhq.com", "Inter-Medium", 22 * k, X(80), Y(590), c["accent"])
    return svg(w, h, body)

# ── rasterise with Chromium
def render(pw_page, svg_str, w, h, out, transparent=True):
    pw_page.set_viewport_size({"width": w, "height": h})
    el = svg_str.replace(f'width="{svg_str.split(chr(34))[3].split()[2]}"', "", 1) if False else svg_str
    pw_page.set_content(f'<html><body style="margin:0;background:transparent"><div style="width:{w}px;height:{h}px">{el}</div>'
                        f'<style>svg{{width:{w}px;height:{h}px;display:block}}</style></body></html>')
    pw_page.screenshot(path=out, omit_background=transparent, clip={"x": 0, "y": 0, "width": w, "height": h})

def write(path, s): open(path, "w", encoding="utf-8").write(s)

def main():
    # SVG sources
    for th in ("dark", "light"):
        write(f"{BRAND}/mark-{th}.svg", mark_svg(th)); write(f"{BRAND}/logo-{th}.svg", lockup_svg(th))
        write(f"{BRAND}/icon-{th}.svg", tile_svg(th)); write(f"{BRAND}/icon-maskable-{th}.svg", tile_svg(th, "maskable"))
        write(f"{BRAND}/social-{th}.svg", og_svg(th))
    write(f"{ROOT}/web/favicon.svg", favicon_adaptive())

    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        for th in ("dark", "light"):
            sfx = "" if th == "dark" else "-light"            # default (no suffix) = dark → keeps existing URLs/manifest valid
            for n in (192, 512): render(pg, tile_svg(th), n, n, f"{IMG}/icon-{n}{sfx}.png")
            render(pg, tile_svg(th, "maskable"), 512, 512, f"{IMG}/icon-maskable-512{sfx}.png", transparent=False)
            render(pg, tile_svg(th, "maskable"), 180, 180, f"{IMG}/apple-touch-icon{sfx}.png", transparent=False)
            for n in (16, 32): render(pg, favicon_mark(th), n, n, f"{IMG}/favicon-{n}{sfx}.png")
            render(pg, og_svg(th), 1200, 630, f"{IMG}/og-image{sfx}.png", transparent=False)
        render(pg, og_svg("dark", 1280, 640), 1280, 640, f"{ROOT}/docs/brand/github-social-preview.png", transparent=False)
        render(pg, favicon_mark("light"), 256, 256, "/tmp/fav256.png")
        # app sources: desktop (.png/.ico) and Android launcher layers
        render(pg, tile_svg("dark"), 1024, 1024, f"{ROOT}/desktop/build/icon.png")
        render(pg, tile_svg("dark", "maskable"), 1024, 1024, f"{ROOT}/mobile/assets/icon-only.png", transparent=False)
        fg = svg(1024, 1024, f'<g transform="translate({512-32*11} {512-32*11}) scale(11)">{mark("dark")}</g>')
        render(pg, fg, 1024, 1024, f"{ROOT}/mobile/assets/icon-foreground.png")
        render(pg, svg(1024, 1024, f'<rect width="1024" height="1024" fill="{BG_D}"/>'), 1024, 1024, f"{ROOT}/mobile/assets/icon-background.png", transparent=False)
        b.close()
    Image.open("/tmp/fav256.png").save(f"{ROOT}/web/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    Image.open(f"{ROOT}/desktop/build/icon.png").save(f"{ROOT}/desktop/build/icon.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
    print("brand assets generated")
main()
