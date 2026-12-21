"use strict";

const $ = id => document.getElementById(id);
const guestKey = "focus-list.tasks.v1";
let key = guestKey;
let accountId = null, accountBaseline = [];
const list = $("tasks");
const query = $("query");
const editor = $("editor");
const input = $("task-input");
const priority = $("priority");
const buttons = [...document.querySelectorAll("[data-view]")];
const pageNames = {all:"Все задачи", active:"В работе", done:"Выполнено", high:"Важное", archived:"Архив"};
let tasks = load();
let view = "all", edited = null, anchor = null, removed = null, toastTimer;

editor.setAttribute("aria-labelledby","editor-title");

function load(storageKey = key) {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(data) ? data.filter(t => typeof t?.text === "string" && t.text.trim() &&
      typeof t.done === "boolean").map(t => ({text:t.text,done:t.done,high:t.high === true,...(t.archived === true ? {archived:true} : {})})) : [];
  } catch { return []; }
}

function save() {
  if (accountId) {
    tasks.forEach((t,i) => { if (!t.id) { t.id = FocusSync.id(); t.created = Date.now()-i; } });
    FocusSync.save(accountBaseline,tasks);
    accountBaseline = tasks.map(t => ({...t}));
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(tasks));
    $("storage-warning").hidden = true;
  } catch { $("storage-warning").hidden = false; }
}

function matches(t) {
  const filter = view === "archived" ? t.archived === true : !t.archived &&
    {all:true, active:!t.done, done:t.done, high:t.high}[view];
  return filter && t.text.toLocaleLowerCase("ru").includes(query.value.trim().toLocaleLowerCase("ru"));
}

function summary() {
  const current = tasks.filter(t => !t.archived);
  const total = current.length;
  const done = current.filter(t => t.done).length;
  const high = current.filter(t => t.high).length;
  const pct = total ? Math.round(done / total * 100) : 0;
  const counts = {"count-all":total, total,
    "count-active":total-done, "active-total":total-done,
    "count-done":done, "done-total":done, "count-high":high,
    "plan-active":total-done, "plan-high":high, "count-archived":tasks.length-total};
  Object.entries(counts).forEach(([id,n]) => { $(id).textContent = n; });
  $("percent").textContent = pct + "%";
  $("dial").style.setProperty("--progress", pct + "%");
  $("list-title").textContent = pageNames[view];
  buttons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
}

function render(focusTask, focusControl) {
  const found = tasks.filter(matches).sort((a, b) => Number(b.high) - Number(a.high));
  list.replaceChildren(...found.map(row));
  summary();
  $("empty").hidden = found.length > 0;
  $("list-add").hidden = view === "archived";
  $("demo").hidden = tasks.length > 0 || view !== "all" || !!query.value.trim();
  const copy = query.value.trim() ? ["Совпадений нет", "Попробуй другой запрос."] :
    view === "all" ? ["Пока нет задач", "Добавь своё дело или попробуй на примерах."] :
    view === "archived" ? ["Архив пуст", "Здесь будут задачи, которые ты убрал в архив."] :
    view === "high" ? ["Нет важных задач", "Пометь задачу флажком, чтобы увидеть её здесь."] :
    view === "active" ? ["Нет задач в работе", "Новые и незавершённые задачи появятся здесь."] :
    ["Пока ничего не выполнено", "Отмеченные задачи появятся здесь."];
  $("empty-title").textContent = copy[0];
  $("empty-description").textContent = copy[1];
  if (focusTask && focusControl) {
    const newRow = list.children[found.indexOf(focusTask)];
    (newRow?.querySelector(focusControl) ?? buttons.find(b => b.dataset.view === view)).focus();
  }
}

function icon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  const use = document.createElementNS(svg.namespaceURI,"use");
  svg.setAttribute("aria-hidden","true");
  use.setAttribute("href","#" + id);
  svg.append(use);
  return svg;
}

function action(iconId, name, fn, extra = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon " + extra;
  button.setAttribute("aria-label", name);
  button.title = name;
  button.append(icon(iconId));
  button.addEventListener("click", fn);
  return button;
}

function row(t) {
  const li = document.createElement("li");
  li.className = "task" + (t.done ? " done" : "") + (t.high && !t.done ? " important" : "") + (t.archived ? " archived" : "");
  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = t.done;
  check.disabled = !!t.archived;
  check.setAttribute("aria-label", t.text);
  const label = document.createElement("label");
  const title = document.createElement("span");
  title.textContent = t.text;
  label.append(check,title);
  const meta = document.createElement("div");
  meta.className = "task-meta";
  const tag = document.createElement("span");
  tag.className = "chip " + (t.done ? "finished" : t.high ? "urgent" : "");
  tag.textContent = t.done ? "Выполнено" : t.high ? "Важное" : "В работе";
  const flag = action("flag", "Важность: " + t.text, () => {
    t.high = !t.high; save(); render(t, ".flag");
    if (t.high) list.querySelector(".flag:focus")?.closest(".task")?.classList.add("priority-flash");
  }, "flag");
  flag.setAttribute("aria-pressed",String(t.high));
  const edit = action("edit","Изменить: " + t.text,() => open(t,edit),"edit");
  const del = action("trash","Удалить: " + t.text,() => {
    const i = tasks.indexOf(t);
    const neighbor = tasks.slice(i+1).find(matches) ?? tasks.slice(0,i).reverse().find(matches);
    tasks.splice(i,1); save(); render(neighbor,".delete");
    if (!neighbor) buttons.find(b => b.dataset.view === view)?.focus();
    notify("Задача удалена", {task:t,index:i});
  },"delete");
  check.addEventListener("change", () => {
    t.done = check.checked; save(); render(t,'input[type="checkbox"]');
  });
  const archive = action(t.archived ? "restore-task" : "archive-box",
    (t.archived ? "Вернуть из архива: " : "Добавить в архив: ") + t.text, () => {
      const wasArchived = t.archived;
      const next = tasks.find(other => other !== t && matches(other));
      if (wasArchived) delete t.archived; else t.archived = true;
      save();
      render(next, ".archive-task");
      if (!next) buttons.find(b => b.dataset.view === view)?.focus();
      notify(wasArchived ? "Задача возвращена из архива" : "Задача добавлена в архив");
    }, "archive-task");
  const archiveLabel = document.createElement("span");
  archiveLabel.className = "archive-label";
  archiveLabel.textContent = t.archived ? "Вернуть" : "В архив";
  archive.append(archiveLabel);
  meta.append(tag);
  if (!t.archived) meta.append(flag,edit);
  meta.append(archive,del);
  li.append(label,meta);
  return li;
}

