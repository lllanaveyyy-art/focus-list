"use strict";

const $ = id => document.getElementById(id);
const guestKey = "focus-list.tasks.v1";
let key = guestKey;
let accountId = null, accountBaseline = [];
const list = $("tasks");
const expandTasks = $("tasks-expand");
const defaultTaskLimit = 10;
let expandedTaskList = false, currentTaskListScope = null;
expandTasks.addEventListener("click", () => {
  expandedTaskList = !expandedTaskList;
  render();
  if (!expandedTaskList) expandTasks.scrollIntoView({block:"nearest"});
});
const query = $("query");
const editor = $("editor");
const taskDeleteEditor = $("task-delete-editor");
const input = $("task-input");

function dismissOnBackdrop(dialog) {
  const outside = event => {
    const rect = dialog.getBoundingClientRect();
    return event.target === dialog &&
      (event.clientX < rect.left || event.clientX >= rect.right ||
       event.clientY < rect.top || event.clientY >= rect.bottom);
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", event => {
    pressedOutside = event.isPrimary && event.button === 0 && outside(event);
  });
  dialog.addEventListener("pointercancel", () => { pressedOutside = false; });
  dialog.addEventListener("close", () => { pressedOutside = false; });
  dialog.addEventListener("click", event => {
    const dismiss = pressedOutside && outside(event);
    pressedOutside = false;
    if (dismiss && dialog.open) dialog.close();
  });
}

document.querySelectorAll("dialog").forEach(dismissOnBackdrop);
const buttons = [...document.querySelectorAll("[data-view]")];
const pageNames = {all:"Все задачи", active:"В работе", done:"Выполнено", high:"Важное", archived:"Архив"};
const selectedKeys = new Set();
let batchMode = false, detailSequence = 0;
const openedTasks = new Set();
const descriptionDrafts = new Map();
let ignoreRowClickUntil = 0;
let reorderGesture = null;
const taskByRow = new WeakMap();
let selectedList = "";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const demoMode = document.documentElement.hasAttribute("data-demo-mode");
function demoSeed() {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
  const folder = (n,text,archived=false) => ({id:id(n),kind:"list",text,done:false,archived,created:n});
  const entry = (n,group,text,description,done=false,high=false) => ({
    id:id(n),listId:id(group),text,description,done,high,created:n,rank:n
  });
  return [
    folder(1,"Работа"),folder(2,"Личное"),folder(3,"Готовый проект",true),folder(4,"Выходные",true),
    entry(5,1,"Проверить макет на телефоне","Открой главную на телефоне и проверь, что меню не перекрывает кнопку заказа.\nПрокрути до формы и попробуй заполнить её одной рукой.",false,true),
    entry(6,1,"Собрать идеи для главной","Подбери три примера главных страниц с разной подачей.\nДля каждого выпиши, что стоит взять: заголовок, фото или расположение кнопки.",true),
    entry(7,2,"Запланировать неделю","Выбери три главных дела и разнеси их по разным дням.\nОдин вечер оставь свободным, чтобы неделя не была забита под завязку."),
    entry(8,2,"Собрать сумку на тренировку","Положи в сумку форму, полотенце, воду и наушники.\nПоставь сумку у двери, чтобы утром не искать вещи по квартире."),
    entry(9,3,"Передать финальный макет","Открой финальный макет и проверь, что в нём нет старых комментариев.\nСохрани ссылку на последнюю версию рядом с файлом проекта.",true),
    entry(10,4,"Подвести итоги недели","Выпиши два дела, которые удалось закончить без спешки.\nТо, что ещё актуально, перенеси в план на следующую неделю.",true),
    entry(11,1,"Проверить ссылки перед сдачей","Открой все пункты меню, кнопки и ссылки внизу страницы.\nЕсли какая-то ведёт не туда, запиши её название и правильный адрес."),
    entry(12,2,"Составить список покупок","Проверь, что уже есть в холодильнике и на полках.\nРазбей список на продукты и бытовые мелочи, чтобы не ходить по магазину кругами.",true),
    entry(13,3,"Записать правки по проекту","Собери замечания после первого показа в один список.\nОтдельно отметь, что уже исправлено, а что осталось на потом.",true),
    entry(14,3,"Сложить исходники","Сложи макеты, картинки и экспорт в одну папку.\nДай файлам понятные имена, чтобы не искать нужный вариант по датам.",true),
    entry(15,4,"Разобрать заметки","Перечитай заметки, оставленные на бегу, и выбери стоящие идеи.\nПохожие мысли объедини, а всё устаревшее спокойно вычеркни.",true),
    entry(16,4,"Выбрать фото на выходных","Выбери по одному удачному снимку с каждой прогулки.\nОставь только те кадры, к которым хочется вернуться, а дубли убери.",true)
  ];
}
let tasks = demoMode ? (document.documentElement.hasAttribute("data-demo-preview-home") ? [] : demoSeed()) : load();
const listRecords = () => tasks.filter(t => t.kind === "list");
let archivedFolderIds = new Set();
const inScope = t => t.kind !== "list" && !archivedFolderIds.has(t.listId) && (!selectedList || t.listId === selectedList);
const listedFolders = () => listRecords().filter(t => !!t.archived === (view === "archived"));
const activeLists = () => listRecords().filter(t => !t.archived);
const browsingArchivedFolder = () => view === "archived" && archivedFolderIds.has(selectedList);
const taskKey = task => task.id ?? task;
let arrivalKeys = new Set(), arrivalFolder = "", arrivalTimer;
function clearArrival() {
  clearTimeout(arrivalTimer);
  arrivalKeys.clear(); arrivalFolder = "";
  document.querySelectorAll(".arrival-pulse").forEach(node => node.classList.remove("arrival-pulse"));
}
function prepareArrival(entries, folder = "") {
  clearArrival();
  arrivalKeys = new Set(entries.map(taskKey));
  arrivalFolder = folder;
  if (arrivalKeys.size || arrivalFolder) arrivalTimer = setTimeout(clearArrival,650);
}
function applyArrivalHighlights() {
  for (const row of document.querySelectorAll("#tasks > li, #archive-tasks > li")) {
    const task = taskByRow.get(row);
    if (task && arrivalKeys.has(taskKey(task))) row.classList.add("arrival-pulse");
  }
  if (arrivalFolder) {
    document.querySelectorAll("#folder-tabs button, #archive-tabs button").forEach(tab => {
      if ((tab.dataset.folder ?? tab.dataset.archiveFolder) === arrivalFolder) tab.classList.add("arrival-pulse");
    });
  }
}
function revealArrival(container, entries, fallback) {
  const keys = new Set(entries.map(taskKey));
  const first = [...container.children].find(row => {
    const task = taskByRow.get(row);
    return task && keys.has(taskKey(task));
  });
  const target = first ?? fallback;
  if (target) {
    target.scrollIntoView({behavior:"instant",block:"center",inline:"nearest"});
    const control = first?.querySelector(".task-select:is(button),.archive-task-details summary,.row-options summary") ?? fallback;
    control?.focus({preventScroll:true});
  }
}
function commonActiveFolder(entries) {
  const id = entries[0]?.listId ?? "";
  return id && activeLists().some(t => t.id === id) && entries.every(t => t.listId === id) ? id : "";
}
function showActiveArrival(entries, folder = commonActiveFolder(entries), highlightFolder = false, pulse = entries) {
  selectedList = folder; view = "all"; query.value = "";
  batchMode = false; selectedKeys.clear(); $("bulk-options").open = false;
  archivedFolderIds = new Set(listRecords().filter(t => t.archived).map(t => t.id));
  const ordered = visibleTasks();
  currentTaskListScope = JSON.stringify([selectedList,view]);
  expandedTaskList = ordered.some((t,i) => i >= defaultTaskLimit && entries.includes(t));
  prepareArrival(pulse,highlightFolder ? folder : "");
  render();
  activeFolderTab()?.scrollIntoView({behavior:"instant",block:"nearest",inline:"nearest"});
  revealArrival(list,entries,activeFolderTab());
}
function showArchivedArrival(entries, folder = "") {
  batchMode = false; selectedKeys.clear(); $("bulk-options").open = false;
  query.value = ""; view = "all";
  archiveFolder = folder;
  $("archive").open = true;
  prepareArrival(entries,folder);
  render();
  const tab = [...$("archive-tabs").children].find(t => t.dataset.archiveFolder === archiveFolder);
  tab?.scrollIntoView({behavior:"instant",block:"nearest",inline:"nearest"});
  revealArrival($("archive-tasks"),entries,tab ?? $("archive").querySelector("summary"));
}
let view = "all", archiveFolder = "", edited = null, anchor = null, removed = null, toastTimer;

