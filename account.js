"use strict";

(() => {
  const get = id => document.getElementById(id);
  const dialog = get("account");
  const status = get("account-status");
  const signin = get("account-signin");
  const authPanel = document.createElement("div");
  const authForm = document.createElement("div");
  const authBack = document.createElement("button");
  authBack.type = "button";
  authBack.className = "focus-auth-back";
  authBack.textContent = "← Назад";
  authBack.hidden = true;
  authPanel.hidden = true;
  const authStyle = document.createElement("style");
  authStyle.textContent = "#account[data-auth] { padding: 18px clamp(17px, 5vw, 28px) 18px; width: min(424px, calc(100% - 24px)); max-height: calc(100dvh - 24px); overflow: auto; }\n#account[data-auth] .dialog-head {margin-bottom: 10px}\n#account .dialog-head .caption {display:none}\n#account[data-auth] #account-title {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}\n#account[data-auth] #account-close {width:34px;min-height:34px;border:1px solid #eee9f6;border-radius:10px;background:#f9f7fd;color:#584078}\n#account[data-auth] .cl-headerSubtitle:empty {display:none}\n#account[data-auth] .focus-auth-back {display:block; margin:0 0 8px; padding:4px 0; border:0; background:none; color:#5834b1; font:inherit; font-size:14px; font-weight:700; cursor:pointer}\n#account[data-auth] .focus-auth-back:hover {text-decoration:underline}\n#account[data-auth] [class*=\"lastUsed\" i],#account[data-auth] [class*=\"lastAuthentication\" i]{inset-inline-end:6px;max-width:calc(100% - 12px);overflow:visible;white-space:nowrap;flex-shrink:0}\n#account[data-auth] .focus-auth-switch {display:block;margin:10px auto 0;padding:5px 9px;border:0;background:transparent;color:#5834b1;font:inherit;font-size:14px;font-weight:700;text-align:center;cursor:pointer}\n#account[data-auth] .focus-auth-switch:hover {text-decoration:underline}\n#account[data-auth] .focus-auth-switch:focus-visible {outline:2px solid #6840d9;outline-offset:2px;border-radius:4px}";
  document.head.append(authStyle);
  authPanel.append(authBack, authForm);
  new MutationObserver(() => {
    const title = authForm.querySelector("h1,h2");
    const code = authForm.querySelector('input[aria-label="Enter verification code"]');
    if (code) code.setAttribute("aria-label", "Код подтверждения");
    authBack.hidden = !formKind || !/^(Проверь|Подтверди) почту$/.test(title?.textContent.trim() ?? "");
  }).observe(authForm, {subtree:true, childList:true, characterData:true});
  authBack.addEventListener("click", () => {
    if (!formKind) return;
    const startMode = formKind;
    const editIdentity = authForm.querySelector("button.cl-identityPreviewEditButton");
    if (editIdentity) editIdentity.click();
    else {
      unmountAuth();
      openEmailForm(startMode);
    }
  });
  get("account-guest").prepend(authPanel);
  get("account-guest").querySelector(".account-actions").hidden = true;
  get("account-guest").querySelector(".account-copy").hidden = true;
  let formKind;
  const signout = get("account-signout");
  let clerk;

  const trigger = get("account-open");
  const picker = get("account-background");
  const backgrounds = [...dialog.querySelectorAll("[data-background]")];
  const photoInput = get("account-photo-file");
  const photoButton = get("account-pick-photo");
  let profileId = null;
  let pendingStyle = null;

  function setBackground(value) {
    const selected = backgrounds.some(button => button.dataset.background === value) ? value : "hills";
    document.documentElement.dataset.focusBackground = selected;
    for (const button of backgrounds) {
      button.setAttribute("aria-pressed", String(button.dataset.background === selected));
    }
  }

  function photo(id, url) {
    const image = get(id);
    image.hidden = !url;
    if (url && image.getAttribute("src") !== url) image.src = url;
    else if (!url) image.removeAttribute("src");
  }

  function drawProfile(user) {
    const name = user?.firstName?.trim() || user?.fullName?.trim() || "";
    const image = user?.hasImage && user.imageUrl ? user.imageUrl : "";
    get("account-trigger-name").textContent = name || "Кабинет";
    trigger.title = name ? "Кабинет: " + name : "Кабинет";
    get("account-trigger-icon").hidden = Boolean(image);
    photo("account-trigger-photo", image);
    photo("account-photo", image);
    get("account-name").textContent = user?.fullName?.trim() || name || "";
    get("account-email").textContent = user?.primaryEmailAddress?.emailAddress ?? "";
    photoButton.textContent = image ? "Изменить фото" : "Добавить фото";
    if (profileId !== (user?.id ?? null)) {
      profileId = user?.id ?? null;
      pendingStyle = null;
      toggleBackground(false);
      get("account-error").hidden = true;
    }
    setBackground(pendingStyle?.value ?? user?.unsafeMetadata?.focusBackground);
  }

  function toggleBackground(open) {
    picker.setAttribute("aria-expanded", String(open));
    get("background-panel").hidden = !open;
  }

  function profileError(text) {
    const el = get("account-error");
    el.textContent = text;
    el.hidden = !text;
  }
  picker.addEventListener("click", () => toggleBackground(get("background-panel").hidden));
  for (const button of backgrounds) button.addEventListener("click", async () => {
    const user = clerk?.session && clerk.user;
    if (!user || pendingStyle) return;
    const value = button.dataset.background;
    if (document.documentElement.dataset.focusBackground === value) return;
    const action = {value};
    pendingStyle = action;
    profileError("");
    setBackground(value);
    try {
      const updated = typeof user.updateMetadata === "function"
        ? await user.updateMetadata({unsafeMetadata: {focusBackground:value}})
        : await user.update({unsafeMetadata:{...user.unsafeMetadata, focusBackground:value}});
      if (pendingStyle === action) setBackground(updated?.unsafeMetadata?.focusBackground ?? value);
    } catch {
      if (pendingStyle === action) {
        setBackground(user.unsafeMetadata?.focusBackground);
        profileError("Не удалось сохранить фон. Попробуй ещё раз.");
      }
    } finally { if (pendingStyle === action) pendingStyle = null; }
  });
  get("account-trigger-photo").addEventListener("error", () => {
    get("account-trigger-photo").hidden = true;
    get("account-trigger-icon").hidden = false;
  });
  get("account-photo").addEventListener("error", () => { get("account-photo").hidden = true; });
  photoButton.addEventListener("click", () => photoInput.click());
  photoInput.addEventListener("change", async () => {
    const file = photoInput.files[0];
    photoInput.value = "";
    const user = clerk?.session && clerk.user;
    if (!file || !user) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      profileError("Выбери фото JPG, PNG или WebP до 5 МБ.");
      return;
    }
    photoButton.disabled = true;
    profileError("");
    try {
      await user.setProfileImage({file});
      const updated = await user.reload();
      if (clerk.user?.id === user.id) drawProfile(updated);
    } catch { if (clerk.user?.id === user.id) profileError("Не удалось загрузить фото. Попробуй ещё раз."); }
    finally { photoButton.disabled = false; }
  });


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
    drawProfile(signed ? user : null);
    const userId = signed ? user.id : null;
    document.dispatchEvent(new CustomEvent("focus:account", {detail:{
      userId, getToken:async () => {
        if (!userId || clerk?.user?.id !== userId) return null;
        const session = clerk.session;
        const token = await session?.getToken();
        return clerk.session === session && clerk.user?.id === userId ? token : null;
      }
    }}));
    if (signed && formKind) unmountAuth();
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
          backButton: "Назад",
          identityPreviewEditButton__emailAddress: "Изменить почту",
          identityPreviewEditButton__identifier: "Изменить адрес",
          lastAuthenticationStrategy: "Ранее",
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
            emailCode: {title:"Проверь почту", subtitle:"Введи код из письма.", formTitle:"Код из письма", resendButton:"Отправить код ещё раз"},
            password: {title:"Введи пароль", subtitle:"", actionLink:"Выбрать другой способ"},
            alternativeMethods: {
              title:"Другой способ входа", subtitle:"Выбери, как войти в аккаунт.",
              actionText:"Ни один способ не подходит?", actionLink:"Помощь",
              blockButton__emailCode:"Отправить код на {{identifier}}",
              blockButton__emailLink:"Отправить ссылку на {{identifier}}",
              blockButton__password:"Войти с паролем", blockButton__passkey:"Войти с ключом доступа",
              blockButton__phoneCode:"Отправить SMS на {{identifier}}",
              blockButton__backupCode:"Использовать резервный код",
              blockButton__totp:"Использовать приложение-аутентификатор",
              getHelp: {title:"Помощь со входом", blockButton__emailSupport:"Написать в поддержку", content:"Если не получается войти, обратись в поддержку."}
            },
            forgotPasswordAlternativeMethods: {title:"Не помнишь пароль?", blockButton__resetPassword:"Сбросить пароль", label__alternativeMethods:"Или выбери другой способ входа"}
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
    authBack.hidden = true;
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
        footerAction: {padding: "8px 0 4px", order: 20},
        footerActionLink: {fontWeight: "700", color: "#5834b1"},
        footer: {display: "flex", flexDirection: "column", background: "transparent", border: "none", boxShadow: "none"},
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
