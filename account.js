"use strict";

(() => {
  const get = id => document.getElementById(id);
  const dialog = get("account");
  const status = get("account-status");
  const signin = get("account-signin");
  const authPanel = document.createElement("div");
  const authForm = document.createElement("div");
  authPanel.hidden = true;
  const authStyle = document.createElement("style");
  authStyle.textContent = "#account[data-auth] { padding: 18px clamp(17px, 5vw, 28px) 18px; width: min(424px, calc(100% - 24px)); max-height: calc(100dvh - 24px); overflow: auto; }\n#account[data-auth] .dialog-head {margin-bottom: 10px}\n#account .dialog-head .caption {display:none}\n#account[data-auth] #account-title {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}\n#account[data-auth] #account-close {width:34px;min-height:34px;border:1px solid #eee9f6;border-radius:10px;background:#f9f7fd;color:#584078}\n#account[data-auth] .cl-headerSubtitle:empty {display:none}\n#account[data-auth] [class*=\"lastUsed\" i],#account[data-auth] [class*=\"lastAuthentication\" i]{inset-inline-end:6px;max-width:calc(100% - 12px);overflow:visible;white-space:nowrap;flex-shrink:0}\n#account[data-auth] .focus-auth-switch {display:block;margin:10px auto 0;padding:5px 9px;border:0;background:transparent;color:#5834b1;font:inherit;font-size:14px;font-weight:700;text-align:center;cursor:pointer}\n#account[data-auth] .focus-auth-switch:hover {text-decoration:underline}\n#account[data-auth] .focus-auth-switch:focus-visible {outline:2px solid #6840d9;outline-offset:2px;border-radius:4px}";
  document.head.append(authStyle);
  authPanel.append(authForm);
  get("account-guest").prepend(authPanel);
  get("account-guest").querySelector(".account-actions").hidden = true;
  get("account-guest").querySelector(".account-copy").hidden = true;
  let formKind;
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
    if (signed && formKind) unmountAuth();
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
        localization: {
          locale: "ru-RU",
          dividerText: "или",
          socialButtonsBlockButton: "Продолжить через {{provider|titleize}}",
          formButtonPrimary: "Продолжить",
          formButtonPrimary__verify: "Подтвердить",
          formFieldLabel__emailAddress: "Почта",
          formFieldLabel__password: "Пароль",
          formFieldInputPlaceholder__emailAddress: "",
          formFieldInputPlaceholder__password: "",
          formFieldInputPlaceholder__signUpPassword: "",
          footerActionLink__useAnotherMethod: "Выбрать другой способ",
          signIn: {
            start: {title:"Вход в Фокус", titleCombined:"Вход в Фокус", subtitle:"", subtitleCombined:"", actionText:"Нет аккаунта?", actionLink:"Зарегистрироваться"},
            emailCode: {title:"Проверь почту", subtitle:"", formTitle:"Код из письма", resendButton:"Отправить код ещё раз"},
            password: {title:"Введи пароль", subtitle:"", actionLink:"Забыли пароль?"},
            alternativeMethods: {title:"Другой способ входа", blockButton__emailCode:"Отправить код на {{identifier}}"}
          },
          signUp: {
            start: {title:"Создать аккаунт", subtitle:"", actionText:"", actionLink:"Войти в аккаунт"},
            emailCode: {title:"Подтверди почту", subtitle:"", formTitle:"Код из письма", resendButton:"Отправить код ещё раз"}
          }
        },
        appearance:{variables:{colorPrimary:"#6840d9",borderRadius:"0.7rem"}}
      });
      clerk = sdk;
      clerk.addListener(update);
      update();
      status.textContent = "";
      signin.disabled = false;
      if (!(clerk.session && clerk.user) && (dialog.open || /^#focus-sign-(?:in|up)\/?$/.test(location.hash))) {
        if (!dialog.open) dialog.showModal();
        openEmailForm(/^#focus-sign-up\/?$/.test(location.hash) ? "register" : "login");
      }
    } catch {
      status.textContent = "Не удалось подключить вход. Попробуй обновить страницу. Планер работает без аккаунта.";
    }
  }

  function unmountAuth() {
    if (formKind === "register") clerk.unmountSignUp(authForm);
    if (formKind === "login") clerk.unmountSignIn(authForm);
    formKind = undefined;
    delete dialog.dataset.auth;
    authPanel.hidden = true;
  }
  function openEmailForm(mode = "login") {
    if (formKind === mode) return;
    unmountAuth();
    dialog.dataset.auth = mode;
    authPanel.hidden = false;
    const props = {
      routing: "virtual",
      appearance: {elements: {
        rootBox: {width: "100%", display: "block"},
        cardBox: {overflow: "visible", width: "100%", maxWidth: "none", boxShadow: "none", border: "none", background: "transparent", borderRadius: "0"},
        card: {overflow: "visible", width: "100%", padding: "4px 0 12px", boxShadow: "none", border: "none", background: "transparent", borderRadius: "0"},
        headerTitle: {fontSize: "1.48rem", letterSpacing: "-.035em", color: "#211536"},
        footerAction: {padding: "8px 0 10px"},
        footerActionLink: {fontWeight: "700", color: "#5834b1"},
        footer: {background: "transparent", border: "none", boxShadow: "none"},
        socialButtonsBlockButton: {minHeight: "42px", borderRadius: "10px"},
        formFieldInput: {minHeight: "42px", borderRadius: "10px"},
        formButtonPrimary: {minHeight: "44px", borderRadius: "10px"}
      }},
      fallbackRedirectUrl: location.origin + "/",
      signUpFallbackRedirectUrl: location.origin + "/"
    };
    formKind = mode;
    if (mode === "register") clerk.mountSignUp(authForm, {...props, signInUrl: location.origin + "/#focus-sign-in"});
    else clerk.mountSignIn(authForm, {...props, signUpUrl: location.origin + "/#focus-sign-up", withSignUp:false});
  }

  authForm.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]");
    if (!formKind || !link || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const destination = new URL(link.href);
    if (destination.origin !== location.origin || !/^#focus-sign-(?:in|up)\/?$/.test(destination.hash)) return;
    event.preventDefault();
    event.stopPropagation();
    openEmailForm(/^#focus-sign-up\/?$/.test(destination.hash) ? "register" : "login");
  }, true);
  get("account-open").addEventListener("click", () => {
    if (clerk && !(clerk.session && clerk.user)) openEmailForm();
    dialog.showModal();
  });
  get("account-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (formKind) unmountAuth(); });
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
