// Runtime settings. The website leaves API_BASE/SHARE_ORIGIN empty (same-origin `/api`).
// `scripts/build-app.mjs` rewrites them for the Windows and Android bundles, whose
// pages are served from app://… or https://localhost and must call the hosted API.
export const API_BASE = "";
export const SHARE_ORIGIN = "";
export const SITE_URL = "https://encryptsecret.onexportalhq.com";
export const REPO = "amos-isaiah-tizhe/encryptsecret";