editor.setAttribute("aria-labelledby","editor-title");

function readGuest() {
  const raw = JSON.parse(localStorage.getItem(guestKey) ?? "[]");
  return Array.isArray(raw) ? {tasks:raw,inbox:{},legacy:true} :
    {tasks:raw?.tasks ?? [],inbox:raw?.inbox ?? {},legacy:false};
}

function cleanTasks(data) {
  return Array.isArray(data) ? data.filter(t => typeof t?.text === "string" && t.text.trim() &&
      typeof t.done === "boolean").map(t => ({text:t.text,done:t.done,high:t.high === true,...(t.archived === true ? {archived:true} : {}), ...(t.kind !== "list" && typeof t.description === "string" && t.description.trim() ? {description:t.description.slice(0,300)} : {}),
        ...(uuid.test(t.id ?? "") ? {id:t.id} : {}), ...(Number.isSafeInteger(t.created) ? {created:t.created} : {}), ...(Number.isSafeInteger(t.rank) && t.rank >= 0 ? {rank:t.rank} : {}),
        ...(t.kind === "list" && uuid.test(t.id ?? "") ? {kind:"list"} : {}), ...(uuid.test(t.listId ?? "") ? {listId:t.listId} : {})})) : [];
}

function load(storageKey = key) {
  try {
    return cleanTasks(storageKey === guestKey ? readGuest().tasks : JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
  } catch { return []; }
}

function reserveGuest(userId) {
  try {
    const data = readGuest();
    const batch = data.inbox[userId];
    const fresh = cleanTasks(data.tasks);
    if (!fresh.length) return batch ?? null;
    const stamp = Date.now();
    const incoming = fresh.map((t,i) => ({...t,id:t.id ?? FocusSync.id(),created:t.created ?? stamp-i}));
    const next = {id:FocusSync.id(), items:[...(batch?.items ?? []),...incoming], legacy:data.legacy || batch?.legacy === true};
    localStorage.setItem(guestKey,JSON.stringify({tasks:[],inbox:{...data.inbox,[userId]:next}}));
    return next;
  } catch {
    $("storage-warning").hidden = false;
    return null;
  }
}

function clearGuestReservation(userId, id) {
  try {
    const data = readGuest();
    if (data.inbox[userId]?.id !== id) return;
    delete data.inbox[userId];
    localStorage.setItem(guestKey,JSON.stringify({tasks:data.tasks,inbox:data.inbox}));
  } catch { /* A saved reservation can be retried without duplicating its IDs. */ }
}

function save() {
  if (demoMode) return;
  if (accountId) {
    tasks.forEach((t,i) => { if (!t.id) { t.id = FocusSync.id(); t.created = Date.now()-i; } });
    FocusSync.save(accountBaseline,tasks);
    accountBaseline = tasks.map(t => ({...t}));
    return;
  }
  try {
    const guest = readGuest();
    localStorage.setItem(guestKey, JSON.stringify({tasks,inbox:guest.inbox}));
    $("storage-warning").hidden = true;
  } catch { $("storage-warning").hidden = false; }
}

function matches(t) {
  if (t.kind === "list") return false;
  if (view !== "archived" && !inScope(t)) return false;
  const filter = view === "archived"
    ? (selectedList ? t.listId === selectedList && archivedFolderIds.has(selectedList) : !!t.archived && !archivedFolderIds.has(t.listId))
    : !t.archived && {all:true, active:!t.done, done:t.done, high:t.high}[view];
  return filter && t.text.toLocaleLowerCase("ru").includes(query.value.trim().toLocaleLowerCase("ru"));
}

function summary() {
  const scoped = tasks.filter(inScope);
  const current = view === "archived"
    ? tasks.filter(t => t.kind !== "list" && (selectedList ? t.listId === selectedList :
      t.archived || archivedFolderIds.has(t.listId)))
    : scoped.filter(t => !t.archived);
  const total = current.length;
  const done = current.filter(t => t.done).length;
  const active = current.filter(t => !t.done).length;
  const progressTotal = active + done;
  const high = current.filter(t => t.high).length;
  const pct = progressTotal ? Math.round(done / progressTotal * 100) : 0;
  const counts = {"count-all":total, total:progressTotal,
    "count-active":active, "active-total":active,
    "count-done":done, "done-total":done, "count-high":high,
    "count-archived":scoped.filter(t => t.archived).length + (selectedList ? 0 : archivedFolderIds.size)};
  Object.entries(counts).forEach(([id,n]) => { $(id).textContent = n; });
  $("percent").textContent = pct + "%";
  $("dial").style.setProperty("--progress", pct + "%");
  $("list-title").hidden = view === "all";
  $("list-title").textContent = view === "all" ? "" : (browsingArchivedFolder() ? listRecords().find(t => t.id === selectedList)?.text : null) ?? pageNames[view];
  buttons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
}

function updateSelection() {
  const visible = new Set((browsingArchivedFolder() ? [] : tasks.filter(matches)).map(taskKey));
  for (const key of selectedKeys) if (!visible.has(key)) selectedKeys.delete(key);
  $("select-all").checked = visible.size > 0 && selectedKeys.size === visible.size;
  $("select-all").indeterminate = selectedKeys.size > 0 && selectedKeys.size < visible.size;
  const batch = tasks.filter(t => matches(t) && selectedKeys.has(taskKey(t)));
  $("selection-archive").hidden = view === "done" && batch.every(t => t.archived);
  $("selection-bar").hidden = !batchMode;
  $("bulk-options").hidden = selectedKeys.size === 0;
  $("selection-count").textContent = selectedKeys.size ? "Выбрано: " + selectedKeys.size : "";
  $("selection-archive").setAttribute("aria-label", view === "archived" ? "Вернуть выбранные из архива" : "Добавить выбранные в архив");
  $("selection-archive").querySelector("use").setAttribute("href", view === "archived" ? "#restore-task" : "#archive-box");
  $("selection-archive").querySelector("span").textContent = view === "archived" ? "Вернуть из архива" : "В архив";
  $("selection-move").hidden = view === "archived";
  $("selection-important").hidden = batch.every(t => t.high);
  $("selection-unimportant").hidden = batch.every(t => !t.high);
}
const newFolderChoice = "new-folder";
function configureNewFolder(picker, focus = false) {
  const field = $(picker.id + "-name");
  const show = picker.value === newFolderChoice;
  $(picker.id + "-new").hidden = !show;
  field.disabled = !show;
  field.required = show;
  field.setCustomValidity("");
  if (show && focus) field.focus();
}
function resolveFolderChoice(picker) {
  const value = picker.value;
  if (value !== newFolderChoice) return !value || activeLists().some(t => t.id === value) ? value : null;
  const field = $(picker.id + "-name");
  const name = field.value.trim();
  if (!name || listRecords().some(t => t.text.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"))) {
    field.setCustomValidity(name ? "Папка с таким названием уже есть." : "Введи название папки.");
    field.reportValidity(); return null;
  }
  const id = FocusSync.id();
  tasks.push({id,text:name,kind:"list",done:false,high:false,created:Date.now()});
  return id;
}
for (const id of ["task-list-picker","move-picker"]) {
  $(id).addEventListener("change", () => configureNewFolder($(id),true));
  $(id+"-name").addEventListener("input", () => $(id+"-name").setCustomValidity(""));
}
function fillListPicker(picker, empty, value) {
  const values = [["",empty], ...activeLists().map(t => [t.id,t.text]), [newFolderChoice,"＋ Новая папка"]];
  picker.replaceChildren(...values.map(([id,name]) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = name;
    return opt;
  }));
  picker.value = values.some(([id]) => id !== newFolderChoice && id === value) ? value : "";
  $(picker.id + "-name").value = "";
  configureNewFolder(picker);
}
const compareTasks = (a,b) => {
  if (a.rank == null && b.rank == null) return Number(b.high)-Number(a.high);
  if (a.rank == null || b.rank == null) return a.rank == null ? -1 : 1;
  return a.rank-b.rank || (a.id ?? "").localeCompare(b.id ?? "");
};
const visibleTasks = () => tasks.filter(matches).sort(compareTasks);
function moveTaskInOrder(from,to) {
  const visible = visibleTasks();
  if (from === to || !visible.includes(from) || !visible.includes(to)) return false;
  const original = new Set(visible), source = visible.indexOf(from), target = visible.indexOf(to);
  visible.splice(source,1);
  visible.splice(target,0,from);
  let index = 0;
  const ordered = tasks.filter(t => t.kind !== "list").sort(compareTasks)
    .map(task => original.has(task) ? visible[index++] : task);
  ordered.forEach((task, rank) => { task.rank = rank; });
  save(); render(from, ".task-select");
  notify("Порядок задач сохранён");
  return true;
}
function render(focusTask, focusControl) {
  cancelReorder();
  archivedFolderIds = new Set(listRecords().filter(t => t.archived).map(t => t.id));
  if (descriptionDrafts.size || openedTasks.size) {
    const present = new Set(tasks.map(taskKey));
    for (const id of descriptionDrafts.keys()) if (!present.has(id)) descriptionDrafts.delete(id);
    for (const id of openedTasks) if (!present.has(id)) openedTasks.delete(id);
  }
  if (selectedList && !listedFolders().some(t => t.id === selectedList)) selectedList = "";
  const archivingView = view === "archived";
  const manageFolder = !!selectedList && !archivingView;
  const restoreFolder = browsingArchivedFolder();

  $("task-list").setAttribute("aria-label", archivingView ? "Архив" : "Задачи");
  $("folder-tabs").setAttribute("aria-label", archivingView ? "Архивные папки" : "Папки задач");
  $("filter-options").hidden = archivingView;
  $("filter-trigger").classList.toggle("filter-active", view !== "all");
  $("list-options").hidden = !manageFolder;
  if (!manageFolder) $("list-options").open = false;
  $("rename-list").hidden = !manageFolder;
  $("archive-folder").hidden = !manageFolder;
  $("remove-list").hidden = !manageFolder;
  $("restore-folder").hidden = !restoreFolder;
  renderFolders();
  const found = visibleTasks();
  if (!found.length || browsingArchivedFolder()) {batchMode = false; selectedKeys.clear();}
  const taskListScope = JSON.stringify([selectedList,view]);
  if (currentTaskListScope !== taskListScope) {
    currentTaskListScope = taskListScope;
    expandedTaskList = false;
  }
  const canCollapse = !archivingView && !batchMode && !query.value.trim() && found.length > defaultTaskLimit;
  expandTasks.hidden = !canCollapse;
  expandTasks.setAttribute("aria-expanded", String(canCollapse && expandedTaskList));
  expandTasks.textContent = expandedTaskList ? "Свернуть" : "Открыть все";
  const rendered = canCollapse && !expandedTaskList ? found.slice(0,defaultTaskLimit) : found;
  list.replaceChildren(...rendered.map(row));
  updateSelection();
  summary();
  $("search-toggle").classList.toggle("has-query", Boolean(query.value.trim()));
  $("search-clear").hidden = !query.value;
  renderArchive();
  $("empty").hidden = found.length > 0 || (archivingView && !selectedList && archivedFolderIds.size > 0);
  $("list-add").hidden = view === "archived";
  const copy = query.value.trim() ? ["Совпадений нет", "Попробуй другой запрос."] :
    view === "all" ? ["Пока нет задач", "Добавь своё дело или попробуй на примерах."] :
    view === "archived" ? (restoreFolder ? ["Папка пустая", "В ней нет задач."] : ["Архив пуст", "Здесь будут архивные папки и задачи."]) :
    view === "high" ? ["Нет важных задач", "Пометь задачу флажком, чтобы увидеть её здесь."] :
    view === "active" ? ["Нет задач в работе", "Новые и незавершённые задачи появятся здесь."] :
    ["Пока ничего не выполнено", "Отмеченные задачи появятся здесь."];
  $("empty-title").textContent = copy[0];
  $("empty-description").textContent = copy[1];
  applyArrivalHighlights();
  if (focusTask && focusControl) {
    const newRow = list.children[rendered.indexOf(focusTask)];
    (newRow?.querySelector(focusControl) ?? $("filter-trigger")).focus();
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
  taskByRow.set(li,t);
  li.className = "task" + (t.done ? " done" : "") + (t.high && !t.done ? " important" : "") + (t.archived ? " archived" : "");
  const select = document.createElement("button");
  select.type = "button";
  select.className = "task-select";
  select.textContent = t.text;
  const readOnly = browsingArchivedFolder();
  const detail = document.createElement("div");
  detail.className = "task-details";
  detail.id = "task-detail-" + ++detailSequence;
  const detailKey = taskKey(t);
  if (readOnly) {
    if (t.description) {
      const paragraph = document.createElement("p"); paragraph.textContent = t.description; detail.append(paragraph);
    }
  } else {
    const editDescription = document.createElement("button");
    editDescription.type = "button";
    editDescription.className = "task-detail-edit";
    editDescription.textContent = t.description || "Добавить описание";
    editDescription.title = t.description ? "Изменить описание" : "Добавить описание";
    if (t.description) editDescription.setAttribute("aria-label", "Изменить описание. " + t.description);
    else editDescription.classList.add("task-detail-add");
    const editForm = document.createElement("form"); editForm.className = "task-description-form";
    const field = document.createElement("textarea");
    field.className = "task-description-input"; field.rows = 3; field.maxLength = 300;
    field.setAttribute("aria-label", "Описание задачи");
    const actions = document.createElement("div"); actions.className = "task-description-actions";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "secondary"; cancel.textContent = "Отмена";
    const saveButton = document.createElement("button"); saveButton.type = "submit"; saveButton.className = "primary"; saveButton.textContent = "Сохранить";
    actions.append(cancel,saveButton); editForm.append(field,actions);
    function updateEditor() {
      const draft = descriptionDrafts.get(detailKey);
      editForm.hidden = draft === undefined; editDescription.hidden = draft !== undefined;
      if (draft !== undefined && field.value !== draft) field.value = draft;
    }
    editDescription.addEventListener("click", () => {
      descriptionDrafts.set(detailKey,t.description ?? ""); updateEditor(); field.focus();
    });
    field.addEventListener("input", () => descriptionDrafts.set(detailKey, field.value));
    function cancelEdit() {descriptionDrafts.delete(detailKey); updateEditor(); editDescription.focus();}
    cancel.addEventListener("click", cancelEdit);
    editForm.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); cancelEdit();
    });
    editForm.addEventListener("submit", event => {
      event.preventDefault();
      const description = field.value.trim();
      if (description === (t.description ?? "")) return cancelEdit();
      descriptionDrafts.delete(detailKey);
      t.description = description || null;
      save(); render(t, ".task-detail-edit"); notify("Описание сохранено");
    });
    updateEditor();
    detail.append(editDescription,editForm);
  }
  const expandable = Boolean(t.description) || !readOnly;
  function paintDetail() {
    const expanded = expandable && !batchMode && openedTasks.has(detailKey);
    detail.hidden = !expanded;
    if (!batchMode && expandable) {
      select.setAttribute("aria-expanded", String(expanded));
      select.setAttribute("aria-controls", detail.id);
    }
  }
  function activate(event) {
    if (event.detail !== 0 && Date.now() < ignoreRowClickUntil) return;
    if (batchMode && !readOnly) {
      const key = taskKey(t);
      if (selectedKeys.has(key)) selectedKeys.delete(key); else selectedKeys.add(key);
      render(t, ".task-select");
    } else if (expandable) {
      if (openedTasks.has(detailKey)) openedTasks.delete(detailKey);
      else openedTasks.add(detailKey);
      paintDetail();
    }
  }
  select.setAttribute("aria-label", (batchMode ? "Выбрать задачу: " : "Описание задачи: ") + t.text);
  select.addEventListener("click", activate);
  paintDetail();
  function reflectSelection() {
    const pressed = selectedKeys.has(taskKey(t));
    li.classList.toggle("selected", pressed);
    if (batchMode) select.setAttribute("aria-pressed", String(pressed));
  }
  reflectSelection();
  const meta = document.createElement("div");
  meta.className = "task-meta";
  const tag = document.createElement("span");
  tag.className = "chip " + (t.done ? "finished" : t.high ? "urgent" : "");
  tag.textContent = t.done ? "Выполнено" : t.high ? "Важное" : "В работе";
  if (browsingArchivedFolder()) {
    const label = document.createElement("span");
    label.className = "task-select";
    label.textContent = t.text;
    meta.append(tag);
    li.append(expandable ? select : label,meta,detail);
    return li;
  }
  const flag = action("flag", "Важность: " + t.text, () => {
    t.high = !t.high; save(); render(t, ".row-options summary");
    if (t.high) list.querySelector(".row-options summary:focus")?.closest(".task")?.classList.add("priority-flash");
  }, "flag");
  flag.setAttribute("aria-pressed",String(t.high));
  const edit = action("edit","Изменить: " + t.text,() => open(t,more),"edit");
  const del = action("trash",(t.archived ? "Удалить насовсем: " : "Удалить: ") + t.text,() => {
    if (t.archived) return confirmTaskRemoval([t],more);
    if (!tasks.includes(t)) return;
    sendTasksToArchive([t]);
    showArchivedArrival([t]);
    notify("Задача перемещена в архив");
  },"delete");
  select.addEventListener("keydown", event => {
    if (!event.altKey || !["ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const rows=visibleTasks(), target=rows[rows.indexOf(t)+(event.key==="ArrowUp"?-1:1)];
    if (target) moveTaskInOrder(t,target);
  });
  li.addEventListener("click", event => {
    if (event.target.closest("button,a,summary,input,select,details,.task-details")) return;
    activate(event);
  });
  const complete = action(t.done ? "restore-task" : "check", (t.done ? "Вернуть в работу: " : "Выполнить: ") + t.text, () => {
    selectedKeys.delete(taskKey(t));
    const wasArchived = t.archived;
    t.done = !t.done;
    if (!t.done) delete t.archived;
    save();
    if (wasArchived && !t.archived) showActiveArrival([t]);
    else render(t, ".complete-task");
    notify(t.done ? "Задача выполнена" : "Задача снова в работе");
  }, "complete-task");
  complete.setAttribute("aria-pressed", String(t.done));
  const archive = action(t.archived ? "restore-task" : "archive-box",
    (t.archived ? "Вернуть из архива: " : "Добавить в архив: ") + t.text, () => {
      const wasArchived = t.archived;
      selectedKeys.delete(taskKey(t));
      if (wasArchived) delete t.archived; else t.archived = true;
      save();
      if (wasArchived) showActiveArrival([t]); else showArchivedArrival([t]);
      notify(wasArchived ? "Задача возвращена из архива" : "Задача добавлена в архив");
    }, "archive-task");
  meta.append(tag);
  if (!t.archived || t.done) meta.append(complete);
  const options = document.createElement("details");
  options.className = "options row-options";
  const more = document.createElement("summary");
  more.title = "Действия с задачей";
  more.setAttribute("aria-label", "Действия с задачей: " + t.text);
  more.append(icon("more"));
  const panel = document.createElement("div");
  panel.className = "option-panel";
  const move = action("grid","Переместить в папку: " + t.text,() => openMove([t],more),"move-task");
  const actions = t.archived ? [...(t.done ? [[complete,"Вернуть в работу"]] : []),[archive,"Вернуть из архива"],[del,"Удалить насовсем"]] :
    [[flag,t.high ? "Убрать важность" : "Отметить важной"],[move,"Переместить в папку"],[edit,"Изменить"],[archive,"В архив"],[del,"Удалить"]];
  if (batchMode) {
    const batch = tasks.filter(item => matches(item) && selectedKeys.has(taskKey(item)));
    actions.length = 0;
    // In selection mode, a menu on a selected row is the batch menu.
    // Unselected rows cannot accidentally run a single-task operation.
    if (selectedKeys.has(taskKey(t))) {
      more.title = "Действия с выбранными задачами (" + batch.length + ")";
      more.setAttribute("aria-label", more.title);
      const bulkAction = (source, caption, handler) => {
        const button = action("grid",caption,handler);
        button.replaceChildren($(source).querySelector("svg").cloneNode(true));
        if (source === "selection-delete") button.classList.add("delete");
        actions.push([button,caption]);
      };
      if (batch.some(item => !item.high))
        bulkAction("selection-important","Отметить важными",() => setSelectedImportance(true));
      if (batch.some(item => item.high))
        bulkAction("selection-unimportant","Снять важность",() => setSelectedImportance(false));
      if (view !== "archived")
        bulkAction("selection-move","Переместить в папку",() => openMove(chosenTasks(),more));
      bulkAction("selection-archive",view === "archived" ? "Вернуть из архива" : "В архив",archiveSelected);
      bulkAction("selection-delete",view === "archived" ? "Удалить насовсем" : "Удалить",() => deleteSelected(more));
    } else {
      options.style.visibility = "hidden";
      more.tabIndex = -1;
      options.setAttribute("aria-hidden","true");
    }
  } else {
    const choose = action("check","Выбрать: " + t.text, () => {
      batchMode = true; selectedKeys.clear(); selectedKeys.add(taskKey(t));
      render(t, ".task-select");
    },"select-task-action");
    actions.unshift([choose,"Выбрать"]);
  }
  for (const [btn,title] of actions) {
    const name = document.createElement("span");
    name.textContent = title;
    btn.append(name);
    btn.addEventListener("click", () => { options.open = false; });
    panel.append(btn);
  }
  options.append(more,panel);
  meta.append(options);
  li.append(select,meta,detail);
  return li;
}

function open(task, trigger) {
  edited = task;
  anchor = trigger;
  $("editor-title").textContent = task ? "Изменить задачу" : "Новая задача";
  $("submit-task").textContent = task ? "Сохранить" : "Добавить задачу";
  input.value = task?.text ?? "";
  $("task-description").value = task?.description ?? "";
  input.setCustomValidity("");
  fillListPicker($("task-list-picker"), "Без папки", task ? task.listId ?? "" : selectedList);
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
  const entries = Array.isArray(removed) ? removed : [removed];
  for (const {task,index} of entries) tasks.splice(index,0,task);
  save(); render(entries[0].task,".task-select");
  notify(entries.length === 1 ? "Задача возвращена" : "Задачи возвращены");
});
function finishBulk() {
  batchMode = false;
  $("bulk-options").open = false;
  selectedKeys.clear();
  render();
  const focus = list.querySelector(".task-select") ?? $("filter-trigger");
  focus?.focus();
}
$("select-all").addEventListener("change", () => {
  selectedKeys.clear();
  if ($("select-all").checked) tasks.filter(matches).forEach(task => selectedKeys.add(taskKey(task)));
  render();
});
$("selection-clear").addEventListener("click", () => {
  batchMode = false; finishBulk();
});
const chosenTasks = () => tasks.filter(t => matches(t) && selectedKeys.has(taskKey(t)));
function setSelectedImportance(value) {
  const batch = chosenTasks();
  if (!batch.length) return;
  batch.forEach(t => { t.high = value; });
  save(); finishBulk();
  notify((value ? "Отмечено важными: " : "Важность снята: ") + batch.length);
}
for (const [button,value] of [["selection-important",true],["selection-unimportant",false]]) {
  $(button).addEventListener("click",() => setSelectedImportance(value));
}
const moveEditor = $("move-editor");
let moving = [], moveAnchor;
function openMove(batch, trigger) {
  batch = batch.filter(t => !isTaskInArchive(t) && t.kind !== "list");
  if (!batch.length) return;
  moving = batch.map(taskKey);
  moveAnchor = trigger;
  $("bulk-options").open = false;
  fillListPicker($("move-picker"), "Без папки", batch.every(t => t.listId === batch[0].listId) ? batch[0].listId ?? "" : "");
  moveEditor.showModal();
}
$("selection-move").addEventListener("click", () => openMove(chosenTasks(),$("bulk-options").querySelector("summary")));
$("cancel-move").addEventListener("click", () => moveEditor.close());
moveEditor.addEventListener("close", () => { if (moveAnchor?.isConnected) moveAnchor.focus(); moving = []; });
function commitTaskMove() {
  if (!moveEditor.open) return;
  const batch = tasks.filter(t => moving.includes(taskKey(t)) && t.kind !== "list" && !isTaskInArchive(t));
  if (!batch.length) return moveEditor.close();
  const dest = resolveFolderChoice($("move-picker"));
  if (dest === null) return;
  const moved = batch.filter(t => (t.listId ?? "") !== dest);
  for (const t of moved) t.listId = dest || null;
  if (moved.length) save();
  moving = [];
  moveEditor.close();
  showActiveArrival(batch,dest,false,moved);
  notify(moved.length ? "Перемещено задач: " + moved.length :
    (batch.length === 1 ? "Задача уже в выбранной папке" : "Задачи уже в выбранной папке"));
}
$("confirm-move").addEventListener("click", commitTaskMove);
$("move-form").addEventListener("submit", event => { event.preventDefault(); commitTaskMove(); });
function deleteSelected(anchor) {
  const entries = tasks.map((task,index) => ({task,index}))
    .filter(({task}) => matches(task) && selectedKeys.has(taskKey(task)));
  if (!entries.length) return;
  const selected = entries.map(({task}) => task);
  if (view === "archived") {
    $("bulk-options").open = false;
    return confirmTaskRemoval(selected,anchor);
  }
  sendTasksToArchive(selected);
  showArchivedArrival(selected);
  notify("Перемещено в архив: " + selected.length);
}
$("selection-delete").addEventListener("click",() => deleteSelected($("bulk-options").querySelector("summary")));
function archiveSelected() {
  if (browsingArchivedFolder()) return;
  const restoring = view === "archived";
  const entries = tasks.filter(task => matches(task) && selectedKeys.has(taskKey(task)) && !!task.archived === restoring);
  if (!entries.length) return;
  for (const task of entries) {
    if (restoring) delete task.archived; else task.archived = true;
  }
  save();
  if (restoring) showActiveArrival(entries); else showArchivedArrival(entries);
  notify((restoring ? "Возвращено задач: " : "В архиве: ") + entries.length);
}
$("selection-archive").addEventListener("click",archiveSelected);
$("dismiss").addEventListener("click",hideToast);

