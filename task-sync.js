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
  function display(state, text = "") {
    if (active === state) {
      const node = document.getElementById("sync-status");
      node.textContent = text;
      node.hidden = !text;
    }
  }
  function persist(state) {
    try {
      localStorage.setItem(accountStorage + state.userId, JSON.stringify({
        remote:state.remote, pending:state.pending, migrated:true, imported:state.imported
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
      ...(t.kind === "list" ? {kind:"list"} : {}), ...(t.archived ? {archived:true} : {}),
      ...(ids.has(t.listId) ? {listId:ids.get(t.listId)} : {})
    }));
    for (const t of added) state.pending[t.id] = t;
    return added;
  }
  function setAccount(userId, getToken, legacy, onTasks) {
    if (!userId) {
      active = null;
      display(null);
      return;
    }
    const saved = read(userId);
    const state = {userId,getToken,onTasks,remote:index(Object.values(saved.remote ?? {})),
      pending:saved.pending ?? {}, imported:saved.imported === true, running:false};
    active = state;
    if (!saved.migrated) importTasks(state,legacy);
    persist(state);
    onTasks(overlay(state.remote,state.pending));
    display(state, "Синхронизация…");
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
    const stored = persist(state);
    display(state, stored ? "Синхронизация…" : "Не удалось сохранить копию в браузере. Не закрывайте вкладку.");
    sync();
  }
  function copyGuest(items) {
    const state = active;
    if (!state || state.imported || !items.length) return [];
    state.imported = true;
    const added = importTasks(state,items);
    persist(state);
    sync();
    return added;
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
      for (const [key,value] of Object.entries(sent)) {
        if (state.pending[key] === value) delete state.pending[key];
      }
      persist(state);
      state.onTasks(overlay(state.remote,state.pending));
      display(state,Object.keys(state.pending).length ? "Синхронизация…" : "Задачи синхронизированы");
      ok = true;
    } catch (error) {
      display(state,error.message === "quota" ? "Место в кабинете закончилось. Удалите ненужные задачи, чтобы продолжить синхронизацию." :
        "Не удалось синхронизировать задачи. Повторим автоматически.");
    } finally {
      state.running = false;
      if (ok && active === state && Object.keys(state.pending).length) setTimeout(sync,0);
    }
  }
  window.FocusSync = {setAccount,save,sync,id,copyGuest,guestImported:() => active?.imported === true};
  addEventListener("online",sync);
  addEventListener("focus",sync);
  document.addEventListener("visibilitychange",sync);
  setInterval(sync,30000);
})();
