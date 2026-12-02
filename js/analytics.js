/* Spotlight 5 — anonymous learning events + teacher cabinet (Supabase) */
(function () {
  'use strict';

  const cfg = window.SP5_SUPABASE || {};
  const URL_BASE = String(cfg.url || '').replace(/\/+$/, '');
  const ANON_KEY = String(cfg.anonKey || '');
  const ENABLED = /^https:\/\/.+\.supabase\.co$/i.test(URL_BASE) && ANON_KEY.length > 20;
  const QUEUE_KEY = 'sp5.analytics.queue';
  const CLASS_KEY = 'sp5.classCode';
  const STUDENT_KEY = 'sp5.studentCode';
  const $ = (sel, el) => (el || document).querySelector(sel);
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

  let queue = readJSON(QUEUE_KEY, []);
  if (!Array.isArray(queue)) queue = [];
  let flushing = false;
  let flushTimer = null;

  function persistQueue() {
    writeJSON(QUEUE_KEY, queue.slice(-120));
  }

  function track(event, detail) {
    if (!ENABLED || !classCode || !event) return;
    detail = detail || {};
    queue.push({
      event: event,
      module: detail.module || '',
      lesson: detail.lesson || '',
      task_type: detail.task_type || '',
      task_id: detail.task_id || '',
      correct: typeof detail.correct === 'boolean' ? detail.correct : null,
      score: Number.isFinite(Number(detail.score)) ? Number(detail.score) : null,
      total: Number.isFinite(Number(detail.total)) ? Number(detail.total) : null,
      duration: Number.isFinite(Number(detail.duration)) ? Number(detail.duration) : null,
      meta: detail.meta || {},
      ts: new Date().toISOString()
    });
    persistQueue();
    if (queue.length >= 8) flush();
    else if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 12000);
  }

  async function flush() {
    if (!ENABLED || !classCode || flushing || !queue.length) return;
    if (navigator.onLine === false) return;
    flushing = true;
    const batch = queue.slice(0, 50);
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
          p_class_code: classCode,
          p_student_code: studentCode,
          p_events: batch
        })
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      queue = queue.slice(batch.length);
      persistQueue();
    } catch (e) {
      // Keep events in the local queue; retry on the next interval/online.
    } finally {
      flushing = false;
    }
  }

  function setClassCode(value) {
    const next = normalizeCode(value);
    if (next !== classCode) {
      queue = [];
      persistQueue();
    }
    classCode = next;
    writeJSON(CLASS_KEY, classCode);
    if (classCode) {
      toast('Класс подключён: ' + classCode);
      flush();
    } else {
      toast('Код класса удалён');
    }
  }

  function askClassCode() {
    const value = window.prompt('Код класса (например, 5G-2026):', classCode || '');
    if (value === null) return;
    setClassCode(value);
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

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'teacherModal';
    modal.hidden = true;
    modal.innerHTML = '<div class="modal-box sp5-box" role="dialog" aria-modal="true" aria-labelledby="teacherTitle">' +
      '<div class="sp5-head"><div><p class="eyebrow">Кабинет учителя</p><h2 id="teacherTitle">Класс и отчёты</h2>' +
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

  function openTeacher() {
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
    clientPromise = loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')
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
        '<p class="teacher-hint">Пользователя создаёт администратор в Supabase → Authentication → Users. Регистрация на сайте не нужна.</p>' +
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
    $('#teacherLoginBtn', body).addEventListener('click', submit);
    $('#teacherPass', body).addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  }

  async function renderCabinet(client, session) {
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
    const joinLink = location.origin + location.pathname + '?class=' + encodeURIComponent(selected.code);
    body.innerHTML =
      '<div class="teacher-top">' +
        '<div><span class="teacher-badge">Учитель</span><b>' + esc(session.user.email || '') + '</b></div>' +
        '<button class="sp5-btn" type="button" id="teacherLogout">Выйти</button>' +
      '</div>' +
      '<div class="teacher-classbar">' +
        '<label class="teacher-field">Класс<select id="teacherClassSelect">' +
          classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === selected.id ? ' selected' : '') + '>' + esc(c.name) + ' · ' + esc(c.code) + '</option>').join('') +
        '</select></label>' +
        '<button class="sp5-btn" type="button" id="teacherNewClass">Новый класс</button>' +
      '</div>' +
      '<div class="teacher-link"><span>Ссылка для учеников:</span><code>' + esc(joinLink) + '</code>' +
        '<button class="sp5-btn" type="button" id="teacherCopyLink">Копировать</button></div>' +
      '<div id="teacherReport"><div class="teacher-loading">Считаем отчёт…</div></div>';

    $('#teacherLogout', body).addEventListener('click', async () => {
      await client.auth.signOut();
      closeTeacher();
    });
    $('#teacherNewClass', body).addEventListener('click', () => renderCreateClass(client, session));
    $('#teacherClassSelect', body).addEventListener('change', e => {
      selectedClassId = e.target.value;
      loadReport(client, selected);
    });
    $('#teacherCopyLink', body).addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(joinLink);
        toast('Ссылка скопирована');
      } catch (e) {
        toast('Не удалось скопировать ссылку');
      }
    });
    loadReport(client, selected);
  }

  function renderCreateClass(client, session, message) {
    const body = $('#teacherBody', modal);
    const year = new Date().getFullYear();
    body.innerHTML =
      '<div class="teacher-top"><div><span class="teacher-badge">Учитель</span><b>' + esc(session.user.email || '') + '</b></div>' +
        '<button class="sp5-btn" type="button" id="teacherLogout2">Выйти</button></div>' +
      '<div class="teacher-create">' +
        '<h3>Создайте класс</h3>' +
        '<p class="sp5-muted">Код класса — короткий, без пробелов. Его увидят ученики в ссылке.</p>' +
        '<label class="teacher-field">Название<input id="newClassName" placeholder="5 Г · английский"></label>' +
        '<label class="teacher-field">Код класса<input id="newClassCode" value="5G-' + year + '" maxlength="24"></label>' +
        (message ? '<div class="teacher-error">' + esc(message) + '</div>' : '') +
        '<button class="sp5-btn primary" type="button" id="createClassBtn">Создать класс</button>' +
      '</div>';
    $('#teacherLogout2', body).addEventListener('click', async () => {
      await client.auth.signOut();
      closeTeacher();
    });
    $('#createClassBtn', body).addEventListener('click', async () => {
      const name = $('#newClassName', body).value.trim();
      const code = normalizeCode($('#newClassCode', body).value);
      if (!name || code.length < 3) {
        renderCreateClass(client, session, 'Заполните название и код класса (минимум 3 символа).');
        return;
      }
      const btn = $('#createClassBtn', body);
      btn.disabled = true;
      const { data, error } = await client.from('classes').insert({ name, code }).select().single();
      if (error) {
        btn.disabled = false;
        renderCreateClass(client, session, error.message);
        return;
      }
      selectedClassId = data.id;
      renderCabinet(client, session);
    });
  }

  async function loadReport(client, cls) {
    const host = $('#teacherReport', modal);
    if (!host) return;
    host.innerHTML = '<div class="teacher-loading">Считаем отчёт…</div>';
    const { data: events, error } = await client
      .from('events')
      .select('*')
      .eq('class_id', cls.id)
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) {
      host.innerHTML = '<div class="teacher-error">Не удалось загрузить события: ' + esc(error.message) + '</div>';
      return;
    }
    const rows = events || [];
    const students = new Set();
    const tests = [];
    const lessonsOpen = new Set();
    const lessonsDone = new Set();
    const modules = new Map();
    const cats = new Map();

    rows.forEach(e => {
      if (e.student_code) students.add(e.student_code);
      if (e.event_type === 'lesson_open') lessonsOpen.add(e.module + '|' + e.lesson_code);
      if (e.event_type === 'lesson_complete') lessonsDone.add(e.module + '|' + e.lesson_code);
      if (e.event_type === 'test_complete') tests.push(e);
      if (e.event_type === 'test_answer') {
        const key = e.task_type || 'other';
        if (!cats.has(key)) cats.set(key, { ok: 0, total: 0 });
        const c = cats.get(key);
        c.total++;
        if (e.correct) c.ok++;
      }
      const mod = e.module || 'Без модуля';
      if (!modules.has(mod)) modules.set(mod, { events: 0, tests: 0, score: 0, total: 0, answers: 0, ok: 0 });
      const m = modules.get(mod);
      m.events++;
      if (e.event_type === 'test_complete') {
        m.tests++;
        m.score += Number(e.score || 0);
        m.total += Number(e.total || 0);
      }
      if (e.event_type === 'test_answer') {
        m.answers++;
        if (e.correct) m.ok++;
      }
    });

    const avg = tests.length
      ? Math.round(tests.reduce((sum, t) => sum + (t.total ? t.score / t.total : 0), 0) / tests.length * 100)
      : null;
    const latest = rows.slice(0, 8);
    const moduleRows = Array.from(modules.entries()).map(([mod, m]) => {
      const testPct = m.total ? Math.round(m.score / m.total * 100) : null;
      const answerPct = m.answers ? Math.round(m.ok / m.answers * 100) : null;
      return '<tr><td>' + esc(mod) + '</td><td>' + m.events + '</td><td>' + m.tests + '</td>' +
        '<td>' + (testPct == null ? '—' : testPct + '%') + '</td><td>' + (answerPct == null ? '—' : answerPct + '%') + '</td></tr>';
    }).join('');
    const catRows = Array.from(cats.entries()).map(([cat, c]) =>
      '<div class="teacher-cat"><span>' + esc(cat) + '</span><b>' + c.ok + ' / ' + c.total + '</b></div>').join('');
    const latestRows = latest.map(e =>
      '<div class="teacher-event"><b>' + esc(e.student_code) + '</b><span>' + esc(e.event_type) + ' · ' +
        esc(e.module || '—') + (e.lesson_code ? ' · ' + esc(e.lesson_code) : '') + '</span></div>').join('');

    host.innerHTML =
      '<div class="teacher-stats">' +
        '<div><b>' + students.size + '</b><span>учеников</span></div>' +
        '<div><b>' + tests.length + '</b><span>итоговых тестов</span></div>' +
        '<div><b>' + (avg == null ? '—' : avg + '%') + '</b><span>средний результат</span></div>' +
        '<div><b>' + lessonsDone.size + ' / ' + lessonsOpen.size + '</b><span>уроки: завершено / открыто</span></div>' +
      '</div>' +
      '<div class="teacher-section"><h3>По модулям</h3>' +
        '<table class="teacher-table"><thead><tr><th>Модуль</th><th>События</th><th>Тесты</th><th>Средний</th><th>Верно</th></tr></thead>' +
        '<tbody>' + (moduleRows || '<tr><td colspan="5">Пока нет данных.</td></tr>') + '</tbody></table></div>' +
      '<div class="teacher-section"><h3>По типам заданий</h3><div class="teacher-cats">' + (catRows || '<span class="sp5-muted">Пока нет ответов тестов.</span>') + '</div></div>' +
      '<div class="teacher-section"><h3>Последние события</h3><div class="teacher-events">' + (latestRows || '<span class="sp5-muted">Событий пока нет.</span>') + '</div></div>' +
      '<div class="teacher-actions"><button class="sp5-btn" type="button" id="teacherCsv">Скачать CSV событий</button>' +
        '<button class="sp5-btn" type="button" id="teacherRefresh">Обновить</button></div>';

    $('#teacherRefresh', host).addEventListener('click', () => loadReport(client, cls));
    $('#teacherCsv', host).addEventListener('click', () => downloadCsv(cls, rows));
  }

  function downloadCsv(cls, rows) {
    const cols = ['created_at', 'student_code', 'event_type', 'module', 'lesson_code', 'task_type', 'task_id', 'correct', 'score', 'total'];
    const line = values => values.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';');
    const csv = '\ufeff' + line(cols) + '\r\n' + rows.map(r => line(cols.map(c => r[c]))).join('\r\n');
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
    openTeacher: openTeacher,
    askClassCode: askClassCode,
    setClassCode: setClassCode,
    getClassCode: () => classCode,
    getStudentCode: () => studentCode,
    enabled: ENABLED
  };

  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  setInterval(flush, 20000);

  if (new URLSearchParams(window.location.search).get('teacher') === '1') {
    setTimeout(openTeacher, 500);
  }
})();
