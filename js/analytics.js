/* Spotlight 5 — anonymous learning events + teacher cabinet (Supabase) */
(function () {
  'use strict';

  const cfg = window.SP5_SUPABASE || {};
  const URL_BASE = String(cfg.url || '').replace(/\/+$/, '');
  const ANON_KEY = String(cfg.anonKey || '');
  const LEGACY_CODE_ENABLED = false;
  const ENABLED = /^https:\/\/.+\.supabase\.co$/i.test(URL_BASE) && ANON_KEY.length > 20;
  const QUEUE_KEY = 'sp5.analytics.queue';
  const EVENT_PREFIX = 'sp5.analytics.event.v2.';
  const LOCK_KEY = 'sp5.analytics.flush-lock.v2';
  const CLASS_KEY = 'sp5.classCode';
  const STUDENT_KEY = 'sp5.studentCode';
  const NAME_KEY = 'sp5.analytics.name';
  const NAME_SKIP_KEY = 'sp5.analytics.nameSkipped';
  const CLASS_SKIP_KEY = 'sp5.analytics.classSkipped';
  const TEACHER_KEY = 'sp5.teacherMode';
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toast = (text) => { if (window.SP5 && SP5.toast) SP5.toast(text); };

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function newStudentCode() {
    return 'ST-' + Math.random().toString(36).slice(2, 8).toUpperCase() + '-' + Date.now().toString(36).slice(-4).toUpperCase();
  }

  let studentCode = String(readJSON(STUDENT_KEY, '') || '');
  if (!studentCode) {
    studentCode = newStudentCode();
    writeJSON(STUDENT_KEY, studentCode);
  }

  function normalizeCode(value) {
    return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  }

  let classCode = normalizeCode(
    new URLSearchParams(window.location.search).get('class') ||
    readJSON(CLASS_KEY, '') ||
    cfg.defaultClass ||
    ''
  );
  if (classCode) writeJSON(CLASS_KEY, classCode);

  let studentName = String(readJSON(NAME_KEY, '') || '').trim().slice(0, 60);
  let nameSkipped = !!readJSON(NAME_SKIP_KEY, false);
  let classSkipped = !!readJSON(CLASS_SKIP_KEY, false);
  let teacherMode = !!readJSON(TEACHER_KEY, false);
  if (window.SP5_STUDENT && SP5_STUDENT.id) {
    classCode = '';
    studentName = String(SP5_STUDENT.identity.display_name || '').slice(0, 60);
  }

  // The old queue has no reliable class/identity per event. Keep it intact:
  // sending it automatically could attribute a student's work to another class.
  const legacyQueue = readJSON(QUEUE_KEY, []);
  let flushing = false;
  let flushTimer = null;
  const volatileEvents = new Map();
  let storageWarningShown = false;

  function warnQueueStorage() {
    if (storageWarningShown) return;
    storageWarningShown = true;
    toast('Не удалось сохранить результаты для учителя. Подключитесь к интернету и не закрывайте страницу.');
  }

  function pendingEvents() {
    const records = new Map(volatileEvents);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(EVENT_PREFIX)) continue;
        const raw = localStorage.getItem(key);
        try {
          const item = JSON.parse(raw);
          if (item && item.classCode && item.studentCode && item.event) records.set(key, item);
        } catch (e) { /* Leave unreadable records untouched. */ }
      }
    } catch (e) { warnQueueStorage(); }
    return Array.from(records, ([key, item]) => ({ key, item }))
      .filter(record => record.item.classCode === classCode && record.item.studentCode === studentCode)
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  function track(event, detail) {
    if (!LEGACY_CODE_ENABLED || !ENABLED || !classCode || !event) return;
    detail = detail || {};
    const payload = {
      event: event,
      module: detail.module || '',
      lesson: detail.lesson || '',
      task_type: detail.task_type || '',
      task_id: detail.task_id || '',
      correct: typeof detail.correct === 'boolean' ? detail.correct : null,
      score: Number.isFinite(Number(detail.score)) ? Number(detail.score) : null,
      total: Number.isFinite(Number(detail.total)) ? Number(detail.total) : null,
      duration: Number.isFinite(Number(detail.duration)) ? Number(detail.duration) : null,
      meta: Object.assign({}, detail.meta || {}, { student_name: studentName || '' }),
      ts: new Date().toISOString()
    };
    const key = EVENT_PREFIX + Date.now().toString(36) + '.' + Math.random().toString(36).slice(2) + '.' + Math.random().toString(36).slice(2);
    const item = { classCode: classCode, studentCode: studentCode, event: payload };
    try { localStorage.setItem(key, JSON.stringify(item)); }
    catch (e) { volatileEvents.set(key, item); warnQueueStorage(); }
    if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 12000);
  }

  async function flushBatch(onlyVolatile) {
    const records = pendingEvents().filter(record => !onlyVolatile || volatileEvents.has(record.key)).slice(0, 50);
    if (!records.length) return;
    const batchClass = classCode;
    const batchStudent = studentCode;
    const batch = records.map(record => record.item.event);
    try {
      const response = await fetch(URL_BASE + '/rest/v1/rpc/record_events', {
        method: 'POST',
        keepalive: true,
        headers: {
          'apikey': ANON_KEY,
          'Authorization': 'Bearer ' + ANON_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          p_class_code: batchClass,
          p_student_code: batchStudent,
          p_events: batch
        })
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      records.forEach(record => {
        volatileEvents.delete(record.key);
        try {
          // Avoid deleting a replacement written by another tab.
          const stored = localStorage.getItem(record.key);
          if (stored === JSON.stringify(record.item)) localStorage.removeItem(record.key);
        } catch (e) { warnQueueStorage(); }
      });
    } catch (e) {
      // Keep events in the local queue; retry on the next interval/online.
    }
  }

  async function flush() {
    if (!LEGACY_CODE_ENABLED || (window.SP5_STUDENT && SP5_STUDENT.id)) return;
    if (!ENABLED || !classCode || flushing || navigator.onLine === false) return;
    flushing = true;
    try {
      if (navigator.locks && navigator.locks.request) {
        await navigator.locks.request('spotlight5-analytics-flush', { ifAvailable: true }, lock => lock ? flushBatch() : undefined);
      } else {
        // Best-effort lease for older browsers that lack the Web Locks API.
        const token = Date.now().toString(36) + '.' + Math.random().toString(36).slice(2);
        let ownsLease = false;
        try {
          const old = readJSON(LOCK_KEY, null);
          if (!old || old.expires < Date.now()) {
            localStorage.setItem(LOCK_KEY, JSON.stringify({ token: token, expires: Date.now() + 30000 }));
            ownsLease = (readJSON(LOCK_KEY, {}) || {}).token === token;
          }
        } catch (e) { warnQueueStorage(); }
        if (ownsLease) {
          try { await flushBatch(); }
          finally {
            try { if ((readJSON(LOCK_KEY, {}) || {}).token === token) localStorage.removeItem(LOCK_KEY); } catch (e) { /* retry later */ }
          }
        } else if (volatileEvents.size) {
          // Volatile records exist only in this tab, so they can be sent without
          // claiming ownership of durable records held in shared localStorage.
          await flushBatch(true);
        }
      }
    } finally { flushing = false; }
  }

  function legacyQueueCount() {
    const items = readJSON(QUEUE_KEY, []);
    return Array.isArray(items) ? items.length : 0;
  }

  function downloadLegacyQueue() {
    const items = readJSON(QUEUE_KEY, []);
    if (!Array.isArray(items) || !items.length) {
      toast('Старых неотправленных результатов нет');
      return;
    }
    const blob = new Blob([JSON.stringify({ version: 1, events: items }, null, 2)], { type: 'application/json;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'spotlight5-unsent-results.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function rpc(name, payload) {
    if (!ENABLED) throw new Error('Supabase не настроен');
    const response = await fetch(URL_BASE + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        'apikey': ANON_KEY,
        'Authorization': 'Bearer ' + ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      let message = 'HTTP ' + response.status;
      try { const j = await response.json(); if (j && j.message) message = j.message; } catch (e) {}
      throw new Error(message);
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  let assignmentCache = new Map();
  const DONE_KEY = 'sp5.assignments.done';

  function doneMap() {
    const value = readJSON(DONE_KEY, {});
    return value && typeof value === 'object' ? value : {};
  }
  function isAssignmentDone(id) {
    return !!doneMap()[classCode + ':' + id];
  }
  function markAssignmentDone(id) {
    const map = doneMap();
    map[classCode + ':' + id] = new Date().toISOString();
    writeJSON(DONE_KEY, map);
  }

  async function getAssignments() { return []; }

  async function submitWriting() {
    throw new Error('Войдите в аккаунт ученика для отправки работы');
  }

  async function renderHomework() {
    const box = $('#homeworkBox');
    if (!box) return;
    if ((window.SP5_STUDENT && SP5_STUDENT.id) || !ENABLED || !classCode || teacherMode || new URLSearchParams(location.search).get('teacher') === '1') {
      box.hidden = true;
      return;
    }
    let list = [];
    try { list = await getAssignments(); } catch (e) { box.hidden = true; return; }
    assignmentCache = new Map(list.map(a => [a.id, a]));
    if (!list.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML =
      '<div class="homework-head"><div><span class="teacher-badge">Домашнее задание</span>' +
        '<h2>Что задано</h2><p>Сроки и темы от учителя. Отметь задание, когда закончишь.</p></div>' +
        '<span class="homework-count">' + list.length + '</span></div>' +
      '<div class="homework-list">' + list.map(a => {
        const done = isAssignmentDone(a.id);
        const due = a.due_at ? new Date(a.due_at) : null;
        const overdue = due && due.getTime() < Date.now() && !done;
        const dueText = due ? due.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' }) : 'без срока';
        return '<article class="homework-card ' + (done ? 'is-done' : '') + '">' +
          '<div class="homework-card-top"><span class="homework-kind">' + (a.kind === 'drill' ? 'Тренировка' : 'Задание') + '</span>' +
            '<span class="homework-due ' + (overdue ? 'is-overdue' : '') + '">до ' + esc(dueText) + '</span></div>' +
          '<b>' + esc(a.title) + '</b>' +
          (a.module ? '<span class="homework-module">' + esc(a.module) + (a.lesson_code ? ' · ' + esc(a.lesson_code) : '') + '</span>' : '') +
          (a.description ? '<p>' + esc(a.description) + '</p>' : '') +
          '<div class="homework-actions">' +
            (a.test_id || a.module ? '<button class="sp5-btn primary" type="button" data-hw-open="' + esc(a.id) + '">' + (done ? 'Открыть ещё раз' : 'Открыть') + '</button>' : '') +
            '<button class="sp5-btn" type="button" data-hw-done="' + esc(a.id) + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Выполнено' : 'Отметить выполненным') + '</button>' +
          '</div></article>';
      }).join('') + '</div>';
    $$('[data-hw-open]', box).forEach(btn => btn.addEventListener('click', () => {
      const a = assignmentCache.get(btn.dataset.hwOpen);
      if (!a) return;
      let mod = a.test_id ? SP5.MODULES.find(m => m.id === a.test_id || m.title === a.test_id) : null;
      if (!mod && a.module) mod = SP5.MODULES.find(m => m.title === a.module || m.label === a.module);
      if (mod && window.SP5UI && SP5UI.openTest) SP5UI.openTest(mod.id);
      else if (SP5.setView) SP5.setView('map');
    }));
    $$('[data-hw-done]', box).forEach(btn => btn.addEventListener('click', () => {
      const a = assignmentCache.get(btn.dataset.hwDone);
      if (!a) return;
      markAssignmentDone(a.id);
      track('assignment_complete', {
        module: a.module || '',
        task_type: a.kind || 'homework',
        task_id: a.id,
        correct: true,
        meta: { assignment_id: a.id, title: a.title, kind: a.kind }
      });
      toast('Задание отмечено');
      renderHomework();
    }));
  }

  function setClassCode(value) {
    const next = normalizeCode(value);
    classCode = next;
    classSkipped = false;
    writeJSON(CLASS_SKIP_KEY, false);
    writeJSON(CLASS_KEY, classCode);
    if (classCode) {
      toast('Класс подключён: ' + classCode);
      flush();
      renderHomework();
    } else {
      toast('Код класса удалён');
    }
  }

  let classModal = null;

  function ensureClassModal() {
    if (classModal) return classModal;
    classModal = document.createElement('div');
    classModal.className = 'modal';
    classModal.id = 'joinClassModal';
    classModal.hidden = true;
    classModal.innerHTML = '<div class="modal-box join-box" role="dialog" aria-modal="true" aria-labelledby="joinClassTitle">' +
      '<div class="join-head"><span class="teacher-badge">Подключение к классу</span>' +
      '<h2 id="joinClassTitle">Подключение ученика</h2>' +
      '<p>Код даёт учитель. Например, <b>6G-2026</b>. Он нужен, чтобы результаты попали в отчёт учителя.</p></div>' +
      '<label class="teacher-field">Код класса<input id="joinClassInput" maxlength="24" placeholder="6G-2026" autocomplete="off"></label>' +
      '<div id="joinClassError" class="teacher-error" hidden></div>' +
      '<div class="join-actions"><button class="sp5-btn primary" type="button" id="joinAccount">Войти с логином</button>' +
      '<button class="sp5-btn" type="button" id="joinClassSave">Подключиться по коду</button>' +
      '<button class="sp5-btn" type="button" id="joinClassSkip">Без класса</button></div>' +
      '<p class="join-note">Код хранится в этом браузере. Без класса сайт работает как обычно, но результаты не попадут учителю.</p></div>';
    document.body.appendChild(classModal);
    const err = (text) => {
      const box = $('#joinClassError', classModal);
      box.textContent = text;
      box.hidden = !text;
    };
    const save = () => {
      const code = normalizeCode($('#joinClassInput', classModal).value);
      if (code.length < 3) { err('Код слишком короткий'); return; }
      err('');
      classSkipped = false;
      writeJSON(CLASS_SKIP_KEY, false);
      classModal.hidden = true;
      setClassCode(code);
    };
    $('#joinAccount', classModal).addEventListener('click', () => {
      classModal.hidden = true;
      document.dispatchEvent(new Event('sp5:open-student-account'));
    });
    $('#joinClassSave', classModal).addEventListener('click', save);
    $('#joinClassInput', classModal).addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    $('#joinClassSkip', classModal).addEventListener('click', () => {
      classSkipped = true;
      writeJSON(CLASS_SKIP_KEY, true);
      classModal.hidden = true;
      toast('Без класса результаты не отправляются');
    });
    classModal.addEventListener('click', e => { if (e.target === classModal) classModal.hidden = true; });
    return classModal;
  }

  function maybeAskClass() {
    if (window.SP5_STUDENT && SP5_STUDENT.id) return;
    if (!ENABLED || classCode || classSkipped || teacherMode) return;
    if (new URLSearchParams(window.location.search).get('student') === '1') return;
    if (new URLSearchParams(window.location.search).get('teacher') === '1') return;
    ensureClassModal();
    $('#joinClassInput', classModal).value = '';
    const box = $('#joinClassError', classModal);
    if (box) box.hidden = true;
    classModal.hidden = false;
    setTimeout(() => { const i = $('#joinClassInput', classModal); if (i) i.focus(); }, 100);
  }

  function askClassCode() {
    if (!ENABLED) { toast('Supabase не настроен'); return; }
    ensureClassModal();
    $('#joinClassInput', classModal).value = classCode || '';
    classModal.hidden = false;
    setTimeout(() => { const i = $('#joinClassInput', classModal); if (i) i.focus(); }, 100);
  }

  let nameModal = null;

  function ensureNameModal() {
    if (nameModal) return nameModal;
    nameModal = document.createElement('div');
    nameModal.className = 'modal';
    nameModal.id = 'joinNameModal';
    nameModal.hidden = true;
    nameModal.innerHTML = '<div class="modal-box join-box" role="dialog" aria-modal="true" aria-labelledby="joinTitle">' +
      '<div class="join-head"><span class="teacher-badge">Класс ' + esc(classCode) + '</span>' +
      '<h2 id="joinTitle">Как тебя зовут?</h2>' +
      '<p>Имя или никнейм увидит только учитель. Можно пропустить — тогда в отчёте будет код.</p></div>' +
      '<label class="teacher-field">Имя / никнейм<input id="joinNameInput" maxlength="60" placeholder="Например, Аня или 5G-01"></label>' +
      '<div class="join-actions"><button class="sp5-btn primary" type="button" id="joinNameSave">Сохранить</button>' +
      '<button class="sp5-btn" type="button" id="joinNameSkip">Пропустить</button></div>' +
      '<p class="join-note">Это не регистрация: аккаунта ученика нет, только подпись к анонимным событиям.</p></div>';
    document.body.appendChild(nameModal);
    const save = () => {
      const value = $('#joinNameInput', nameModal).value.trim();
      if (!value) { $('#joinNameInput', nameModal).focus(); return; }
      studentName = value.slice(0, 60);
      writeJSON(NAME_KEY, studentName);
      writeJSON(NAME_SKIP_KEY, false);
      nameSkipped = false;
      nameModal.hidden = true;
      track('student_join', { meta: { class_code: classCode } });
      flush();
      toast('Имя сохранено');
    };
    $('#joinNameSave', nameModal).addEventListener('click', save);
    $('#joinNameInput', nameModal).addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    $('#joinNameSkip', nameModal).addEventListener('click', () => {
      writeJSON(NAME_SKIP_KEY, true);
      nameSkipped = true;
      nameModal.hidden = true;
    });
    nameModal.addEventListener('click', e => { if (e.target === nameModal) nameModal.hidden = true; });
    return nameModal;
  }

  function maybeAskName() {
    if (window.SP5_STUDENT && SP5_STUDENT.id) return;
    if (!ENABLED || !classCode || studentName || nameSkipped || teacherMode) return;
    if (new URLSearchParams(window.location.search).get('teacher') === '1') return;
    ensureNameModal();
    $('#joinNameInput', nameModal).value = '';
    nameModal.hidden = false;
    setTimeout(() => { const i = $('#joinNameInput', nameModal); if (i) i.focus(); }, 100);
  }

  function setStudentName(value) {
    studentName = String(value || '').trim().slice(0, 60);
    writeJSON(NAME_KEY, studentName);
    writeJSON(NAME_SKIP_KEY, false);
    toast(studentName ? 'Имя сохранено' : 'Имя удалено');
  }

  function clearStudentProfile() {
    classCode = '';
    studentName = '';
    nameSkipped = false;
    classSkipped = false;
    writeJSON(CLASS_KEY, '');
    writeJSON(NAME_KEY, '');
    writeJSON(NAME_SKIP_KEY, false);
    writeJSON(CLASS_SKIP_KEY, false);
    writeJSON('sp5.student', '');
    if (classModal) classModal.hidden = true;
    if (nameModal) nameModal.hidden = true;
    renderHomework();
    toast('Профиль отключён');
  }

  function editStudentName() {
    if (!ENABLED) { toast('Сначала подключите Supabase'); return; }
    if (!classCode) { toast('Сначала подключите класс'); return; }
    ensureNameModal();
    $('#joinNameInput', nameModal).value = studentName || '';
    nameModal.hidden = false;
    setTimeout(() => { const i = $('#joinNameInput', nameModal); if (i) { i.focus(); i.select(); } }, 100);
  }

  function setupText() {
    return '<div class="teacher-setup">' +
      '<div class="teacher-badge">Supabase</div>' +
      '<h3>Кабинет учителя ещё не подключён</h3>' +
      '<p>Нужно создать проект Supabase, выполнить SQL из <code>supabase/schema.sql</code>, создать учителя в Authentication → Users и заполнить <code>js/supabase-config.js</code>.</p>' +
      '<p class="sp5-muted">После этого ученики открывают ссылку с кодом класса, а учитель входит по email и паролю.</p>' +
      '</div>';
  }

  let modal = null;
  let clientPromise = null;
  let selectedClassId = null;
  let teacherTab = 'overview';
  let teacherState = null;
  let selectedStudentKey = null;

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'teacherModal';
    modal.hidden = true;
    modal.innerHTML = '<div class="modal-box sp5-box" role="dialog" aria-modal="true" aria-labelledby="teacherTitle">' +
      '<div class="sp5-head"><div><p class="eyebrow">Кабинет учителя</p><h2 id="teacherTitle">Кабинет учителя</h2>' +
      '<p>Анонимные события, тесты и прогресс — только для вашего класса.</p></div>' +
      '<button class="icon-btn" type="button" data-teacher-close aria-label="Закрыть">' + (window.SP5 ? SP5.icon('x') : '×') + '</button></div>' +
      '<div class="sp5-body" id="teacherBody"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeTeacher();
      if (event.target.closest('[data-teacher-close]')) closeTeacher();
    });
    return modal;
  }

  function closeTeacher() {
    if (modal) modal.hidden = true;
  }

  function setTeacherMode(value) {
    teacherMode = !!value;
    writeJSON(TEACHER_KEY, teacherMode);
    if (teacherMode) {
      if (classModal) classModal.hidden = true;
      if (nameModal) nameModal.hidden = true;
      renderHomework();
    }
  }

  function clearTeacherMode() {
    teacherMode = false;
    writeJSON(TEACHER_KEY, false);
  }

  function openTeacher() {
    if (window.SP5_STUDENT && SP5_STUDENT.id) { toast('Сначала выйдите из аккаунта ученика'); return; }
    setTeacherMode(true);
    ensureModal();
    modal.hidden = false;
    const body = $('#teacherBody', modal);
    if (!ENABLED) {
      body.innerHTML = setupText();
      bindSetup();
      return;
    }
    body.innerHTML = '<div class="teacher-loading">Загрузка Supabase…</div>';
    getClient()
      .then(client => client.auth.getSession().then(({ data }) => {
        if (data && data.session) renderCabinet(client, data.session);
        else renderLogin(client);
      }))
      .catch(err => {
        body.innerHTML = '<div class="teacher-error">Не удалось подключить Supabase: ' + esc(err.message || err) + '</div>';
      });
  }

  function bindSetup() {
    // No interactive controls yet: setup instructions live in the README/schema.
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (window.supabase) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Не загрузился Supabase SDK'));
      document.head.appendChild(s);
    });
  }

  function getClient() {
    if (!ENABLED) return Promise.reject(new Error('Supabase не настроен'));
    if (clientPromise) return clientPromise;
    clientPromise = loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.js')
      .then(() => {
        if (!window.supabase || !window.supabase.createClient) throw new Error('Supabase SDK недоступен');
        return window.supabase.createClient(URL_BASE, ANON_KEY);
      });
    return clientPromise;
  }

  function renderLogin(client, message) {
    const body = $('#teacherBody', modal);
    body.innerHTML =
      '<div class="teacher-login">' +
        '<p class="sp5-muted">Вход для учителя. Ученикам вход не нужен — они открывают ссылку класса.</p>' +
        '<label class="teacher-field">Email<input id="teacherEmail" type="email" autocomplete="username" placeholder="teacher@school.ru"></label>' +
        '<label class="teacher-field">Пароль<input id="teacherPass" type="password" autocomplete="current-password" placeholder="••••••••"></label>' +
        (message ? '<div class="teacher-error">' + esc(message) + '</div>' : '') +
        '<button class="sp5-btn primary" type="button" id="teacherLoginBtn">Войти</button>' +
        '<button class="sp5-btn" type="button" id="teacherResetBtn">Забыли пароль?</button>' +
        '<p class="teacher-hint" id="teacherResetStatus" role="status">Для восстановления укажите email учителя и нажмите «Забыли пароль?».</p>' +
      '</div>';
    const submit = async () => {
      const email = $('#teacherEmail', body).value.trim();
      const password = $('#teacherPass', body).value;
      if (!email || !password) return;
      const btn = $('#teacherLoginBtn', body);
      btn.disabled = true;
      btn.textContent = 'Входим…';
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        btn.disabled = false;
        btn.textContent = 'Войти';
        renderLogin(client, error.message);
        return;
      }
      renderCabinet(client, data.session);
    };
    $('#teacherResetBtn', body).addEventListener('click', async () => {
      const field = $('#teacherEmail', body), btn = $('#teacherResetBtn', body);
      const status = $('#teacherResetStatus', body);
      if (!field.value.trim() || !field.reportValidity()) { field.focus(); return; }
      btn.disabled = true;
      status.textContent = 'Запрашиваем письмо…';
      try {
        const redirectTo = new URL('reset.html', window.location.href).href;
        const { error } = await client.auth.resetPasswordForEmail(field.value.trim(), { redirectTo });
        status.textContent = error ? 'Не удалось запросить письмо. Попробуйте позже.' :
          'Если такой учётный счёт существует, письмо будет отправлено. Проверьте также спам.';
      } catch (_) { status.textContent = 'Ошибка соединения. Попробуйте позже.'; }
      finally { btn.disabled = false; }
    });
    $('#teacherLoginBtn', body).addEventListener('click', submit);
    $('#teacherPass', body).addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  }

  function showQr(link) {
    let qr = $('#classQrModal');
    if (!qr) {
      qr = document.createElement('div');
      qr.className = 'modal';
      qr.id = 'classQrModal';
      qr.hidden = true;
      qr.innerHTML = '<div class="modal-box qr-box" role="dialog" aria-modal="true">' +
        '<div class="qr-head"><div><span class="teacher-badge">Вход в класс</span><h3>QR-код класса</h3>' +
        '<p>Покажите на доске или отправьте в чат.</p></div>' +
        '<button class="icon-btn" type="button" data-qr-close aria-label="Закрыть">' + (window.SP5 ? SP5.icon('x') : '×') + '</button></div>' +
        '<img id="classQrImg" alt="QR-код для входа в класс">' +
        '<code id="classQrLink"></code>' +
        '<button class="sp5-btn primary" type="button" data-qr-copy>Скопировать ссылку</button></div>';
      document.body.appendChild(qr);
      qr.addEventListener('click', e => {
        if (e.target === qr || e.target.closest('[data-qr-close]')) qr.hidden = true;
      });
      $('[data-qr-copy]', qr).addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(link); toast('Ссылка скопирована'); } catch (e) { toast('Не удалось скопировать'); }
      });
    }
    $('#classQrImg', qr).src = 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=' + encodeURIComponent(link);
    $('#classQrLink', qr).textContent = link;
    qr.hidden = false;
  }

  function printParentReport(st, errors, byModule, note) {
    const win = window.open('', '_blank', 'width=820,height=900');
    if (!win) { toast('Разрешите всплывающие окна для PDF'); return; }
    const tests = st.tests || [];
    const avg = tests.length ? Math.round(tests.reduce((s, t) => s + (Number(t.total) ? Number(t.score) / Number(t.total) : 0), 0) / tests.length * 100) : null;
    const errorRows = (errors || []).slice(0, 80).map(e => {
      const m = e.metadata || {};
      return '<tr><td>' + esc(e.module || '—') + '</td><td>' + esc(m.question || e.task_id || '—') + '</td>' +
        '<td>' + esc(m.chosen || '—') + '</td><td>' + esc(m.answer || '—') + '</td></tr>';
    }).join('');
    const modules = Array.from((byModule || new Map()).entries()).map(([name, lessons]) =>
      '<li><b>' + esc(name) + '</b> — ' + lessons.length + ' уроков: ' + esc(lessons.join(', ')) + '</li>').join('');
    win.document.write('<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Отчёт для родителей</title><style>' +
      'body{font-family:Segoe UI,Arial,sans-serif;color:#182033;padding:32px;line-height:1.5}h1{font-size:24px;margin:0 0 4px}' +
      'h2{font-size:15px;margin:24px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border-bottom:1px solid #dde3ee;padding:7px;text-align:left;vertical-align:top}th{font-size:10px;color:#68738c;text-transform:uppercase}' +
      '.muted{color:#68738c;font-size:12px}.kpi{display:flex;gap:20px;margin:18px 0;padding:14px;border:1px solid #dde3ee;border-radius:10px}.kpi b{font-size:20px;display:block}.kpi span{font-size:10px;color:#68738c}' +
      '@media print{body{padding:0}.noprint{display:none}}</style></head><body>' +
      '<h1>Отчёт для родителей</h1><p class="muted">Spotlight 5 · 6Г · ' + new Date().toLocaleDateString('ru-RU') + '</p>' +
      '<h2>Ученик: ' + esc(st.name || 'Без имени') + '</h2><p class="muted">Код: ' + esc(st.code) + '</p>' +
      '<div class="kpi"><div><b>' + st.lessons.size + '</b><span>уроков завершено</span></div><div><b>' + tests.length + '</b><span>тестов</span></div>' +
      '<div><b>' + (avg == null ? '—' : avg + '%') + '</b><span>средний результат</span></div><div><b>' + st.errors + '</b><span>ошибок</span></div></div>' +
      '<h2>Пройденные модули</h2><ul>' + (modules || '<li>Пока нет завершённых уроков.</li>') + '</ul>' +
      (note ? '<h2>Комментарий учителя</h2><p>' + esc(note) + '</p>' : '') +
      '<h2>Ошибки, над которыми стоит поработать</h2>' +
      (errorRows ? '<table><thead><tr><th>Модуль</th><th>Задание</th><th>Ответ ученика</th><th>Верно</th></tr></thead><tbody>' + errorRows + '</tbody></table>' :
        '<p>Ошибок нет.</p>') +
      '<p class="muted" style="margin-top:30px">Для печати: Ctrl+P / «Сохранить как PDF».</p>' +
      '<button class="noprint" onclick="window.print()" style="padding:10px 16px;border:0;border-radius:8px;background:#4053c9;color:#fff;font-weight:700;cursor:pointer">Печать / PDF</button>' +
      '</body></html>');
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch (e) {} }, 400);
  }

  async function renderCabinet(client, session) {
    teacherState = null;
    const body = $('#teacherBody', modal);
    body.innerHTML = '<div class="teacher-loading">Загружаем классы…</div>';
    const { data: classes, error } = await client.from('classes').select('*').order('created_at', { ascending: true });
    if (error) {
      body.innerHTML = '<div class="teacher-error">Не удалось загрузить классы: ' + esc(error.message) + '</div>';
      return;
    }
    if (!classes || !classes.length) {
      renderCreateClass(client, session);
      return;
    }
    if (!selectedClassId || !classes.some(c => c.id === selectedClassId)) selectedClassId = classes[0].id;
    const selected = classes.find(c => c.id === selectedClassId) || classes[0];
    const joinLink = location.origin + location.pathname + '?student=1';
    body.innerHTML =
      '<div class="teacher-workspace">' +
      '<div class="teacher-top"><div class="teacher-ident"><span class="teacher-kicker">Учитель</span>' +
        '<b>' + esc(session.user.email || 'Аккаунт учителя') + '</b></div>' +
        '<button class="sp5-btn" type="button" id="teacherLogout">Выйти</button></div>' +
      '<div class="teacher-classbar">' +
        '<label class="teacher-field">Текущий класс<select id="teacherClassSelect">' +
          classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === selected.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') +
        '</select></label><button class="sp5-btn" type="button" id="teacherNewClass">Добавить класс</button></div>' +
      '<div class="teacher-main-tabs" role="tablist" aria-label="Разделы кабинета">' +
        '<button type="button" role="tab" aria-selected="true" aria-controls="teacherStatsPanel" id="teacherStatsTab">Статистика</button>' +
        '<button type="button" role="tab" aria-selected="false" aria-controls="teacherStudentsPanel" id="teacherStudentsTab">Управление учениками</button>' +
        '<button type="button" role="tab" aria-selected="false" aria-controls="teacherArchivePanel" id="teacherArchiveTab">Старые данные</button></div>' +
      '<section id="teacherStatsPanel" role="tabpanel" aria-labelledby="teacherStatsTab"></section>' +
      '<section id="teacherStudentsPanel" role="tabpanel" aria-labelledby="teacherStudentsTab" hidden>' +
        '<div class="teacher-invite"><div><h3>Вход для учеников</h3>' +
        '<p>Отправьте ссылку ученикам. Логин у всех 4, пароль у каждого свой.</p></div>' +
        '<div class="teacher-action-group"><button class="sp5-btn" type="button" id="teacherCopyLink">Копировать ссылку</button>' +
        '<button class="sp5-btn" type="button" id="teacherQR">Показать QR-код</button></div></div>' +
      '</section>' +
      '<section id="teacherArchivePanel" role="tabpanel" aria-labelledby="teacherArchiveTab" hidden>' +
        '<div class="teacher-archive-head"><div><h3>Архив прежней системы</h3>' +
        '<p>Здесь хранятся результаты старых профилей. Они не объединяются с новыми аккаунтами.</p></div>' +
        '<div class="teacher-action-group"><button class="sp5-btn" type="button" id="teacherRefresh">Обновить</button>' +
        '<button class="sp5-btn" type="button" id="teacherExcel">Скачать Excel</button></div></div>' +
        '<div class="teacher-tabs" aria-label="Отчёты архива">' +
        '<button class="teacher-tab is-active" type="button" data-teacher-tab="overview">Обзор</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="students">Профили</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="modules">Модули</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="assignments">Задания</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="writings">Письменные работы</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="voice">Аудиозаписи</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="errors">Ошибки</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="common">Общие ошибки</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="events">События</button></div>' +
        '<div id="teacherReport"><div class="teacher-loading">Откройте архив для загрузки отчётов.</div></div>' +
      '</section></div>';

    if (window.SP5_STUDENT_ADMIN) window.SP5_STUDENT_ADMIN.mount(client, selected);
    teacherTab = 'overview';
    let archiveLoaded = false;
    const sections = ['Stats', 'Students', 'Archive'];
    function selectSection(section) {
      sections.forEach(name => {
        $('#teacher' + name + 'Panel', body).hidden = name !== section;
        $('#teacher' + name + 'Tab', body).setAttribute('aria-selected', String(name === section));
      });
      if (section === 'Archive' && !archiveLoaded) { archiveLoaded = true; loadReport(client, selected); }
    }
    sections.forEach(name => {
      $('#teacher' + name + 'Tab', body).onclick = () => selectSection(name);
    });
    if (window.SP5_TEACHER_STATS) window.SP5_TEACHER_STATS.mount(client, selected, $('#teacherStatsPanel', body));
    const tabs = $('.teacher-main-tabs', body);
    tabs.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const current = sections.findIndex(name => $('#teacher' + name + 'Tab', body).getAttribute('aria-selected') === 'true');
      const next = sections[(current + (e.key === 'ArrowRight' ? 1 : sections.length - 1)) % sections.length];
      selectSection(next);
      $('#teacher' + next + 'Tab', body).focus();
    });
    $('#teacherLogout', body).addEventListener('click', async () => {
      await client.auth.signOut();
      clearTeacherMode();
      closeTeacher();
    });
    $('#teacherNewClass', body).addEventListener('click', () => renderCreateClass(client, session));
    $('#teacherClassSelect', body).addEventListener('change', e => {
      selectedClassId = e.target.value;
      teacherTab = 'overview';
      renderCabinet(client, session);
    });
    $('#teacherRefresh', body).addEventListener('click', () => {
      const current = classes.find(c => c.id === selectedClassId) || selected;
      loadReport(client, current);
    });
    $('#teacherExcel', body).addEventListener('click', exportExcel);
    $('#teacherQR', body).addEventListener('click', () => showQr(joinLink));
    $$('[data-teacher-tab]', body).forEach(btn => btn.addEventListener('click', () => {
      teacherTab = btn.dataset.teacherTab;
      $$('[data-teacher-tab]', body).forEach(b => b.classList.toggle('is-active', b === btn));
      renderTeacherReport();
    }));
    $('#teacherCopyLink', body).addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(joinLink);
        toast('Ссылка скопирована');
      } catch (e) {
        toast('Не удалось скопировать ссылку');
      }
    });
  }

  function newInternalClassCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return 'C-' + Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function renderCreateClass(client, session) {
    const body = $('#teacherBody', modal);
    body.innerHTML =
      '<div class="teacher-top"><div><span class="teacher-badge">Учитель</span><b>' + esc(session.user.email || '') + '</b></div>' +
        '<button class="sp5-btn" type="button" id="teacherLogout2">Выйти</button></div>' +
      '<div class="teacher-create">' +
        '<h3>Создайте класс</h3>' +
        '<p class="sp5-muted">Укажите название. Входы учеников можно создать после добавления класса.</p>' +
        '<label class="teacher-field">Название<input id="newClassName" maxlength="100" placeholder="5 Г · английский"></label>' +
        '<p id="newClassStatus" class="teacher-error" role="status" hidden></p>' +
        '<button class="sp5-btn primary" type="button" id="createClassBtn">Создать класс</button>' +
      '</div>';
    $('#teacherLogout2', body).addEventListener('click', async () => {
      await client.auth.signOut();
      clearTeacherMode();
      closeTeacher();
    });
    $('#createClassBtn', body).addEventListener('click', async () => {
      const name = $('#newClassName', body).value.trim();
      const status = $('#newClassStatus', body);
      const btn = $('#createClassBtn', body);
      function fail(message) { status.textContent = message; status.hidden = false; }
      if (!name) { fail('Введите название класса.'); return; }
      status.hidden = true;
      btn.disabled = true;
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const code = newInternalClassCode();
          const { data, error } = await client.from('classes').insert({ name, code }).select().single();
          if (error && error.code === '23505' && attempt < 2) continue;
          if (error || !data) { fail('Не удалось создать класс. Проверьте подключение и повторите.'); return; }
          selectedClassId = data.id;
          renderCabinet(client, session);
          return;
        }
      } catch (_) {
        fail('Не удалось создать класс. Проверьте подключение и повторите.');
      } finally { btn.disabled = false; }
    });
  }

  const TOTAL_LESSONS = 75;
  const EVENT_LABELS = {
    lesson_open: 'Открыл урок',
    lesson_complete: 'Завершил урок',
    practice_answer: 'Задание',
    test_start: 'Начал тест',
    test_answer: 'Ответ в тесте',
    test_complete: 'Тест завершён',
    student_join: 'Подключился к классу'
  };
  const TYPE_LABELS = {
    vocab: 'Лексика',
    grammar: 'Грамматика',
    reading: 'Чтение',
    word: 'Слова',
    gap: 'Пропуск',
    test: 'Тест'
  };
  const eventName = e => (e.metadata && e.metadata.student_name) || '';
  const studentLabel = e => eventName(e) || e.student_code || '—';
  const percent = (ok, total) => total ? Math.round(ok / total * 100) : null;
  const fmtDate = value => {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  function commonErrorRows(rows) {
    const nameByCode = new Map();
    rows.forEach(e => {
      if (eventName(e) && e.student_code) nameByCode.set(e.student_code, eventName(e));
    });
    const keyFor = e => (eventName(e) || nameByCode.get(e.student_code) || e.student_code || 'unknown').toLowerCase();
    const map = new Map();
    rows.forEach(e => {
      if (e.event_type !== 'test_answer' && e.event_type !== 'practice_answer') return;
      const meta = e.metadata || {};
      const question = String(meta.question || e.task_id || '').trim();
      if (!question) return;
      const key = (e.module || '') + '|' + (e.task_type || '') + '|' + question;
      if (!map.has(key)) {
        map.set(key, {
          question: question,
          module: e.module || '—',
          task_type: e.task_type || '—',
          answer: meta.answer || '',
          attempts: 0,
          wrong: 0,
          students: new Set(),
          wrongStudents: new Set(),
          choices: new Map()
        });
      }
      const item = map.get(key);
      item.attempts++;
      item.students.add(keyFor(e));
      if (e.correct === false) {
        item.wrong++;
        item.wrongStudents.add(keyFor(e));
        if (meta.chosen) item.choices.set(meta.chosen, (item.choices.get(meta.chosen) || 0) + 1);
      }
      if (!item.answer && meta.answer) item.answer = meta.answer;
    });
    return Array.from(map.values()).map(item => {
      const choices = Array.from(item.choices.entries()).sort((a, b) => b[1] - a[1]);
      return Object.assign(item, {
        rate: item.attempts ? Math.round(item.wrong / item.attempts * 100) : 0,
        popularWrong: choices.length ? choices[0][0] : '',
        studentsCount: item.students.size,
        wrongStudentsCount: item.wrongStudents.size
      });
    }).filter(item => item.attempts >= 2)
      .sort((a, b) => b.wrong - a.wrong || b.rate - a.rate);
  }

  /* --------------------------------------------------- voice recordings */
  // Аудио хранится в writings без новой схемы: один data URL разбит на части.
  // module: SPEAK:<id>:<phrase>, lesson_code: SPK-<part>-<total>.
  function isVoiceModule(module) {
    return /^SPEAK:/i.test(String(module || ''));
  }

  function parseVoiceModule(module) {
    const value = String(module || '');
    if (!isVoiceModule(value)) return null;
    const rest = value.slice(value.indexOf(':') + 1);
    const sep = rest.indexOf(':');
    return {
      id: sep >= 0 ? rest.slice(0, sep) : rest,
      phrase: sep >= 0 ? rest.slice(sep + 1).trim() : ''
    };
  }

  function parseVoiceLesson(code) {
    const m = /^SPK-(\d{1,6})-(\d{1,6})$/i.exec(String(code || '').trim());
    if (!m) return null;
    const index = Number(m[1]);
    const total = Number(m[2]);
    if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < 1 || index > total) return null;
    return { index: index, total: total };
  }

  function groupVoiceRecordings(rows) {
    const groups = new Map();
    (rows || []).forEach(row => {
      if (!row || !isVoiceModule(row.module)) return;
      const module = String(row.module);
      const studentCode = String(row.student_code || '');
      const key = studentCode + '\u0000' + module;
      let group = groups.get(key);
      if (!group) {
        const parsedModule = parseVoiceModule(module) || { phrase: '' };
        group = {
          key: key,
          studentCode: studentCode,
          studentName: '',
          module: module,
          phrase: parsedModule.phrase || 'Фраза не указана',
          updatedAt: row.updated_at || '',
          chunks: new Map(),
          totals: new Set(),
          malformed: 0
        };
        groups.set(key, group);
      }
      if (!group.studentName && row.student_name) group.studentName = String(row.student_name);
      if (row.updated_at && (!group.updatedAt || String(row.updated_at) > String(group.updatedAt))) group.updatedAt = row.updated_at;
      const part = parseVoiceLesson(row.lesson_code);
      if (!part) { group.malformed++; return; }
      group.totals.add(part.total);
      const previous = group.chunks.get(part.index);
      if (!previous || String(row.updated_at || '') >= String(previous.updatedAt || '')) {
        group.chunks.set(part.index, { body: row.body == null ? '' : String(row.body), updatedAt: row.updated_at || '' });
      }
    });
    return Array.from(groups.values()).map(group => {
      const issues = [];
      const totals = Array.from(group.totals);
      const total = totals.length === 1 ? totals[0] : 0;
      if (totals.length > 1) issues.push('Фрагменты относятся к разным версиям записи.');
      if (group.malformed) issues.push('Часть фрагментов повреждена.');
      if (!totals.length && !group.malformed) issues.push('Не найдены номера фрагментов.');
      const missing = [];
      if (total > 0) {
        for (let index = 1; index <= total; index++) if (!group.chunks.has(index)) missing.push(index);
      }
      let dataUrl = '';
      if (!issues.length && !missing.length && total > 0) {
        const parts = [];
        for (let index = 1; index <= total; index++) parts.push(group.chunks.get(index).body);
        dataUrl = parts.join('');
        if (!/^data:audio\//i.test(dataUrl)) issues.push('Собранные фрагменты не являются аудиофайлом.');
      }
      return {
        key: group.key,
        studentCode: group.studentCode,
        studentName: group.studentName || group.studentCode || 'Без имени',
        module: group.module,
        phrase: group.phrase,
        updatedAt: group.updatedAt,
        expectedTotal: total,
        received: group.chunks.size,
        missing: missing,
        issues: issues,
        dataUrl: dataUrl,
        complete: !issues.length && !missing.length && !!dataUrl
      };
    }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) ||
      String(a.studentName).localeCompare(String(b.studentName), 'ru'));
  }

  function formatMissingParts(numbers) {
    const shown = numbers.slice(0, 12).join(', ');
    return numbers.length > 12 ? shown + ' и ещё ' + (numbers.length - 12) : shown;
  }

  // В writings попадают и тексты, и части аудио. Читаем все страницы (до 10 000 строк),
  // иначе лимит в 1000 строк Supabase мог бы обрезать запись посередине.
  async function loadWritings(client, cls) {
    const pageSize = 1000;
    let all = [];
    for (let from = 0; from < 10000; from += pageSize) {
      const { data, error } = await client
        .from('writings')
        .select('*')
        .eq('class_id', cls.id)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) return { data: all, error: error };
      const batch = data || [];
      all = all.concat(batch);
      if (batch.length < pageSize) return { data: all, error: null };
    }
    return { data: all, error: null };
  }

  async function loadReport(client, cls) {
    const host = $('#teacherReport', modal);
    if (!host) return;
    host.innerHTML = '<div class="teacher-loading">Считаем отчёт…</div>';
    // Supabase returns at most 1000 rows per request by default (project API max rows).
    // Load every page instead of one .limit(5000), otherwise older students disappear.
    const pageSize = 1000;
    let rows = [];
    let from = 0;
    while (from < 10000) {
      const { data, error } = await client
        .from('events')
        .select('*')
        .eq('class_id', cls.id)
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) {
        host.innerHTML = '<div class="teacher-error">Не удалось загрузить события: ' + esc(error.message) + '</div>';
        return;
      }
      const batch = data || [];
      rows = rows.concat(batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }
    let assignments = [], writings = [], notes = [], writingsError = '';
    try {
      const [a, w, n] = await Promise.all([
        client.from('assignments').select('*').eq('class_id', cls.id).order('created_at', { ascending: false }),
        loadWritings(client, cls),
        client.from('student_notes').select('*').eq('class_id', cls.id)
      ]);
      assignments = a.data || [];
      if (w.error) writingsError = w.error.message || 'ошибка загрузки';
      writings = w.data || [];
      notes = n.data || [];
    } catch (e) {
      if (!writingsError) writingsError = (e && e.message) ? e.message : 'ошибка сети';
    }
    if (!host.isConnected || $('#teacherReport', modal) !== host) return;
    teacherState = { client, cls, rows: rows, assignments, writings, notes, writingsError };
    renderTeacherReport();
  }

  function renderTeacherReport() {
    const host = $('#teacherReport', modal);
    if (!host || !teacherState) return;
    $$('[data-teacher-tab]', modal).forEach(b => b.classList.toggle('is-active', b.dataset.teacherTab === teacherTab));
    const rows = teacherState.rows;
    const students = new Map();
    const modules = new Map();
    const cats = new Map();
    const lessonsDone = new Set();
    const tests = [];
    const errors = [];
    const nameByCode = new Map();
    rows.forEach(e => {
      const name = eventName(e);
      if (name && e.student_code) nameByCode.set(e.student_code, name);
    });
    const keyFor = e => (eventName(e) || nameByCode.get(e.student_code) || e.student_code || 'unknown').toLowerCase();

    const ensureStudent = e => {
      const name = eventName(e) || nameByCode.get(e.student_code) || '';
      const key = (name || e.student_code || 'unknown').toLowerCase();
      if (!students.has(key)) {
        students.set(key, { key: key, name: name || '', code: e.student_code || '', lessons: new Set(), tests: [], errors: 0, last: e.created_at, events: 0 });
      }
      const st = students.get(key);
      st.events++;
      if (e.created_at > st.last) st.last = e.created_at;
      return st;
    };

    rows.forEach(e => {
      const st = ensureStudent(e);
      if (e.event_type === 'lesson_complete') {
        st.lessons.add((e.module || '') + '|' + (e.lesson_code || ''));
        lessonsDone.add((e.module || '') + '|' + (e.lesson_code || ''));
      }
      if (e.event_type === 'test_complete') {
        st.tests.push(e);
        tests.push(e);
      }
      if (e.event_type === 'test_answer') {
        const key = e.task_type || 'other';
        if (!cats.has(key)) cats.set(key, { ok: 0, total: 0 });
        const c = cats.get(key);
        c.total++;
        if (e.correct) c.ok++;
        else { st.errors++; errors.push(e); }
      }
      if (e.event_type === 'practice_answer' && e.correct === false) {
        st.errors++;
        errors.push(e);
      }
      const mod = e.module || '';
      if (mod) {
        if (!modules.has(mod)) modules.set(mod, { students: new Set(), lessons: new Set(), tests: [], answers: 0, ok: 0 });
        const m = modules.get(mod);
        m.students.add(st.name || st.code);
        if (e.event_type === 'lesson_complete') m.lessons.add(e.lesson_code || '');
        if (e.event_type === 'test_complete') m.tests.push(e);
        if (e.event_type === 'test_answer') {
          m.answers++;
          if (e.correct) m.ok++;
        }
      }
    });

    const avgOf = list => list.length
      ? Math.round(list.reduce((sum, t) => sum + (Number(t.total) ? Number(t.score) / Number(t.total) : 0), 0) / list.length * 100)
      : null;
    const overallAvg = avgOf(tests);

    // Работы, голос и задания читаются из своих таблиц и видны даже в новом классе без событий.
    const noEventTabs = { assignments: 1, writings: 1, voice: 1 };
    if (!rows.length && !noEventTabs[teacherTab]) {
      host.innerHTML = '<div class="teacher-empty"><b>Пока нет событий</b><span>В архиве этого класса пока нет событий.</span></div>';
      return;
    }

    if (teacherTab === 'studentDetail' && selectedStudentKey) {
      const st = students.get(selectedStudentKey);
      if (!st) {
        teacherTab = 'students';
        selectedStudentKey = null;
      } else {
        const myErrors = errors.filter(e => keyFor(e) === st.key);
        const byModule = new Map();
        st.lessons.forEach(key => {
          const [mod, code] = key.split('|');
          if (!byModule.has(mod)) byModule.set(mod, []);
          byModule.get(mod).push(code);
        });
        const errorRows = myErrors.slice(0, 150).map(e => {
          const m = e.metadata || {};
          return '<tr><td>' + esc(e.module || '—') + '</td><td>' + esc(TYPE_LABELS[e.task_type] || e.task_type || '—') + '</td>' +
            '<td class="teacher-question">' + esc(m.question || e.task_id || '—') + '</td>' +
            '<td class="is-bad">' + esc(m.chosen || '—') + '</td><td class="is-ok">' + esc(m.answer || '—') + '</td>' +
            '<td>' + fmtDate(e.created_at) + '</td></tr>';
        }).join('');
        const testRows = st.tests.slice(0, 20).map(t =>
          '<div class="teacher-recent"><b>' + esc(t.module || 'Тест') + '</b><span>' + fmtDate(t.created_at) + '</span>' +
          '<strong>' + t.score + ' / ' + t.total + '</strong></div>').join('');
        const note = (teacherState.notes || []).find(n => n.student_code === st.code);
        host.innerHTML =
          '<div class="teacher-detail-head"><button class="sp5-btn" type="button" data-teacher-back>← Все ученики</button>' +
            '<div><h3>' + esc(st.name || 'Без имени') + '</h3><span>' + esc(st.code) + '</span></div>' +
            '<button class="sp5-btn" type="button" data-parent-pdf style="margin-left:auto">PDF родителю</button>' +
          '</div>' +
          '<div class="teacher-kpis teacher-kpis-sm">' +
            '<div><b>' + st.lessons.size + ' <small>/ ' + TOTAL_LESSONS + '</small></b><span>уроков завершено</span></div>' +
            '<div><b>' + st.tests.length + '</b><span>тестов</span></div>' +
            '<div><b>' + (avgOf(st.tests) == null ? '—' : avgOf(st.tests) + '%') + '</b><span>средний результат</span></div>' +
            '<div><b>' + st.errors + '</b><span>ошибок</span></div>' +
          '</div>' +
          '<div class="teacher-note-editor"><label class="teacher-field">Заметка учителя<textarea id="studentNote" rows="3" placeholder="Что повторить, на что обратить внимание…">' + esc(note ? note.note : '') + '</textarea></label>' +
            '<button class="sp5-btn" type="button" id="studentNoteSave">Сохранить заметку</button></div>' +
          '<div class="teacher-columns">' +
            '<div class="teacher-section"><div class="teacher-section-head"><h3>Ошибки</h3><span>Что выбрал и что было верно</span></div>' +
              '<div class="teacher-table-wrap"><table class="teacher-table teacher-errors-table"><thead><tr><th>Модуль</th><th>Тип</th><th>Вопрос</th><th>Ответ</th><th>Верно</th><th>Когда</th></tr></thead><tbody>' +
              (errorRows || '<tr><td colspan="6">Ошибок нет — отличный результат.</td></tr>') + '</tbody></table></div></div>' +
            '<div class="teacher-section"><div class="teacher-section-head"><h3>Уроки по модулям</h3><span>Что уже закрыто</span></div>' +
              '<div class="teacher-recents">' + (Array.from(byModule.entries()).map(([mod, lessons]) =>
                '<div class="teacher-recent"><b>' + esc(mod) + '</b><span>' + esc(lessons.join(', ')) + '</span><strong>' + lessons.length + '</strong></div>'
              ).join('') || '<span class="sp5-muted">Пока нет завершённых уроков.</span>') + '</div>' +
              '<h4 class="teacher-subhead">Тесты</h4><div class="teacher-recents">' + (testRows || '<span class="sp5-muted">Тестов пока нет.</span>') + '</div></div>' +
          '</div>';
        $('[data-teacher-back]', host).addEventListener('click', () => {
          teacherTab = 'students';
          selectedStudentKey = null;
          renderTeacherReport();
        });
        $('#studentNoteSave', host).addEventListener('click', async () => {
          const text = $('#studentNote', host).value.trim();
          if (!text) { toast('Заметка пустая'); return; }
          const { error } = await teacherState.client.from('student_notes').upsert({
            class_id: teacherState.cls.id,
            student_code: st.code,
            note: text
          }, { onConflict: 'class_id,student_code' });
          if (error) { toast('Не удалось сохранить: ' + error.message); return; }
          toast('Заметка сохранена');
        });
        $('[data-parent-pdf]', host).addEventListener('click', () => {
          printParentReport(st, myErrors, byModule, note ? note.note : '');
        });
        return;
      }
    }

    const kpis =
      '<div class="teacher-kpis">' +
        '<div><b>' + students.size + '</b><span>учеников</span></div>' +
        '<div><b>' + lessonsDone.size + ' <small>/ ' + TOTAL_LESSONS + '</small></b><span>уроков завершено</span></div>' +
        '<div><b>' + tests.length + '</b><span>тестов пройдено</span></div>' +
        '<div><b>' + (overallAvg == null ? '—' : overallAvg + '%') + '</b><span>средний результат</span></div>' +
      '</div>';

    if (teacherTab === 'students') {
      const list = Array.from(students.values()).sort((a, b) => (b.last || '').localeCompare(a.last || ''));
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>Ученики</h3><span>Нажмите на строку — откроются ошибки</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table teacher-students"><thead><tr><th>Ученик</th><th>Уроки</th><th>Тесты</th><th>Средний</th><th>Ошибки</th><th>Был(а)</th></tr></thead><tbody>' +
        list.map(st => {
          const p = percent(st.lessons.size, TOTAL_LESSONS);
          return '<tr class="teacher-row-click" data-student-key="' + esc(st.key) + '"><td><b>' + esc(st.name || 'Без имени') + '</b><span class="teacher-code">' + esc(st.code) + '</span></td>' +
            '<td><div class="teacher-score-cell"><b>' + st.lessons.size + ' / ' + TOTAL_LESSONS + '</b><i><em style="width:' + p + '%"></em></i></div></td>' +
            '<td>' + st.tests.length + '</td><td>' + (avgOf(st.tests) == null ? '—' : avgOf(st.tests) + '%') + '</td>' +
            '<td><b class="' + (st.errors ? 'is-bad' : 'is-ok') + '">' + st.errors + '</b></td>' +
            '<td>' + fmtDate(st.last) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>' +
        '<div class="teacher-note">Нажмите на ученика, чтобы увидеть все его ошибки: вопрос, выбранный ответ и правильный вариант. Если имени нет — показывается случайный код.</div>';
      $$('[data-student-key]', host).forEach(row => row.addEventListener('click', () => {
        selectedStudentKey = row.dataset.studentKey;
        teacherTab = 'studentDetail';
        renderTeacherReport();
      }));
      return;
    }

    if (teacherTab === 'modules') {
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>По модулям</h3><span>Где класс продвинулся, а где провал</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Модуль</th><th>Ученики</th><th>Уроки</th><th>Тесты</th><th>Средний</th><th>Верно</th></tr></thead><tbody>' +
        Array.from(modules.entries()).map(([name, m]) => {
          const testAvg = avgOf(m.tests);
          const answerPct = percent(m.ok, m.answers);
          return '<tr><td><b>' + esc(name) + '</b></td><td>' + m.students.size + '</td><td>' + m.lessons.size + '</td>' +
            '<td>' + m.tests.length + '</td><td>' + (testAvg == null ? '—' : testAvg + '%') + '</td>' +
            '<td><div class="teacher-score-cell"><b>' + (answerPct == null ? '—' : answerPct + '%') + '</b><i><em style="width:' + (answerPct || 0) + '%"></em></i></div></td></tr>';
        }).join('') + '</tbody></table></div></div>' +
        '<div class="teacher-note">«Верно» — доля правильных ответов в тестовых вопросах модуля.</div>';
      return;
    }

    if (teacherTab === 'common') {
      const common = commonErrorRows(rows);
      const top = common.slice(0, 3);
      const rowsHtml = common.map((item, index) =>
        '<tr><td class="teacher-rank">' + (index + 1) + '</td>' +
        '<td class="teacher-question"><b>' + esc(item.question) + '</b>' +
          '<span class="teacher-code">' + esc(item.module) + ' · ' + esc(TYPE_LABELS[item.task_type] || item.task_type) + '</span></td>' +
        '<td><div class="teacher-score-cell"><b>' + item.wrong + ' / ' + item.attempts + '</b><i><em style="width:' + item.rate + '%"></em></i></div></td>' +
        '<td><b class="' + (item.rate >= 40 ? 'is-bad' : '') + '">' + item.rate + '%</b></td>' +
        '<td>' + item.wrongStudentsCount + ' из ' + item.studentsCount + '</td>' +
        '<td>' + esc(item.popularWrong || '—') + '</td>' +
        '<td class="is-ok">' + esc(item.answer || '—') + '</td></tr>'
      ).join('');
      host.innerHTML =
        '<div class="teacher-common-hero"><div><span class="teacher-badge">Общие ошибки</span>' +
          '<h3>Частые ошибки класса</h3>' +
          '<p>Задания отсортированы по количеству ошибок. Если задание решали меньше двух раз, оно не попадает в список.</p>' +
          (top.length ? '<button class="sp5-btn primary" type="button" data-create-drill style="margin-top:9px">Создать тренировку по главной ошибке</button>' : '') +
          '</div>' +
          '<div class="teacher-common-number"><b>' + common.length + '</b><span>проблемных заданий</span></div></div>' +
        (top.length ? '<div class="teacher-common-top">' + top.map((item, index) =>
          '<div class="teacher-common-card"><span>#' + (index + 1) + '</span><b>' + esc(item.question) + '</b>' +
          '<em>' + item.wrong + ' ошибок из ' + item.attempts + '</em><strong>' + item.rate + '%</strong></div>'
        ).join('') + '</div>' : '') +
        '<div class="teacher-section"><div class="teacher-section-head"><h3>Все задания с ошибками</h3><span>Нажмите «Ошибки», чтобы увидеть, кто именно ошибся</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table teacher-errors-table"><thead><tr><th>#</th><th>Задание</th><th>Ошибки / попытки</th><th>% ошибок</th><th>Ученики</th><th>Чаще выбирали</th><th>Верный ответ</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="7">Ошибок нет.</td></tr>') + '</tbody></table></div></div>' +
        '<div class="teacher-note">«Ошибки / попытки» — сколько раз ошиблись из всех попыток ответить. «Ученики» — сколько разных учеников ошиблись.</div>';
      const drillBtn = $('[data-create-drill]', host);
      if (drillBtn && top.length) drillBtn.addEventListener('click', async () => {
        const item = top[0];
        const mod = (SP5.MODULES || []).find(m => m.title === item.module);
        const due = new Date();
        due.setDate(due.getDate() + 3);
        const { error } = await teacherState.client.from('assignments').insert({
          class_id: teacherState.cls.id,
          title: 'Тренировка: ' + (item.module || 'ошибки'),
          description: 'Отработка задания: ' + item.question,
          kind: 'drill',
          module: item.module,
          test_id: mod ? mod.id : null,
          due_at: due.toISOString()
        });
        if (error) { toast('Не удалось создать тренировку: ' + error.message); return; }
        toast('Тренировка создана');
        teacherTab = 'assignments';
        loadReport(teacherState.client, teacherState.cls);
      });
      return;
    }

    if (teacherTab === 'assignments') {
      const done = new Map();
      rows.forEach(e => {
        if (e.event_type !== 'assignment_complete') return;
        const id = (e.metadata && e.metadata.assignment_id) || e.task_id;
        if (!id) return;
        if (!done.has(id)) done.set(id, new Set());
        done.get(id).add(e.student_code || '');
      });
      const assignments = teacherState.assignments || [];
      const moduleOptions = (SP5.MODULES || []).filter(m => m.kind !== 'start' && m.kind !== 'exam')
        .map(m => '<option value="' + esc(m.id) + '" data-title="' + esc(m.title) + '">' + esc(m.label + ' · ' + m.title) + '</option>').join('');
      const today = new Date();
      today.setDate(today.getDate() + 7);
      const dueDefault = today.toISOString().slice(0, 10);
      host.innerHTML =
        '<div class="teacher-section"><div class="teacher-section-head"><h3>Новое задание</h3><span>Прежняя система заданий</span></div>' +
          '<div class="teacher-assign-form">' +
            '<label class="teacher-field">Название<input id="assignTitle" placeholder="Повторить модуль 1"></label>' +
            '<label class="teacher-field">Модуль<select id="assignModule">' + moduleOptions + '</select></label>' +
            '<label class="teacher-field">Срок<input id="assignDue" type="date" value="' + dueDefault + '"></label>' +
            '<label class="teacher-field">Тип<select id="assignKind"><option value="homework">Домашнее</option><option value="drill">Тренировка</option></select></label>' +
            '<button class="sp5-btn primary" type="button" id="assignCreate">Создать задание</button>' +
          '</div></div>' +
        '<div class="teacher-section"><div class="teacher-section-head"><h3>Выданные задания</h3><span>Кто уже отметил</span></div>' +
          '<div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Задание</th><th>Модуль</th><th>Срок</th><th>Сделали</th><th>Статус</th></tr></thead><tbody>' +
          (assignments.length ? assignments.map(a => {
            const d = done.get(a.id) || new Set();
            const over = a.due_at && new Date(a.due_at).getTime() < Date.now();
            return '<tr><td><b>' + esc(a.title) + '</b></td><td>' + esc(a.module || '—') + '</td>' +
              '<td>' + (a.due_at ? fmtDate(a.due_at).slice(0, 5) : '—') + '</td>' +
              '<td>' + d.size + ' / ' + students.size + '</td>' +
              '<td class="' + (over ? 'is-bad' : '') + '">' + (over ? 'срок прошёл' : 'активно') + '</td></tr>';
          }).join('') : '<tr><td colspan="5">Заданий пока нет.</td></tr>') + '</tbody></table></div></div>' +
        '<div class="teacher-note">Задания прежней системы сохранены в архиве. Новые личные аккаунты учеников их не получают.</div>';
      const create = async () => {
        const title = $('#assignTitle', host).value.trim();
        const select = $('#assignModule', host);
        const moduleId = select.value;
        const moduleTitle = select.options[select.selectedIndex] && select.options[select.selectedIndex].dataset.title;
        const due = $('#assignDue', host).value;
        const kind = $('#assignKind', host).value;
        if (!title) { toast('Введите название задания'); return; }
        const { error } = await teacherState.client.from('assignments').insert({
          class_id: teacherState.cls.id,
          title,
          module: moduleTitle,
          test_id: moduleId,
          due_at: due ? new Date(due + 'T23:59:00').toISOString() : null,
          kind
        });
        if (error) { toast('Не удалось создать: ' + error.message); return; }
        toast('Задание создано');
        loadReport(teacherState.client, teacherState.cls);
      };
      $('#assignCreate', host).addEventListener('click', create);
      return;
    }

    if (teacherTab === 'writings') {
      if (teacherState.writingsError) {
        host.innerHTML = '<div class="teacher-error">Не удалось загрузить работы: ' + esc(teacherState.writingsError) + '</div>';
        return;
      }
      // Голосовые записи лежат в writings отдельными служебными строками SPEAK.
      // В список письменных работ они не попадают.
      const writings = (teacherState.writings || []).filter(w => !isVoiceModule(w.module));
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>Письменные работы</h3><span>То, что ученики отправили учителю</span></div>' +
        '<div class="teacher-writings">' +
        (writings.length ? writings.map(w =>
          '<details class="teacher-writing"><summary><b>' + esc(w.student_name || w.student_code) + '</b>' +
            '<span>' + esc(w.module || '—') + (w.lesson_code ? ' · ' + esc(w.lesson_code) : '') + ' · ' + fmtDate(w.updated_at) + '</span></summary>' +
            '<pre>' + esc(w.body) + '</pre></details>'
        ).join('') : '<div class="teacher-empty"><b>Пока нет работ</b><span>Ученик отправит мини-письмо из урока Writing.</span></div>') +
        '</div></div>';
      return;
    }

    if (teacherTab === 'voice') {
      const voices = groupVoiceRecordings(teacherState.writings || []);
      let content = '';
      if (teacherState.writingsError) {
        content = '<div class="teacher-error">Не удалось загрузить голосовые записи: ' + esc(teacherState.writingsError) + '</div>';
      } else if (!voices.length) {
        content = '<div class="teacher-empty"><b>Пока нет голосовых записей</b><span>Ученик записывает фразу в разделе «Говорение» и нажимает «Отправить учителю».</span></div>';
      } else {
        content = '<div class="teacher-voices">' + voices.map(v => {
          const loaded = v.received + (v.expectedTotal > 0 ? ' из ' + v.expectedTotal : '');
          const head = '<div class="teacher-voice-head"><div class="teacher-voice-who"><b>' + esc(v.studentName) + '</b>' +
            (v.studentName !== v.studentCode && v.studentCode ? '<span>' + esc(v.studentCode) + '</span>' : '') + '</div>' +
            '<time class="teacher-voice-time" datetime="' + esc(v.updatedAt) + '">' + fmtDate(v.updatedAt) + '</time></div>';
          const phrase = '<p class="teacher-voice-phrase">' + esc(v.phrase) + '</p>';
          const meta = '<div class="teacher-voice-meta">' +
            (v.complete ? 'Фрагментов: ' + v.expectedTotal : 'Загружено фрагментов: ' + loaded) + '</div>';
          if (v.complete) {
            return '<article class="teacher-voice">' + head + phrase +
              '<audio controls preload="metadata" src="' + esc(v.dataUrl) + '"></audio>' + meta + '</article>';
          }
          const warning = [
            v.missing.length ? 'Не загружены фрагменты: ' + formatMissingParts(v.missing) + '.' : '',
            v.issues.join(' ')
          ].filter(Boolean).join(' ');
          return '<article class="teacher-voice is-incomplete">' + head + phrase +
            '<div class="teacher-voice-missing" role="status"><b>Запись не собрана полностью.</b>' +
              esc(warning) + ' Попросите ученика отправить запись ещё раз.</div>' + meta + '</article>';
        }).join('') + '</div>';
      }
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>Голосовые записи</h3><span>Фразы из раздела «Говорение»</span></div>' +
        content +
        '</div><div class="teacher-note">Запись хранится в writings частями: модуль начинается с SPEAK:, номер фрагмента указан в коде урока. В письменные работы такие строки не попадают. Если часть фрагментов не загрузилась, запись не воспроизводится и об этом сказано в карточке.</div>';
      return;
    }

    if (teacherTab === 'errors') {
      const errorRows = errors.slice(0, 250).map(e => {
        const m = e.metadata || {};
        return '<tr><td><b>' + esc(studentLabel(e)) + '</b></td><td>' + esc(e.module || '—') + '</td>' +
          '<td>' + esc(TYPE_LABELS[e.task_type] || e.task_type || '—') + '</td><td class="teacher-question">' + esc(m.question || e.task_id || '—') + '</td>' +
          '<td class="is-bad">' + esc(m.chosen || '—') + '</td><td class="is-ok">' + esc(m.answer || '—') + '</td>' +
          '<td>' + fmtDate(e.created_at) + '</td></tr>';
      }).join('');
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>Ошибки класса</h3><span>Все неверные ответы, где сохранён выбор</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table teacher-errors-table"><thead><tr><th>Ученик</th><th>Модуль</th><th>Тип</th><th>Вопрос</th><th>Ответ ученика</th><th>Верный ответ</th><th>Когда</th></tr></thead><tbody>' +
        (errorRows || '<tr><td colspan="7">Ошибок нет.</td></tr>') + '</tbody></table></div></div>' +
        '<div class="teacher-note">Для старых событий, записанных до обновления, выбранный ответ не сохранялся — будет «—». Новые ответы сохраняют вопрос, выбор ученика и правильный вариант.</div>';
      return;
    }

    if (teacherTab === 'events') {
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>События</h3><span>Последние 60 действий</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table teacher-events-table"><thead><tr><th>Время</th><th>Ученик</th><th>Что</th><th>Где</th><th>Результат</th></tr></thead><tbody>' +
        rows.slice(0, 60).map(e => {
          let result = '';
          if (e.event_type === 'test_complete') result = Number(e.total) ? Math.round(Number(e.score) / Number(e.total) * 100) + '%' : '—';
          else if (e.event_type === 'test_answer' || e.event_type === 'practice_answer') result = e.correct ? '✓' : '✕';
          return '<tr><td class="teacher-muted">' + fmtDate(e.created_at) + '</td><td><b>' + esc(studentLabel(e)) + '</b></td>' +
            '<td>' + esc(EVENT_LABELS[e.event_type] || e.event_type) + '</td>' +
            '<td>' + esc(e.module || '—') + (e.lesson_code ? ' · ' + esc(e.lesson_code) : '') + '</td>' +
            '<td class="' + (e.correct === true ? 'is-ok' : e.correct === false ? 'is-bad' : '') + '">' + result + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
      return;
    }

    const moduleRows = Array.from(modules.entries()).slice(0, 6).map(([name, m]) => {
      const testAvg = avgOf(m.tests);
      return '<tr><td><b>' + esc(name) + '</b></td><td>' + m.students.size + '</td><td>' + m.lessons.size + '</td>' +
        '<td>' + m.tests.length + '</td><td><div class="teacher-score-cell"><b>' + (testAvg == null ? '—' : testAvg + '%') + '</b><i><em style="width:' + (testAvg || 0) + '%"></em></i></div></td></tr>';
    }).join('');
    const recentTests = tests.slice(0, 5).map(t =>
      '<div class="teacher-recent"><b>' + esc(studentLabel(t)) + '</b><span>' + esc(t.module || 'Тест') + '</span>' +
      '<strong>' + t.score + ' / ' + t.total + '</strong></div>').join('');
    const catRows = Array.from(cats.entries()).map(([cat, c]) =>
      '<div class="teacher-cat"><span>' + esc(cat) + '</span><b>' + c.ok + ' / ' + c.total + '</b></div>').join('');
    const common = commonErrorRows(rows);
    const worst = common[0];
    const commonStrip = worst
      ? '<div class="teacher-common-strip"><div class="teacher-common-strip-main">' +
          '<span class="teacher-badge">Общие ошибки</span>' +
          '<b>' + esc(worst.question) + '</b>' +
          '<em>' + worst.wrong + ' ошибок из ' + worst.attempts + ' попыток · ' + worst.rate + '%</em>' +
        '</div><button class="sp5-btn" type="button" data-open-common>Все общие ошибки →</button></div>'
      : '';

    const skillRows = [
      ['vocab', 'Лексика'], ['grammar', 'Грамматика'], ['reading', 'Чтение'], ['word', 'Слова']
    ].map(([key, label]) => {
      const c = cats.get(key);
      const value = c && c.total ? Math.round(c.ok / c.total * 100) : null;
      return '<div class="teacher-skill"><span>' + label + '</span><div><i style="width:' + (value || 0) + '%"></i></div><b>' + (value == null ? '—' : value + '%') + '</b></div>';
    }).join('');
    const now = Date.now();
    const weekRows = [];
    for (let i = 5; i >= 0; i--) {
      const end = now - i * 7 * 86400000;
      const start = end - 7 * 86400000;
      const inWeek = tests.filter(t => {
        const time = new Date(t.created_at).getTime();
        return time >= start && time < end;
      });
      weekRows.push({
        label: i === 0 ? 'сейчас' : '−' + i + ' нед.',
        value: avgOf(inWeek),
        count: inWeek.length
      });
    }
    const weekHtml = weekRows.map(w =>
      '<div class="teacher-week"><i style="height:' + Math.max(3, w.value || 3) + '%"></i><span>' + w.label + '</span><b>' + (w.value == null ? '—' : w.value + '%') + '</b></div>'
    ).join('');
    host.innerHTML = kpis + commonStrip +
      '<div class="teacher-insights">' +
        '<div class="teacher-insight"><div class="teacher-section-head"><h3>Навыки класса</h3><span>Где сильнее, где слабее</span></div><div class="teacher-skills">' + skillRows + '</div></div>' +
        '<div class="teacher-insight"><div class="teacher-section-head"><h3>Динамика</h3><span>Средний балл по неделям</span></div><div class="teacher-weeks">' + weekHtml + '</div></div>' +
      '</div>' +
      '<div class="teacher-columns">' +
        '<div class="teacher-section"><div class="teacher-section-head"><h3>Модули</h3><span>Средний балл тестов</span></div>' +
          '<div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Модуль</th><th>Уч.</th><th>Уроки</th><th>Тесты</th><th>Средний</th></tr></thead><tbody>' +
          (moduleRows || '<tr><td colspan="5">Пока нет данных.</td></tr>') + '</tbody></table></div></div>' +
        '<div class="teacher-section"><div class="teacher-section-head"><h3>Последние тесты</h3><span>Результаты</span></div>' +
          '<div class="teacher-recents">' + (recentTests || '<span class="sp5-muted">Тестов пока нет.</span>') + '</div>' +
          '<h4 class="teacher-subhead">Ответы по типам</h4><div class="teacher-cats">' +
          (catRows || '<span class="sp5-muted">Пока нет ответов.</span>') + '</div></div>' +
      '</div>' +
      '<div class="teacher-note">Средний результат считается по завершённым тестам. «Уроки» — уникальные завершённые уроки, «Тесты» — завершённые тесты, включая итоговый.</div>';
    const commonBtn = $('[data-open-common]', host);
    if (commonBtn) commonBtn.addEventListener('click', () => {
      teacherTab = 'common';
      renderTeacherReport();
    });
  }

  function exportRows(rows) {
    const nameByCode = new Map();
    rows.forEach(e => {
      if (eventName(e) && e.student_code) nameByCode.set(e.student_code, eventName(e));
    });
    const nameFor = e => eventName(e) || nameByCode.get(e.student_code) || '';
    const keyFor = e => (nameFor(e) || e.student_code || 'unknown').toLowerCase();
    const students = new Map();
    const modules = new Map();
    const errors = [];
    const tests = [];

    rows.forEach(e => {
      const name = nameFor(e);
      const key = (name || e.student_code || 'unknown').toLowerCase();
      if (!students.has(key)) students.set(key, {
        key, name, code: e.student_code || '', lessons: new Set(), tests: [], errors: 0, last: e.created_at
      });
      const st = students.get(key);
      if (e.created_at > st.last) st.last = e.created_at;
      if (e.event_type === 'lesson_complete') st.lessons.add((e.module || '') + '|' + (e.lesson_code || ''));
      if (e.event_type === 'test_complete') { st.tests.push(e); tests.push(e); }
      if ((e.event_type === 'test_answer' || e.event_type === 'practice_answer') && e.correct === false) {
        st.errors++;
        errors.push(e);
      }
      if (e.module) {
        if (!modules.has(e.module)) modules.set(e.module, { students: new Set(), lessons: new Set(), tests: [], answers: 0, ok: 0 });
        const m = modules.get(e.module);
        m.students.add(name || e.student_code);
        if (e.event_type === 'lesson_complete') m.lessons.add(e.lesson_code || '');
        if (e.event_type === 'test_complete') m.tests.push(e);
        if (e.event_type === 'test_answer') { m.answers++; if (e.correct) m.ok++; }
      }
    });

    const avg = list => list.length
      ? Math.round(list.reduce((sum, t) => sum + (Number(t.total) ? Number(t.score) / Number(t.total) : 0), 0) / list.length * 100)
      : null;
    return { students, modules, errors, tests, common: commonErrorRows(rows), avg, nameFor, keyFor };
  }

  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX не загрузился'));
      s.onerror = () => reject(new Error('XLSX не загрузился'));
      document.head.appendChild(s);
    });
  }

  async function exportExcel() {
    if (!teacherState) { toast('Сначала загрузите отчёт'); return; }
    const btn = $('#teacherExcel');
    const old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Готовим Excel…'; }
    try {
      const XLSX = await loadXlsx();
      const data = exportRows(teacherState.rows);
      const cls = teacherState.cls;
      const wb = XLSX.utils.book_new();

      const completedTotal = Array.from(data.students.values()).reduce((sum, st) => sum + st.lessons.size, 0);
      const uniqueLessons = new Set(
        teacherState.rows
          .filter(e => e.event_type === 'lesson_complete')
          .map(e => (e.module || '') + '|' + (e.lesson_code || ''))
      ).size;
      const overallAvg = data.avg(data.tests);
      const summary = [
        ['Spotlight 5 — отчёт класса'],
        ['Класс', cls.name],
        ['Код класса', cls.code],
        ['Дата отчёта', new Date().toLocaleString('ru-RU')],
        [],
        ['Учеников', data.students.size],
        ['Завершено уроков (всеми учениками)', completedTotal],
        ['Уникальных уроков пройдено', uniqueLessons],
        ['Всего уроков в курсе', TOTAL_LESSONS],
        ['Тестов пройдено', data.tests.length],
        ['Средний результат тестов, %', overallAvg == null ? '—' : overallAvg],
        ['Неверных ответов', data.errors.length]
      ];
      const wsSummary = XLSX.utils.aoa_to_sheet(summary);
      wsSummary['!cols'] = [{ wch: 36 }, { wch: 28 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Сводка');

      const studentRows = [['Ученик', 'Код', 'Уроков завершено', 'Всего уроков', 'Тестов', 'Средний %', 'Ошибок', 'Последняя активность']];
      Array.from(data.students.values()).sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code, 'ru')).forEach(st => {
        studentRows.push([st.name || 'Без имени', st.code, st.lessons.size, TOTAL_LESSONS, st.tests.length, data.avg(st.tests), st.errors, fmtDate(st.last)]);
      });
      const wsStudents = XLSX.utils.aoa_to_sheet(studentRows);
      wsStudents['!cols'] = [{ wch: 22 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 18 }];
      wsStudents['!autofilter'] = { ref: 'A1:H' + studentRows.length };
      XLSX.utils.book_append_sheet(wb, wsStudents, 'Ученики');

      const errorRows = [['Ученик', 'Код', 'Модуль', 'Тип задания', 'Вопрос', 'Ответ ученика', 'Правильный ответ', 'Когда']];
      data.errors.forEach(e => {
        const m = e.metadata || {};
        errorRows.push([
          data.nameFor(e) || 'Без имени', e.student_code || '', e.module || '', TYPE_LABELS[e.task_type] || e.task_type || '',
          m.question || e.task_id || '—', m.chosen || '—', m.answer || '—', fmtDate(e.created_at)
        ]);
      });
      const wsErrors = XLSX.utils.aoa_to_sheet(errorRows.length > 1 ? errorRows : [errorRows[0], ['Ошибок нет']]);
      wsErrors['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 52 }, { wch: 24 }, { wch: 24 }, { wch: 18 }];
      wsErrors['!autofilter'] = { ref: 'A1:H' + Math.max(2, errorRows.length) };
      XLSX.utils.book_append_sheet(wb, wsErrors, 'Ошибки');

      const commonRows = [['#', 'Задание', 'Модуль', 'Тип', 'Ошибки', 'Попытки', '% ошибок', 'Ошиблись учеников', 'Всего учеников', 'Чаще выбирали', 'Верный ответ']];
      data.common.forEach((item, index) => {
        commonRows.push([index + 1, item.question, item.module, TYPE_LABELS[item.task_type] || item.task_type, item.wrong, item.attempts, item.rate, item.wrongStudentsCount, item.studentsCount, item.popularWrong || '', item.answer || '']);
      });
      const wsCommon = XLSX.utils.aoa_to_sheet(commonRows.length > 1 ? commonRows : [commonRows[0], ['Ошибок нет']]);
      wsCommon['!cols'] = [{ wch: 5 }, { wch: 55 }, { wch: 18 }, { wch: 12 }, { wch: 9 }, { wch: 9 }, { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 24 }, { wch: 24 }];
      wsCommon['!autofilter'] = { ref: 'A1:K' + Math.max(2, commonRows.length) };
      XLSX.utils.book_append_sheet(wb, wsCommon, 'Общие ошибки');

      const testRows = [['Ученик', 'Код', 'Модуль', 'Балл', 'Всего', 'Процент', 'Когда']];
      data.tests.slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).forEach(t => {
        testRows.push([data.nameFor(t) || 'Без имени', t.student_code || '', t.module || '', t.score, t.total, t.total ? Math.round(t.score / t.total * 100) : '—', fmtDate(t.created_at)]);
      });
      const wsTests = XLSX.utils.aoa_to_sheet(testRows);
      wsTests['!cols'] = [{ wch: 22 }, { wch: 15 }, { wch: 18 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 18 }];
      wsTests['!autofilter'] = { ref: 'A1:G' + Math.max(1, testRows.length) };
      XLSX.utils.book_append_sheet(wb, wsTests, 'Тесты');

      const moduleRows = [['Модуль', 'Учеников', 'Уроков завершено', 'Тестов', 'Средний %', 'Верно %']];
      Array.from(data.modules.entries()).forEach(([name, m]) => {
        moduleRows.push([name, m.students.size, m.lessons.size, m.tests.length, data.avg(m.tests), m.answers ? Math.round(m.ok / m.answers * 100) : '—']);
      });
      const wsModules = XLSX.utils.aoa_to_sheet(moduleRows);
      wsModules['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 16 }, { wch: 9 }, { wch: 11 }, { wch: 10 }];
      XLSX.utils.book_append_sheet(wb, wsModules, 'Модули');

      const eventRows = [['Когда', 'Ученик', 'Событие', 'Модуль', 'Урок', 'Тип задания', 'Вопрос', 'Ответ ученика', 'Правильный ответ', 'Верно']];
      teacherState.rows.forEach(e => {
        const m = e.metadata || {};
        eventRows.push([
          fmtDate(e.created_at), eventName(e) || e.student_code || '', EVENT_LABELS[e.event_type] || e.event_type,
          e.module || '', e.lesson_code || '', TYPE_LABELS[e.task_type] || e.task_type || '', m.question || e.task_id || '',
          m.chosen || '', m.answer || '', e.correct === true ? 'да' : e.correct === false ? 'нет' : ''
        ]);
      });
      const wsEvents = XLSX.utils.aoa_to_sheet(eventRows);
      wsEvents['!cols'] = [{ wch: 17 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 8 }, { wch: 14 }, { wch: 50 }, { wch: 24 }, { wch: 24 }, { wch: 8 }];
      wsEvents['!autofilter'] = { ref: 'A1:J' + Math.max(1, eventRows.length) };
      XLSX.utils.book_append_sheet(wb, wsEvents, 'Все события');

      XLSX.writeFile(wb, 'spotlight5-' + (cls.code || 'class') + '.xlsx');
      toast('Excel-отчёт скачан');
    } catch (e) {
      toast('Excel не загрузился — скачиваю CSV');
      if (teacherState) downloadCsv(teacherState.cls, teacherState.rows);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = old || 'Скачать Excel'; }
    }
  }

  function downloadCsv(cls, rows) {
    const cols = ['created_at', 'student_name', 'student_code', 'event_type', 'module', 'lesson_code', 'task_type', 'task_id', 'correct', 'score', 'total'];
    const line = values => values.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';');
    const csv = '\ufeff' + line(cols) + '\r\n' + rows.map(r => line(cols.map(c => c === 'student_name' ? eventName(r) : r[c]))).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spotlight5-' + (cls.code || 'class') + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.SP5_ANALYTICS = {
    track: track,
    flush: flush,
    submitWriting: submitWriting,
    groupVoiceRecordings: groupVoiceRecordings,
    openTeacher: openTeacher,
    askClassCode: () => document.dispatchEvent(new Event('sp5:open-student-account')),
    askStudentName: () => document.dispatchEvent(new Event('sp5:open-student-account')),
    setClassCode: setClassCode,
    setStudentName: setStudentName,
    clearStudentProfile: clearStudentProfile,
    legacyQueueCount: legacyQueueCount,
    downloadLegacyQueue: downloadLegacyQueue,
    getClassCode: () => classCode,
    getStudentCode: () => studentCode,
    getStudentName: () => studentName,
    enabled: ENABLED
  };

  $$('[data-open-teacher]').forEach(btn => btn.addEventListener('click', openTeacher));
  document.addEventListener('sp5:test-done', () => renderHomework());
  setTimeout(renderHomework, 1800);
  if (Array.isArray(legacyQueue) && legacyQueue.length) {
    setTimeout(() => toast('Ранее неотправленные результаты сохранены на устройстве и требуют проверки учителем.'), 3000);
  }

  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  setInterval(() => { if (document.visibilityState === 'visible') flush(); }, 20000);

  if (new URLSearchParams(window.location.search).get('teacher') === '1') {
    setTeacherMode(true);
    setTimeout(openTeacher, 500);
  }
})();
