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

  function isBackground(value) {
    return backgrounds.some(button => button.dataset.background === value);
  }

  function readBackground(id) {
    if (!id) return null;
    try {
      const record = JSON.parse(localStorage.getItem("focus.wallpaper." + id));
      return isBackground(record?.value) ? record : null;
    } catch { return null; }
  }

  function rememberBackground(id, value, pending) {
    try { localStorage.setItem("focus.wallpaper." + id, JSON.stringify({value, pending})); }
    catch { /* Cloud save still works if local storage is unavailable. */ }
  }

  function setBackground(value) {
    const selected = isBackground(value) ? value : "amber";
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
    get("account-trigger-icon").toggleAttribute("hidden", Boolean(image));
    photo("account-trigger-photo", image);
    photo("account-photo", image);
    get("account-name").textContent = user?.fullName?.trim() || name || "";
    get("account-email").textContent = user?.primaryEmailAddress?.emailAddress ?? "";
    photoButton.textContent = image ? "Изменить фото" : "Добавить фото";
    const changedUser = profileId !== (user?.id ?? null);
    if (changedUser) {
      profileId = user?.id ?? null;
      pendingStyle = null;
      resetCrop();
      toggleBackground(false);
      get("account-error").hidden = true;
    }
    const saved = readBackground(user?.id);
    const cloud = user?.unsafeMetadata?.focusBackground;
    const selected = pendingStyle?.value ?? (saved?.pending ? saved.value : null)
      ?? (isBackground(cloud) ? cloud : saved?.value);
    setBackground(selected);
    if (!pendingStyle && saved?.pending && saved.value === cloud) {
      rememberBackground(user.id, cloud, false);
    } else if (changedUser && saved?.pending) {
      void saveBackground(user, saved.value);
    }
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
  async function saveBackground(user, value) {
    if (!user || pendingStyle) return;
    const action = {value};
    pendingStyle = action;
    rememberBackground(user.id, value, true);
    profileError("");
    setBackground(value);
    try {
      const updated = typeof user.updateMetadata === "function"
        ? await user.updateMetadata({unsafeMetadata: {...user.unsafeMetadata, focusBackground:value}})
        : await user.update({unsafeMetadata:{...user.unsafeMetadata, focusBackground:value}});
      if (pendingStyle !== action) return;
      if (updated?.unsafeMetadata?.focusBackground !== value && user.unsafeMetadata?.focusBackground !== value) {
        throw new Error("Wallpaper save not confirmed");
      }
      rememberBackground(user.id, value, false);
    } catch {
      if (pendingStyle === action) profileError("Фон сохранён в этом браузере. Нажми на него ещё раз, чтобы синхронизировать.");
    } finally { if (pendingStyle === action) pendingStyle = null; }
  }

  for (const button of backgrounds) button.addEventListener("click", () => {
    const user = clerk?.session && clerk.user;
    const value = button.dataset.background;
    if (!user || (user.unsafeMetadata?.focusBackground === value && !readBackground(user.id)?.pending
      && document.documentElement.dataset.focusBackground === value)) return;
    void saveBackground(user, value);
  });
  get("account-trigger-photo").addEventListener("error", () => {
    get("account-trigger-photo").hidden = true;
    get("account-trigger-icon").removeAttribute("hidden");
  });
  get("account-photo").addEventListener("error", () => { get("account-photo").hidden = true; });
  photoButton.addEventListener("click", () => photoInput.click());

  const cropPanel = get("avatar-crop");
  const cropCanvas = get("avatar-canvas");
  const zoom = get("avatar-zoom");
  const cropSave = get("avatar-save");
  let cropState = null, pendingPhoto = null;

  function resetCrop(refocus = false) {
    pendingPhoto = null;
    if (cropState) URL.revokeObjectURL(cropState.url);
    cropState = null;
    cropPanel.hidden = true;
    cropSave.disabled = false;
    get("avatar-cancel").disabled = false;
    delete dialog.dataset.cropping;
    if (refocus && dialog.open && !get("account-member").hidden) photoButton.focus();
  }

  const cropSize = 512;

  function drawCrop() {
    if (!cropState) return;
    const s = cropState, N = cropCanvas.width, im = s.image;
    const R = cropSize / 2, mid = N / 2;
    const scale = Math.max(cropSize / im.naturalWidth, cropSize / im.naturalHeight) * Number(zoom.value);
    const w = im.naturalWidth * scale, h = im.naturalHeight * scale;
    s.x = Math.max((cropSize-w)/2, Math.min((w-cropSize)/2, s.x));
    s.y = Math.max((cropSize-h)/2, Math.min((h-cropSize)/2, s.y));
    s.frame = [(N-w)/2+s.x, (N-h)/2+s.y, w, h];
    const ctx = cropCanvas.getContext("2d");
    ctx.fillStyle = "#24202e";
    ctx.fillRect(0, 0, N, N);
    ctx.drawImage(im, ...s.frame);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, N, N);
    ctx.arc(mid, mid, R, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 11, 22, 0.64)";
    ctx.fill("evenodd");
    ctx.beginPath();
    ctx.arc(mid, mid, R, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(20, 13, 35, 0.64)";
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.setLineDash([14, 10]);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.restore();
  }

  zoom.addEventListener("input", drawCrop);
  cropCanvas.addEventListener("pointerdown", e => {
    if (!cropState || cropSave.disabled || !e.isPrimary || e.button !== 0) return;
    cropState.drag = {id:e.pointerId, x:e.clientX, y:e.clientY};
    cropCanvas.setPointerCapture(e.pointerId);
  });
  cropCanvas.addEventListener("pointermove", e => {
    const drag = cropState?.drag;
    if (!drag || drag.id !== e.pointerId) return;
    const scale = cropCanvas.width / cropCanvas.getBoundingClientRect().width;
    cropState.x += (e.clientX-drag.x)*scale;
    cropState.y += (e.clientY-drag.y)*scale;
    drag.x=e.clientX; drag.y=e.clientY;
    drawCrop();
  });
  for (const event of ["pointerup","pointercancel","lostpointercapture"]) {
    cropCanvas.addEventListener(event, e => { if (cropState?.drag?.id === e.pointerId) cropState.drag = null; });
  }
  cropCanvas.addEventListener("keydown", e => {
    if (!cropState || cropSave.disabled || !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 32 : 12;
    cropState.x += e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
    cropState.y += e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
    drawCrop();
  });
  get("avatar-cancel").addEventListener("click", () => { profileError(""); resetCrop(true); });
  cropSave.addEventListener("click", async () => {
    const work = cropState, user = clerk?.session && clerk.user;
    if (!work || cropSave.disabled || user?.id !== work.userId) return;
    const cancel = get("avatar-cancel");
    cropSave.disabled = true; cancel.disabled = true; zoom.disabled = true;
    profileError("");
    try {
      const output = document.createElement("canvas");
      output.width = output.height = cropSize;
      const ctx = output.getContext("2d");
      const margin = (cropCanvas.width - cropSize) / 2;
      const [x, y, w, h] = work.frame;
      ctx.fillStyle = "#f6f2fc";
      ctx.fillRect(0, 0, cropSize, cropSize);
      ctx.drawImage(work.image, x-margin, y-margin, w, h);
      const image = await new Promise(resolve => output.toBlob(resolve, "image/jpeg", 0.91));
      if (work !== cropState || user.id !== clerk.user?.id) return;
      if (!image) throw new Error("encode");
      await user.setProfileImage({file:new File([image], "avatar.jpg", {type:"image/jpeg"})});
      const updated = await user.reload();
      if (work === cropState && clerk.user?.id === user.id) {
        drawProfile(updated);
        resetCrop(true);
      }
    } catch {
      if (work === cropState) profileError("Не удалось загрузить фото. Попробуй ещё раз.");
    } finally {
      if (work === cropState) { cropSave.disabled = false; cancel.disabled = false; }
      zoom.disabled = false;
    }
  });

  photoInput.addEventListener("change", async () => {
    const file = photoInput.files[0];
    photoInput.value = "";
    const user = clerk?.session && clerk.user;
    if (!file || !user) return;
    if ((file.type && (!file.type.startsWith("image/") || file.type === "image/svg+xml")) || file.size > 15 * 1024 * 1024) {
      profileError("Выбери обычное фото до 15 МБ.");
      return;
    }
    resetCrop();
    profileError("");
    const url = URL.createObjectURL(file), image = new Image(), request = {};
    pendingPhoto = request;
    image.src = url;
    try {
      await image.decode();
      if (pendingPhoto !== request || !dialog.open || clerk.user?.id !== user.id) {
        URL.revokeObjectURL(url); return;
      }
      pendingPhoto = null;
      cropState = {image, url, userId:user.id, x:0, y:0};
      toggleBackground(false);
      zoom.value = "1";
      zoom.disabled = false;
      dialog.dataset.cropping = "";
      cropPanel.hidden = false;
      drawCrop();
      cropCanvas.focus();
    } catch {
      URL.revokeObjectURL(url);
      if (pendingPhoto === request) { pendingPhoto = null; profileError("Не удалось открыть фото. Попробуй JPG, PNG или WebP."); }
    }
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
  // Native modal backdrop events target the dialog, including in mobile browsers.
  // A gesture starting inside must never close the profile when it ends outside.
  let accountBackdropPressed = false;
  function outsideAccount(event) {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right ||
           event.clientY < box.top || event.clientY > box.bottom;
  }
  dialog.addEventListener("pointerdown", event => {
    accountBackdropPressed = event.isPrimary && event.button === 0 && outsideAccount(event);
  });
  dialog.addEventListener("pointercancel", () => { accountBackdropPressed = false; });
  dialog.addEventListener("click", event => {
    const close = accountBackdropPressed && outsideAccount(event);
    accountBackdropPressed = false;
    if (close && dialog.open) dialog.close();
  });

  dialog.addEventListener("close", () => { resetCrop(); if (formKind) unmountAuth(); });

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