function open(task, trigger) {
  edited = task;
  anchor = trigger;
  $("editor-title").textContent = task ? "Изменить задачу" : "Новая задача";
  $("submit-task").textContent = task ? "Сохранить" : "Добавить задачу";
  input.value = task?.text ?? "";
  input.setCustomValidity("");
  priority.checked = task?.high ?? false;
  editor.showModal();
}

function notify(message, undo = null) {
  removed = undo;
  $("message").textContent = message;
  $("undo").hidden = !undo;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 10000 : 3300);
}
function hideToast() { $("toast").hidden = true; removed = null; }
$("undo").addEventListener("click", () => {
  if (!removed) return;
  const {task,index} = removed;
  tasks.splice(index,0,task); save(); render(task,'input[type="checkbox"]');
  notify("Задача возвращена");
});
$("dismiss").addEventListener("click",hideToast);

for (const id of ["new-task", "list-add"]) {
  const trigger = $(id);
  trigger.addEventListener("click", () => open(null,trigger));
}
const sectionLinks = [...document.querySelectorAll(".section-nav a")];
function updateSectionLinks() {
  const current = sectionLinks.find(link => link.hash === location.hash) ?? sectionLinks[0];
  sectionLinks.forEach(link => {
    if (link === current) link.setAttribute("aria-current","location");
    else link.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange", updateSectionLinks);
updateSectionLinks();
document.querySelectorAll("[data-plan-view]").forEach(link => {
  link.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    query.value = "";
    view = link.dataset.planView;
    render();
  });
});
$("close-editor").addEventListener("click",() => editor.close());
$("cancel").addEventListener("click",() => editor.close());
editor.addEventListener("close",() => { if (anchor?.isConnected) anchor.focus(); });
$("task-form").addEventListener("submit",e => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) { input.setCustomValidity("Введи название задачи."); input.reportValidity(); return; }
  const task = edited ?? {done:false};
  task.text = text; task.high = priority.checked;
  if (!edited) { tasks.unshift(task); view = "all"; query.value = ""; }
  save(); editor.close(); render(task,edited ? ".edit" : null);
  notify(edited ? "Изменения сохранены" : "Задача добавлена");
});
input.addEventListener("input",() => input.setCustomValidity(""));
query.addEventListener("input",() => render());
buttons.forEach(b => b.addEventListener("click",() => { view = b.dataset.view; render(); }));
$("demo").addEventListener("click",() => {
  if (tasks.length) return;
  tasks.push(
    {text:"Подготовить макет главной страницы",done:false,high:true},
    {text:"Проверить форму на телефоне",done:false,high:false},
    {text:"Собрать референсы для проекта",done:true,high:false}
  ); save(); render(tasks[0],'input[type="checkbox"]'); notify("Примеры добавлены");
});
render();


// Use the active Clerk identity; never carry a list between accounts.
function showGuestImport() {
  $("copy-guest").hidden = !accountId || FocusSync.guestImported() || !load(guestKey).length;
}
$("copy-guest").addEventListener("click", () => {
  const copied = FocusSync.copyGuest(load(guestKey));
  if (!copied.length) return;
  tasks.unshift(...copied);
  accountBaseline = tasks.map(t => ({...t}));
  showGuestImport();
  render();
  notify("Задачи добавлены в кабинет");
});
document.addEventListener("focus:account", event => {
  const {userId,getToken} = event.detail ?? {};
  const nextId = typeof userId === "string" && /^user_[A-Za-z0-9]+$/.test(userId) && typeof getToken === "function" ? userId : null;
  if (accountId === nextId) return;
  if (editor.open) editor.close();
  hideToast();
  accountId = nextId;
  key = accountId ? guestKey + ".account." + accountId : guestKey;
  $("sync-prompt").hidden = !!accountId;
  $("guest-storage").hidden = !!accountId;
  $("storage-warning").hidden = true;
  query.value = "";
  view = "all";
  accountBaseline = [];
  if (!accountId) {
    FocusSync.setAccount(null);
    tasks = load();
  } else {
    tasks = [];
    FocusSync.setAccount(accountId,getToken,load(), next => {
      if (editor.open || JSON.stringify(next) === JSON.stringify(tasks)) return;
      tasks = next;
      accountBaseline = next.map(t => ({...t}));
      render();
    });
  }
  render();
  showGuestImport();
});
