const CACHE_NAME = "momentum-tasks-v1";
const DB_NAME = "momentum-tasks-db";
const DB_VERSION = 1;
const STORE_NAME = "tasks";
const REMINDER_DEFINITIONS = [
  { key: "day", label: "Due in 1 day", offsetMs: 24 * 60 * 60 * 1000 },
  { key: "hour", label: "Due in 1 hour", offsetMs: 60 * 60 * 1000 },
  { key: "tenMinutes", label: "Due in 10 minutes", offsetMs: 10 * 60 * 1000 },
  { key: "due", label: "Task due now", offsetMs: 0 }
];
const APP_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./script.js",
  "./manifest.json",
  "./icon-192.svg",
  "./icon-512.svg"
];

let latestTasks = [];

// The service worker reads persisted tasks directly so reminders can survive page closes.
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

async function getPersistedTasks() {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      database.close();
      resolve(request.result || []);
    };

    request.onerror = () => {
      database.close();
      reject(request.error);
    };
  });
}

async function updateTaskReminderState(taskId, reminderKey) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(taskId);

    request.onsuccess = () => {
      const task = request.result;
      if (task) {
        store.put({
          ...task,
          remindersSent: {
            day: Boolean(task.remindersSent?.day),
            hour: Boolean(task.remindersSent?.hour),
            tenMinutes: Boolean(task.remindersSent?.tenMinutes),
            due: Boolean(task.remindersSent?.due),
            [reminderKey]: true
          }
        });
      }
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

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== "basic") {
            return response;
          }

          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          return response;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SYNC_TASKS") {
    latestTasks = Array.isArray(event.data.tasks) ? event.data.tasks : [];
  }
});

async function notifyDueTasks() {
  try {
    latestTasks = await getPersistedTasks();
  } catch (error) {
    console.error("Failed to load tasks for reminders.", error);
  }

  const now = Date.now();
  for (const task of latestTasks) {
    const dueAt = new Date(task.dueDate).getTime();
    if (task.completed || Number.isNaN(dueAt)) {
      continue;
    }

    // Check all reminder offsets so the worker can emit any missed reminder once it wakes up.
    for (const reminder of REMINDER_DEFINITIONS) {
      const reminderAt = dueAt - reminder.offsetMs;
      if (task.remindersSent?.[reminder.key] || reminderAt > now) {
        continue;
      }

      await self.registration.showNotification(reminder.label, {
        body: `${task.title} is due.`,
        icon: "./icon-192.svg",
        badge: "./icon-192.svg",
        tag: `task-${task.id}-${reminder.key}`,
        data: {
          taskId: task.id,
          reminderKey: reminder.key,
          url: "./"
        }
      });

      await updateTaskReminderState(task.id, reminder.key);

      const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
      clients.forEach((client) => {
        client.postMessage({
          type: "MARK_REMINDER_SENT",
          taskId: task.id,
          reminderKey: reminder.key
        });
      });
    }
  }
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "task-reminders") {
    event.waitUntil(notifyDueTasks());
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "task-reminders") {
    event.waitUntil(notifyDueTasks());
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    updateTaskReminderState(
      event.notification.data?.taskId,
      event.notification.data?.reminderKey || "due"
    ).then(() =>
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            client.postMessage({
              type: "MARK_REMINDER_SENT",
              taskId: event.notification.data?.taskId,
              reminderKey: event.notification.data?.reminderKey || "due"
            });
            return client.focus();
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(event.notification.data?.url || "./");
        }

        return undefined;
      })
    )
  );
});
