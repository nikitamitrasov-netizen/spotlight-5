/* Student authentication and per-account answer synchronization. */
(function () {
  'use strict';
  const state = window.SP5_STUDENT;
  if (state) state.getClient = client;
  if (!state) return;
  const cfg = window.SP5_SUPABASE || {};
  const url = String(cfg.url || '').replace(/\/+$/, '');
  const key = String(cfg.anonKey || '');
  const sessionKey = 'sp5.student.auth.v1';
  const pendingPrefix = 'sp5.student.pending.v1:';
  const uidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const enabled = /^https:\/\/.+\.supabase\.co$/i.test(url) && key.length > 20;
  let clientPromise, activeAccount = null, timer, syncPromise = null;
  function message(text) { if (window.SP5 && SP5.toast) SP5.toast(text); }
  function client() {
    if (!enabled) return Promise.reject(new Error('Supabase не настроен'));
    if (!clientPromise) clientPromise = new Promise((resolve, reject) => {
      if (window.supabase && window.supabase.createClient) { resolve(); return; }
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.js';
      s.onload = resolve;
      s.onerror = () => { s.remove(); reject(new Error('Не удалось загрузить вход')); };
      document.head.appendChild(s);
    }).then(() => window.supabase.createClient(url, key, {
      auth: { storageKey: sessionKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    })).catch(e => { clientPromise = null; throw e; });
    return clientPromise;
  }
  function validTask(k) {
    return k === 'state:progress' || /^vpr:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k) ||
      /^(practice:(lesson:[a-z0-9]+:[a-z0-9]+|leaf:[a-z0-9]+)|test:[a-z0-9]+|writing:m[0-9]+:[a-z0-9]+)$/i.test(k);
  }
  function localTaskKey(uid, k) {
    if (!uidPattern.test(uid) || !validTask(k)) return null;
    if (k === 'state:progress') return 'sp5.account.v1:' + uid + ':sp5.progress';
    if (k.startsWith('vpr:')) return 'sp5.account.v1:' + uid + ':sp5.vpr:' + k.slice(4);
    if (k.startsWith('practice:')) return 'sp5.practice.v1:auth:' + uid + ':' + k.slice(9);
    if (k.startsWith('test:')) return 'sp5.test.session.v1:auth:' + uid + ':' + k.slice(5);
    return null;
  }
  function pendingKey(uid, k) { return pendingPrefix + uid + ':' + k; }
  function enqueue(k, data) {
    if (!state.id || !validTask(k)) return;
    try {
      const envelope = JSON.stringify({ data, nonce: Date.now().toString(36) + Math.random().toString(36).slice(2) });
      localStorage.setItem(pendingKey(state.id, k), envelope);
      schedule();
    } catch (_) { message('Не удалось поставить ответ в очередь синхронизации'); }
  }
  function pending(uid) {
    const prefix = pendingPrefix + uid + ':', out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix) && validTask(k.slice(prefix.length))) out.push(k);
    }
    return out;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => sync(false).catch(() => {}), 1800);
  }
  function denied() { const e = new Error('Доступ отозван или вход истёк'); e.accessDenied = true; return e; }
  async function accountFor(c, user) {
    const { data, error } = await c.from('sp5_student_accounts')
      .select('user_id,class_id,display_name,login').eq('user_id', user.id).single();
    if (error && error.code !== 'PGRST116') throw error;
    if (!data || !uidPattern.test(data.user_id) || !uidPattern.test(data.class_id)) throw denied();
    return data;
  }
  async function verified(c) {
    const { data, error } = await c.auth.getUser();
    if (error) { if ([400,401,403].includes(error.status) || error.name === 'AuthSessionMissingError') throw denied(); throw error; }
    if (!data.user) throw denied();
    const account = await accountFor(c, data.user);
    if (state.id && (account.user_id !== state.id || account.class_id !== state.identity.class_id)) throw denied();
    activeAccount = account;
    return account;
  }
  async function push(c, account) {
    for (const k of pending(account.user_id)) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const item = JSON.parse(raw);
      const task = k.slice((pendingPrefix + account.user_id + ':').length);
      const { error } = await c.from('sp5_student_attempts').upsert({
        owner_id: account.user_id, class_id: account.class_id, task_key: task, payload: { data: item.data }
      }, { onConflict: 'owner_id,task_key' });
      if (error) throw error;
      // Preserve a newer edit made while the request was in flight.
      if (localStorage.getItem(k) === raw) localStorage.removeItem(k);
    }
  }
  function safeText(x, max) { return typeof x === 'string' ? x.slice(0, max) : ''; }
  function safeHtml(x) {
    // Preserve only bold markup. Decode the renderer's basic entities before
    // escaping, so repeated synchronization does not double-encode them.
    return safeText(x, 12000).split(/(<\/?b>)/i).map(part => {
      if (/^<\/?b>$/i.test(part)) return part.toLowerCase();
      return part.replace(/&(?:amp|lt|gt|quot|#39);/g, entity =>
        ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[entity]))
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }).join('');
  }
  // A remote snapshot is untrusted. Rebuild question and answer objects and
  // escape all fields that the existing test renderer inserts as HTML.
  function safeTest(d) {
    if (!d || d.version !== 1 || !Array.isArray(d.qs) || !d.qs.length || d.qs.length > 100 ||
        !Array.isArray(d.answers) || d.answers.length > d.qs.length ||
        !Number.isInteger(d.i) || d.i < 0 || d.i >= d.qs.length ||
        !['active','complete'].includes(d.status)) return null;
    const qs = [];
    for (const q of d.qs) {
      if (!q || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 20 ||
          !Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length) return null;
      const v = { q: safeHtml(q.q), explain: safeHtml(q.explain), passage: safeText(q.passage, 30000),
        cat: ['vocab','grammar','reading','word'].includes(q.cat) ? q.cat : 'other',
        options: q.options.map(o => safeText(o, 2000)), correct: q.correct };
      if (Array.isArray(q.word) && q.word.length >= 2) v.word = q.word.slice(0, 2).map(w => safeText(w, 500));
      qs.push(v);
    }
    const answers = [], cats = {};
    let score = 0;
    for (let i = 0; i < d.answers.length; i++) {
      const a = d.answers[i], q = qs[i];
      if (!a || !Number.isInteger(a.chosen) || a.chosen < 0 || a.chosen >= q.options.length) return null;
      const ok = a.chosen === q.correct;
      if (ok) score++;
      if (!cats[q.cat]) cats[q.cat] = { ok: 0, total: 0 };
      cats[q.cat].total++;
      if (ok) cats[q.cat].ok++;
      answers.push({ q, chosen: a.chosen, ok });
    }
    const answered = !!d.answered;
    if (answers.length !== d.i + (answered ? 1 : 0) ||
        (d.status === 'complete' && (!answered || d.i !== qs.length - 1))) return null;
    return { version: 1, status: d.status, qs, i: d.i, score, answered,
      wrong: answers.length - score, cats, final: !!d.final, exam: !!d.exam, answers };
  }
  function sanitize(k, d) {
    if (d && d.deleted === true && k !== 'state:progress') return { deleted: true };
    if (k === 'state:progress') return Array.isArray(d) ? d.filter(x => typeof x === 'string' && x.length <= 300).slice(0, 2000) : null;
    if (k.startsWith('vpr:') && d && d.version === 1 &&
        ['listening','reading','grammar_vocabulary','writing'].includes(d.category) &&
        Array.isArray(d.items) && d.items.length <= 5) {
      return { version:1, category:d.category, createdAt:safeText(d.createdAt,40),
        title:safeText(d.title,150), context:safeText(d.context,16000),
        transcript:safeText(d.transcript,16000), writingText:safeText(d.writingText,12000),
        items:d.items.filter(a => a && typeof a.ok === 'boolean').map(a => ({
          id:safeText(a.id,150), question:safeText(a.question,4000), given:safeText(a.given,2000),
          right:safeText(a.right,2000), ok:a.ok, explanation:safeText(a.explanation,4000)
        })) };
    }
    if (k.startsWith('test:')) return safeTest(d);
    if (k.startsWith('practice:') && d && typeof d === 'object' && !Array.isArray(d)) {
      const clean = {};
      for (const [name, v] of Object.entries(d).slice(0, 1000)) {
        if (name.length > 10000 || !v || typeof v !== 'object' || name === '__proto__') continue;
        if (Number.isInteger(v.chosen) && v.chosen >= 0 && v.chosen < 20) clean[name] = { chosen: v.chosen };
        else if (typeof v.value === 'string') clean[name] = { value: safeText(v.value, 4000), checked: !!v.checked };
      }
      return clean;
    }
    return null;
  }
  function writingInfo(k, data) {
    const match = /^writing:(m[0-9]+):([a-z0-9]+)$/i.exec(k);
    if (!match || !window.SP5 || !data || typeof data.text !== 'string' ||
        !data.text.trim() || data.text.length > 12000 || /^data:audio\//i.test(data.text)) return null;
    const mod = SP5.NODES.get(match[1]);
    const lesson = (SP5.LESSONS.get(match[1]) || []).find(l => l.code === match[2]);
    if (!mod || mod.type !== 'module' || !lesson) return null;
    return { key: mod.data.title + '|' + lesson.code, modId: mod.id, code: lesson.code,
      module: mod.label + ' · ' + mod.title, title: lesson.title, text: data.text,
      updated: safeText(data.updated, 40) || new Date().toISOString() };
  }
  async function submitWriting(input) {
    if (!state.id) throw new Error('Войдите в аккаунт ученика');
    const k = 'writing:' + String(input.modId || '') + ':' + String(input.code || '');
    const info = writingInfo(k, { text: input.text, updated: new Date().toISOString() });
    if (!info) throw new Error('Проверьте текст и урок');
    if (navigator.onLine === false) throw new Error('Нет интернета. Черновик остался на устройстве.');
    try {
      const c = await client(), account = await verified(c);
      const { error } = await c.from('sp5_student_attempts').upsert({
        owner_id: account.user_id, class_id: account.class_id, task_key: k, payload: { data: info }
      }, { onConflict: 'owner_id,task_key' });
      if (error) throw error;
      const local = state.localKey('sp5.writings');
      let all = {};
      try { all = JSON.parse(localStorage.getItem(local) || '{}') || {}; } catch (_) {}
      all[info.key] = Object.assign({}, all[info.key] || {}, info, { submittedText: info.text });
      localStorage.setItem(local, JSON.stringify(all));
    } catch (e) { handleAccessError(e); throw e; }
  }
  function audioId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
  }
  async function submitAudio(blob, phrase) {
    if (!state.id) throw new Error('Войдите в аккаунт ученика');
    if (navigator.onLine === false) throw new Error('Нет интернета');
    const mime = String(blob.type || '').split(';')[0].toLowerCase();
    const extensions = { 'audio/webm':'webm', 'audio/ogg':'ogg', 'audio/mp4':'m4a',
      'audio/mpeg':'mp3', 'audio/wav':'wav', 'audio/x-wav':'wav' };
    const label = String(phrase || '').trim().slice(0,240);
    if (!extensions[mime] || !blob.size || blob.size > 5242880 || !label)
      throw new Error('Неподдерживаемый формат или размер записи');
    const c = await client(), account = await verified(c);
    const id = audioId(), path = account.user_id + '/' + id + '.' + extensions[mime];
    const bucket = c.storage.from('sp5-student-audio');
    const upload = await bucket.upload(path, blob, { contentType: mime, upsert: false, cacheControl: '0' });
    if (upload.error) throw upload.error;
    const saved = await c.from('sp5_student_audio').insert({
      id, owner_id: account.user_id, class_id: account.class_id, storage_path: path,
      phrase: label, mime_type: mime, bytes: blob.size
    });
    if (saved.error) {
      // A failed response may be ambiguous, so keep the file rather than deleting a possibly saved recording.
      throw saved.error;
    }
    return id;
  }
  async function pull(c, account, canApply) {
    const changes = [], writings = [];
    for (let offset = 0; ; offset += 200) {
      const { data, error } = await c.from('sp5_student_attempts')
        .select('task_key,payload').eq('owner_id', account.user_id).order('task_key').range(offset, offset + 199);
      if (error) throw error;
      for (const row of data || []) {
        const k = row.task_key;
        if (typeof k === 'string' && k.startsWith('writing:')) {
          const info = writingInfo(k, row.payload && row.payload.data);
          if (info) writings.push(info);
          continue;
        }
        const local = localTaskKey(account.user_id, k);
        if (!local || localStorage.getItem(pendingKey(account.user_id, k))) continue;
        const clean = sanitize(k, row.payload && row.payload.data);
        if (clean === null) continue;
        const raw = clean.deleted ? null : JSON.stringify(clean);
        if (localStorage.getItem(local) !== raw) changes.push({ k, local, raw });
      }
      if (!data || data.length < 200) break;
    }
    const writingKey = 'sp5.account.v1:' + account.user_id + ':sp5.writings';
    let allWritings = {};
    try { allWritings = JSON.parse(localStorage.getItem(writingKey) || '{}') || {}; } catch (_) {}
    let writingChanged = false;
    for (const info of writings) {
      const old = allWritings[info.key];
      // Preserve a newer unsent draft on this device.
      if (old && old.text !== info.text && old.text !== old.submittedText) continue;
      const next = Object.assign({}, info, { submittedText: info.text });
      if (JSON.stringify(old) !== JSON.stringify(next)) { allWritings[info.key] = next; writingChanged = true; }
    }
    if ((!changes.length && !writingChanged) || (canApply && !canApply())) return false;
    let changed = false;
    if (writingChanged) { localStorage.setItem(writingKey, JSON.stringify(allWritings)); changed = true; }
    for (const { k, local, raw } of changes) {
      if (localStorage.getItem(pendingKey(account.user_id, k))) continue;
      if (raw === null) localStorage.removeItem(local); else localStorage.setItem(local, raw);
      changed = true;
    }
    return changed;
  }
  async function sync(download, canApply) {
    if (!state.id || navigator.onLine === false) return false;
    if (syncPromise) {
      await syncPromise;
      if (download) return sync(true, canApply);
      return false;
    }
    const operation = (async () => {
      const c = await client();
      const account = await verified(c);
      await push(c, account);
      return download ? await pull(c, account, canApply) : false;
    })();
    syncPromise = operation;
    try { return await operation; }
    finally { if (syncPromise === operation) syncPromise = null; }
  }
  state.submitWriting = submitWriting;
  state.submitAudio = submitAudio;
  document.addEventListener('sp5:student-save', e => enqueue(e.detail.key, e.detail.data));
  window.addEventListener('storage', e => { if (e.key === state.marker && e.oldValue !== e.newValue) location.reload(); });
  let interacted = false;
  document.addEventListener('pointerdown', () => { interacted = true; }, { once: true });
  document.addEventListener('keydown', () => { interacted = true; }, { once: true });
  function handleAccessError(e) {
    if (!e || !e.accessDenied || !state.id) return;
    // Keep unsent work under its original account namespace for later recovery.
    localStorage.removeItem(sessionKey);
    localStorage.removeItem(state.marker);
    try { sessionStorage.setItem('sp5.student.notice', 'Войдите снова. Неотправленные ответы сохранены на устройстве.'); } catch (_) {}
    location.reload();
  }
  function autoSync() {
    if (!state.id) return;
    sync(true, () => {
      if (!interacted) return true;
      if (btn) { btn.title = 'Есть обновления. Откройте аккаунт для синхронизации'; btn.classList.add('has-updates'); }
      message('Есть ответы с другого устройства. Откройте аккаунт ученика для синхронизации.');
      return false;
    }).then(changed => { if (changed) location.reload(); }).catch(handleAccessError);
  }
  window.addEventListener('online', autoSync);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.id) sync(false).catch(() => {});
  });
  try {
    const notice = sessionStorage.getItem('sp5.student.notice');
    if (notice) { sessionStorage.removeItem('sp5.student.notice'); message(notice); }
  } catch (_) {}
  const btn = document.getElementById('studentAccountBtn');
  if (!btn) return;
  let modal;
  function close() { if (modal) { modal.remove(); modal = null; btn.focus(); } }
  function open() {
    if (modal) return;
    modal = document.createElement('div');
    modal.className = 'modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Аккаунт ученика');
    modal.innerHTML = '<div class="modal-box join-box"><div class="join-head"><h2>Аккаунт ученика</h2>' +
      (state.id ? '<p>Ваш прогресс и материалы.</p></div>' : '<p>Войдите с логином и паролем, которые выдал учитель.</p></div>') +
      (state.id
        ? '<p id="sp5AccountName"></p><div class="join-actions"><button class="sp5-btn primary" data-sync>Синхронизировать</button><button class="sp5-btn" data-logout>Выйти</button></div>'
        : '<form><label class="teacher-field">Логин<input name="login" autocomplete="username" required placeholder="4 или прежний логин"></label>' +
          '<label class="teacher-field">Пароль<input name="password" type="password" autocomplete="current-password" required></label>' +
          '<div class="join-actions"><button class="sp5-btn primary" type="submit">Войти</button></div></form>') +
      '<div data-account-stats class="profile-stats"></div>' +
      '<div class="profile-links"><button class="sp5-btn" type="button" data-progress>Мой прогресс</button>' +
      '<button class="sp5-btn" type="button" data-flash>Карточки слов</button>' +
      '<button class="sp5-btn" type="button" data-mistakes>Тетрадь ошибок</button>' +
      '<button class="sp5-btn" type="button" data-vpr-history>История ВПР</button></div>' +
      (!state.id ? '<p class="join-note">Без входа показан прогресс этого браузера.</p>' : '') +
      '<p class="teacher-error" role="status" data-error hidden></p>' +
      '<div class="join-actions"><button class="sp5-btn" data-close type="button">Закрыть</button></div></div>';
    document.body.appendChild(modal);
    const ui = window.SP5UI;
    if (ui && ui.profileStats) {
      const st = ui.profileStats();
      const stats = modal.querySelector('[data-account-stats]');
      [['Тем изучено', st.progress], ['Тестов', st.tests],
       ['Средний балл', st.avg == null ? '—' : st.avg + '%'],
       ['Слов в ошибках', st.mistakes]].forEach(([label, value]) => {
        const cell = document.createElement('div');
        const number = document.createElement('b'), caption = document.createElement('span');
        number.textContent = value; caption.textContent = label;
        cell.append(number, caption); stats.appendChild(cell);
      });
    }
    const navigate = fn => { close(); if (fn) fn(); };
    modal.querySelector('[data-progress]').onclick = () => navigate(ui && ui.openDashboard);
    modal.querySelector('[data-flash]').onclick = () => navigate(ui && ui.openFlashcards);
    modal.querySelector('[data-mistakes]').onclick = () => navigate(ui && ui.openMistakeBook);
    modal.querySelector('[data-vpr-history]').onclick = () => navigate(() => document.dispatchEvent(new CustomEvent('sp5:vpr-history')));
    const analytics = window.SP5_ANALYTICS;
    if (!state.id && analytics && analytics.legacyQueueCount && analytics.legacyQueueCount() && analytics.downloadLegacyQueue) {
      const download = document.createElement('button');
      download.className = 'sp5-btn'; download.type = 'button';
      download.textContent = 'Скачать старые неотправленные результаты';
      download.onclick = () => analytics.downloadLegacyQueue();
      modal.querySelector('[data-account-stats]').after(download);
    }
    const err = modal.querySelector('[data-error]');
    const status = text => { err.textContent = text; err.hidden = !text; };
    const busy = async (button, fn) => {
      button.disabled = true;
      status('');
      try { await fn(); } catch (e) { status(e && e.sharedLoginMessage ? e.sharedLoginMessage : 'Не удалось выполнить действие. Проверьте интернет и данные входа.'); }
      finally { button.disabled = false; }
    };
    modal.querySelector('[data-close]').onclick = close;
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    if (state.id) {
      modal.querySelector('#sp5AccountName').textContent = state.identity.display_name || 'Ученик';
      modal.querySelector('[data-sync]').onclick = e => busy(e.currentTarget, async () => {
        const changed = await sync(true);
        if (changed) { location.reload(); return; }
        if (navigator.onLine === false) throw Error('offline');
        status('Синхронизация завершена');
      });
      modal.querySelector('[data-logout]').onclick = e => busy(e.currentTarget, async () => {
        if (pending(state.id).length) {
          try { await sync(false); } catch (_) {}
          if (pending(state.id).length && !confirm('Есть неотправленные ответы. Они останутся на этом устройстве до следующего входа. Выйти?')) return;
        }
        if (navigator.onLine !== false) { try { const c = await client(); await c.auth.signOut({ scope: 'local' }); } catch (_) {} }
        localStorage.removeItem(sessionKey);
        localStorage.removeItem(sessionKey + '-code-verifier');
        localStorage.removeItem(state.marker);
        location.reload();
      });
    } else {
      const form = modal.querySelector('form');
      form.onsubmit = e => {
        e.preventDefault();
        busy(form.querySelector('button'), async () => {
          const login = form.elements.login.value.trim().toLowerCase();
          if (login !== '4' && !/^sp5-[0-9a-f]{12}$/.test(login)) throw Error('invalid login');
          const c = await client();
          // A teacher session uses Supabase's default storage key. Never leave
          // it accessible on a device handed to a student.
          const teacherClient = window.supabase.createClient(url, key, {
            auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false }
          });
          const teacherSession = await teacherClient.auth.getSession();
          if (teacherSession.data && teacherSession.data.session) {
            if (!confirm('На этом устройстве выполнен вход в кабинет учителя. Выйти из него перед входом ученика?')) return;
            const signedOut = await teacherClient.auth.signOut({ scope: 'local' });
            if (signedOut.error) throw signedOut.error;
          }
          const password = login === '4' ? form.elements.password.value.replace(/\s/g, '') : form.elements.password.value;
          let email = login + '@students.spotlight.invalid';
          if (login === '4') {
            const resolved = await c.functions.invoke('sp5-student-shared-login', { body: { login, password } });
            if (resolved.error || !resolved.data || !resolved.data.email) {
              const e = new Error();
              e.sharedLoginMessage = resolved.error && resolved.error.context && resolved.error.context.status === 429
                ? 'Слишком много попыток. Попробуйте позже.' : 'Неверный логин или пароль.';
              throw e;
            }
            email = resolved.data.email;
          }
          const { data, error } = await c.auth.signInWithPassword({ email, password });
          if (error || !data.user) throw Error('invalid credentials');
          let account;
          try {
            account = await verified(c);
            await push(c, account);
            await pull(c, account);
          } catch (e) {
            await c.auth.signOut({ scope: 'local' });
            throw e;
          }
          localStorage.setItem(state.marker, JSON.stringify(account));
          location.reload();
        });
      };
    }
    const input = modal.querySelector('input');
    (input || modal.querySelector('[data-sync]')).focus();
  }
  btn.addEventListener('click', open);
  document.addEventListener('sp5:open-student-account', open);
  if (new URLSearchParams(location.search).get('student') === '1') setTimeout(open, 300);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (modal) close(); } });
  if (state.id && navigator.onLine !== false) setTimeout(autoSync, 2500);
})();
