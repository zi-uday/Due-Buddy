# Daymark — Personal Planner

A polished, responsive, static task manager built with HTML, CSS, and vanilla JavaScript. It is designed for personal use and can be hosted for free on GitHub Pages or Vercel without a build step.

## Features

- Personal profile: display name and a chosen avatar initial.
- Responsive dashboard and navigation for All tasks, Today, Upcoming, Important, Overdue, and Completed.
- Task name, due date/time, notes, categories, and Low / Normal / High / Urgent priority.
- Browser notification reminders at the due time, 10 minutes before, 1 hour before, or 1 day before.
- Daily, weekly, and monthly recurring tasks. Completing a recurring task creates its next occurrence and keeps the completed occurrence in history.
- Light/dark/system appearance plus five accent themes.
- Search, sorting, extend-deadline shortcut, edit, complete/reopen, and delete.
- JSON backup export/import and print-to-PDF.
- Lightweight PWA shell caching for returning visits.
- Privacy-first local storage: task and profile data stay in the current browser profile.

## Run locally

1. Download or clone this folder.
2. Open `index.html` in a modern browser. For service-worker testing and browser notification permissions, use a local server such as VS Code's **Live Server** extension; `http://localhost` is treated as a secure context by modern browsers.

No package installation or build command is needed.

## Deploy on Vercel

1. Create a GitHub repository, for example `daymark-planner`.
2. Upload every file in this folder to the repository root (`index.html`, `style.css`, `app.js`, `manifest.json`, `favicon.svg`, `sw.js`, `vercel.json`, and this README).
3. On Vercel, select **Add New → Project**, import that GitHub repository, and keep the framework preset as **Other** (static site). No build command is needed. Leave the output directory empty or set it to `.` if asked.
4. Click **Deploy**. Vercel will provide a public HTTPS URL. Anyone with the URL can open their own copy in a browser.
5. To update the app, commit/push changes to GitHub; Vercel automatically redeploys the connected branch.

## Important: individual users and their data

This version is a **single-user-per-browser local app**, not a shared cloud account service. Each visitor has their own tasks, name, theme, and profile stored in that browser's `localStorage`. Other visitors cannot see their data, but it also does not automatically sync between devices or browsers. Users should use **Export backup** to move their tasks and **Import backup** on another device.

The app has no login, database, or server-side data storage. Never put passwords, private credentials, or sensitive personal information into task notes.

## Reminder limitations

- Users must allow browser notifications on your HTTPS site.
- Reminder checks run while the Daymark page/app is open. Browser/device settings may still suppress notifications.
- This static version cannot reliably schedule notifications while the app is fully closed, after the browser has been killed, or across devices. True background push reminders require a push service plus a backend (for example, a database and serverless functions) and user subscriptions/permissions.
- If a user opens the page after a reminder is more than six hours overdue, that old alert is skipped to avoid a flood of stale notifications.

## Privacy and storage

Data is stored by the browser origin. Switching from a Vercel preview URL to the production URL, changing domains, clearing browser data, or using a different browser can make prior local data unavailable. Export a backup before changing domains or clearing storage. Vercel serves the site, but the user's task data is not sent to Vercel by this application.

## Technical notes

- No framework and no build step.
- `vercel.json` adds basic security headers.
- `sw.js` caches the app shell for faster repeat visits / limited offline loading. New deployed versions may take a refresh/reopen to update the cached shell.
