(() => {
  "use strict";
  const key = "focus-interface-theme";
  const root = document.documentElement;
  function readTheme() {
    try { return localStorage.getItem(key) === "dark" ? "dark" : "light"; }
    catch { return "light"; }
  }
  function applyTheme(value) {
    const dark = value === "dark";
    root.dataset.focusTheme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#333439" : "#f7f6fc");
    const toggle = document.getElementById("theme-toggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(dark));
      toggle.title = dark ? "Включить светлую тему" : "Включить тёмную тему";
    }
  }
  applyTheme(readTheme());
  document.addEventListener("DOMContentLoaded", () => {
    applyTheme(root.dataset.focusTheme);
    document.getElementById("theme-toggle")?.addEventListener("click", () => {
      const value = root.dataset.focusTheme === "dark" ? "light" : "dark";
      applyTheme(value);
      try { localStorage.setItem(key, value); } catch { /* Keep the choice for this visit. */ }
    });
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) applyTheme(readTheme());
  });
})();
