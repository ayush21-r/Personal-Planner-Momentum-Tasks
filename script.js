const STORAGE_KEY = "momentum-tasks";
const THEME_KEY = "momentum-theme";
const DB_NAME = "momentum-tasks-db";
const DB_VERSION = 1;
const STORE_NAME = "tasks";
const REMINDER_DEFINITIONS = [
  { key: "day", label: "Due in 1 day", offsetMs: 24 * 60 * 60 * 1000 },
  { key: "hour", label: "Due in 1 hour", offsetMs: 60 * 60 * 1000 },
  { key: "tenMinutes", label: "Due in 10 minutes", offsetMs: 10 * 60 * 1000 },
  { key: "due", label: "Task due now", offsetMs: 0 }
];

const taskForm = document.getElementById("taskForm");
const taskList = document.getElementById("taskList");
const emptyState = document.getElementById("emptyState");
const searchInput = document.getElementById("searchInput");
const filterButtons = document.querySelectorAll(".filter-chip");
const themeToggle = document.getElementById("themeToggle");
const taskSummary = document.getElementById("taskSummary");
const fab = document.getElementById("fab");
const formTitle = document.getElementById("formTitle");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const installHint = document.getElementById("installHint");
const template = document.getElementById("taskCardTemplate");

let tasks = [];
let activeFilter = "all";
let deferredPrompt = null;
let reminderTimers = new Map();

// IndexedDB keeps task data available to the service worker outside the page context.
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeTasksToDatabase(taskItems) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const clearRequest = store.clear();

    clearRequest.onsuccess = () => {
      taskItems.forEach((task) => store.put(task));
    };

    transaction.oncomplete = () => {
      database.close();
      resolve();
    };

    transaction.onerror = () => {
      database.close();
      reject(transaction.error);
    };
  });
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createReminderState(remindersSent = {}) {
  return {
    day: Boolean(remindersSent.day),
    hour: Boolean(remindersSent.hour),
    tenMinutes: Boolean(remindersSent.tenMinutes),
    due: Boolean(remindersSent.due)
  };
}

function loadTasks() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    tasks = Array.isArray(saved)
      ? saved.map((task) => ({
          ...task,
          remindersSent: createReminderState(task.remindersSent),
          notified: undefined
        }))
      : [];
  } catch (error) {
    console.error("Failed to read tasks from storage.", error);
    tasks = [];
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  writeTasksToDatabase(tasks).catch((error) => {
    console.error("Failed to write tasks to IndexedDB.", error);
  });
  syncTasksToServiceWorker();
}

function formatDueDate(value) {
  if (!value) {
    return "No due date";
  }

  const due = new Date(value);

  if (Number.isNaN(due.getTime())) {
    return "Invalid date";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(due);
}

function formatReminderMessage(task, reminder) {
  if (reminder.key === "due") {
    return `${task.title} is due ${formatDueDate(task.dueDate)}.`;
  }

  return `${task.title} is due ${formatDueDate(task.dueDate)}.`;
}

function getPriorityMeta(priority) {
  const normalized = (priority || "medium").toLowerCase();

  if (normalized === "high") {
    return { label: "High", color: "var(--high)" };
  }

  if (normalized === "low") {
    return { label: "Low", color: "var(--low)" };
  }

  return { label: "Medium", color: "var(--medium)" };
}

function getFilteredTasks() {
  const query = searchInput.value.trim().toLowerCase();

  return tasks
    .filter((task) => {
      if (activeFilter === "completed") {
        return task.completed;
      }

      if (activeFilter === "pending") {
        return !task.completed;
      }

      return true;
    })
    .filter((task) => {
      if (!query) {
        return true;
      }

      return [task.title, task.description, task.priority]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(query));
    })
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
}

function updateSummary() {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const pending = total - completed;
  taskSummary.textContent = `${total} total • ${pending} pending • ${completed} completed`;
}

