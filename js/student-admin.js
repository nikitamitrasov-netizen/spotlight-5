/* Teacher-only student account management. All authorization is enforced by the Edge Function. */
(function () {
  'use strict';
  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function button(text, handler) {
    const b = el('button', text, 'sp5-btn');
    b.type = 'button';
    b.addEventListener('click', handler);
    return b;
  }
  function mount(client, cls) {
    const parent = document.getElementById('teacherStudentsPanel');
    if (!parent || !cls || !cls.id) return;
    const old = document.getElementById('sp5StudentAdmin');
    if (old) old.remove();
    const panel = el('section', null, 'sp5-student-admin');
    panel.id = 'sp5StudentAdmin';
    const head = el('div', null, 'teacher-section-head');
    const heading = el('div');
    heading.append(el('h3', 'Ученики класса'), el('p', 'Создайте входы и открывайте ответы каждого ученика.'));
    head.append(heading);
    panel.append(head);
    const content = el('div', null, 'sp5-student-admin-content');
    panel.append(content);
    parent.append(panel);
    const status = el('p', '', 'sp5-admin-status');
    status.setAttribute('role', 'status');
    const secret = el('div', null, 'sp5-admin-secret');
    const list = el('div', null, 'sp5-admin-list');
    const batch = button('Создать 15 входов', () => run(async () => {
      if (!window.confirm('Создать 15 новых ученических входов для этого класса?')) return;
      clearSecret();
      const result = await call({ action: 'create_batch', class_id: cls.id });
      showBatch(result.accounts || []);
      status.textContent = 'Создано: ' + (result.accounts || []).length + ' из 15.' +
        (result.failed ? ' Остальные входы создать не удалось.' : '');
      try { await refresh(); } catch (_) { status.textContent += ' Список пока не обновился.'; }
    }));
    batch.classList.add('primary');
    const actions = el('div', null, 'teacher-action-group');
    const reload = button('Обновить список', () => run(async () => { await refresh(); status.textContent = 'Список обновлён.'; }));
    actions.append(batch, reload);
    const note = el('p', 'Логин у всех 4. Новые пароли показываются один раз.', 'teacher-help');
    const count = el('span', '', 'teacher-count');
    head.append(count);
    content.append(actions, note, status, secret, list);
    let busy = false;
    async function call(body) {
      const result = await client.functions.invoke('sp5-student-admin', { body });
      if (result.error && result.error.context && result.error.context.status === 403) throw new Error('Нет разрешения на управление учениками. Проверьте доступ учителя в настройках проекта.');
      if (result.error || !result.data) throw new Error('Не удалось выполнить запрос. Проверьте вход учителя и подключение.');
      return result.data;
    }
    function clearSecret() { secret.replaceChildren(); }
    function showSecret(a) {
      clearSecret();
      const text = 'Логин: ' + a.login + '\nПароль: ' + a.password;
      const pre = el('pre', text);
      secret.append(el('b', 'Передайте ученику лично. Пароль показан один раз.'), pre);
      secret.append(button('Копировать', async () => {
        try { await navigator.clipboard.writeText(text); status.textContent = 'Данные скопированы.'; }
        catch (_) { status.textContent = 'Скопируйте данные вручную.'; }
      }), button('Скрыть', clearSecret));
    }
    function showBatch(accounts) {
      clearSecret();
      if (!accounts.length) return;
      const text = accounts.map(a => a.display_name + ' | логин: ' + a.login + ' | пароль: ' + a.password).join('\n');
      secret.append(el('b', 'Передайте каждому ученику только его пароль.'), el('pre', text));
      secret.append(button('Копировать все входы', async () => {
        try { await navigator.clipboard.writeText(text); status.textContent = 'Входы скопированы.'; }
        catch (_) { status.textContent = 'Скопируйте данные вручную.'; }
      }), button('Скрыть', clearSecret));
    }
    function taskTitle(key, data) {
      if (key === 'state:progress') return 'Изученные темы';
      if (key.startsWith('writing:')) return 'Письменная работа' + (data && data.title ? ' · ' + data.title : '');
      const parts = key.split(':');
      const moduleId = parts.find(x => /^m[0-9]+$/.test(x));
      const mod = moduleId && window.SP5 && SP5.NODES.get(moduleId);
      const moduleName = mod ? (mod.label || 'Модуль') + ' · ' + mod.title : '';
      if (key.startsWith('test:')) return 'Тест' + (moduleName ? ' · ' + moduleName : '');
      if (key.startsWith('practice:')) {
        const leaf = parts[1] === 'leaf' && window.SP5 && SP5.NODES.get(parts[2]);
        return 'Практика' + (leaf ? ' · ' + leaf.title : moduleName ? ' · ' + moduleName : '');
      }
      return 'Результат задания';
    }
    function showAttempts(host, rows) {
      host.replaceChildren();
      if (!rows.length) { host.append(el('p', 'Сохранённых ответов пока нет.')); return; }
      for (const row of rows) {
        const section = el('details', null, 'sp5-admin-attempt');
        const data = row.payload && row.payload.data;
        section.append(el('summary', taskTitle(row.task_key, data) + ' · ' + new Date(row.updated_at).toLocaleString('ru-RU')));
        if (row.task_key === 'state:progress' && Array.isArray(data)) {
          section.append(el('p', 'Изученные темы: ' + data.join(', ')));
        } else if (row.task_key.startsWith('writing:') && data && typeof data.text === 'string') {
          section.append(el('p', String(data.title || '') + ' · ' + data.text));
        } else if (row.task_key.startsWith('test:') && data && Array.isArray(data.answers)) {
          for (const a of data.answers) {
            const q = a && a.q;
            if (!q || !Array.isArray(q.options)) continue;
            const correct = a.chosen === q.correct;
            section.append(el('p', (correct ? 'Верно. ' : 'Неверно. ') + String(q.q || '') +
              ' Ответ: ' + String(q.options[a.chosen] ?? '—') + '. Правильно: ' + String(q.options[q.correct] ?? '—')));
          }
        } else if (row.task_key.startsWith('practice:') && data && typeof data === 'object') {
          for (const [key, value] of Object.entries(data)) {
            try {
              const q = JSON.parse(key.slice(0, key.lastIndexOf(':')));
              const chosen = value && Number.isInteger(value.chosen) ? (q[2] || [])[value.chosen] : value && value.value;
              const right = q[0] === 'choice' ? (q[2] || [])[q[3]] : q[2];
              const ok = q[0] === 'choice' ? value.chosen === q[3] :
                String(chosen || '').trim().toLowerCase() === String(right || '').trim().toLowerCase() ||
                (Array.isArray(q[3]) && q[3].some(x => String(x).trim().toLowerCase() === String(chosen || '').trim().toLowerCase()));
              section.append(el('p', (ok ? 'Верно. ' : 'Неверно. ') + String(q[1] || '') +
                ' Ответ: ' + String(chosen ?? '—') + '. Правильно: ' + String(right ?? '—')));
            } catch (_) { section.append(el('p', 'Не удалось прочитать ответ.')); }
          }
        } else section.append(el('p', 'Нет ответов для просмотра.'));
        host.append(section);
      }
    }
    async function loadAudio(host, account) {
      const section = el('details', null, 'sp5-admin-attempt');
      section.append(el('summary', 'Голосовые записи'));
      host.append(section);
      let loaded = false;
      section.addEventListener('toggle', async () => {
        if (!section.open || loaded) return;
        loaded = true;
        const status = el('p', 'Загружаем записи…');
        section.append(status);
        async function page(from) {
          const { data, error } = await client.from('sp5_student_audio')
            .select('id,phrase,storage_path,created_at').eq('class_id', cls.id)
            .eq('owner_id', account.user_id).order('created_at', { ascending: false })
            .order('id').range(from, from + 49);
          if (error) throw error;
          status.remove();
          if (!data.length && !from) section.append(el('p', 'Записей пока нет.'));
          for (const item of data) {
            const row = el('div', null, 'sp5-admin-attempt');
            row.append(el('p', item.phrase + ' · ' + new Date(item.created_at).toLocaleString('ru-RU')));
            const play = button('Прослушать', async () => {
              play.disabled = true;
              try {
                const { data: signed, error } = await client.storage.from('sp5-student-audio')
                  .createSignedUrl(item.storage_path, 120);
                if (error || !signed || !signed.signedUrl) throw error || new Error();
                const audio = el('audio'); audio.controls = true; audio.src = signed.signedUrl;
                row.append(audio); play.remove();
              } catch (_) { play.textContent = 'Повторить загрузку'; play.disabled = false; }
            });
            row.append(play); section.append(row);
          }
          if (data.length === 50) {
            const more = button('Ещё записи', async () => {
              more.disabled = true;
              try { await page(from + 50); more.remove(); }
              catch (_) { more.disabled = false; more.textContent = 'Повторить'; }
            });
            section.append(more);
          }
        }
        try { await page(0); }
        catch (_) { status.textContent = 'Не удалось загрузить записи.'; loaded = false; }
      });
    }
    async function loadAttempts(host, account, from = 0) {
      if (!from) { host.replaceChildren(); loadAudio(host, account); }
      const loading = el('p', 'Загружаем ответы…');
      host.append(loading);
      try {
        const { data, error } = await client.from('sp5_student_attempts')
          .select('task_key,payload,updated_at').eq('class_id', cls.id).eq('owner_id', account.user_id)
          .order('updated_at', { ascending: false }).order('task_key').range(from, from + 49);
        if (error) throw error;
        loading.remove();
        const page = el('div');
        showAttempts(page, data || []);
        host.append(page);
        if (data && data.length === 50) {
          const more = button('Показать ещё', async () => {
            more.remove();
            await loadAttempts(host, account, from + 50);
          });
          host.append(more);
        }
      } catch (_) {
        loading.remove();
        host.append(el('p', 'Не удалось загрузить ответы.'));
      }
    }
    async function refresh() {
      const data = await call({ action: 'list', class_id: cls.id });
      list.replaceChildren();
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      count.textContent = 'Всего: ' + accounts.length;
      if (!accounts.length) list.append(el('p', 'Индивидуальных входов пока нет.'));
      for (const a of accounts) {
        const row = el('div', null, 'sp5-admin-row');
        const desc = el('div');
        desc.append(el('b', a.display_name), el('small', a.login_mode === 'shared4' ? 'Логин: 4' : a.login));
        const attempts = el('div', null, 'sp5-admin-attempts');
        attempts.hidden = true;
        const review = button('Посмотреть ответы', async () => {
          attempts.hidden = !attempts.hidden;
          if (!attempts.hidden) await loadAttempts(attempts, a);
        });
        const menu = el('details', null, 'teacher-row-menu');
        menu.append(el('summary', 'Действия'));
        menu.append(button('Сбросить пароль', () => run(async () => {
          if (!window.confirm('Сбросить пароль этого ученика?')) return;
          const updated = await call({ action: 'reset', user_id: a.user_id });
          showSecret(updated);
          status.textContent = 'Пароль обновлён.';
        })), button('Отозвать вход', () => run(async () => {
          if (!window.confirm('Отозвать доступ этого ученика?')) return;
          await call({ action: 'revoke', user_id: a.user_id });
          clearSecret();
          await refresh();
          status.textContent = 'Доступ отозван.';
        })));
        const rowActions = el('div', null, 'teacher-action-group');
        review.classList.add('teacher-review-btn');
        rowActions.append(review, menu);
        row.append(desc, rowActions);
        list.append(row, attempts);
      }
    }
    async function run(fn) {
      if (busy) return;
      busy = true;
      status.textContent = 'Подождите…';
      try { await fn(); }
      catch (e) { status.textContent = e.message || 'Ошибка запроса.'; }
      finally { busy = false; }
    }
    run(async () => { await refresh(); status.textContent = ''; });
  }
  window.SP5_STUDENT_ADMIN = { mount };
})();
