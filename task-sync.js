(() => {
  "use strict";
  const endpoint = "/api/tasks?lists=1";
  const accountStorage = "focus-list.sync.v1.";
  const id = () => crypto.randomUUID();
  const valid = task => task && typeof task.id === "string" && typeof task.text === "string" &&
    typeof task.done === "boolean" && typeof task.high === "boolean" && Number.isSafeInteger(task.created) &&
    (task.archived === undefined || typeof task.archived === "boolean");
  const ordered = items => Object.values(items).filter(valid).sort((a,b) => b.created-a.created || a.id.localeCompare(b.id));
  const index = items => Object.fromEntries(items.filter(valid).map(t => [t.id,t]));
  const overlay = (items, pending) => {
    const combined = {...items};
    for (const [key,value] of Object.entries(pending)) {
      if (value === null) delete combined[key]; else combined[key] = value;
    }
    return ordered(combined);
  };
  let active = null;
  function display(state, text = "", retrying = false) {
    if (active === state) {
      for (const id of ["sync-status","account-sync-status"]) {
        const node = document.getElementById(id);
        if (!node) continue;
        node.classList.toggle("sync-retrying", retrying);
        node.textContent = text;
        node.hidden = !text;
      }
    }
  }
  function persist(state) {
    try {
      localStorage.setItem(accountStorage + state.userId, JSON.stringify({
        remote:state.remote, pending:state.pending, migrated:true, imported:state.imported, guestReceipt:state.guestReceipt
      }));
      return true;
    } catch { return false; }
  }
  function read(userId) {
    try {return JSON.parse(localStorage.getItem(accountStorage + userId) ?? "null") ?? {};}
    catch {return {};}
  }
  function importTasks(state, items) {
    const ids = new Map(items.filter(t => t.kind === "list").map(t => [t.id,id()]));
    const added = items.map((t,i) => ({
      id:t.kind === "list" ? ids.get(t.id) : id(),text:t.text,done:t.done,high:t.high,created:Date.now()-i,
      ...(t.kind !== "list" && t.description ? {description:t.description} : {}),
      ...(t.kind === "list" ? {kind:"list"} : {}), ...(t.archived ? {archived:true} : {}),
      ...(ids.has(t.listId) ? {listId:ids.get(t.listId)} : {})
    }));
    for (const t of added) state.pending[t.id] = t;
    return added;
  }
  function mergeGuest(state, guest) {
    if (!guest?.id || !Array.isArray(guest.items) || state.guestReceipt === guest.id) return;
    const prior = overlay(state.remote, state.pending);
    const existingIds = new Set(prior.map(t => t.id));
    const listMap = new Map();
    const used = new Set();
    const oldManual = guest.legacy && state.imported;
    const priorLists = prior.filter(t => t.kind === "list");
    const norm = text => text.trim().toLocaleLowerCase("ru");
    for (const t of guest.items.filter(valid).filter(t => t.kind === "list")) {
      const exists = priorLists.find(other => other.id === t.id || norm(other.text) === norm(t.text));
      listMap.set(t.id, exists?.id ?? t.id);
      if (!exists) {
        priorLists.push(t);
        state.pending[t.id] = t;
      }
    }
    for (const t of guest.items.filter(valid).filter(t => t.kind !== "list")) {
      if (existingIds.has(t.id)) continue;
      const listId = listMap.get(t.listId) ?? (existingIds.has(t.listId) ? t.listId : undefined);
      if (oldManual) {
        const match = prior.find(other => other.kind !== "list" && !used.has(other.id) && other.text === t.text &&
          other.done === t.done && other.high === t.high && !!other.archived === !!t.archived && other.listId === listId && (other.description ?? "") === (t.description ?? ""));
        if (match) { used.add(match.id); continue; }
      }
      const {listId:ignored,...withoutList} = t;
      state.pending[t.id] = listId ? {...withoutList,listId} : withoutList;
    }
    state.guestReceipt = guest.id;
  }
  function persistAndRelease(state, confirmed = false) {
    const stored = persist(state);
    if (stored && confirmed && state.releaseGuest && !Object.keys(state.pending).length) {
      state.releaseGuest();
      state.releaseGuest = null;
    }
    return stored;
  }
  function setAccount(userId, getToken, legacy, onTasks, guest) {
    if (!userId) {
      active = null;
      display(null);
      return;
    }
    const saved = read(userId);
    const state = {userId,getToken,onTasks,remote:index(Object.values(saved.remote ?? {})),
      pending:saved.pending ?? {}, imported:saved.imported === true, running:false,
      guestReceipt:saved.guestReceipt, releaseGuest:guest?.complete};
    active = state;
    if (!saved.migrated) importTasks(state,legacy);
    mergeGuest(state,guest);
    persistAndRelease(state);
    onTasks(overlay(state.remote,state.pending));
    display(state);
    sync();
    return state;
  }
  function save(before, after) {
    const state = active;
    if (!state) return;
    const old = index(before), next = index(after);
    for (const key of Object.keys(old)) if (!next[key]) state.pending[key] = null;
    for (const [key,value] of Object.entries(next)) {
      if (JSON.stringify(value) !== JSON.stringify(old[key])) state.pending[key] = {...value};
    }
    const stored = persistAndRelease(state);
    display(state, stored ? "" : "Не удалось сохранить копию в браузере. Не закрывайте вкладку.");
    sync();
  }
  async function sync() {
    const state = active;
    if (!state || state.running || document.hidden || !navigator.onLine) {
      if (state && !navigator.onLine) display(state, "Нет интернета. Изменения будут отправлены после подключения.");
      return;
    }
    state.running = true;
    let ok = false;
    try {
      const token = await state.getToken();
      if (active !== state || !token) return;
      const sent = Object.fromEntries(Object.entries(state.pending).sort((a,b) => Number(b[1] === null)-Number(a[1] === null)).slice(0,40));
      const writing = Object.keys(sent).length > 0;
      const response = await fetch(endpoint,{
        method:writing ? "PATCH" : "GET", cache:"no-store", credentials:"omit",
        headers:{Authorization:"Bearer " + token, ...(writing ? {"Content-Type":"application/json"} : {})},
        ...(writing ? {body:JSON.stringify({changes:sent})} : {}), signal:AbortSignal.timeout(10000)
      });
      if (active !== state) return;
      if (!response.ok) {
        if (response.status === 413) throw new Error("quota");
        throw new Error("sync");
      }
      const result = await response.json();
      if (active !== state) return;
      if (!Array.isArray(result.tasks) || result.userId !== state.userId) throw new Error("sync");
      state.remote = index(result.tasks);
      let unconfirmed = false;
      for (const [key,value] of Object.entries(sent)) {
        const remote = state.remote[key];
        const accepted = value === null ? !remote : remote && remote.text === value.text &&
          remote.done === value.done && remote.high === value.high && remote.created === value.created &&
          !!remote.archived === !!value.archived && (remote.kind ?? "") === (value.kind ?? "") &&
          (remote.listId ?? "") === (value.listId ?? "") && (remote.rank ?? null) === (value.rank ?? null) &&
          (!("description" in value) || (remote.description ?? "") === (value.description ?? ""));
        if (!accepted) { unconfirmed = true; continue; }
        if (state.pending[key] === value) delete state.pending[key];
      }
      persistAndRelease(state, !unconfirmed);
      state.onTasks(overlay(state.remote,state.pending));
      display(state, unconfirmed ? "Сервер ещё не подтвердил сохранение. Задачи пока доступны в этом браузере." :
        "");
      ok = !unconfirmed;
    } catch (error) {
      display(state,error.message === "quota" ? "Место в кабинете закончилось. Удалите ненужные задачи, чтобы продолжить синхронизацию." :
        "Не удалось синхронизировать задачи. Повторим автоматически.", error.message !== "quota");
    } finally {
      state.running = false;
      if (ok && active === state && Object.keys(state.pending).length) setTimeout(sync,0);
    }
  }
  window.FocusSync = {setAccount,save,sync,id};
  addEventListener("online",sync);
  addEventListener("focus",sync);
  document.addEventListener("visibilitychange",sync);
  setInterval(sync,30000);
})();
