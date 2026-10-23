(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const TASK_STORE = 'dueManagerProfessional.v1'; // Preserve prior Due Manager data where possible.
  const TASK_STORE_BACKUP = 'dueBuddy.tasks.backup.v1';
  const TASK_DB_NAME = 'DueBuddyPersistence';
  const TASK_DB_STORE = 'tasks';
  const PROFILE_STORE = 'daymark.profile.v1';
  const APPEARANCE_STORE = 'daymark.appearance.v1';
  const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 };
  const CATEGORY_NAMES = ['Personal', 'Work', 'Study', 'Health', 'Finance', 'Errands', 'Other'];
  let tasks = loadTasks();
  let view = 'upcoming';
  let editingId = null;
  let toastTimer = null;
  let remindersEnabled = false;
  let advancedOpen = true;
  let profile = loadJSON(PROFILE_STORE, { name: '', initial: '' });
  let appearance = loadJSON(APPEARANCE_STORE, { theme: 'emerald', mode: 'light' });
  const REMINDER_OFFSETS = { none: null, due: 0, '10m': 10 * 60 * 1000, '1h': 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 };
  const now = () => new Date();

  function loadJSON(key, fallback) {
    try { const value = JSON.parse(localStorage.getItem(key)); return value && typeof value === 'object' ? value : fallback; }
    catch { return fallback; }
  }
  function loadTasks() {
    try {
      let saved = JSON.parse(localStorage.getItem(TASK_STORE));
      if (!Array.isArray(saved) || saved.length === 0) {
        const backup = JSON.parse(localStorage.getItem(TASK_STORE_BACKUP));
        if (Array.isArray(backup) && (!Array.isArray(saved) || backup.length > saved.length)) saved = backup;
      }
      if (!Array.isArray(saved)) return [];
      return saved.filter(t => t && t.title && t.due && !Number.isNaN(new Date(t.due).getTime())).map(t => ({
        id: String(t.id || uid()), title: String(t.title), due: new Date(t.due).toISOString(),
        description: String(t.description || ''), category: CATEGORY_NAMES.includes(t.category) ? t.category : 'Personal',
        priority: ['low', 'normal', 'high', 'urgent'].includes(t.priority) ? t.priority : 'normal',
        reminder: Object.hasOwn(REMINDER_OFFSETS, t.reminder) ? t.reminder : 'none',
        repeat: ['daily', 'weekly', 'monthly'].includes(t.repeat) ? t.repeat : 'none',
        completed: Boolean(t.completed || t.archived), createdAt: t.createdAt || new Date().toISOString(),
        completedAt: t.completedAt || t.archivedAt || null, reminderFiredKey: t.reminderFiredKey || '', seriesId: t.seriesId || null
      }));
    } catch { return []; }
  }
  function uid() {
    try { if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID(); } catch {}
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  function openTaskDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB unavailable'));
      const request = indexedDB.open(TASK_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TASK_DB_STORE)) db.createObjectStore(TASK_DB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open task storage'));
    });
  }
  async function writeTaskDB(savedTasks) {
    const db = await openTaskDB();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(TASK_DB_STORE, 'readwrite');
        tx.objectStore(TASK_DB_STORE).put(savedTasks, 'all');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Could not save tasks'));
        tx.onabort = () => reject(tx.error || new Error('Task save aborted'));
      });
    } finally { db.close(); }
  }
  async function readTaskDB() {
    const db = await openTaskDB();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(TASK_DB_STORE, 'readonly');
        const request = tx.objectStore(TASK_DB_STORE).get('all');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Could not read saved tasks'));
      });
    } finally { db.close(); }
  }
  function persistTasks() {
    const snapshot = JSON.stringify(tasks);
    // Keep the localStorage copies for compatibility, and IndexedDB as a second durable store.
    try { localStorage.setItem(TASK_STORE, snapshot); } catch {}
    try { localStorage.setItem(TASK_STORE_BACKUP, snapshot); } catch {}
    writeTaskDB(tasks).catch(() => {});
  }
  function saveTasks() {
    persistTasks();
    render();
  }
  async function restoreTasksFromDB() {
    try {
      const stored = await readTaskDB();
      if (!Array.isArray(stored) || !stored.length || tasks.length) return;
      tasks = stored.filter(t => t && t.title && t.due && !Number.isNaN(new Date(t.due).getTime()));
      persistTasks();
      render();
    } catch {}
  }
  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }
  function validDate(value) { const d = new Date(value); return !Number.isNaN(d.getTime()) ? d : null; }
  function localInputDate(value) {
    const d = validDate(value) || now();
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }
  function formatDate(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
    const d = validDate(value); return d ? new Intl.DateTimeFormat(undefined, options).format(d) : 'No date';
  }
  function sameDay(a, b = now()) {
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function startOfTomorrow() { const d = now(); d.setHours(24, 0, 0, 0); return d; }
  function relativeTime(value) {
    const diff = new Date(value).getTime() - Date.now();
    const abs = Math.abs(diff), mins = Math.floor(abs / 60000);
    let amount, unit;
    if (mins < 1) { amount = 'less than a minute'; unit = ''; }
    else if (mins < 60) { amount = `${mins} min`; unit = ''; }
    else if (mins < 1440) { amount = `${Math.floor(mins / 60)} hr`; unit = mins / 60 >= 2 ? 's' : ''; }
    else if (mins < 10080) { amount = `${Math.floor(mins / 1440)} day`; unit = mins / 1440 >= 2 ? 's' : ''; }
    else { amount = `${Math.floor(mins / 10080)} week`; unit = mins / 10080 >= 2 ? 's' : ''; }
    return { past: diff < 0, amount: `${amount}${unit}` };
  }
  function getInitial() {
    const chosen = String(profile.initial || '').trim();
    if (chosen) return [...chosen.toUpperCase()].slice(0, 2).join('');
    const name = String(profile.name || '').trim();
    return name ? [...name][0].toUpperCase() : 'U';
  }
  function userName() { return String(profile.name || '').trim(); }
  function applyProfile() {
    const initial = getInitial();
    $('avatarInitial').textContent = initial;
    $('profileBtn').setAttribute('aria-label', userName() ? `Edit ${userName()}'s profile` : 'Edit your profile');
    $('profileBtn').title = userName() ? `${userName()} · Edit profile` : 'Edit your profile';
    $('settingsAvatar').textContent = initial;
    $('profilePreviewName').textContent = userName() || 'Your name';
    $('welcomeTitle').textContent = userName() ? `Good day, ${userName().split(/\s+/)[0]}.` : 'Good day. Let’s make it count.';
  }
  function applyAppearance(persist = false) {
    const themes = ['emerald', 'ocean', 'violet', 'rose', 'amber'];
    const theme = themes.includes(appearance.theme) ? appearance.theme : 'emerald';
    const mode = ['light', 'dark', 'system'].includes(appearance.mode) ? appearance.mode : 'light';
    document.body.dataset.theme = theme;
    const systemDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.body.dataset.mode = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
    $('modeIcon').textContent = document.body.dataset.mode === 'dark' ? '☀' : '☾';
    $('darkModeBtn').title = document.body.dataset.mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    $('darkModeBtn').setAttribute('aria-label', document.body.dataset.mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    if ($('themeSelect')) $('themeSelect').value = theme;
    if ($('modeSelect')) $('modeSelect').value = mode;
    if (persist) {
      try { localStorage.setItem(APPEARANCE_STORE, JSON.stringify(appearance)); } catch {}
    }
  }
  function notify(message, kind = 'success') {
    const toast = $('toast');
    toast.textContent = message;
    toast.dataset.kind = kind;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }
  function taskIsOverdue(t) { return !t.completed && new Date(t.due).getTime() < Date.now(); }
  function matchesView(t) {
    if (view === 'completed') return t.completed;
    if (t.completed) return false;
    const d = new Date(t.due), futureLimit = startOfTomorrow();
    if (view === 'today') return sameDay(d);
    if (view === 'upcomingOnly') return d >= futureLimit;
    if (view === 'important') return t.priority === 'high' || t.priority === 'urgent';
    if (view === 'overdue') return d < now();
    return true;
  }
  function matchesSearch(t, query) {
    if (!query) return true;
    return [t.title, t.description, t.category, t.priority].join(' ').toLowerCase().includes(query);
  }
  function sortTasks(list) {
    const sort = $('sortSelect').value;
    return list.sort((a, b) => {
      if (sort === 'priority') return (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2) || new Date(a.due) - new Date(b.due);
      if (sort === 'created') return new Date(b.createdAt) - new Date(a.createdAt);
      if (sort === 'title') return a.title.localeCompare(b.title);
      return new Date(a.due) - new Date(b.due);
    });
  }
  function render() {
    const q = $('searchInput').value.trim().toLowerCase();
    const active = tasks.filter(t => !t.completed);
    const today = active.filter(t => sameDay(t.due));
    const overdue = active.filter(taskIsOverdue);
    const future = active.filter(t => new Date(t.due) >= startOfTomorrow());
    const important = active.filter(t => t.priority === 'high' || t.priority === 'urgent');
    const completed = tasks.filter(t => t.completed);
    $('upcomingCount').textContent = active.length;
    $('todayCount').textContent = today.length;
    $('futureCount').textContent = future.length;
    $('importantCount').textContent = important.length;
    $('overdueCount').textContent = overdue.length;
    $('completedCount').textContent = completed.length;
    $('statOpen').textContent = active.length;
    $('statToday').textContent = today.length;
    $('statOverdue').textContent = overdue.length;
    $('statCompleted').textContent = completed.length;
    $('todayLabel').textContent = now().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
    const labels = {
      upcoming: ['All tasks', 'Your task list', 'Everything in one place, sorted by the nearest deadline.'],
      today: ['Today', 'Today’s focus', 'A clear view of what is due today.'],
      upcomingOnly: ['Upcoming', 'Coming up next', 'Tasks scheduled for tomorrow and beyond.'],
      important: ['Important', 'Worth your attention', 'High- and urgent-priority tasks.'],
      overdue: ['Overdue', 'Ready for a reset', 'Past-due tasks that may need a new plan.'],
      completed: ['Completed', 'Progress you’ve made', 'Finished tasks and your personal progress history.']
    };
    const [title, heading, sub] = labels[view] || labels.upcoming;
    $('viewTitle').textContent = title;
    $('listHeading').textContent = heading;
    $('listSub').textContent = sub;
    $('welcome').hidden = view !== 'upcoming';
    let list = sortTasks(tasks.filter(matchesView).filter(t => matchesSearch(t, q)));
    $('taskList').innerHTML = list.map(taskCard).join('');
    $('emptyState').hidden = list.length > 0;
    if (!list.length) {
      $('emptyTitle').textContent = q ? 'No tasks match that search' : (view === 'completed' ? 'Your next win is waiting' : view === 'overdue' ? 'Nothing overdue' : view === 'today' ? 'You have room to breathe' : 'A clear space to start');
      $('emptyMessage').textContent = q ? 'Try a different word or clear the search field.' : (view === 'completed' ? 'Complete a task and it will be saved here.' : view === 'overdue' ? 'You are up to date. Keep going at your pace.' : view === 'today' ? 'No tasks are due today. Enjoy the breathing room.' : 'Add your first task above. Small steps make a difference.');
      $('emptyAddBtn').style.display = view === 'completed' || view === 'overdue' || view === 'today' || q ? 'none' : 'inline-flex';
    }
    renderNotificationStatus();
  }
  function taskCard(t) {
    const due = new Date(t.due), time = relativeTime(t.due), overdue = taskIsOverdue(t), today = sameDay(due) && !t.completed;
    const priorityLabel = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }[t.priority] || 'Normal';
    const reminderLabel = { due: 'Reminder at due time', '10m': 'Reminder 10 min before', '1h': 'Reminder 1 hour before', '1d': 'Reminder 1 day before' }[t.reminder];
    const repeater = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }[t.repeat];
    const statusText = t.completed ? `Completed ${t.completedAt ? formatDate(t.completedAt) : ''}`.trim() : overdue ? `Overdue · ${time.amount} ago` : today ? `Due today · ${formatDate(t.due, { timeStyle: 'short' })}` : `Due ${formatDate(t.due)}`;
    const reminderHtml = reminderLabel ? `<span class="reminder-chip" title="Browser reminder: ${escapeHtml(reminderLabel)}">♧ ${escapeHtml(reminderLabel.replace('Reminder ', ''))}</span>` : '';
    const repeatHtml = repeater ? `<span class="repeat-chip">↻ ${repeater}</span>` : '';
    return `<article class="task-card ${t.completed ? 'is-completed' : ''}" data-id="${escapeHtml(t.id)}">
      <button class="task-check ${t.completed ? 'checked' : ''}" data-action="complete" type="button" title="${t.completed ? 'Reopen task' : 'Mark task complete'}" aria-label="${t.completed ? 'Reopen task' : 'Complete task'}">✓</button>
      <div class="task-main"><div class="task-title-line"><h3 class="task-title">${escapeHtml(t.title)}</h3><span class="priority-mark ${escapeHtml(t.priority)}">${priorityLabel}</span></div>
      <div class="task-meta"><span class="due-meta ${overdue ? 'overdue-text' : today ? 'today-text' : ''}">◷ ${escapeHtml(statusText)}</span><span class="category-chip">${escapeHtml(t.category || 'Personal')}</span>${reminderHtml}${repeatHtml}</div>
      ${t.description ? `<p class="task-desc">${escapeHtml(t.description)}</p>` : ''}</div>
      <div class="task-actions">${!t.completed ? `<button class="task-action more-days" data-action="tomorrow" type="button" title="Move deadline one day later" aria-label="Move deadline one day later">+1d</button>` : ''}<button class="task-action" data-action="edit" type="button" title="Edit task" aria-label="Edit task">✎</button>${t.completed ? `<button class="task-action" data-action="reopen" type="button" title="Reopen task" aria-label="Reopen task">↶</button>` : ''}<button class="task-action delete" data-action="delete" type="button" title="Delete task" aria-label="Delete task">×</button></div>
    </article>`;
  }
  function makeTask(data) {
    return { id: uid(), title: data.title.trim(), due: new Date(data.due).toISOString(), description: (data.description || '').trim(), category: CATEGORY_NAMES.includes(data.category) ? data.category : 'Personal', priority: ['low', 'normal', 'high', 'urgent'].includes(data.priority) ? data.priority : 'normal', reminder: Object.hasOwn(REMINDER_OFFSETS, data.reminder) ? data.reminder : 'none', repeat: ['daily', 'weekly', 'monthly'].includes(data.repeat) ? data.repeat : 'none', completed: false, createdAt: now().toISOString(), completedAt: null, reminderFiredKey: '', seriesId: data.seriesId || null };
  }
  function addTask(data) {
    if (!String(data.title || '').trim()) { notify('Please add a task name.', 'error'); return false; }
    const due = validDate(data.due);
    if (!due) { notify('Please choose a valid due date and time.', 'error'); return false; }
    tasks.push(makeTask(data));
    saveTasks();
    if (data.reminder && data.reminder !== 'none' && typeof Notification !== 'undefined' && Notification.permission !== 'granted') notify('Task saved. Enable browser reminders to receive alerts.');
    else notify('Task added to your plan.');
    return true;
  }
  function nextOccurrence(t) {
    if (!['daily', 'weekly', 'monthly'].includes(t.repeat)) return null;
    const d = new Date(t.due);
    const originalDay = d.getDate();
    const advance = () => {
      if (t.repeat === 'daily') d.setDate(d.getDate() + 1);
      else if (t.repeat === 'weekly') d.setDate(d.getDate() + 7);
      else {
        d.setDate(1); d.setMonth(d.getMonth() + 1);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        d.setDate(Math.min(originalDay, lastDay));
      }
    };
    // Skip missed occurrences when a recurring task is completed late.
    let guard = 0;
    do { advance(); guard++; } while (d.getTime() <= Date.now() && guard < 5000);
    return d;
  }
  function completeTask(t) {
    if (t.completed) { t.completed = false; t.completedAt = null; saveTasks(); notify('Task reopened.'); return; }
    t.completed = true; t.completedAt = now().toISOString();
    const nextDue = nextOccurrence(t);
    if (nextDue) {
      tasks.push(makeTask({ title: t.title, due: nextDue.toISOString(), description: t.description, category: t.category, priority: t.priority, reminder: t.reminder, repeat: t.repeat, seriesId: t.seriesId || t.id }));
      saveTasks(); notify(`Completed. Next ${t.repeat} task created.`);
    } else { saveTasks(); notify('Nice work. Task completed.'); }
  }
  function openEdit(t) {
    editingId = t.id;
    $('editId').value = t.id; $('editTitle').value = t.title; $('editDue').value = localInputDate(t.due);
    $('editPriority').value = t.priority; $('editCategory').value = t.category; $('editReminder').value = t.reminder; $('editRepeat').value = t.repeat;
    $('editDescription').value = t.description || ''; updatePreview(); $('editDialog').showModal();
  }
  function updatePreview() {
    const d = validDate($('editDue').value);
    if (!d) { $('duePreview').textContent = 'Choose a due date to preview the remaining time.'; return; }
    const relation = relativeTime(d);
    $('duePreview').textContent = relation.past ? `This deadline passed ${relation.amount} ago.` : `Time remaining: ${relation.amount}.`;
  }
  async function enableReminders() {
    if (!('Notification' in window)) { notify('This browser does not support desktop notifications. Use Chrome, Edge, or Firefox for best results.', 'error'); return; }
    if (!window.isSecureContext && location.hostname !== 'localhost') { notify('Notifications require HTTPS. Deploy on Vercel or use localhost.', 'error'); return; }
    try {
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      remindersEnabled = permission === 'granted';
      renderNotificationStatus();
      if (remindersEnabled) { notify('Browser reminders enabled. Keep Daymark open for scheduled alerts.'); checkReminders(); }
      else notify('Notifications are blocked. You can allow them in your browser site settings.', 'error');
    } catch { notify('Could not enable notifications in this browser.', 'error'); }
  }
  function renderNotificationStatus() {
    const supported = 'Notification' in window;
    remindersEnabled = supported && Notification.permission === 'granted';
    $('notifyBtn').classList.toggle('enabled', remindersEnabled);
    $('notifyIcon').textContent = remindersEnabled ? '♧' : '♧';
    $('notifyDot').style.display = remindersEnabled ? 'none' : 'block';
    const message = !supported ? 'This browser does not support desktop notifications.' : remindersEnabled ? 'Browser notifications are enabled. Keep Daymark open for scheduled reminders.' : Notification.permission === 'denied' ? 'Notifications are blocked for this site. Change this in your browser site settings.' : 'Enable notifications to receive reminders while Daymark is open.';
    $('reminderStatus').textContent = message;
    $('enableReminderBtn').textContent = remindersEnabled ? 'Reminders enabled' : 'Enable reminders';
    $('enableReminderBtn').disabled = remindersEnabled;
  }
  function reminderKey(t) { return `${t.due}|${t.reminder}`; }
  async function sendTaskNotification(t) {
    const title = `Daymark reminder: ${t.title}`;
    const options = { body: `${t.category || 'Personal'} · Due ${formatDate(t.due)}`, icon: './favicon.svg', badge: './favicon.svg', tag: `daymark-${t.id}`, data: { url: './' } };
    // Persistent service-worker notifications work on more mobile browsers than Notification().
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(title, options);
          return true;
        }
      } catch { /* Fall back to a page notification where supported. */ }
    }
    try {
      const notification = new Notification(title, options);
      notification.onclick = () => { window.focus(); notification.close(); };
      return true;
    } catch { return false; }
  }
  async function checkReminders() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const time = Date.now();
    for (const t of tasks) {
      if (t.completed || !t.reminder || t.reminder === 'none') continue;
      const key = reminderKey(t);
      if (t.reminderFiredKey === key) continue;
      const offset = REMINDER_OFFSETS[t.reminder];
      if (offset === null || offset === undefined) continue;
      const fireAt = new Date(t.due).getTime() - offset;
      const age = time - fireAt;
      // Deliberately limited catch-up window avoids showing obsolete alerts after a long absence.
      if (age >= 0 && age <= 6 * 60 * 60 * 1000) {
        t.reminderFiredKey = key; // Persist before awaiting to avoid duplicate notifications.
        persistTasks()
        await sendTaskNotification(t);
      } else if (age > 6 * 60 * 60 * 1000) {
        // If the reminder window has passed, mark it as expired so it is not reconsidered on every poll.
        t.reminderFiredKey = key;
      }
    }
    persistTasks()
  }
  function openSettings() {
    $('profileName').value = profile.name || '';
    $('profileInitial').value = profile.initial || '';
    $('themeSelect').value = appearance.theme || 'emerald';
    $('modeSelect').value = appearance.mode || 'light';
    updateProfilePreview(); renderNotificationStatus(); $('settingsDialog').showModal();
  }
  function updateProfilePreview() {
    const name = $('profileName').value.trim();
    const initial = $('profileInitial').value.trim();
    $('profilePreviewName').textContent = name || 'Your name';
    $('settingsAvatar').textContent = (initial || (name ? [...name][0] : 'U')).toUpperCase().slice(0, 2);
  }
  function downloadFile(filename, data, type) {
    const blob = new Blob([data], { type }); const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Quick add defaults.
  $('quickDue').value = localInputDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
  $('quickForm').addEventListener('submit', event => {
    event.preventDefault();
    const data = { title: $('quickTitle').value, due: $('quickDue').value, priority: $('quickPriority').value, category: $('quickCategory').value, reminder: $('quickReminder').value, repeat: $('quickRepeat').value, description: $('quickNotes').value };
    if (!addTask(data)) return;
    $('quickTitle').value = ''; $('quickNotes').value = '';
    $('quickTitle').focus();
  });
  $('advancedToggle').addEventListener('click', () => {
    advancedOpen = !advancedOpen;
    document.querySelector('.quick-advanced').classList.toggle('collapsed', !advancedOpen);
    $('advancedToggle').textContent = advancedOpen ? '− Less options' : '+ More options'; $('advancedToggle').setAttribute('aria-expanded', String(advancedOpen));
  });
  document.querySelectorAll('.nav').forEach(button => button.addEventListener('click', () => {
    view = button.dataset.view;
    document.querySelectorAll('.nav').forEach(nav => nav.classList.toggle('active', nav === button));
    render();
  }));
  $('searchInput').addEventListener('input', render);
  $('sortSelect').addEventListener('change', render);
  $('taskList').addEventListener('click', event => {
    const button = event.target.closest('[data-action]'); if (!button) return;
    const card = button.closest('[data-id]'); const t = tasks.find(task => task.id === card?.dataset.id); if (!t) return;
    switch (button.dataset.action) {
      case 'delete': if (confirm(`Delete “${t.title}”? This cannot be undone unless you have a backup.`)) { tasks = tasks.filter(x => x.id !== t.id); saveTasks(); notify('Task deleted.'); } break;
      case 'complete': case 'reopen': completeTask(t); break;
      case 'edit': openEdit(t); break;
      case 'tomorrow': t.due = new Date(new Date(t.due).getTime() + 86400000).toISOString(); t.reminderFiredKey = ''; saveTasks(); notify('Deadline moved one day later.'); break;
    }
  });
  $('editDue').addEventListener('input', updatePreview);
  $('editForm').addEventListener('submit', event => {
    event.preventDefault(); const t = tasks.find(x => x.id === editingId); if (!t) return;
    const due = validDate($('editDue').value); if (!due) { notify('Choose a valid date and time.', 'error'); return; }
    t.title = $('editTitle').value.trim(); t.due = due.toISOString(); t.priority = $('editPriority').value; t.category = $('editCategory').value;
    t.reminder = $('editReminder').value; t.repeat = $('editRepeat').value; t.description = $('editDescription').value.trim(); t.reminderFiredKey = '';
    saveTasks(); $('editDialog').close(); notify('Your changes have been saved.');
  });
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close)?.close()));
  $('settingsBtn').addEventListener('click', openSettings); $('profileBtn').addEventListener('click', openSettings);
  $('settingsForm').addEventListener('submit', event => {
    event.preventDefault();
    profile = { name: $('profileName').value.trim(), initial: $('profileInitial').value.trim().toUpperCase().slice(0, 2) };
    appearance = { theme: $('themeSelect').value, mode: $('modeSelect').value };
    try { localStorage.setItem(PROFILE_STORE, JSON.stringify(profile)); } catch {}
    applyProfile(); applyAppearance(true); $('settingsDialog').close(); notify('Profile and appearance saved.');
  });
  $('profileName').addEventListener('input', updateProfilePreview); $('profileInitial').addEventListener('input', updateProfilePreview);
  $('darkModeBtn').addEventListener('click', () => {
    const actualDark = document.body.dataset.mode === 'dark';
    appearance.mode = actualDark ? 'light' : 'dark'; applyAppearance(true);
  });
  $('notifyBtn').addEventListener('click', enableReminders); $('enableReminderBtn').addEventListener('click', enableReminders);
  $('focusAddBtn').addEventListener('click', () => { $('quickPanel').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('quickTitle').focus({ preventScroll: true }); });
  $('emptyAddBtn').addEventListener('click', () => { $('quickPanel').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('quickTitle').focus({ preventScroll: true }); });
  $('printBtn').addEventListener('click', () => window.print());
  function exportBackup() {
    const backup = { app: 'Daymark', schemaVersion: 2, exportedAt: now().toISOString(), profile, appearance, tasks };
    downloadFile(`daymark-backup-${now().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json'); notify('Backup exported. Keep it somewhere safe.');
  }
  $('exportBtn').addEventListener('click', exportBackup);
  $('exportBtnSettings').addEventListener('click', exportBackup);
  async function importBackupFile(event) {
    const file = event.target.files?.[0]; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const importedTasks = Array.isArray(parsed) ? parsed : parsed.tasks;
      if (!Array.isArray(importedTasks)) throw new Error('unsupported');
      const cleaned = importedTasks.filter(t => t && t.title && validDate(t.due)).map(t => ({
        ...makeTask({ title: String(t.title), due: t.due, description: t.description || '', category: t.category, priority: t.priority, reminder: t.reminder, repeat: t.repeat, seriesId: t.seriesId }),
        id: String(t.id || uid()), completed: Boolean(t.completed || t.archived), completedAt: t.completedAt || t.archivedAt || null, createdAt: t.createdAt || now().toISOString(), reminderFiredKey: ''
      }));
      if (confirm(`Import ${cleaned.length} tasks? This replaces the tasks currently saved in this browser.`)) {
        tasks = cleaned;
        if (parsed && !Array.isArray(parsed)) {
          if (parsed.profile && typeof parsed.profile === 'object') { profile = { name: String(parsed.profile.name || ''), initial: String(parsed.profile.initial || '') }; localStorage.setItem(PROFILE_STORE, JSON.stringify(profile)); }
          if (parsed.appearance && typeof parsed.appearance === 'object') { appearance = { theme: parsed.appearance.theme || 'emerald', mode: parsed.appearance.mode || 'light' }; applyAppearance(true); }
          applyProfile();
        }
        saveTasks(); notify('Backup imported successfully.');
      }
    } catch { alert('This file does not look like a valid Daymark / Due Manager backup.'); }
    event.target.value = '';
  }
  $('importFile').addEventListener('change', importBackupFile);
  $('importFileSettings').addEventListener('change', importBackupFile);
  if (window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener?.('change', () => { if (appearance.mode === 'system') applyAppearance(); });
  }
  // Notifications are checked only while the web app is open. Static hosting does not provide server push.
  setInterval(checkReminders, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkReminders(); render(); } });

  // Ensure loaded or migrated tasks are persisted under both local task keys.
  try {
    const savedTasks = JSON.stringify(tasks);
    localStorage.setItem(TASK_STORE, savedTasks);
    localStorage.setItem(TASK_STORE_BACKUP, savedTasks);
  } catch {}
  applyProfile(); applyAppearance(); render(); checkReminders(); restoreTasksFromDB();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
