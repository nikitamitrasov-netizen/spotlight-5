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
  const NAME_KEY = 'sp5.analytics.name';
  const NAME_SKIP_KEY = 'sp5.analytics.nameSkipped';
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
      meta: Object.assign({}, detail.meta || {}, { student_name: studentName || '' }),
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
      setTimeout(maybeAskName, 500);
    } else {
      toast('Код класса удалён');
    }
  }

  function askClassCode() {
    const value = window.prompt('Код класса (например, 5G-2026):', classCode || '');
    if (value === null) return;
    setClassCode(value);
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
    if (!ENABLED || !classCode || studentName || nameSkipped) return;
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
        '<div class="teacher-ident"><span class="teacher-badge">Класс</span><b>' + esc(selected.name) + '</b>' +
          '<span class="teacher-sub">' + esc(selected.code) + ' · ' + esc(session.user.email || '') + '</span></div>' +
        '<div class="teacher-top-actions">' +
          '<button class="sp5-btn" type="button" id="teacherRefresh">Обновить</button>' +
          '<button class="sp5-btn" type="button" id="teacherCsv">CSV</button>' +
          '<button class="sp5-btn" type="button" id="teacherLogout">Выйти</button>' +
        '</div>' +
      '</div>' +
      '<div class="teacher-classbar">' +
        '<label class="teacher-field">Класс<select id="teacherClassSelect">' +
          classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === selected.id ? ' selected' : '') + '>' + esc(c.name) + ' · ' + esc(c.code) + '</option>').join('') +
        '</select></label>' +
        '<button class="sp5-btn" type="button" id="teacherNewClass">Новый класс</button>' +
      '</div>' +
      '<div class="teacher-link"><span>Ссылка для учеников</span><code>' + esc(joinLink) + '</code>' +
        '<button class="sp5-btn" type="button" id="teacherCopyLink">Копировать</button></div>' +
      '<div class="teacher-tabs">' +
        '<button class="teacher-tab is-active" type="button" data-teacher-tab="overview">Обзор</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="students">Ученики</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="modules">Модули</button>' +
        '<button class="teacher-tab" type="button" data-teacher-tab="events">События</button>' +
      '</div>' +
      '<div id="teacherReport"><div class="teacher-loading">Считаем отчёт…</div></div>';

    teacherTab = 'overview';
    $('#teacherLogout', body).addEventListener('click', async () => {
      await client.auth.signOut();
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
    $('#teacherCsv', body).addEventListener('click', () => {
      if (teacherState) downloadCsv(teacherState.cls, teacherState.rows);
    });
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
  const eventName = e => (e.metadata && e.metadata.student_name) || '';
  const studentLabel = e => eventName(e) || e.student_code || '—';
  const percent = (ok, total) => total ? Math.round(ok / total * 100) : null;
  const fmtDate = value => {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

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
    teacherState = { client, cls, rows: rows };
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
    const nameByCode = new Map();
    rows.forEach(e => {
      const name = eventName(e);
      if (name && e.student_code) nameByCode.set(e.student_code, name);
    });

    const ensureStudent = e => {
      const name = eventName(e) || nameByCode.get(e.student_code) || '';
      const key = (name || e.student_code || 'unknown').toLowerCase();
      if (!students.has(key)) {
        students.set(key, { name: name || '', code: e.student_code || '', lessons: new Set(), tests: [], last: e.created_at, events: 0 });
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

    if (!rows.length) {
      host.innerHTML = '<div class="teacher-empty"><b>Пока нет событий</b><span>Отправьте ученикам ссылку класса и попросите открыть хотя бы один урок или тест.</span></div>';
      return;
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
      host.innerHTML = '<div class="teacher-section"><div class="teacher-section-head"><h3>Ученики</h3><span>Кто подключился и что успел</span></div>' +
        '<div class="teacher-table-wrap"><table class="teacher-table teacher-students"><thead><tr><th>Ученик</th><th>Уроки</th><th>Тесты</th><th>Средний</th><th>Был(а)</th></tr></thead><tbody>' +
        list.map(st => {
          const p = percent(st.lessons.size, TOTAL_LESSONS);
          return '<tr><td><b>' + esc(st.name || 'Без имени') + '</b><span class="teacher-code">' + esc(st.code) + '</span></td>' +
            '<td><div class="teacher-score-cell"><b>' + st.lessons.size + ' / ' + TOTAL_LESSONS + '</b><i><em style="width:' + p + '%"></em></i></div></td>' +
            '<td>' + st.tests.length + '</td><td>' + (avgOf(st.tests) == null ? '—' : avgOf(st.tests) + '%') + '</td>' +
            '<td>' + fmtDate(st.last) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>' +
        '<div class="teacher-note">Если ученик не ввёл имя, показывается его случайный код. Имя можно изменить только в браузере ученика.</div>';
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

    host.innerHTML = kpis +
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
    openTeacher: openTeacher,
    askClassCode: askClassCode,
    askStudentName: editStudentName,
    setClassCode: setClassCode,
    setStudentName: setStudentName,
    getClassCode: () => classCode,
    getStudentCode: () => studentCode,
    getStudentName: () => studentName,
    enabled: ENABLED
  };

  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  setInterval(flush, 20000);

  if (new URLSearchParams(window.location.search).get('teacher') === '1') {
    setTimeout(openTeacher, 500);
  } else {
    setTimeout(maybeAskName, 1400);
  }
})();
