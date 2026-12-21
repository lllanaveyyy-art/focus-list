(() => {
  "use strict";
  const key = "focus-interface-theme";
  const root = document.documentElement;
  function readTheme() {
    try { return localStorage.getItem(key) === "dark" ? "dark" : "light"; }
    catch { return "light"; }
  }
  function applyTheme(value) {
    const theme = value === "dark" ? "dark" : "light";
    root.dataset.focusTheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#333439" : "#f7f6fc");
    document.querySelectorAll("[data-interface-theme]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.interfaceTheme === theme));
    });
  }
  applyTheme(readTheme());
  document.addEventListener("DOMContentLoaded", () => {
    applyTheme(root.dataset.focusTheme);
    document.querySelectorAll("[data-interface-theme]").forEach(button => {
      button.addEventListener("click", () => {
        const value = button.dataset.interfaceTheme;
        applyTheme(value);
        try { localStorage.setItem(key, value); } catch { /* Still usable for this visit. */ }
      });
    });
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) applyTheme(readTheme());
  });
})();
