export function initThemeToggle() {
  const body = document.body;
  const icon = document.getElementById("themeIcon");
  const label = document.getElementById("themeLabel");
  const btn = document.getElementById("themeToggle");
  if (!btn || !icon || !label) return;

  const read = () => { try { return localStorage.getItem("theme"); } catch { return null; } };
  const write = (v) => { try { localStorage.setItem("theme", v); } catch { /* private mode */ } };

  function applyTheme(isLight) {
    body.classList.toggle("light-mode", isLight);
    icon.className = isLight ? "fa-solid fa-sun" : "fa-solid fa-moon";
    label.textContent = isLight ? "Light" : "Dark";
  }
  applyTheme(read() === "light");
  btn.addEventListener("click", () => {
    const isLight = !body.classList.contains("light-mode");
    applyTheme(isLight);
    write(isLight ? "light" : "dark");
  });
}
