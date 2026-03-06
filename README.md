# Momentum Tasks

Momentum Tasks is a personal to-do list Progressive Web App (PWA) built with plain HTML, CSS, and JavaScript. It is designed to work as a fast offline-friendly task planner with reminders, search, filters, theme switching, and install support on compatible browsers.

## What The Application Does

The app helps a user:

- Create tasks with a title, description, due date, and priority
- Edit existing tasks
- Delete tasks
- Mark tasks as completed or pending
- Search tasks by title, description, or priority
- Filter tasks by all, pending, or completed
- Receive reminder notifications before a task is due
- Use the app offline after it has been cached by the service worker
- Install the app to a device like a native app on supported browsers
- Switch between light and dark theme

## What It Is Built With

This project uses only browser-native technologies:

- `index.html` for the page structure
- `style.css` for the visual design and responsive layout
- `script.js` for all client-side logic
- `service-worker.js` for offline caching and background reminder handling
- `manifest.json` for PWA installation metadata
- `icon-192.svg` and `icon-512.svg` for app icons

There is no framework, build step, package manager, or backend in this project.

## Project Structure

- [`index.html`](/abs/path/c:/Project/TO-DO/index.html): Main application markup
- [`style.css`](/abs/path/c:/Project/TO-DO/style.css): Styling, layout, theme variables, and responsive rules
- [`script.js`](/abs/path/c:/Project/TO-DO/script.js): Task management, local storage, IndexedDB sync, notification scheduling, filters, search, and theme logic
- [`service-worker.js`](/abs/path/c:/Project/TO-DO/service-worker.js): Asset caching, offline fallback, persisted task loading, and reminder notifications
- [`manifest.json`](/abs/path/c:/Project/TO-DO/manifest.json): PWA configuration

## How The App Is Built

### 1. User Interface

The UI is split into two main panels:

- A form panel for creating and editing tasks
- A task list panel for viewing, searching, and filtering tasks

The page also includes:

- A theme toggle button
- An install prompt button shown when the browser supports installation
- A floating action button for quickly focusing the task form
- A reusable HTML `<template>` used to render each task card

### 2. Task Data Model

Each task stores:

- `id`: unique identifier
- `title`: short task title
- `description`: optional notes
- `dueDate`: task deadline in `datetime-local` format
- `priority`: `low`, `medium`, or `high`
- `completed`: whether the task is done
- `remindersSent`: object tracking whether each reminder has already been sent

Reminder state tracks four checkpoints:

- 1 day before due time
- 1 hour before due time
- 10 minutes before due time
- exactly at due time

### 3. Local Persistence

The app uses two browser storage systems:

- `localStorage`
- `IndexedDB`

#### localStorage

`localStorage` is used as the main fast client-side store for the page itself. When the page loads, tasks are read from local storage and rendered immediately.

#### IndexedDB

IndexedDB is used so the service worker can access task data outside the page context. Every time tasks are saved in the page, they are also written into IndexedDB.

This allows reminder logic to continue working better with the service worker, even when the page is not actively open.

### 4. Rendering Flow

The rendering flow is:

1. Load saved tasks from `localStorage`
2. Normalize reminder state
3. Write tasks into IndexedDB
4. Render filtered and sorted tasks into the DOM
5. Update the task summary text

Tasks are rendered from the HTML template instead of building large markup strings manually.

### 5. Search And Filtering

The list supports:

- Text search
- Status filters

Search matches against:

- title
- description
- priority

Filter modes are:

- `all`
- `pending`
- `completed`

After filtering and search, tasks are sorted by due date.

### 6. Task Editing

When a user clicks `Edit`:

- The task values are loaded into the form
- The form title changes from `Add Task` to `Edit Task`
- A cancel button becomes visible
- The page scrolls to the form

When the user saves:

- If the task already exists, it is updated
- If it does not exist, a new one is created
- If the due date changed, reminder tracking is reset so new reminders can be scheduled correctly

### 7. Task Completion

When a task is marked complete:

- The task card updates visually
- Reminder timers for that task are cleared
- The task is saved again

If the task is set back to pending, reminder scheduling runs again based on the saved due date and reminder state.

### 8. Reminder System

The app contains two reminder layers:

- In-page timers using `setTimeout`
- Service worker reminder checks

#### In-page reminder timers

When the app is open, JavaScript schedules timers for each task using the defined reminder offsets. If a reminder time is reached and notification permission is granted, the app shows a notification through the active service worker registration.

#### Service worker reminder checks

The service worker also reads tasks from IndexedDB and checks for missed reminders when background sync or periodic sync events run.

This improves reliability for reminders if the page is not currently active.

### 9. Notifications

On page load, the app requests notification permission if the browser supports the Notification API.

Notifications include:

- Reminder label
- Task message
- App icon and badge
- Task identifier and reminder key in notification data

When a notification is clicked:

- The notification closes
- The related reminder is marked as sent
- An existing app window is focused if present
- Otherwise a new app window is opened

### 10. Offline Support

The service worker caches core app assets during installation:

- app shell
- HTML
- CSS
- JavaScript
- manifest
- icons

For `GET` requests:

- Cached content is returned first if available
- Otherwise the network response is fetched and cached
- If the network fails, the app falls back to `index.html`

This makes the application usable offline after the first successful load.

### 11. PWA Installation

The app supports installation through:

- `manifest.json`
- app icons
- service worker registration
- `beforeinstallprompt` handling

When the browser fires `beforeinstallprompt`, the app saves the event and shows the install button. When the user clicks it, the browser install UI is triggered.

### 12. Theme System

The app supports light and dark mode.

Theme behavior:

- Reads saved theme from `localStorage`
- Falls back to system preference on first load
- Applies the selected theme using CSS custom properties
- Saves user selection for future visits

### 13. Responsive Design

The layout is mobile-first.

Behavior by screen size:

- On smaller screens, the app uses a single-column layout
- On wider screens, the form panel becomes a sticky side panel and the task list displays beside it
- The floating action button remains available for quick task creation

## Main Features

- Add, edit, delete, and complete tasks
- Due date and time support
- Priority badges for low, medium, and high tasks
- Real-time search
- Status filters
- Task summary counts
- Four-stage reminder scheduling
- Browser notifications
- Offline app shell caching
- PWA install support
- Light and dark themes
- Responsive layout for mobile and desktop

## How To Run It

Because this is a static web app, the simplest way is to serve the folder in a local web server.

Examples:

### Option 1: VS Code Live Server

Open the project folder and run it with a local static server extension.

### Option 2: Python Simple Server

If Python is available:

```bash
python -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

Using a local server is recommended because some browser features, especially service workers, do not behave correctly when opening the HTML file directly with the `file://` protocol.

## How The App Starts

When the page loads, `script.js` performs this sequence:

1. Apply saved or system theme
2. Load tasks from `localStorage`
3. Sync tasks into IndexedDB
4. Set a default due date for the form
5. Render the task list
6. Attach service worker message listeners
7. Prepare the install prompt handler
8. Request notification permission
9. Register the service worker
10. Schedule reminders

## Limitations

- Data is stored only in the browser on the local device
- There is no login or cloud sync
- Reminder reliability depends on browser support for notifications, sync, and service worker behavior
- Periodic background sync is not supported equally across all browsers

## Summary

Momentum Tasks is a complete frontend-only task manager and PWA. It combines task CRUD operations, local persistence, install support, offline caching, notifications, theme switching, and responsive design in a lightweight app without external libraries or a backend.
