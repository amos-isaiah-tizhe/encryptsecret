// Slide-in mobile menu (shared header partial). Accessible: focus moves in, is trapped, Esc / overlay /
// link click / resizing to desktop closes it, focus returns to the button, background scroll is locked.
export function initMenu() {
  const btn = document.getElementById("menuToggle");
  const drawer = document.getElementById("mobileMenu");
  const overlay = document.getElementById("drawerOverlay");
  const closeBtn = document.getElementById("menuClose");
  if (!btn || !drawer || !overlay) return;

  const desktop = matchMedia("(min-width: 900px)");
  const focusable = () => [...drawer.querySelectorAll("a[href], button:not([disabled])")];
  let opener = null, hideTimer = 0;

  function open() {
    clearTimeout(hideTimer);
    opener = document.activeElement;
    drawer.removeAttribute("inert");
    overlay.hidden = false;
    document.body.classList.add("menu-open");
    btn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {                 // next frame so the CSS transition runs
      drawer.classList.add("is-open");
      overlay.classList.add("is-open");
      (drawer.querySelector(".drawer-link.active") || focusable()[0])?.focus();
    });
  }
  function close({ restoreFocus = true } = {}) {
    if (!drawer.classList.contains("is-open")) return;
    drawer.classList.remove("is-open");
    overlay.classList.remove("is-open");
    drawer.setAttribute("inert", "");
    document.body.classList.remove("menu-open");
    btn.setAttribute("aria-expanded", "false");
    hideTimer = setTimeout(() => { overlay.hidden = true; }, 300);
    if (restoreFocus) (opener && document.contains(opener) ? opener : btn).focus();
  }

  btn.addEventListener("click", () => (drawer.classList.contains("is-open") ? close() : open()));
  closeBtn?.addEventListener("click", () => close());
  overlay.addEventListener("click", () => close());
  drawer.addEventListener("click", (e) => { if (e.target.closest("a[href]")) close({ restoreFocus: false }); });
  document.addEventListener("keydown", (e) => {
    if (!drawer.classList.contains("is-open")) return;
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key === "Tab") {                       // focus trap
      const items = focusable(); if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  desktop.addEventListener("change", (e) => { if (e.matches) close({ restoreFocus: false }); });
}
