"use strict";

const storageKey = "focus-list.tasks.v1";
const form = document.querySelector("#task-form");
const input = document.querySelector("#task-input");
const list = document.querySelector("#tasks");
const counter = document.querySelector("#counter");
const empty = document.querySelector("#empty");
const warning = document.querySelector("#storage-warning");

document.querySelector("#date").textContent = new Intl.DateTimeFormat("ru-RU", {
  weekday: "long", day: "numeric", month: "long"
}).format(new Date());

function loadTasks() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter(task => task && typeof task.text === "string" &&
      task.text.trim() && typeof task.done === "boolean");
  } catch {
    return [];
  }
}

const tasks = loadTasks();
let view = "all";
const buttons = Array.from(document.querySelectorAll("[data-view]"));
const labels = { all: "Все задачи", active: "В работе", done: "Готово" };
const emptyCopy = {
  all: ["Здесь пока пусто", "Добавь первую задачу в поле выше."],
  active: ["Нет активных задач", "Добавь новую задачу или верни выполненную в работу."],
  done: ["Пока ничего не выполнено", "Отметь задачу галочкой, и она появится здесь."]
};
function visible(task) {
  return view === "all" || task.done === (view === "done");
}
function render() {
  list.replaceChildren(...tasks.filter(visible).map(buildRow));
  updateSummary();
}
function setView(next) {
  view = next;
  buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.view === view)));
  document.querySelector("#list-title").textContent = labels[view];
  render();
}
buttons.forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));

function saveTasks() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
    warning.hidden = true;
  } catch {
    warning.hidden = false;
  }
}

function updateSummary() {
  const done = tasks.filter(task => task.done).length;
  counter.textContent = `Готово: ${done} из ${tasks.length}`;
  const totals = [tasks.length, tasks.length - done, done];
  ["total", "active-total", "done-total", "count-all", "count-active", "count-done"]
    .forEach((id, index) => { document.getElementById(id).textContent = totals[index % 3]; });
  empty.hidden = tasks.some(visible);
  document.querySelector("#empty-title").textContent = emptyCopy[view][0];
  document.querySelector("#empty-description").textContent = emptyCopy[view][1];
}

function buildRow(task) {
  const row = document.createElement("li");
  row.className = "task";

  const label = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = task.done;
  const title = document.createElement("span");
  title.textContent = task.text;
  label.append(checkbox, title);
  checkbox.addEventListener("change", () => {
    task.done = checkbox.checked;
    saveTasks();
    if (!visible(task)) {
      const neighbor = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      (neighbor?.querySelector("input") ?? input).focus();
    }
    updateSummary();
  });

  const remove = document.createElement("button");
  remove.className = "delete";
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Удалить задачу: ${task.text}`);
  remove.addEventListener("click", () => {
    const neighbor = row.nextElementSibling ?? row.previousElementSibling;
    tasks.splice(tasks.indexOf(task), 1);
    row.remove();
    saveTasks();
    updateSummary();
    (neighbor?.querySelector(".delete") ?? input).focus();
  });

  row.append(label, remove);
  return row;
}

render();

input.addEventListener("input", () => input.setCustomValidity(""));
form.addEventListener("submit", event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) {
    input.setCustomValidity("Введи название задачи.");
    input.reportValidity();
    return;
  }
  const task = {text, done: false};
  tasks.push(task);
  saveTasks();
  if (view === "done") setView("active");
  else { list.append(buildRow(task)); updateSummary(); }
  form.reset();
  input.focus();
});