$("list-add").addEventListener("click", event => open(null,event.currentTarget));
$("close-editor").addEventListener("click",() => editor.close());
$("cancel").addEventListener("click",() => editor.close());
editor.addEventListener("close",() => { if (anchor?.isConnected) anchor.focus(); });
$("task-form").addEventListener("submit",e => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) { input.setCustomValidity("Введи название задачи."); input.reportValidity(); return; }
  const picker = $("task-list-picker");
  const createsFolder = picker.value === newFolderChoice;
  const assignedList = resolveFolderChoice(picker);
  if (assignedList === null) return;
  const task = edited ?? {done:false,high:false};
  const previousList = task.listId ?? "";
  task.text = text;
  const description = $("task-description").value.trim();
  if (description || task.description) task.description = description || null;
  if (assignedList) task.listId = assignedList;
  else if (task.listId) task.listId = null;
  if (!edited) { tasks.unshift(task); if (view === "archived") { selectedList = ""; if (location.hash === "#archive") location.hash = "task-list"; } view = "all"; query.value = ""; }
  if (createsFolder) { selectedList = assignedList; view = "all"; query.value = ""; selectedKeys.clear(); }
  save(); editor.close();
  if (edited && previousList !== assignedList) showActiveArrival([task],assignedList);
  else render(task,edited ? ".row-options summary" : null);
  notify(edited ? "Изменения сохранены" : "Задача добавлена");
});
const listEditor = $("list-editor");
dismissOnBackdrop(listEditor);
const listName = $("list-name");
const deleteListEditor = $("delete-list-editor");
let editingListId = "", deletingListId = "";
function openListEditor(record) {
  editingListId = record?.id ?? "";
  $("list-options").open = false;
  $("list-editor-title").textContent = record ? "Переименовать папку" : "Новая папка";
  $("list-submit").textContent = record ? "Сохранить" : "Создать";
  listName.value = record?.text ?? "";
  listName.setCustomValidity("");
  listEditor.showModal();
}
document.addEventListener("click", event => {
  const current = event.target.closest?.("details.options");
  document.querySelectorAll("details.options[open]").forEach(option => {
    if (option !== current && !option.contains(event.target)) option.open = false;
  });
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const current = event.target.closest?.("details.options[open]");
  if (!current) return;
  current.open = false;
  current.querySelector("summary")?.focus();
  event.preventDefault();
});
$("rename-list").addEventListener("click", () => {
  const record = listRecords().find(t => t.id === selectedList);
  if (record) openListEditor(record);
});
$("archive-folder").addEventListener("click", () => {
  const folder = activeLists().find(t => t.id === selectedList);
  if (!folder) return;
  folder.archived = true;
  save();
  showArchivedArrival(tasks.filter(t => t.kind !== "list" && t.listId === folder.id),folder.id);
  notify("Папка и её задачи в архиве");
});
$("restore-folder").addEventListener("click", () => {
  const folder = listRecords().find(t => t.id === selectedList && t.archived);
  if (!folder) return;
  delete folder.archived;
  save();
  showActiveArrival(tasks.filter(t => t.kind !== "list" && t.listId === folder.id && !t.archived),folder.id,true);
  notify("Папка и её задачи восстановлены");
});
$("remove-list").addEventListener("click", () => {
  const folder = activeLists().find(t => t.id === selectedList);
  if (!folder) return;
  folder.archived = true;
  $("list-options").open = false;
  save();
  showArchivedArrival(tasks.filter(t => t.kind !== "list" && t.listId === folder.id),folder.id);
  notify("Папка и её задачи перемещены в архив");
});
$("archive-delete-folder").addEventListener("click", () => {
  const record = listRecords().find(t => t.id === archiveFolder && t.archived);
  if (!record) return;
  $("archive-folder-actions").open = false;
  deletingListId = record.id;
  const count = tasks.filter(task => task.kind !== "list" && task.listId === record.id).length;
  $("delete-list-note").textContent = "Папка «" + record.text + "» и все её задачи (" + count + ") будут удалены насовсем. Восстановить их не получится.";
  deleteListEditor.showModal();
});
$("cancel-delete-list").addEventListener("click", () => deleteListEditor.close());
deleteListEditor.addEventListener("close", () => { deletingListId = ""; });
function deleteArchivedFolder() {
  const id = deletingListId;
  if (!id || !listRecords().some(t => t.id === id && t.archived)) return deleteListEditor.close();
  tasks = tasks.filter(t => t.id !== id && t.listId !== id);
  archiveFolder = "";
  save(); deleteListEditor.close(); render();
  ($("archive-tabs").firstElementChild ?? $("archive").querySelector("summary"))?.focus({preventScroll:true});
  notify("Папка и её задачи удалены насовсем");
}
$("confirm-delete-list").addEventListener("click", deleteArchivedFolder);
$("delete-list-form").addEventListener("submit", event => { event.preventDefault(); deleteArchivedFolder(); });
$("close-list").addEventListener("click", () => listEditor.close());
$("cancel-list").addEventListener("click", () => listEditor.close());
listName.addEventListener("input", () => listName.setCustomValidity(""));
$("list-form").addEventListener("submit", event => {
  event.preventDefault();
  const text = listName.value.trim();
  if (!text || listRecords().some(t => t.id !== editingListId && t.text.toLocaleLowerCase("ru") === text.toLocaleLowerCase("ru"))) {
    listName.setCustomValidity(text ? "Папка с таким названием уже есть." : "Введите название папки.");
    listName.reportValidity(); return;
  }
  const existing = listRecords().find(t => t.id === editingListId);
  const id = existing?.id ?? FocusSync.id();
  if (existing) existing.text = text;
  else tasks.push({id,text,kind:"list",done:false,high:false,created:Date.now()});
  selectedList = id; selectedKeys.clear(); query.value = ""; view = "all";
  save(); listEditor.close(); render(); activeFolderTab()?.focus(); notify(existing ? "Папка переименована" : "Папка создана");
});
input.addEventListener("input",() => input.setCustomValidity(""));
query.addEventListener("input",() => render());
query.addEventListener("search",() => render());
function setSearchOpen(open, returnFocus = false) {
  $("search-popover").hidden = !open;
  $("search-toggle").setAttribute("aria-expanded", String(open));
  if (open) query.focus();
  else if (returnFocus) $("search-toggle").focus();
}
$("search-toggle").addEventListener("click", () => setSearchOpen($("search-popover").hidden, true));
$("search-popover").addEventListener("submit", event => {event.preventDefault(); setSearchOpen(false,true);});
$("search-clear").addEventListener("click", () => {query.value = ""; render(); query.focus();});
$("header-search").addEventListener("keydown", event => {
  if (event.key !== "Escape" || $("search-popover").hidden) return;
  event.preventDefault(); setSearchOpen(false,true);
});
document.addEventListener("pointerdown", event => {
  if (!$("search-popover").hidden && !$("header-search").contains(event.target)) setSearchOpen(false);
});
function isTaskInArchive(task) {
  return task.kind !== "list" && (task.archived === true ||
    tasks.some(folder => folder.kind === "list" && folder.id === task.listId && folder.archived));
}
function sendTasksToArchive(entries) {
  for (const task of entries) {
    if (!tasks.includes(task) || task.kind === "list") continue;
    task.archived = true;
    selectedKeys.delete(taskKey(task));
  }
  save();
}
let pendingTaskRemoval = null;
function confirmTaskRemoval(entries, anchor) {
  const keys = new Set(entries.filter(task => tasks.includes(task) && isTaskInArchive(task)).map(taskKey));
  if (!keys.size || taskDeleteEditor.open) return;
  pendingTaskRemoval = {keys,anchor,accountId};
  $("task-delete-note").textContent = keys.size === 1 ? "Эту задачу больше нельзя будет восстановить." :
    "Задач будет удалено: " + keys.size + ". Восстановить их не получится.";
  taskDeleteEditor.showModal();
}
$("task-delete-cancel").addEventListener("click", () => taskDeleteEditor.close());
taskDeleteEditor.addEventListener("close", () => {
  const anchor = pendingTaskRemoval?.anchor;
  pendingTaskRemoval = null;
  if (anchor?.isConnected) anchor.focus();
});
function deleteArchivedTasks() {
  const request = pendingTaskRemoval;
  if (!request || request.accountId !== accountId) return taskDeleteEditor.close();
  const entries = tasks.filter(task => request.keys.has(taskKey(task)) && isTaskInArchive(task));
  if (!entries.length) return taskDeleteEditor.close();
  const deleting = new Set(entries);
  tasks = tasks.filter(task => !deleting.has(task));
  for (const id of request.keys) selectedKeys.delete(id);
  pendingTaskRemoval = null;
  taskDeleteEditor.close();
  save();
  if (batchMode) finishBulk(); else {
    render();
    $("archive").querySelector("summary")?.focus({preventScroll:true});
  }
  notify(entries.length === 1 ? "Задача удалена насовсем" : "Удалено насовсем: " + entries.length);
}
$("confirm-delete-task").addEventListener("click", deleteArchivedTasks);
$("task-delete-form").addEventListener("submit", event => { event.preventDefault(); deleteArchivedTasks(); });