function renderTasks() {
  const filtered = getFilteredTasks();
  taskList.innerHTML = "";
  emptyState.classList.toggle("hidden", filtered.length > 0);

  filtered.forEach((task) => {
    const fragment = template.content.cloneNode(true);
    const card = fragment.querySelector(".task-card");
    const stripe = fragment.querySelector(".task-card__stripe");
    const badge = fragment.querySelector(".priority-badge");
    const status = fragment.querySelector(".task-status");
    const title = fragment.querySelector(".task-title");
    const description = fragment.querySelector(".task-description");
    const due = fragment.querySelector(".task-due");
    const checkbox = fragment.querySelector(".complete-checkbox");
    const editBtn = fragment.querySelector(".edit-btn");
    const deleteBtn = fragment.querySelector(".delete-btn");
    const priorityMeta = getPriorityMeta(task.priority);

    card.dataset.id = task.id;
    card.classList.toggle("completed", task.completed);
    stripe.style.background = priorityMeta.color;
    badge.textContent = `${priorityMeta.label} priority`;
    badge.style.color = priorityMeta.color;
    title.textContent = task.title;
    description.textContent = task.description || "No description provided.";
    due.textContent = `Due ${formatDueDate(task.dueDate)}`;
    status.textContent = task.completed ? "Completed" : "Pending";
    checkbox.checked = task.completed;
    checkbox.setAttribute("aria-label", `Mark ${task.title} as completed`);

    checkbox.addEventListener("change", () => toggleTask(task.id));
    editBtn.addEventListener("click", () => beginEditTask(task.id));
    deleteBtn.addEventListener("click", () => deleteTask(task.id));

    taskList.appendChild(fragment);
  });

  updateSummary();
}

function resetForm() {
  taskForm.reset();
  document.getElementById("taskId").value = "";
  document.getElementById("priority").value = "medium";
  formTitle.textContent = "Add Task";
  cancelEditBtn.classList.add("hidden");
  setDefaultDueDate();
}

function beginEditTask(id) {
  const task = tasks.find((item) => item.id === id);

  if (!task) {
    return;
  }

  document.getElementById("taskId").value = task.id;
  document.getElementById("title").value = task.title;
  document.getElementById("description").value = task.description || "";
  document.getElementById("dueDate").value = task.dueDate;
  document.getElementById("priority").value = task.priority;
  formTitle.textContent = "Edit Task";
  cancelEditBtn.classList.remove("hidden");
  document.querySelector(".panel-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

function collectFormData() {
  const existingTask = tasks.find((task) => task.id === document.getElementById("taskId").value);

  return {
    id: document.getElementById("taskId").value || generateId(),
    title: document.getElementById("title").value.trim(),
    description: document.getElementById("description").value.trim(),
    dueDate: document.getElementById("dueDate").value,
    priority: document.getElementById("priority").value,
    completed: existingTask?.completed || false,
    remindersSent: createReminderState()
  };
}

function upsertTask(event) {
  event.preventDefault();

  const draft = collectFormData();

  if (!draft.title || !draft.dueDate) {
    return;
  }

  const existingIndex = tasks.findIndex((task) => task.id === draft.id);

  if (existingIndex >= 0) {
    const existingTask = tasks[existingIndex];
    const dueDateChanged = existingTask.dueDate !== draft.dueDate;
    tasks[existingIndex] = {
      ...existingTask,
      ...draft,
      remindersSent: dueDateChanged
        ? createReminderState()
        : createReminderState(existingTask.remindersSent)
    };
  } else {
    tasks.unshift(draft);
  }

  saveTasks();
  scheduleTaskReminders();
  renderTasks();
  resetForm();
}

function deleteTask(id) {
  clearTaskReminderTimers(id);
  tasks = tasks.filter((task) => task.id !== id);
  saveTasks();
  scheduleTaskReminders();
  renderTasks();
  if (document.getElementById("taskId").value === id) {
    resetForm();
  }
}

function toggleTask(id) {
  tasks = tasks.map((task) => {
    if (task.id !== id) {
      return task;
    }

    const nextCompleted = !task.completed;

    if (nextCompleted) {
      clearTaskReminderTimers(task.id);
    }

    return {
      ...task,
      completed: nextCompleted,
      remindersSent: nextCompleted ? createReminderState() : createReminderState(task.remindersSent)
    };
  });

  saveTasks();
  scheduleTaskReminders();
  renderTasks();
}

function setFilter(filter) {
  activeFilter = filter;
  filterButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.filter === filter);
  });
  renderTasks();
}

function applyTheme(theme) {
  document.body.classList.toggle("dark", theme === "dark");
  localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
  const nextTheme = document.body.classList.contains("dark") ? "light" : "dark";
  applyTheme(nextTheme);
}

async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return;
  }

  if (Notification.permission === "default") {
    try {
      await Notification.requestPermission();
    } catch (error) {
      console.error("Notification permission request failed.", error);
    }
  }
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("./service-worker.js");

    if ("periodicSync" in registration) {
      try {
        await registration.periodicSync.register("task-reminders", {
          minInterval: 60 * 60 * 1000
        });
      } catch (error) {
        console.warn("Periodic sync registration skipped.", error);
      }
    }

    return registration;
  } catch (error) {
    console.error("Service worker registration failed.", error);
    return null;
  }
}

