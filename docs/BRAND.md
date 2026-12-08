# Brand

**Mark:** "Vanish Note" — a note whose corner dissolves into small squares: a secret that disappears after it is read.
**Wordmark:** *Encrypt* in the text colour + *Secret* in the accent colour (Inter Display Bold, outlined in the SVGs).

## Palette (from `web/assets/css/styles.css`)
| Role | Dark | Light |
|---|---|---|
| Background | `#0e1117` | `#f0f2f5` |
| Surface / card | `#171619` / `#2e2c33` | `#ffffff` |
| Text | `#e6deff` | `#1a1f2e` |
| Muted text | `#a19bb2` | `#5a6380` |
| **Accent (brand purple)** | `#906fe5` / `#a07cff` | `#906fe5` |
| Warning / burn | `#FBC02D` / `#cc2b22` | same |

## Files
| Use | Dark (default) | Light |
|---|---|---|
| Mark, transparent (SVG) | `web/assets/brand/mark-dark.svg` | `mark-light.svg` |
| Logo lockup (SVG) | `web/assets/brand/logo-dark.svg` | `logo-light.svg` |
| App icon tile (SVG) | `icon-dark.svg`, `icon-maskable-dark.svg` | `icon-light.svg`, `icon-maskable-light.svg` |
| Favicon | `web/favicon.svg` (adapts to the browser theme itself), `web/favicon.ico` | — |
| Favicon PNG 16/32 | `web/assets/img/favicon-16.png`, `favicon-32.png` | `…-light.png` |
| PWA icons | `web/assets/img/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | `icon-192-light.png`, `icon-512-light.png`, `icon-maskable-512-light.png` |
| Apple touch icon (180) | `apple-touch-icon.png` | `apple-touch-icon-light.png` |
| Social preview 1200×630 | `og-image.png` | `og-image-light.png` |
| GitHub social preview 1280×640 | `docs/brand/github-social-preview.png` | — |

"Dark" files are for dark backgrounds (and are the default names the manifest and meta tags use, because manifests and social crawlers can't switch themes). Web manifests have no light/dark icon switch, so the PWA manifest uses the dark set; the light PNGs are for iOS "light" home-screen use, docs and print.

## Rules of thumb
- Keep clear space around the mark equal to the width of one dissolving square (about 1/8 of its height).
- Minimum size: 16 px (favicon) for the mark alone, 24 px high for the lockup.
- Don't recolour, rotate, stretch, or add effects. Use the light variants on light backgrounds.
- To change the design, edit the geometry in `scripts/build-brand.py` and run `python3 scripts/build-brand.py`.
- Set the GitHub social preview manually: Repository → Settings → Social preview → upload `docs/brand/github-social-preview.png`.
