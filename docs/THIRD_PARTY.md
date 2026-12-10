# Third-party material

Everything below is bundled in this repository; nothing is loaded from a third-party server at runtime.

| What | Where | License |
|---|---|---|
| **Inter** (UI font), subsetted to WOFF | `web/assets/fonts/inter-*.woff`, license in `LICENSE-Inter-OFL.txt` | SIL Open Font License 1.1 (© The Inter Project Authors) |
| **JetBrains Mono** (code font), subsetted to WOFF | `web/assets/fonts/jetbrains-mono-*.woff`, license in `LICENSE-JetBrainsMono-OFL.txt` | SIL Open Font License 1.1 (© JetBrains) |
| **Icons** (`src/partials/icons.json` → inline sprite) | every page | Drawn in the style of, and in several cases derived from, the [Feather](https://feathericons.com) (MIT, © Cole Bemis) and [Lucide](https://lucide.dev) (ISC) icon sets. Brand glyphs (GitHub, Windows, Android, LinkedIn, Instagram, X, WhatsApp) are simplified marks for linking to those services; they remain trademarks of their owners. |
| **MongoDB Node.js driver** | `package.json` (server only) | Apache-2.0 |
| **Electron**, **electron-builder** | `desktop/` (dev dependencies of the Windows app) | MIT |
| **Capacitor** | `mobile/` (Android app) | MIT |

The OFL permits bundling and subsetting these fonts as long as the license text ships with them and they are not sold on their own: both licenses are included next to the files. The "Reserved Font Name" rule means a modified subset must not be called "Inter" or "JetBrains Mono" in a way that implies the original; the files here keep the original family names only inside the `@font-face` rules that load them unchanged apart from subsetting. If you redistribute modified fonts, review the license first.