function clearReminderTimers() {
  reminderTimers.forEach((timerId) => clearTimeout(timerId));
  reminderTimers.clear();
}

function clearTaskReminderTimers(taskId) {
  REMINDER_DEFINITIONS.forEach((reminder) => {
    const timerKey = `${taskId}:${reminder.key}`;
    const timerId = reminderTimers.get(timerKey);
    if (timerId) {
      clearTimeout(timerId);
      reminderTimers.delete(timerKey);
    }
  });
}

function markReminderSent(taskId, reminderKey) {
  let changed = false;

  tasks = tasks.map((task) => {
    if (task.id === taskId && !task.remindersSent?.[reminderKey]) {
      changed = true;
      return {
        ...task,
        remindersSent: {
          ...createReminderState(task.remindersSent),
          [reminderKey]: true
        }
      };
    }

    return task;
  });

  if (changed) {
    saveTasks();
    renderTasks();
  }
}

// Centralized reminder dispatch for the four scheduled offsets per task.
function triggerReminderNotification(task, reminder) {
  if (!("serviceWorker" in navigator) || Notification.permission !== "granted") {
    return;
  }

  navigator.serviceWorker.ready
    .then((registration) => {
      registration.showNotification(reminder.label, {
        body: formatReminderMessage(task, reminder),
        icon: "./icon-192.svg",
        badge: "./icon-192.svg",
        tag: `task-${task.id}-${reminder.key}`,
        data: {
          taskId: task.id,
          reminderKey: reminder.key,
          url: "./"
        }
      });
      markReminderSent(task.id, reminder.key);
    })
    .catch((error) => console.error("Notification display failed.", error));
}

function scheduleTaskReminders() {
  clearReminderTimers();
  const now = Date.now();

  tasks.forEach((task) => {
    const dueAt = new Date(task.dueDate).getTime();

    if (task.completed || Number.isNaN(dueAt)) {
      return;
    }

    // Each task gets four independently tracked reminders.
    REMINDER_DEFINITIONS.forEach((reminder) => {
      const reminderAt = dueAt - reminder.offsetMs;
      const delay = reminderAt - now;

      if (task.remindersSent?.[reminder.key]) {
        return;
      }

      if (delay <= 0) {
        triggerReminderNotification(task, reminder);
        return;
      }

      const timerKey = `${task.id}:${reminder.key}`;
      const timerId = setTimeout(() => triggerReminderNotification(task, reminder), delay);
      reminderTimers.set(timerKey, timerId);
    });
  });

  syncTasksToServiceWorker();
}

function syncTasksToServiceWorker() {
  navigator.serviceWorker?.ready
    .then((registration) => {
      registration.active?.postMessage({
        type: "SYNC_TASKS",
        tasks
      });
    })
    .catch((error) => console.error("Task sync to service worker failed.", error));
}

function handleServiceWorkerMessages() {
  if (!navigator.serviceWorker) {
    return;
  }

  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "MARK_REMINDER_SENT") {
      markReminderSent(event.data.taskId, event.data.reminderKey);
    }
  });
}

function prepareInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    installHint.hidden = false;
  });

  installHint.addEventListener("click", async () => {
    if (!deferredPrompt) {
      return;
    }

    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installHint.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installHint.hidden = true;
  });
}

function hydrateTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(savedTheme || (prefersDark ? "dark" : "light"));
}

function setDefaultDueDate() {
  const input = document.getElementById("dueDate");
  if (input.value) {
    return;
  }

  const now = new Date();
  now.setMinutes(now.getMinutes() + 30);
  input.value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

taskForm.addEventListener("submit", upsertTask);
cancelEditBtn.addEventListener("click", resetForm);
searchInput.addEventListener("input", renderTasks);
themeToggle.addEventListener("click", toggleTheme);
fab.addEventListener("click", () => {
  resetForm();
  document.querySelector(".panel-form").scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("title").focus();
});

filterButtons.forEach((button) => {
  button.addEventListener("click", () => setFilter(button.dataset.filter));
});

window.addEventListener("load", async () => {
  hydrateTheme();
  loadTasks();
  await writeTasksToDatabase(tasks).catch((error) => {
    console.error("Initial IndexedDB sync failed.", error);
  });
  setDefaultDueDate();
  renderTasks();
  handleServiceWorkerMessages();
  prepareInstallPrompt();
  await requestNotificationPermission();
  await registerServiceWorker();
  scheduleTaskReminders();
});