function enterArchive() {
  $("filter-options").open = false;
  const section = $("archive");
  section.open = true; renderArchive();
  section.scrollIntoView({block:"start"});
  section.querySelector("summary").focus({preventScroll:true});
}
$("archive-nav").addEventListener("click", event => {
  event.preventDefault();
  enterArchive();
});
window.addEventListener("hashchange", () => { if (location.hash === "#archive") enterArchive(); });
function renderArchive() {
  const section = $("archive");
  if (!section.open) return;
  const folders = listRecords().filter(t => t.archived);
  if (archiveFolder && !folders.some(t => t.id === archiveFolder)) archiveFolder = "";
  const tabList = $("archive-tabs");
  if (demoMode && !archiveFolder && folders.length) archiveFolder = folders[0].id;
  const tabs = [...(demoMode ? [] : [["","Все"]]), ...folders.map(t => [t.id,t.text])];
  tabList.replaceChildren(...tabs.map(([id,name]) => {
    const tab = document.createElement("button"); tab.type = "button"; tab.textContent = name;
    tab.dataset.archiveFolder = id;
    tab.setAttribute("aria-pressed", String(id === archiveFolder));
    tab.addEventListener("click", () => {
      archiveFolder = id; renderArchive();
      [...tabList.children].find(item => item.dataset.archiveFolder === id)?.focus();
    });
    return tab;
  }));
  const folderMenu = $("archive-folder-actions");
  if (folderMenu.dataset.folder !== archiveFolder) folderMenu.open = false;
  folderMenu.dataset.folder = archiveFolder;
  folderMenu.hidden = !archiveFolder;
  const entries = tasks.filter(t => t.kind !== "list" && (archiveFolder ? t.listId === archiveFolder :
    t.archived && !archivedFolderIds.has(t.listId))).sort(compareTasks);
  $("archive-empty").hidden = !!entries.length;
  $("archive-empty").textContent = archiveFolder ? "В этой папке нет задач." : folders.length ?
    "Выбери папку, чтобы посмотреть её задачи." : "Пока здесь ничего нет.";
  const makeArchivedRow = task => {
    const li = document.createElement("li"); taskByRow.set(li,task); li.className = "task archived" + (task.done ? " done" : "");
    const label = document.createElement("span"); label.className = "task-select"; label.textContent = task.text;
    if (task.description) {
      const disclosure = document.createElement("details"); disclosure.className = "archive-task-details";
      const title = document.createElement("summary"); title.textContent = task.text;
      const note = document.createElement("p"); note.textContent = task.description;
      disclosure.append(title,note); li.append(disclosure);
    } else li.append(label);
    if (isTaskInArchive(task)) {
      const options = document.createElement("details"); options.className = "options row-options";
      const more = document.createElement("summary"); more.setAttribute("aria-label","Действия с задачей: " + task.text); more.append(icon("more"));
      const panel = document.createElement("div"); panel.className = "option-panel";
      const restore = action("restore-task","Вернуть из архива: " + task.text, () => {
        if (archivedFolderIds.has(task.listId)) task.listId = null;
        delete task.archived; save(); showActiveArrival([task]); notify("Задача возвращена из архива");
      });
      const del = action("trash","Удалить насовсем: " + task.text, () => {options.open = false; confirmTaskRemoval([task],more);});
      const actions = [[restore,"Вернуть из архива"],[del,"Удалить насовсем"]];
      for (const [button,caption] of actions) {
        const text = document.createElement("span"); text.textContent = caption; button.append(text); panel.append(button);
      }
      options.append(more,panel); li.append(options);
    }
    return li;
  };
  const rows = entries.map(makeArchivedRow);
  if (demoMode && archiveFolder) {
    const loose = tasks.filter(t => t.kind !== "list" && t.archived &&
      !archivedFolderIds.has(t.listId)).sort(compareTasks);
    if (loose.length) {
      const heading = document.createElement("li");
      heading.className = "muted";
      heading.textContent = "Отдельные задачи";
      $("archive-empty").hidden = true;
      rows.push(heading,...loose.map(makeArchivedRow));
    }
  }
  $("archive-tasks").replaceChildren(...rows);
  applyArrivalHighlights();
}
$("archive").addEventListener("toggle", renderArchive);
$("archive-restore-folder").addEventListener("click", () => {
  const folder = listRecords().find(t => t.id === archiveFolder && t.archived);
  if (!folder) return;
  $("archive-folder-actions").open = false;
  delete folder.archived; archiveFolder = "";
  save();
  showActiveArrival(tasks.filter(t => t.kind !== "list" && t.listId === folder.id && !t.archived),folder.id,true);
  notify("Папка и её задачи восстановлены");
});
buttons.forEach(b => b.addEventListener("click",() => {
  if (b.dataset.view === "archived") {
    enterArchive();
    return;
  }
  if (view !== b.dataset.view) selectedKeys.clear();
  view = b.dataset.view; $("filter-options").open = false; render(); $("filter-trigger").focus();
}));
const demoToggle = $("demo-toggle");
if (demoToggle) {
  const frame = $("demo-frame"), container = $("demo-shell"), planner = $("planner");
  const footer = $("demo-footer"), demoLabel = $("demo-label"), home = $("demo-home");
  const demoTitle = demoToggle.querySelector(".demo-title");
  window.addEventListener("message", event => {
    const theme = event.data?.theme;
    if (container.hidden || event.source !== frame.contentWindow || event.data?.type !== "focus-demo-theme" || !["light","dark"].includes(theme)) return;
    if (theme !== document.documentElement.dataset.focusTheme) $("theme-toggle").click();
  });
  let priorScroll = 0;
  demoToggle.addEventListener("click", () => {
    const opening = demoToggle.getAttribute("aria-pressed") !== "true";
    demoToggle.setAttribute("aria-pressed",String(opening));
    demoTitle.textContent = opening ? "Выйти из демо" : "Как это работает";
    footer.classList.toggle("demo-active",opening);
    demoLabel.hidden = !opening;
    if (opening) {
      priorScroll = window.scrollY;
      footer.prepend(demoToggle);
      footer.hidden = false;
      const currentTheme = document.documentElement.dataset.focusTheme === "dark" ? "dark" : "light";
      const background = document.documentElement.dataset.focusBackground;
      const preferences = new URLSearchParams({v:"arrival-pulse",theme:currentTheme});
      if (["standard","wine","amber","silk","city","peaks","fir"].includes(background)) preferences.set("background",background);
      frame.src = `./demo.html?${preferences}`;
      planner.hidden = true;
      container.hidden = false;
      window.scrollTo(0,0);
      demoToggle.focus({preventScroll:true});
    } else {
      frame.removeAttribute("src");
      container.hidden = true;
      planner.hidden = false;
      home.append(demoToggle);
      footer.hidden = true;
      demoToggle.focus({preventScroll:true});
      window.scrollTo(0,priorScroll);
    }
  });
}
const welcome = $("welcome-panel");
if (welcome) {
  const homeNav = $("home-nav");
  const tasksNav = $("tasks-nav");
  const welcomeKey = "focus-welcome-seen-v1";
  let seen = false;
  try { seen = localStorage.getItem(welcomeKey) === "1"; } catch {}
  function displayWelcome(show,{focus = false, remember = false} = {}) {
    welcome.hidden = !show;
    homeNav.toggleAttribute("aria-current",show);
    if (show) homeNav.setAttribute("aria-current","page");
    if (!show && remember) {
      try { localStorage.setItem(welcomeKey,"1"); } catch {}
    }
    if (focus) $(show ? "welcome-title" : "task-list").focus();
  }
  const isWorkspaceHash = () => ["#task-list","#progress","#archive"].includes(location.hash);
  displayWelcome(location.hash === "#welcome-panel" || (!seen && !isWorkspaceHash()));
  function navigate(show) {
    const fragment = show ? "#welcome-panel" : "#task-list";
    if (location.hash !== fragment) history.pushState(null,"",fragment);
    displayWelcome(show,{focus:true,remember:!show});
    window.scrollTo(0,0);
  }
  homeNav.addEventListener("click", event => { if (!(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {event.preventDefault();navigate(true);} });
  tasksNav.addEventListener("click", event => { if (!(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {event.preventDefault();navigate(false);} });
  $("welcome-tasks").addEventListener("click", () => navigate(false));
  $("planner").addEventListener("click", event => {
    if (event.target.closest("#archive-nav,a[href='#progress'],#search-toggle") && !welcome.hidden) displayWelcome(false,{remember:true});
  }, true);
  window.addEventListener("hashchange", () => {
    if(location.hash === "#welcome-panel") displayWelcome(true);
    else if(isWorkspaceHash()) displayWelcome(false,{remember:true});
  });
}
const folderNav = $("folder-tabs");
function wheels(nav) { nav.addEventListener("wheel", event => {
  // Leave horizontal trackpad gestures, Shift-wheel and zoom to the browser.
  if (event.defaultPrevented || !event.cancelable || event.deltaX || !event.deltaY || event.shiftKey || event.ctrlKey || event.metaKey) return;
  const max = nav.scrollWidth - nav.clientWidth;
  const left = nav.scrollLeft;
  if (max <= 1 || (event.deltaY < 0 ? left <= 0.5 : left >= max - 0.5)) return;
  const unit = event.deltaMode === 1 ? 22 : event.deltaMode === 2 ? nav.clientWidth : 1;
  nav.scrollLeft = Math.max(0, Math.min(max, left + event.deltaY * unit));
  if (nav.scrollLeft !== left) event.preventDefault();
}, {passive:false}); }
wheels(folderNav); wheels($("archive-tabs"));
let folderSignature;
function renderFolders() {
  const entries = [["","Все"], ...listedFolders()
    .slice().sort((a,b) => a.created - b.created || a.text.localeCompare(b.text,"ru")).map(t => [t.id,t.text])];
  const signature = JSON.stringify(entries);
  if (signature !== folderSignature) {
    folderSignature = signature;
    folderNav.replaceChildren(...entries.map(([id,title]) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.dataset.folder = id;
      tab.textContent = title;
      tab.title = title;
      tab.addEventListener("click", () => switchFolder(id));
      return tab;
    }));
  }
  for (const tab of folderNav.children) {
    tab.setAttribute("aria-pressed", String(tab.dataset.folder === selectedList));
  }
}
function activeFolderTab() {
  return [...folderNav.children].find(tab => tab.dataset.folder === selectedList);
}
function switchFolder(id, reveal = false) {
  if (id === selectedList) return;
  selectedList = id;
  batchMode = false;
  selectedKeys.clear(); query.value = ""; if (view !== "archived") view = "all";
  render();
  if (reveal) activeFolderTab()?.scrollIntoView({block:"nearest",inline:"nearest"});
}
function cancelReorder() {
  const state = reorderGesture; reorderGesture = null;
  if (!state) return;
  clearTimeout(state.timer);
  state.row.classList.remove("reorder-source");
  state.over?.classList.remove("drop-before","drop-after");
  list.classList.remove("is-reordering");
}
function beginReorder(target,id,x,y,touch) {
  if (browsingArchivedFolder() || reorderGesture || list.children.length < 2 || target.closest("button:not(.task-select),input,textarea,summary,a,select,.options,.task-details")) return;
  const row = target.closest(".task");
  if (!row || row.parentElement !== list) return;
  const state = {id,x,y,row,touch,active:false};
  reorderGesture = state;
  if (touch) state.timer = setTimeout(() => activateReorder(state),340);
}
function activateReorder(state) {
  if (state !== reorderGesture) return;
  state.active = true;
  state.row.classList.add("reorder-source");
  list.classList.add("is-reordering");
}
function moveReorder(id,x,y,event) {
  const state = reorderGesture;
  if (!state || state.id !== id) return;
  if (!state.active && Math.hypot(x-state.x,y-state.y)>9) {
    if (state.touch || Math.abs(x-state.x)>Math.abs(y-state.y)*1.4) { cancelReorder(); return; }
    activateReorder(state);
  }
  if (!state.active) return;
  if (event.cancelable) event.preventDefault();
  const boxes = [...list.children].map(row => ({row,box:row.getBoundingClientRect()}));
  const entry=boxes.find(({box})=>y<box.bottom) ?? boxes.at(-1);
  if (!entry) return;
  state.over?.classList.remove("drop-before","drop-after");
  state.over=entry.row;
  if(state.over!==state.row) state.over.classList.add(state.row.compareDocumentPosition(state.over) & Node.DOCUMENT_POSITION_FOLLOWING ? "drop-after":"drop-before");
}
function endReorder(id,event) {
  const state = reorderGesture;
  if (!state || state.id!==id) return;
  cancelReorder();
  if (!state.active) return;
  ignoreRowClickUntil=Date.now()+400;
  if (event.cancelable) event.preventDefault();
  if (state.over) moveTaskInOrder(taskByRow.get(state.row),taskByRow.get(state.over));
}
list.addEventListener("pointerdown", e => { if (e.pointerType!=="touch" && e.button===0) beginReorder(e.target,e.pointerId,e.clientX,e.clientY,false); });
window.addEventListener("pointermove", e => { if(e.pointerType!=="touch") moveReorder(e.pointerId,e.clientX,e.clientY,e); });
window.addEventListener("pointerup",e=>{if(e.pointerType!=="touch") endReorder(e.pointerId,e);});
window.addEventListener("pointercancel",e=>{if(e.pointerType!=="touch") cancelReorder();});
window.addEventListener("blur",cancelReorder);
list.addEventListener("touchstart",e=>{if(e.touches.length!==1) {cancelReorder(); return;} const t=e.changedTouches[0];beginReorder(e.target,t.identifier,t.clientX,t.clientY,true);},{passive:true});
list.addEventListener("touchmove",e=>{for(const t of e.changedTouches) moveReorder(t.identifier,t.clientX,t.clientY,e);},{passive:false});
list.addEventListener("touchend",e=>{for(const t of e.changedTouches) endReorder(t.identifier,e);},{passive:false});
list.addEventListener("touchcancel",cancelReorder,{passive:true});
list.addEventListener("contextmenu",e=>{if(reorderGesture?.touch || list.classList.contains("is-reordering")) e.preventDefault();});
for (const surface of [$("tasks"),$("empty")]) {
  let start;
  surface.addEventListener("pointerdown", event => {
    start = event.pointerType === "touch" && event.isPrimary &&
      (!event.target.closest("button,input,summary,a,select") || event.target.closest(".task-select"))
      ? {x:event.clientX,y:event.clientY,id:event.pointerId} : null;
  });
  surface.addEventListener("pointercancel", () => { start = null; });
  surface.addEventListener("pointerup", event => {
    if (!start || start.id !== event.pointerId || reorderGesture?.active) {start=null;return;}
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.7) return;
    const tabs = [...folderNav.children];
    const index = tabs.indexOf(activeFolderTab());
    const target = tabs[index + (dx < 0 ? 1 : -1)];
    if (target) {
      ignoreRowClickUntil = Date.now() + 350;
      switchFolder(target.dataset.folder,true);
    }
  });
}

render();
if (location.hash === "#archive") enterArchive();

// Use the active Clerk identity; never carry a list between accounts.
document.addEventListener("focus:account", event => {
  const {userId,getToken} = event.detail ?? {};
  const nextId = typeof userId === "string" && /^user_[A-Za-z0-9]+$/.test(userId) && typeof getToken === "function" ? userId : null;
  if (accountId === nextId) return;
  clearArrival();
  if (editor.open) editor.close();
  if (listEditor.open) listEditor.close();
  if (deleteListEditor.open) { deletingListId = ""; deleteListEditor.close(); }
  if (taskDeleteEditor.open) { pendingTaskRemoval = null; taskDeleteEditor.close(); }
  if (moveEditor.open) moveEditor.close();
  $("list-options").open = false;
  selectedList = "";
  hideToast();
  selectedKeys.clear();
  batchMode = false; openedTasks.clear();
  descriptionDrafts.clear();
  accountId = nextId;
  key = accountId ? guestKey + ".account." + accountId : guestKey;
  if ($("sync-prompt")) $("sync-prompt").hidden = !!accountId;
  $("guest-storage").hidden = !!accountId;
  $("storage-warning").hidden = true;
  query.value = "";
  view = "all"; archiveFolder = "";
  accountBaseline = [];
  if (!accountId) {
    FocusSync.setAccount(null);
    tasks = load();
  } else {
    tasks = [];
    const reservation = reserveGuest(nextId);
    FocusSync.setAccount(nextId,getToken,load(), next => {
      if (editor.open || moveEditor.open || JSON.stringify(next) === JSON.stringify(tasks)) return;
      tasks = next;
      accountBaseline = next.map(t => ({...t}));
      render();
    }, reservation && {...reservation, complete:() => clearGuestReservation(nextId,reservation.id)});
  }
  render();
});
