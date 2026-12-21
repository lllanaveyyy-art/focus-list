"use strict";

(() => {
  const get = id => document.getElementById(id);
  const dialog = get("account");
  const status = get("account-status");
  const signin = get("account-signin");
  const signup = get("account-signup");
  signup.hidden = true;
  const signout = get("account-signout");
  let clerk;

  function insertScript(src, key) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.crossOrigin = "anonymous";
      if (key) script.dataset.clerkPublishableKey = key;
      const timeout = setTimeout(() => { script.remove(); reject(new Error("SDK timed out")); }, 8000);
      script.onload = () => { clearTimeout(timeout); resolve(); };
      script.onerror = () => { clearTimeout(timeout); reject(new Error("SDK could not load")); };
      document.head.append(script);
    });
  }

  function update() {
    const user = clerk?.user;
    const signed = Boolean(clerk?.session && user);
    get("account-guest").hidden = signed;
    get("account-member").hidden = !signed;
    get("account-email").textContent = signed ? user.primaryEmailAddress?.emailAddress ?? "аккаунт Clerk" : "";
    document.dispatchEvent(new CustomEvent("focus:account", {detail:{userId:signed ? user.id : null}}));
  }

  async function initialize() {
    try {
      const response = await fetch("/api/account-config", {cache:"no-store", signal:AbortSignal.timeout(7000)});
      if (!response.ok) throw new Error("Configuration unavailable");
      const {publishableKey:key} = await response.json();
      if (!key) {
        status.textContent = "Вход по почте ещё не подключён. Планером можно пользоваться без аккаунта.";
        return;
      }
      const decoded = atob(key.replace(/^pk_(test|live)_/, ""));
      if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\$$/i.test(decoded)) throw new Error("Invalid Clerk host");
      const host = decoded.slice(0,-1);
      await insertScript("https://" + host + "/npm/@clerk/ui@1/dist/ui.browser.js");
      await insertScript("https://" + host + "/npm/@clerk/clerk-js@6/dist/clerk.browser.js", key);
      const sdk = window.Clerk;
      await sdk.load({
        ui: {ClerkUI:window.__internal_ClerkUICtor},
        appearance:{variables:{colorPrimary:"#6840d9",borderRadius:"0.7rem"}}
      });
      clerk = sdk;
      clerk.addListener(update);
      update();
      status.textContent = "";
      signin.disabled = false;
      if (dialog.open && !(clerk.session && clerk.user)) {
        dialog.close();
        openEmailForm();
      }
    } catch {
      status.textContent = "Не удалось подключить вход. Попробуй обновить страницу. Планер работает без аккаунта.";
    }
  }

  function openEmailForm() {
    clerk.openSignIn({
      withSignUp: true,
      fallbackRedirectUrl: location.origin + "/",
      signUpFallbackRedirectUrl: location.origin + "/"
    });
  }

  get("account-open").addEventListener("click", () => {
    if (clerk && !(clerk.session && clerk.user)) {
      openEmailForm();
      return;
    }
    dialog.showModal();
  });
  get("account-close").addEventListener("click", () => dialog.close());
  signin.addEventListener("click", () => {
    if (!clerk) return;
    dialog.close();
    openEmailForm();
  });
  get("account-profile").addEventListener("click", () => {
    if (!clerk?.session) return;
    dialog.close();
    clerk.openUserProfile();
  });
  signout.addEventListener("click", async () => {
    signout.disabled = true;
    const error = get("account-error");
    error.hidden = true;
    try { await clerk.signOut(); update(); }
    catch { error.textContent = "Не удалось выйти. Попробуй ещё раз."; error.hidden = false; }
    finally { signout.disabled = false; }
  });

  initialize();
})();
