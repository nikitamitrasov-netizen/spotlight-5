/* Spotlight 5 — reading library, dashboard, tests, PWA and small UX tools */
(function () {
  'use strict';

  const SP5 = window.SP5;
  if (!SP5) return;

  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = SP5.esc;
  const icon = SP5.icon;

  const state = {
    readLevel: 'all',
    readQuery: '',
    test: null,
    route: null,
    game: null,
    welcomeTimer: null
  };
  let deferredPrompt = null;

  /* ---------------------------------------------------------------- utils */
  function track(event, detail) {
    if (window.SP5_ANALYTICS && SP5_ANALYTICS.track) SP5_ANALYTICS.track(event, detail);
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(window.SP5_STUDENT ? SP5_STUDENT.localKey(key) : key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(window.SP5_STUDENT ? SP5_STUDENT.localKey(key) : key, JSON.stringify(value)); } catch (e) {}
  }
  function tests() {
    const list = readJSON('sp5.tests', []);
    return Array.isArray(list) ? list : [];
  }
  function studentName() {
    return String(readJSON('sp5.student', '') || '').trim();
  }
  function dateLabel(iso) {
    try {
      return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
    } catch (e) { return ''; }
  }
  function modByTitle(title) {
    return SP5.MODULES.find(m => m.title === title);
  }
  function bestTest(mod) {
    return tests()
      .filter(t => t && t.module === mod.title)
      .sort((a, b) => (b.score / b.total) - (a.score / a.total) || new Date(b.date) - new Date(a.date))[0] || null;
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function allVocab() {
    const map = new Map();
    SP5.MODULES.forEach(mod => {
      SP5.moduleWords(mod).forEach(w => {
        if (w && w[0] && w[1]) map.set(String(w[0]).toLowerCase(), w);
      });
    });
    return Array.from(map.values());
  }

  function gameWords(mod, count) {
    count = count || 6;
    const out = [];
    const seen = new Set();
    const add = w => {
      if (!w || !w[0] || !w[1]) return;
      const en = String(w[0]).trim();
      if (en.length < 3 || /^[A-Za-z]{1,2}$/.test(en)) return;
      const key = en.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(w);
    };
    shuffle(SP5.moduleWords(mod)).forEach(add);
    if (out.length < count) shuffle(allVocab()).forEach(add);
    return out.slice(0, count);
  }

  /* -------------------------------------------------------------- modals */
  function makeModal(id, html, cls) {
    let m = document.getElementById(id);
    if (m) return m;
    m = document.createElement('div');
    m.className = 'modal sp5-modal ' + (cls || '');
    m.id = id;
    m.hidden = true;
    m.tabIndex = -1;
    m.innerHTML = html;
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if (e.target === m) closeModal(m);
      if (e.target.closest('[data-close-modal]')) closeModal(m);
    });
    return m;
  }
  function modalFocusables(m) {
    return $$('a[href],button,input,select,textarea,[tabindex]', m).filter(el => {
      if (el.disabled || el.hidden || el.getAttribute('tabindex') === '-1') return false;
      return el.getClientRects().length > 0;
    });
  }
  function openModal(m) {
    if (!m) return;
    m.__focusReturn = document.activeElement;
    m.hidden = false;
    document.body.classList.add('modal-open');
    const first = modalFocusables(m)[0];
    if (first) {
      try { first.focus({ preventScroll: true }); } catch (error) { first.focus(); }
    }
  }
  function closeModal(m) {
    if (!m) return;
    m.hidden = true;
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
    const back = m.__focusReturn;
    m.__focusReturn = null;
    if (back && document.contains(back) && typeof back.focus === 'function') {
      try { back.focus({ preventScroll: true }); } catch (error) {}
    }
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = $$('.sp5-modal:not([hidden])').pop();
    if (open) { e.preventDefault(); closeModal(open); }
    cleanupSpeaking();
    stopGameTimer();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const open = $$('.modal:not([hidden])').pop();
    if (!open) return;
    const focusables = modalFocusables(open);
    if (!focusables.length) { e.preventDefault(); open.focus(); return; }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || !open.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !open.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  });

  function stopGameTimer() {
    if (state.game && state.game.timer) {
      clearInterval(state.game.timer);
      state.game.timer = null;
    }
  }

  function closeAllSp5() {
    $$('.sp5-modal:not([hidden])').forEach(m => { m.hidden = true; });
    document.body.classList.remove('modal-open');
    stopGameTimer();
  }

  /* ------------------------------------------------------- reading library */
  function readingLeaves() {
    const out = [];
    SP5.MODULES.forEach(mod => {
      (mod.children || []).forEach(br => {
        (br.children || []).forEach(lf => {
          const text = (lf.data.blocks || []).find(b => b.type === 'text' && b.paragraphs);
          if (text) {
            out.push({
              mod: mod,
              leaf: lf,
              text: text,
              level: lf.data.level || 'A1',
              words: lf.data.words || String(text.paragraphs.join(' ')).split(/\s+/).filter(Boolean).length
            });
          }
        });
      });
    });
    return out;
  }

  const readingModal = makeModal('readingModal',
    '<div class="modal-box sp5-box" role="dialog" aria-modal="true" aria-labelledby="readingTitle">' +
      '<div class="sp5-head">' +
        '<div><p class="eyebrow">Reading room · 5 класс</p><h2 id="readingTitle">Тексты для чтения</h2>' +
        '<p>12 текстов по модулям: A1–A2, с глоссарием, вопросами и письменными заданиями.</p></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button>' +
      '</div>' +
      '<div class="sp5-body" id="readingBody"></div>' +
    '</div>'
  );

  function openReading() {
    renderReading();
    openModal(readingModal);
  }

  function renderReading() {
    const body = $('#readingBody');
    if (!body) return;
    const list = readingLeaves();
    const levels = ['all', 'A1', 'A1+', 'A2'];
    const levelNames = { all: 'Все', 'A1': 'A1', 'A1+': 'A1+', 'A2': 'A2' };
    const query = state.readQuery.toLowerCase();
    const filtered = list.filter(x => {
      const okLevel = state.readLevel === 'all' || x.level === state.readLevel;
      const okQuery = !query || (x.text.title + ' ' + x.leaf.ru + ' ' + x.mod.title + ' ' + x.mod.label).toLowerCase().includes(query);
      return okLevel && okQuery;
    });
    body.innerHTML =
      '<div class="read-filters">' +
        levels.map(l => '<button class="read-filter ' + (state.readLevel === l ? 'is-active' : '') + '" type="button" data-read-level="' + l + '">' + levelNames[l] + '</button>').join('') +
        '<input class="read-search" id="readSearch" type="search" placeholder="Найти текст или модуль…" value="' + esc(state.readQuery) + '" autocomplete="off">' +
      '</div>' +
      (filtered.length
        ? '<div class="read-grid">' + filtered.map(x => {
            return '<button class="read-card" type="button" data-open-reading="' + x.leaf.id + '" style="--mc:' + x.mod.color + '">' +
              '<span class="rc-top"><span class="rc-mod">' + esc(x.mod.label) + ' · ' + esc(x.mod.title) + '</span>' +
              '<span class="rc-level">' + esc(x.level) + '</span></span>' +
              '<h3>' + esc(x.text.title || x.leaf.title) + '</h3>' +
              '<span class="rc-ru">' + esc(x.leaf.ru) + '</span>' +
              '<span class="rc-meta"><span>' + x.words + ' слов · 5 класс</span><span class="rc-go">Читать ' + icon('arrow-right') + '</span></span>' +
            '</button>';
          }).join('') + '</div>'
        : '<div class="dash-empty">Ничего не нашлось. Попробуйте «школа», «семья» или сбросьте фильтр уровня.</div>') +
      '<p class="sp5-muted" style="margin-top:13px">В каждом тексте есть кнопка «Прослушать текст», глоссарий и задания. Уровень указан по учебной шкале CEFR: A1 — база, A1+ — уверенный пятый класс, A2 — тексты для сильных учеников.</p>';

    const input = $('#readSearch', body);
    if (input) {
      input.addEventListener('input', e => {
        state.readQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderReading();
        const next = $('#readSearch');
        if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (err) {} }
      });
    }
    $$('[data-read-level]', body).forEach(b => {
      b.addEventListener('click', () => { state.readLevel = b.dataset.readLevel; renderReading(); });
    });
    $$('[data-open-reading]', body).forEach(b => {
      b.addEventListener('click', () => {
        closeModal(readingModal);
        SP5.openLeaf(b.dataset.openReading);
      });
    });
  }

  /* ------------------------------------------------------------- dashboard */
  const dashModal = makeModal('dashModal',
    '<div class="modal-box sp5-box print-me" role="dialog" aria-modal="true" aria-labelledby="dashTitle">' +
      '<div class="sp5-head">' +
        '<div><p class="eyebrow">Ваш прогресс</p><h2 id="dashTitle">Результаты и настройки</h2>' +
        '<p>Локально в браузере: изученные темы, тесты, ошибки и материалы для учителя.</p></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button>' +
      '</div>' +
      '<div class="sp5-body" id="dashBody"></div>' +
    '</div>'
  );

  function openDashboard() {
    renderDashboard();
    openModal(dashModal);
  }

  function renderDashboard() {
    const body = $('#dashBody');
    if (!body) return;
    const done = SP5.state.progress.size;
    const total = SP5.TOTAL_LEAVES || 1;
    const pct = Math.round((done / total) * 100);
    const allTests = tests();
    const avg = allTests.length
      ? Math.round(allTests.reduce((s, t) => s + (t.score / t.total) * 100, 0) / allTests.length)
      : 0;
    const mistakes = SP5.readMistakes();
    const student = studentName();
    const textSize = document.documentElement.dataset.textSize || 'normal';
    const contrast = document.documentElement.dataset.contrast || 'normal';

    const rows = SP5.MODULES.map(mod => {
      const leaves = SP5.moduleLeaves(mod);
      const md = leaves.filter(l => SP5.state.progress.has(l.id)).length;
      const mp = leaves.length ? Math.round((md / leaves.length) * 100) : 0;
      const bt = bestTest(mod);
      return '<div class="dash-row" style="--mc:' + mod.color + '">' +
        '<span class="dr-name">' + esc(mod.label) + ' · ' + esc(mod.title) + '</span>' +
        '<span class="dr-bar"><i style="width:' + mp + '%"></i></span>' +
        '<span class="dr-num">' + md + '/' + leaves.length + '</span>' +
        '<span class="dr-test">' + (bt ? 'тест ' + bt.score + '/' + bt.total : '—') + '</span>' +
      '</div>';
    }).join('');

    const recent = allTests.slice().sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 8);
    const testBlock = recent.length
      ? '<div class="test-list">' + recent.map(t =>
          '<div class="test-line"><span><b>' + esc(t.label || t.module) + '</b> · ' + dateLabel(t.date) + '</span>' +
          '<span class="tl-score">' + t.score + ' / ' + t.total + '</span></div>'
        ).join('') + '</div>'
      : '<div class="dash-empty">Тестов пока нет. Откройте любую тему и нажмите кнопку-мишень внизу — или выберите «Пройти тест» ниже.</div>';

    const mistakeBlock = mistakes.length
      ? '<div class="mistake-chips">' + mistakes.slice(-18).map(m =>
          '<button class="mistake-chip" type="button" data-repeat-mod="' + esc(m.mod) + '" title="Повторить слова модуля"><b>' + esc(m.en) + '</b> · ' + esc(m.ru) + '</button>'
        ).join('') + '</div>'
      : '<div class="dash-empty">Ошибок нет. Это хороший знак — но тесты стоит пройти, чтобы проверить себя.</div>';

    const writings = SP5.readWritings ? Object.values(SP5.readWritings()) : [];
    const writingBlock = writings.length
      ? '<div class="writing-list">' + writings
          .sort((a, b) => new Date(b.updated) - new Date(a.updated))
          .map(w => {
            const words = String(w.text || '').trim() ? String(w.text).trim().split(/\s+/).length : 0;
            const excerpt = String(w.text || '').replace(/\s+/g, ' ').trim();
            return '<div class="writing-row">' +
              '<div class="writing-meta"><b>' + esc(w.code) + ' · ' + esc(w.title) + '</b>' +
                '<span>' + esc(w.module) + ' · ' + dateLabel(w.updated) + ' · ' + words + ' сл.</span></div>' +
              '<div class="writing-excerpt">' + esc(excerpt.length > 220 ? excerpt.slice(0, 220) + '…' : excerpt) + '</div>' +
              '<div class="writing-actions">' +
                '<button class="sp5-btn" type="button" data-open-writing data-mod-id="' + esc(w.modId) + '" data-code="' + esc(w.code) + '">Открыть урок</button>' +
                '<button class="sp5-btn danger" type="button" data-delete-writing data-key="' + esc(w.key) + '">Удалить</button>' +
              '</div>' +
            '</div>';
          }).join('') + '</div>'
      : '<div class="dash-empty">Мини-писем пока нет. Открой любой урок, напиши 3–4 предложения — черновик сохранится в этом браузере.</div>';

    body.innerHTML =
      '<div class="dash-stats">' +
        '<div class="dash-stat" style="--mc:var(--accent)"><b>' + pct + '%</b><span>изучено тем</span></div>' +
        '<div class="dash-stat" style="--mc:var(--good)"><b>' + allTests.length + '</b><span>тестов пройдено</span></div>' +
        '<div class="dash-stat" style="--mc:#ffd166"><b>' + (allTests.length ? avg + '%' : '—') + '</b><span>средний результат</span></div>' +
        '<div class="dash-stat" style="--mc:#ff8fa3"><b>' + mistakes.length + '</b><span>слов в ошибках</span></div>' +
      '</div>' +
      '<div class="dash-section"><h3>По модулям</h3><span class="sp5-muted">' + done + ' из ' + total + ' тем</span></div>' +
      '<div class="dash-rows">' + rows + '</div>' +
      '<div class="dash-section"><h3>Последние тесты</h3></div>' + testBlock +
      '<div class="dash-section"><h3>Мини-письма</h3><span class="sp5-muted">' + writings.length + ' работ</span></div>' + writingBlock +
      '<div class="dash-section"><h3>Слова, где были ошибки</h3></div>' + mistakeBlock +
      '<div class="dash-section"><h3>Настройки</h3></div>' +
      '<div class="dash-settings">' +
        '<input class="dash-input" id="studentName" type="text" maxlength="40" placeholder="Имя ученика или класс" value="' + esc(student) + '">' +
        '<span class="seg"><button type="button" data-size="normal" class="' + (textSize === 'normal' ? 'is-active' : '') + '">Обычный</button><button type="button" data-size="lg" class="' + (textSize === 'lg' ? 'is-active' : '') + '">Крупный</button></span>' +
        '<span class="seg"><button type="button" data-contrast="normal" class="' + (contrast === 'normal' ? 'is-active' : '') + '">Обычный фон</button><button type="button" data-contrast="high" class="' + (contrast === 'high' ? 'is-active' : '') + '">Контраст</button></span>' +
      '</div>' +
      '<div class="dash-actions-group"><h3>Учёба</h3><div class="sp5-actions">' +
        '<button class="sp5-btn primary" type="button" data-open-dash-test>' + icon('target') + 'Пройти тест</button>' +
        '<button class="sp5-btn" type="button" data-final-test>' + icon('target') + 'Итоговый тест · 50</button>' +
        '<button class="sp5-btn" type="button" data-route>' + icon('sparkles') + 'Мой маршрут</button>' +
        '<button class="sp5-btn" type="button" data-flashcards>' + icon('book') + 'Карточки слов</button>' +
        '<button class="sp5-btn" type="button" data-mistakes>' + icon('target') + 'Тетрадь ошибок</button>' +
        '<button class="sp5-btn" type="button" data-achievements>' + icon('sparkles') + 'Достижения</button>' +
        '<button class="sp5-btn" type="button" data-certificate>' + icon('book') + 'Сертификат</button>' +
      '</div></div>' +
      '<div class="dash-actions-group"><h3>Практика</h3><div class="sp5-actions">' +
        '<button class="sp5-btn" type="button" data-game>' + icon('grid') + 'Игра 2 минуты</button>' +
        '<button class="sp5-btn" type="button" data-speaking>' + icon('mic') + 'Говорение</button>' +
      '</div></div>' +
      '<div class="dash-actions-group"><h3>Мой класс</h3><div class="sp5-actions">' +
        '<button class="sp5-btn" type="button" data-profile>' + icon('user') + 'Мой профиль</button>' +
      '</div></div>' +
      '<div class="dash-actions-group"><h3>Приложение</h3><div class="sp5-actions">' +
        (deferredPrompt ? '<button class="sp5-btn" type="button" data-install>' + icon('download') + 'Установить приложение</button>' : '') +
        '<button class="sp5-btn danger" type="button" data-reset>Сбросить прогресс</button>' +
      '</div></div>' +
      '<p class="dash-note">Прогресс хранится в этом браузере. Если открыт класс, обезличенные события отправляются в Supabase. ' +
      (window.SP5_ANALYTICS && SP5_ANALYTICS.getClassCode ? 'Класс: <b>' + esc(SP5_ANALYTICS.getClassCode()) + '</b>. ' : 'Класс не подключён. ') +
      'Отчёты, Excel и управление классом — в <b>кабинете учителя</b>.</p>';

    const nameInput = $('#studentName', body);
    if (nameInput) {
      nameInput.addEventListener('change', () => {
        writeJSON('sp5.student', nameInput.value.trim());
        SP5.toast('Имя сохранено');
      });
    }

    $$('[data-size]', body).forEach(b => b.addEventListener('click', () => {
      document.documentElement.dataset.textSize = b.dataset.size;
      writeJSON('sp5.textSize', b.dataset.size);
      renderDashboard();
    }));
    $$('[data-contrast]', body).forEach(b => b.addEventListener('click', () => {
      document.documentElement.dataset.contrast = b.dataset.contrast;
      writeJSON('sp5.contrast', b.dataset.contrast);
      renderDashboard();
    }));
    $$('[data-repeat-mod]', body).forEach(b => b.addEventListener('click', () => {
      const mod = modByTitle(b.dataset.repeatMod);
      if (!mod) return;
      closeModal(dashModal);
      SP5.openCards(mod.id);
    }));
    $$('[data-open-writing]', body).forEach(b => b.addEventListener('click', () => {
      if (!SP5.openLesson) return;
      closeModal(dashModal);
      SP5.openLesson(b.dataset.modId, b.dataset.code);
    }));
    $$('[data-delete-writing]', body).forEach(b => b.addEventListener('click', () => {
      if (!SP5.deleteWriting) return;
      if (!window.confirm('Удалить этот черновик?')) return;
      SP5.deleteWriting(b.dataset.key);
      SP5.toast('Черновик удалён');
      renderDashboard();
    }));
    const testBtn = $('[data-open-dash-test]', body);
    if (testBtn) testBtn.addEventListener('click', () => {
      closeModal(dashModal);
      openDashboardTestPicker();
    });
    const finalTestBtn = $('[data-final-test]', body);
    if (finalTestBtn) finalTestBtn.addEventListener('click', () => {
      closeModal(dashModal);
      openFinalTest();
    });
    const teacherBtn = $('[data-teacher]', body);
    if (teacherBtn) teacherBtn.addEventListener('click', () => {
      if (window.SP5_ANALYTICS && SP5_ANALYTICS.openTeacher) {
        closeModal(dashModal);
        SP5_ANALYTICS.openTeacher();
      }
    });
    const joinClassBtn = $('[data-join-class]', body);
    if (joinClassBtn) joinClassBtn.addEventListener('click', () => {
      if (window.SP5_ANALYTICS && SP5_ANALYTICS.askClassCode) SP5_ANALYTICS.askClassCode();
    });
    const studentNameBtn = $('[data-student-name]', body);
    if (studentNameBtn) studentNameBtn.addEventListener('click', () => {
      if (window.SP5_ANALYTICS && SP5_ANALYTICS.askStudentName) SP5_ANALYTICS.askStudentName();
    });
    const profileBtn = $('[data-profile]', body);
    if (profileBtn) profileBtn.addEventListener('click', () => { closeModal(dashModal); openProfile(); });
    const flashBtn = $('[data-flashcards]', body);
    if (flashBtn) flashBtn.addEventListener('click', () => { closeModal(dashModal); openFlashcards(); });
    const mistakeBtn = $('[data-mistakes]', body);
    if (mistakeBtn) mistakeBtn.addEventListener('click', () => { closeModal(dashModal); openMistakeBook(); });
    const achBtn = $('[data-achievements]', body);
    if (achBtn) achBtn.addEventListener('click', () => { closeModal(dashModal); openAchievements(); });
    const certBtn = $('[data-certificate]', body);
    if (certBtn) certBtn.addEventListener('click', () => { closeModal(dashModal); openCertificate(); });
    const speakBtn = $('[data-speaking]', body);
    if (speakBtn) speakBtn.addEventListener('click', () => {
      closeModal(dashModal);
      openSpeakingPicker();
    });
    const routeBtn = $('[data-route]', body);
    if (routeBtn) routeBtn.addEventListener('click', () => {
      closeModal(dashModal);
      openRoute();
    });
    const gameBtn = $('[data-game]', body);
    if (gameBtn) gameBtn.addEventListener('click', () => {
      closeModal(dashModal);
      openGame();
    });
    const exportBtn = $('[data-export]', body);
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);
    const printBtn = $('[data-print]', body);
    if (printBtn) printBtn.addEventListener('click', printDashboard);
    const copyBtn = $('[data-copy]', body);
    if (copyBtn) copyBtn.addEventListener('click', copyLink);
    const installBtn = $('[data-install]', body);
    if (installBtn) installBtn.addEventListener('click', installApp);
    const resetBtn = $('[data-reset]', body);
    if (resetBtn) resetBtn.addEventListener('click', resetProgress);
  }

  let flashWords = [];
  let flashIndex = 0;
  let flashShown = false;

  function flashDeck(custom) {
    if (custom && custom.length) return custom;
    const seen = new Set();
    const all = [];
    (SP5.MODULES || []).forEach(m => {
      (SP5.moduleWords(m) || []).forEach(w => {
        if (!w || !w[0] || !w[1]) return;
        const key = String(w[0]).toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        all.push({ en: w[0], ru: w[1], mod: m.title });
      });
    });
    return shuffle(all).slice(0, 12);
  }

  function openFlashcards(custom) {
    flashWords = flashDeck(custom);
    flashIndex = 0;
    flashShown = false;
    renderFlashcards();
    openModal(flashModal);
  }

  const flashModal = makeModal('flashModal',
    '<div class="modal-box" style="width:min(460px,100%)" role="dialog" aria-modal="true">' +
      '<div class="sp5-head"><div><p class="eyebrow">Карточки слов</p><h2>Повтори лексику</h2>' +
      '<p>Сначала вспомни перевод, потом проверь себя.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body" id="flashBody"></div></div>'
  );

  function renderFlashcards() {
    const body = $('#flashBody', flashModal);
    if (!body) return;
    if (!flashWords.length) {
      body.innerHTML = '<div class="teacher-empty"><b>Пока нет слов</b><span>Открой уроки, чтобы собрать словарь.</span></div>';
      return;
    }
    if (flashIndex >= flashWords.length) {
      const known = readJSON('sp5.flashKnown', []).length;
      body.innerHTML = '<div class="flash-body"><div class="flash-word">Готово!</div>' +
        '<p class="flash-hint">Карточки пройдены. Всего слов в личном словаре: ' + known + '.</p>' +
        '<div class="sp5-actions" style="justify-content:center"><button class="sp5-btn primary" type="button" id="flashAgain">Ещё 12</button>' +
        '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button></div></div>';
      $('#flashAgain', body).addEventListener('click', () => openFlashcards());
      return;
    }
    const w = flashWords[flashIndex];
    body.innerHTML = '<div class="flash-body"><div class="flash-word">' + esc(w.en) + '</div>' +
      '<div class="flash-translation">' + (flashShown ? esc(w.ru) : '') + '</div>' +
      (flashShown ? '' : '<button class="sp5-btn" type="button" id="flashShow">Показать перевод</button>') +
      '<div class="flash-actions">' +
        '<button class="sp5-btn" type="button" id="flashAgainCard">Повторить</button>' +
        '<button class="sp5-btn primary" type="button" id="flashKnow">Знаю</button>' +
      '</div><div class="flash-progress">' + (flashIndex + 1) + ' / ' + flashWords.length + '</div></div>';
    $('#flashShow', body)?.addEventListener('click', () => { flashShown = true; renderFlashcards(); });
    $('#flashKnow', body).addEventListener('click', () => {
      const known = readJSON('sp5.flashKnown', []);
      if (!known.includes(w.en)) known.push(w.en);
      writeJSON('sp5.flashKnown', known.length > 500 ? known.slice(-500) : known);
      flashIndex++;
      flashShown = false;
      renderFlashcards();
    });
    $('#flashAgainCard', body).addEventListener('click', () => {
      flashIndex++;
      flashShown = false;
      renderFlashcards();
    });
  }

  function openMistakeBook() {
    const list = SP5.readMistakes() || [];
    const body = '<div class="sp5-head"><div><p class="eyebrow">Личный словарь</p><h2>Тетрадь ошибок</h2>' +
      '<p>Слова, в которых ты ошибался. Их можно повторить карточками.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' +
        (list.length ? '<div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Слово</th><th>Перевод</th><th>Модуль</th></tr></thead><tbody>' +
          list.slice().reverse().map(x => '<tr><td><b>' + esc(x.en) + '</b></td><td>' + esc(x.ru || '—') + '</td><td>' + esc(x.mod || '—') + '</td></tr>').join('') +
          '</tbody></table></div>' : '<div class="teacher-empty"><b>Пока пусто</b><span>Ошибки из тестов будут попадать сюда автоматически.</span></div>') +
        '<div class="sp5-actions" style="margin-top:12px">' +
          (list.length ? '<button class="sp5-btn primary" type="button" id="mistakeFlash">Повторить карточками</button>' : '') +
          '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button></div>' +
      '</div>';
    const m = makeModal('mistakeModal', '<div class="modal-box sp5-box" role="dialog" aria-modal="true">' + body + '</div>');
    openModal(m);
    const btn = $('#mistakeFlash', m);
    if (btn) btn.addEventListener('click', () => {
      closeModal(m);
      openFlashcards(list.map(x => ({ en: x.en, ru: x.ru || '—', mod: x.mod || '' })));
    });
  }

  function openAchievements() {
    const progress = readJSON('sp5.progress', []);
    const tests = readJSON('sp5.tests', []);
    const mistakes = SP5.readMistakes() || [];
    const avg = tests.length ? Math.round(tests.reduce((s, t) => s + (t.total ? t.score / t.total : 0), 0) / tests.length * 100) : 0;
    const badges = [
      { id: 'first', title: 'Первый шаг', desc: 'Открыт первый урок', on: progress.length >= 1 },
      { id: 'ten', title: '10 уроков', desc: 'Десять уроков изучено', on: progress.length >= 10 },
      { id: 'twentyfive', title: '25 уроков', desc: 'Четверть пути', on: progress.length >= 25 },
      { id: 'fifty', title: '50 уроков', desc: 'Больше половины', on: progress.length >= 50 },
      { id: 'test1', title: 'Первый тест', desc: 'Пройден первый тест', on: tests.length >= 1 },
      { id: 'test5', title: '5 тестов', desc: 'Пять тестов пройдено', on: tests.length >= 5 },
      { id: 'test10', title: '10 тестов', desc: 'Десять тестов', on: tests.length >= 10 },
      { id: 'good', title: '80%+', desc: 'Средний результат выше 80%', on: tests.length >= 3 && avg >= 80 },
      { id: 'mistakes', title: 'Работа над ошибками', desc: 'Тетрадь ошибок не пустая', on: mistakes.length > 0 }
    ];
    const on = badges.filter(b => b.on).length;
    const m = makeModal('achievementsModal',
      '<div class="modal-box sp5-box" role="dialog" aria-modal="true">' +
        '<div class="sp5-head"><div><p class="eyebrow">Личные достижения</p><h2>Мои успехи</h2>' +
        '<p>Открыто ' + on + ' из ' + badges.length + '. Это личный прогресс, без рейтинга класса.</p></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body"><div class="ach-grid">' + badges.map(b =>
          '<div class="ach-card ' + (b.on ? 'is-on' : '') + '"><b>' + (b.on ? '✓ ' : '') + b.title + '</b><span>' + b.desc + '</span></div>'
        ).join('') + '</div></div>' +
      '</div>'
    );
    openModal(m);
  }

  function openCertificate() {
    const name = String(readJSON('sp5.student', '') || '').trim() || 'Ученик';
    const progress = readJSON('sp5.progress', []);
    const tests = readJSON('sp5.tests', []);
    const avg = tests.length ? Math.round(tests.reduce((s, t) => s + (t.total ? t.score / t.total : 0), 0) / tests.length * 100) : null;
    const win = window.open('', '_blank', 'width=900,height=640');
    if (!win) { SP5.toast('Разрешите всплывающие окна'); return; }
    win.document.write('<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Сертификат Spotlight 5</title>' +
      '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef1f7;font-family:Segoe UI,Arial,sans-serif;color:#182033}' +
      '.cert{width:760px;min-height:500px;background:#fff;border:14px solid #4053c9;border-radius:6px;padding:50px;text-align:center;box-sizing:border-box}' +
      'h1{font-size:16px;letter-spacing:.18em;text-transform:uppercase;color:#68738c;margin:0 0 24px}h2{font-size:42px;margin:0 0 18px;letter-spacing:.04em}' +
      '.name{font-size:30px;font-weight:700;margin:18px 0;color:#4053c9;border-bottom:1px solid #ccd3e2;padding-bottom:12px}' +
      '.lead{font-size:15px;line-height:1.6;color:#4b566f}.stats{display:flex;justify-content:center;gap:38px;margin:28px 0}.stats b{display:block;font-size:24px}.stats span{font-size:10px;color:#68738c;text-transform:uppercase;letter-spacing:.06em}' +
      '.sign{display:flex;justify-content:space-between;margin-top:46px;font-size:12px;color:#68738c}.sign span{border-top:1px solid #ccd3e2;padding-top:7px;width:180px}' +
      '@media print{body{background:#fff}.cert{box-shadow:none}}</style></head><body><div class="cert">' +
      '<h1>Spotlight 5 · английский язык</h1><h2>Сертификат</h2>' +
      '<p class="lead">Настоящим подтверждается, что</p><div class="name">' + esc(name) + '</div>' +
      '<p class="lead">успешно прошёл(ла) курс английского языка 5 класса<br>в интерактивной карте Spotlight 5.</p>' +
      '<div class="stats"><div><b>' + progress.length + '</b><span>уроков изучено</span></div>' +
      '<div><b>' + tests.length + '</b><span>тестов</span></div>' +
      '<div><b>' + (avg == null ? '—' : avg + '%') + '</b><span>средний балл</span></div></div>' +
      '<p class="lead">' + new Date().toLocaleDateString('ru-RU') + '</p>' +
      '<div class="sign"><span>Учитель</span><span>Ученик</span></div></div>' +
      '<button onclick="window.print()" style="position:fixed;bottom:20px;right:20px;padding:10px 16px;border:0;border-radius:8px;background:#4053c9;color:#fff;font-weight:700;cursor:pointer">Печать / PDF</button>' +
      '</body></html>');
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch (e) {} }, 400);
  }

  let libraryWordsCache = null;
  let libraryPhrasesCache = null;
  let libraryMode = 'words';
  let libraryModule = 'all';
  let libraryQuery = '';

  function buildLibrary() {
    if (libraryWordsCache && libraryPhrasesCache) return;
    const words = [];
    const phrases = [];
    (SP5.MODULES || []).forEach(mod => {
      (SP5.moduleWords(mod) || []).forEach(w => {
        if (!w || !w[0] || !w[1]) return;
        words.push({ en: w[0], ru: w[1], module: mod.label + ' · ' + mod.title, moduleId: mod.id, leaf: '' });
      });
      (SP5.moduleLeaves(mod) || []).forEach(leaf => {
        (leaf.data.blocks || []).forEach(b => {
          if (b.type !== 'phrase') return;
          (b.items || []).forEach(p => {
            if (!p || !p[0] || !p[1]) return;
            phrases.push({ en: p[0], ru: p[1], module: mod.label + ' · ' + mod.title, moduleId: mod.id, leaf: leaf.title });
          });
        });
      });
    });
    libraryWordsCache = words;
    libraryPhrasesCache = phrases;
  }

  function libraryCounts() {
    buildLibrary();
    return { words: libraryWordsCache.length, phrases: libraryPhrasesCache.length };
  }

  function renderLibraryEntry() {
    const counts = libraryCounts();
    const w = $('[data-library-count="words"]');
    const p = $('[data-library-count="phrases"]');
    if (w) w.textContent = counts.words;
    if (p) p.textContent = counts.phrases;
  }

  const libraryModal = makeModal('libraryModal',
    '<div class="modal-box sp5-box library-box" role="dialog" aria-modal="true" aria-labelledby="libraryTitle">' +
      '<div class="sp5-head"><div><p class="eyebrow">Spotlight 5 · словарь</p><h2 id="libraryTitle">Словарь и фразы</h2>' +
      '<p>Все слова и полезные фразы курса. Нажмите на строку, чтобы услышать произношение.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body" id="libraryBody"></div></div>'
  );

  function openLibrary(mode) {
    libraryMode = mode === 'phrases' ? 'phrases' : 'words';
    libraryModule = 'all';
    libraryQuery = '';
    renderLibrary();
    openModal(libraryModal);
  }

  let librarySearchTimer = null;

  function updateLibraryResults(body) {
    const isPhrases = libraryMode === 'phrases';
    const source = isPhrases ? libraryPhrasesCache : libraryWordsCache;
    const q = libraryQuery.trim().toLowerCase();
    const filtered = source.filter(x => {
      const matchesText = !q || x.en.toLowerCase().includes(q) || x.ru.toLowerCase().includes(q);
      return matchesText && (libraryModule === 'all' || x.moduleId === libraryModule);
    });
    const groups = new Map();
    filtered.forEach(x => {
      if (!groups.has(x.module)) groups.set(x.module, []);
      groups.get(x.module).push(x);
    });
    const summary = $('.library-summary', body);
    const list = $('.library-list', body);
    if (!summary || !list) return;
    summary.textContent = filtered.length + ' ' + (isPhrases ? 'фраз' : 'слов');
    list.innerHTML = Array.from(groups.entries()).map(([group, items]) =>
      '<section class="library-group"><h3>' + esc(group) + '<span>' + items.length + '</span></h3>' +
      items.map(x => '<button class="library-item" type="button" data-lib-say="' + esc(x.en) + '">' +
        '<span class="library-word"><b>' + esc(x.en) + '</b>' + (x.leaf ? '<em>' + esc(x.leaf) + '</em>' : '') + '</span>' +
        '<span class="library-ru">' + esc(x.ru) + '</span><span class="library-say">' + icon('volume') + '</span></button>').join('') +
      '</section>').join('') || '<div class="teacher-empty"><b>Ничего не найдено</b><span>Попробуйте другой запрос или модуль.</span></div>';
  }

  function renderLibrary() {
    clearTimeout(librarySearchTimer);
    librarySearchTimer = null;
    buildLibrary();
    const body = $('#libraryBody', libraryModal);
    if (!body) return;
    const isPhrases = libraryMode === 'phrases';
    const source = isPhrases ? libraryPhrasesCache : libraryWordsCache;
    const modules = [];
    source.forEach(x => { if (!modules.includes(x.moduleId)) modules.push(x.moduleId); });
    const moduleLabels = new Map();
    (SP5.MODULES || []).forEach(m => moduleLabels.set(m.id, m.label + ' · ' + m.title));
    body.innerHTML =
      '<div class="library-tabs">' +
        '<button class="library-tab ' + (!isPhrases ? 'is-active' : '') + '" type="button" data-library-mode="words">Словарь <b>' + libraryWordsCache.length + '</b></button>' +
        '<button class="library-tab ' + (isPhrases ? 'is-active' : '') + '" type="button" data-library-mode="phrases">Полезные фразы <b>' + libraryPhrasesCache.length + '</b></button>' +
      '</div>' +
      '<div class="library-tools"><label class="library-search"><span>' + icon('search') + '</span><input id="librarySearch" type="search" placeholder="Найти слово или перевод…" value="' + esc(libraryQuery) + '"></label>' +
        '<div class="library-filters"><button class="library-filter ' + (libraryModule === 'all' ? 'is-active' : '') + '" type="button" data-library-module="all">Все</button>' +
        modules.map(id => '<button class="library-filter ' + (libraryModule === id ? 'is-active' : '') + '" type="button" data-library-module="' + esc(id) + '">' + esc(moduleLabels.get(id) || id) + '</button>').join('') +
        '</div></div>' +
      '<div class="library-summary" aria-live="polite"></div><div class="library-list"></div>';
    updateLibraryResults(body);
    $$('[data-library-mode]', body).forEach(b => b.addEventListener('click', () => {
      libraryMode = b.dataset.libraryMode;
      libraryQuery = '';
      libraryModule = 'all';
      renderLibrary();
    }));
    const search = $('#librarySearch', body);
    const scheduleSearch = () => {
      libraryQuery = search.value;
      clearTimeout(librarySearchTimer);
      librarySearchTimer = setTimeout(() => {
        librarySearchTimer = null;
        if (!libraryModal.hidden && body.contains(search)) updateLibraryResults(body);
      }, 120);
    };
    search.addEventListener('input', e => { if (!e.isComposing) scheduleSearch(); });
    search.addEventListener('compositionend', scheduleSearch);
    $$('[data-library-module]', body).forEach(b => b.addEventListener('click', () => {
      libraryModule = b.dataset.libraryModule;
      renderLibrary();
    }));
  }

  $('#libraryBody', libraryModal).addEventListener('click', e => {
    const item = e.target.closest('[data-lib-say]');
    if (item) SP5.speak(item.dataset.libSay);
  });

  $$('[data-open-library]').forEach(btn => btn.addEventListener('click', () => openLibrary(btn.dataset.openLibrary)));
  renderLibraryEntry();

  function profileStats() {
    const progress = readJSON('sp5.progress', []);
    const tests = readJSON('sp5.tests', []);
    const mistakes = SP5.readMistakes() || [];
    const avg = tests.length ? Math.round(tests.reduce((s, t) => s + (t.total ? t.score / t.total : 0), 0) / tests.length * 100) : null;
    return { progress: progress.length, tests: tests.length, avg, mistakes: mistakes.length };
  }

  // Keep old profile links working, with a single account dialog.
  function openProfile() {
    document.dispatchEvent(new Event('sp5:open-student-account'));
  }

  $$('[data-open-profile]').forEach(btn => btn.addEventListener('click', openProfile));

  function openDashboardTestPicker() {
    // Small native picker: use a prompt-free panel with module buttons.
    const m = makeModal('pickTestModal',
      '<div class="modal-box sp5-box" role="dialog" aria-modal="true" aria-labelledby="pickTestTitle">' +
        '<div class="sp5-head"><div><p class="eyebrow">Проверка знаний</p><h2 id="pickTestTitle">Выберите модуль для теста</h2>' +
        '<p>20 вопросов: лексика в контексте, грамматика, чтение и слова модуля. Результат сохранится в прогрессе.</p></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body" id="pickTestBody"></div></div>'
    );
    const body = $('#pickTestBody', m);
    body.innerHTML = '<button class="sp5-btn primary" type="button" data-final-test style="width:100%;margin-bottom:12px">' +
      icon('target') + 'Итоговый тест за 5 класс · 50 вопросов</button>' +
      '<label class="exam-toggle"><input type="checkbox" id="pickExam"><span><b>Режим экзамена</b><em>Без показа правильного ответа до конца теста</em></span></label>' +
      '<div class="read-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
      SP5.MODULES.filter(mod => mod.kind !== 'vpr').map(mod => '<button class="read-card" type="button" data-pick-test="' + mod.id + '" style="--mc:' + mod.color + ';min-height:96px">' +
        '<span class="rc-mod">' + esc(mod.label) + '</span><h3>' + esc(mod.title) + '</h3>' +
        '<span class="rc-meta"><span>' + SP5.moduleLeaves(mod).length + ' тем</span><span class="rc-go">Тест ' + icon('arrow-right') + '</span></span>' +
      '</button>').join('') + '</div>';
    $$('[data-pick-test]', body).forEach(b => b.addEventListener('click', () => {
      const exam = $('#pickExam', body) && $('#pickExam', body).checked;
      closeModal(m);
      openTest(b.dataset.pickTest, exam);
    }));
    const finalBtn = $('[data-final-test]', body);
    if (finalBtn) finalBtn.addEventListener('click', () => {
      closeModal(m);
      openFinalTest();
    });
    openModal(m);
  }

  /* ------------------------------------------------------------------ tests */
  function readingQuestions(mod) {
    const out = [];
    (mod.children || []).forEach(br => (br.children || []).forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'choice') {
          (b.items || []).forEach(it => out.push({
            kind: 'reading',
            q: it.q,
            options: (it.options || []).slice(),
            correct: it.correct || 0,
            explain: it.explain || ''
          }));
        }
      });
    }));
    return out;
  }

  function stripTestTags(text) {
    return String(text || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();
  }

  function splitTestSentences(text) {
    const out = [];
    let start = 0;
    const re = /[.!?]\s+(?=[A-ZА-ЯЁ«"“])/g;
    let match;
    while ((match = re.exec(text))) {
      out.push(text.slice(start, match.index + 1).trim());
      start = match.index + 1;
    }
    out.push(text.slice(start).trim());
    return out.filter(Boolean);
  }

  function escapeTestRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function textQuestions(mod) {
    const out = [];
    const lessons = SP5.LESSONS ? (SP5.LESSONS.get(mod.id) || []) : [];
    lessons.forEach(lesson => {
      const text = lesson.text;
      if (!text) return;
      const sentences = splitTestSentences(stripTestTags((text.paragraphs || []).join(' ')));
      (text.glossary || []).forEach(pair => {
        const word = String(pair[0]);
        const re = new RegExp('\\b' + escapeTestRegExp(word) + '\\b', 'i');
        const found = sentences.find(s => re.test(s));
        if (!found) return;
        const distract = shuffle(SP5.moduleWords(mod)
          .filter(w => w && w[0] && w[1] && String(w[0]).toLowerCase() !== word.toLowerCase()))
          .slice(0, 3).map(w => String(w[0]));
        if (distract.length < 3) return;
        const options = shuffle([word].concat(distract));
        out.push({
          cat: 'vocab',
          q: 'Вставь слово: ' + esc(found.replace(re, '______')),
          options: options,
          correct: options.indexOf(word),
          explain: '<b>' + esc(word) + '</b> — ' + esc(pair[1])
        });
      });
    });
    return out;
  }

  function readingTestQuestions(mod) {
    const out = readingQuestions(mod).map(q => Object.assign({ cat: 'reading' }, q));
    const lessons = SP5.LESSONS ? (SP5.LESSONS.get(mod.id) || []) : [];
    lessons.forEach(lesson => {
      const text = lesson.text;
      if (!text) return;
      (text.choices || []).forEach(it => out.push({
        cat: 'reading',
        q: it.q,
        options: (it.options || []).slice(),
        correct: it.correct || 0,
        explain: it.explain || ''
      }));
    });
    return out;
  }

  function grammarTestQuestions(mod) {
    const out = [];
    const examples = [];
    SP5.moduleLeaves(mod).forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'mistake' && b.wrong && b.right) {
          out.push({
            cat: 'grammar',
            uid: 'grammar-mistake-' + out.length,
            q: 'Какой вариант правильный?',
            options: [b.wrong, b.right],
            correct: 1,
            explain: b.note || ('Правильно: ' + b.right)
          });
        }
        if (b.type === 'rule') {
          (b.items || []).forEach(r => {
            (r.examples || []).forEach(ex => {
              if (ex && ex[0] && ex[1]) examples.push(ex);
            });
          });
        }
      });
    });
    shuffle(examples).forEach(ex => {
      if (out.length >= 8) return;
      const distract = shuffle(examples
        .filter(x => x[1] !== ex[1]))
        .slice(0, 2).map(x => x[1]);
      if (distract.length < 2) return;
      const options = shuffle([ex[1]].concat(distract));
      out.push({
        cat: 'grammar',
        q: 'Что означает «' + esc(ex[0]) + '»?',
        options: options,
        correct: options.indexOf(ex[1]),
        explain: '<b>' + esc(ex[0]) + '</b> — ' + esc(ex[1])
      });
    });
    return out;
  }

  function wordTestQuestions(mod) {
    const words = shuffle(SP5.moduleWords(mod).filter(w => w && w[0] && w[1]));
    const pool = allVocab();
    const out = [];
    const used = new Set();
    words.forEach(w => {
      if (out.length >= 10 || used.has(String(w[0]).toLowerCase())) return;
      used.add(String(w[0]).toLowerCase());
      const source = words.filter(x =>
        x && x[1] && x[0].toLowerCase() !== String(w[0]).toLowerCase() && x[1] !== w[1]
      );
      const distract = shuffle(source.length >= 3 ? source : pool
        .filter(x => x && x[1] && x[0].toLowerCase() !== String(w[0]).toLowerCase() && x[1] !== w[1]))
        .slice(0, 2).map(x => x[1]);
      const options = shuffle(Array.from(new Set([w[1]].concat(distract))));
      if (options.length < 3) return;
      out.push({
        cat: 'word',
        q: 'Как переводится <b>' + esc(w[0]) + '</b>?',
        options: options,
        correct: options.indexOf(w[1]),
        explain: '<b>' + esc(w[0]) + '</b> — ' + esc(w[1]),
        word: w
      });
    });
    return out;
  }

  const TEST_CATEGORIES = {
    vocab: 'Лексика в контексте',
    grammar: 'Грамматика',
    reading: 'Чтение',
    word: 'Слова'
  };

  function catLabel(cat) {
    return TEST_CATEGORIES[cat] || 'Задание';
  }

  let moduleTestsPromise = null;
  function ensureModuleTests() {
    if (window.SPOTLIGHT_MODULE_TESTS) return Promise.resolve();
    if (moduleTestsPromise) return moduleTestsPromise;
    moduleTestsPromise = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = 'js/data-module-tests.js';
      script.async = true;
      script.onload = function () {
        if (window.SPOTLIGHT_MODULE_TESTS) resolve();
        else { moduleTestsPromise = null; reject(new Error('tests bank did not initialise')); }
      };
      script.onerror = function () { moduleTestsPromise = null; reject(new Error('tests bank failed to load')); };
      document.body.appendChild(script);
    });
    return moduleTestsPromise;
  }

  function ownTestItems(mod) {
    const bank = window.SPOTLIGHT_MODULE_TESTS && window.SPOTLIGHT_MODULE_TESTS[mod.title];
    if (!bank || !Array.isArray(bank.items)) return [];
    const passage = bank.passage || '';
    return bank.items.map(function (item, i) {
      const original = (item.options || []).slice();
      const correctText = original[item.correct];
      const options = shuffle(original);
      const copy = Object.assign({}, item, {
        uid: 'own-' + mod.id + '-' + i,
        options: options,
        correct: options.indexOf(correctText)
      });
      if (copy.cat === 'reading' && passage) copy.passage = passage;
      return copy;
    });
  }

  function buildTest(mod) {
    const own = ownTestItems(mod);
    if (own.length) return own.slice(0, 20);
    const pools = {
      vocab: shuffle(textQuestions(mod)),
      grammar: shuffle(grammarTestQuestions(mod)),
      reading: shuffle(readingTestQuestions(mod)),
      word: shuffle(wordTestQuestions(mod))
    };
    const plan = [['vocab', 6], ['grammar', 5], ['reading', 6], ['word', 3]];
    const out = [];
    const seen = new Set();
    const add = (item) => {
      if (!item || out.length >= 20) return;
      const key = String(item.uid || item.q || '').toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };
    plan.forEach(([cat, count]) => {
      pools[cat].slice(0, count).forEach(add);
    });
    Object.values(pools).forEach(list => list.forEach(add));
    const order = { vocab: 0, grammar: 1, reading: 2, word: 3 };
    return out
      .slice(0, 20)
      .sort((a, b) => (order[a.cat] == null ? 9 : order[a.cat]) - (order[b.cat] == null ? 9 : order[b.cat]));
  }

  function buildFinalTest() {
    const modules = SP5.MODULES.filter(m => m.kind !== 'start' && m.kind !== 'exam' && m.kind !== 'vpr');
    const banks = modules.map(ownTestItems);
    if (banks.length === modules.length && banks.every(list => list.length)) {
      const all = banks.flat();
      const pick = (cat, count) => shuffle(all.filter(item => item.cat === cat)).slice(0, count);
      return pick('vocab', 20)
        .concat(pick('grammar', 10), pick('reading', 10), pick('word', 10));
    }
    const out = [];
    const seen = new Set();
    const add = item => {
      if (!item || out.length >= 50) return;
      const key = String(item.uid || item.q || '').toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };
    modules.forEach(mod => {
      const pools = {
        vocab: shuffle(textQuestions(mod)),
        grammar: shuffle(grammarTestQuestions(mod)),
        reading: shuffle(readingTestQuestions(mod)),
        word: shuffle(wordTestQuestions(mod))
      };
      pools.vocab.slice(0, 2).forEach(add);
      pools.grammar.slice(0, 1).forEach(add);
      pools.reading.slice(0, 1).forEach(add);
      pools.word.slice(0, 1).forEach(add);
    });
    if (out.length < 50) {
      modules.forEach(mod => {
        [textQuestions(mod), grammarTestQuestions(mod), readingTestQuestions(mod), wordTestQuestions(mod)]
          .forEach(list => shuffle(list).forEach(add));
      });
    }
    return out.slice(0, 50);
  }

  function openFinalTest() {
    if (!window.SPOTLIGHT_MODULE_TESTS) {
      SP5.toast('Загружаю итоговый тест…');
      ensureModuleTests().then(openFinalTest).catch(function () { SP5.toast('Не удалось загрузить итоговый тест'); });
      return;
    }
    const exam = SP5.MODULES.find(m => m.kind === 'exam') || SP5.MODULES[SP5.MODULES.length - 1];
    if (restoreTestSession(exam, true)) return;
    const qs = buildFinalTest();
    if (!qs.length) { SP5.toast('Итоговый тест пока не собран'); return; }
    state.test = {
      mod: exam, qs: qs, i: 0, score: 0, answered: false, wrong: 0, cats: {}, final: true, exam: true, answers: [], owner: answerOwner()
    };
    saveTestSession('active');
    track('test_start', { module: 'Exam prep', task_type: 'test', meta: { final: true, total: qs.length, exam: true } });
    closeAllSp5();
    renderTest();
    openModal(testModal);
  }

  const testModal = makeModal('testModal',
    '<div class="modal-box" style="width:min(590px,100%)" role="dialog" aria-modal="true" aria-labelledby="testTitle">' +
      '<div id="testBody"></div>' +
    '</div>'
  );

  function answerOwner() {
    if (window.SP5_STUDENT && SP5_STUDENT.id) return 'auth:' + SP5_STUDENT.id;
    return encodeURIComponent(String(readJSON('sp5.classCode', '') || '')) + ':' +
      encodeURIComponent(String(readJSON('sp5.studentCode', '') || ''));
  }
  function testSessionKey(mod, final, owner) { return 'sp5.test.session.v1:' + (owner == null ? answerOwner() : owner) + ':' + (final ? 'final' : mod.id); }

  function saveTestSession(status) {
    const s = state.test;
    if (!s || !s.mod) return;
    const data = { version: 1, status: status, qs: s.qs, i: s.i, score: s.score,
      answered: s.answered, wrong: s.wrong, cats: s.cats, final: !!s.final,
      exam: !!s.exam, answers: s.answers };
    try { localStorage.setItem(testSessionKey(s.mod, s.final, s.owner), JSON.stringify(data)); if (window.SP5_STUDENT && SP5_STUDENT.id) SP5_STUDENT.saved("test:" + (s.final ? "final" : s.mod.id), data); }
    catch (error) { SP5.toast('Не удалось сохранить тест на этом устройстве'); }
  }

  function clearTestSession(mod, final, owner) {
    try { localStorage.removeItem(testSessionKey(mod, final, owner)); if (window.SP5_STUDENT && SP5_STUDENT.id && owner === answerOwner()) SP5_STUDENT.saved("test:" + (final ? "final" : mod.id), {deleted: true}); } catch (error) {}
  }

  function restoreTestSession(mod, final) {
    const data = readJSON(testSessionKey(mod, final), null);
    if (!data || data.version !== 1 || !Array.isArray(data.qs) || !data.qs.length ||
        !Array.isArray(data.answers) || !Number.isInteger(data.i) || data.i < 0 || data.i >= data.qs.length ||
        !data.qs.every(q => q && Array.isArray(q.options) && Number.isInteger(q.correct)) ||
        (data.status !== 'active' && data.status !== 'complete')) return false;
    state.test = { mod: mod, qs: data.qs, i: data.i, score: data.score || 0, answered: !!data.answered,
      wrong: data.wrong || 0, cats: data.cats || {}, final: !!final, exam: !!data.exam, answers: data.answers, owner: answerOwner() };
    closeAllSp5();
    if (data.status === 'complete') renderSavedTestReview(); else renderTest();
    openModal(testModal);
    return true;
  }

  function renderSavedTestReview(active) {
    const s = state.test, body = $('#testBody');
    const rows = s.answers.map((answer, i) => {
      const q = answer.q || {}, options = q.options || [];
      const chosen = options[answer.chosen] == null ? '—' : options[answer.chosen];
      const right = options[q.correct] == null ? '—' : options[q.correct];
      return '<div class="test-explain"><b>' + (i + 1) + '. ' + (answer.ok ? 'Верно' : 'Неверно') + '</b><div>' + (q.q || '') + '</div>' +
        '<div>Твой ответ: ' + esc(chosen) + '</div>' + (!answer.ok ? '<div>Правильный ответ: ' + esc(right) + '</div>' : '') + '</div>';
    }).join('');
    body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">Сохранённые ответы</p><h2 id="testTitle">' + esc(s.final ? 'Итоговый тест за 5 класс' : s.mod.title) + '</h2>' +
      '<p>Правильно ' + s.score + ' из ' + s.qs.length + '</p></div><button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' + rows + '<div class="sp5-actions">' +
      (active ? '<button class="sp5-btn primary" type="button" data-saved-continue>Продолжить тест</button>' : '<button class="sp5-btn primary" type="button" data-saved-restart>Пройти ещё раз</button>') + '</div></div>';
    const resume = $('[data-saved-continue]', body);
    if (resume) { resume.addEventListener('click', renderTest); return; }
    $('[data-saved-restart]', body).addEventListener('click', () => {
      clearTestSession(s.mod, s.final, s.owner);
      closeModal(testModal);
      if (s.final) openFinalTest(); else openTest(s.mod.id, s.exam);
    });
  }

  function openTest(modId, exam) {
    if (!window.SPOTLIGHT_MODULE_TESTS) {
      SP5.toast('Загружаю тест…');
      ensureModuleTests().then(function () { openTest(modId, exam); }).catch(function () { SP5.toast('Не удалось загрузить тест'); });
      return;
    }
    const mod = SP5.NODES.get(modId);
    if (!mod) return;
    if (restoreTestSession(mod, false)) return;
    const qs = buildTest(mod);
    if (!qs.length) { SP5.toast('Для этого модуля пока нет вопросов'); return; }
    state.test = { mod: mod, qs: qs, i: 0, score: 0, answered: false, wrong: 0, cats: {}, final: false, exam: !!exam, answers: [], owner: answerOwner() };
    saveTestSession('active');
    track('test_start', { module: mod.title, task_type: 'test', meta: { final: false, total: qs.length, exam: !!exam } });
    closeAllSp5();
    renderTest();
    openModal(testModal);
  }

  function renderTest() {
    const s = state.test;
    if (!s) return;
    const body = $('#testBody');
    const q = s.qs[s.i];
    const pct = Math.round((s.i / s.qs.length) * 100);
    const testName = s.final ? 'Итоговый тест за 5 класс' : s.mod.title;
    const eyebrow = s.final ? 'Итоговая проверка · 5 класс' : 'Тест · ' + s.mod.label;
    body.innerHTML =
      '<div class="sp5-head"><div><p class="eyebrow">' + esc(eyebrow) + '</p>' +
      '<h2 id="testTitle">' + esc(testName) + '</h2>' +
      '<p>Вопрос ' + (s.i + 1) + ' из ' + s.qs.length + ' · ' + esc(catLabel(q.cat)) + (s.exam ? ' · <b>режим экзамена</b>' : '') + '</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body">' +
        '<div class="test-progress"><i style="width:' + pct + '%"></i></div>' +
        (q.passage ? '<div class="test-passage">' + esc(q.passage) + '</div>' : '') +
        '<div class="test-q">' + q.q + '</div>' +
        '<div class="test-options" id="testOptions">' +
          q.options.map((o, i) => '<button class="test-opt" type="button" data-opt="' + i + '">' + esc(o) + '</button>').join('') +
        '</div>' +
        '<div id="testExplain"></div>' +
        (!s.exam && s.answers.length ? '<button class="sp5-btn" type="button" data-test-review>Посмотреть ответы</button>' : '') +
        '<div class="test-foot"><span class="test-count">' + (s.i + 1) + ' / ' + s.qs.length + '</span>' +
        '<button class="sp5-btn primary" type="button" data-next-q disabled>Далее ' + icon('arrow-right') + '</button></div>' +
      '</div>';
    $('#testOptions', body).addEventListener('click', e => {
      const opt = e.target.closest('[data-opt]');
      if (!opt || s.answered) return;
      answerTest(parseInt(opt.dataset.opt, 10));
    });
    const next = $('[data-next-q]', body);
    next.addEventListener('click', nextTest);
    const review = $('[data-test-review]', body);
    if (review) review.addEventListener('click', () => renderSavedTestReview(true));
    if (s.answered && s.answers.length) showTestAnswer(s, s.answers[s.answers.length - 1].chosen, false);
  }

  function showTestAnswer(s, chosen, focusNext) {
    const q = s.qs[s.i], opts = $$('#testOptions [data-opt]');
    opts.forEach(b => { b.disabled = true; });
    const ok = chosen === q.correct, ex = $('#testExplain');
    if (s.exam) {
      if (opts[chosen]) opts[chosen].classList.add('is-picked');
      ex.innerHTML = '<div class="test-explain"><b>Ответ принят.</b> Правильный ответ покажем в конце теста.</div>';
    } else {
      if (opts[q.correct]) opts[q.correct].classList.add('is-correct');
      if (!ok && opts[chosen]) opts[chosen].classList.add('is-wrong');
      ex.innerHTML = '<div class="test-explain"><b>' + (ok ? 'Верно!' : 'Пока неверно.') + '</b> ' +
        (q.explain || ('Правильный ответ: ' + esc(q.options[q.correct]))) + '</div>';
    }
    const next = $('[data-next-q]');
    if (next) { next.disabled = false; if (focusNext) next.focus(); }
  }

  function answerTest(chosen) {
    const s = state.test;
    if (!s || s.answered) return;
    if (s.owner !== answerOwner()) {
      closeModal(testModal);
      SP5.toast('Класс или ученик изменился. Открой тест заново.');
      return;
    }
    const q = s.qs[s.i];
    s.answered = true;
    const ok = chosen === q.correct;
    const cat = q.cat || 'other';
    track('test_answer', {
      module: s.final ? 'Exam prep' : s.mod.title,
      task_type: cat,
      task_id: String(q.q || '').slice(0, 110),
      correct: ok,
      meta: {
        final: !!s.final,
        question: String(q.q || '').slice(0, 300),
        chosen: String(q.options[chosen] == null ? '' : q.options[chosen]).slice(0, 160),
        answer: String(q.options[q.correct] == null ? '' : q.options[q.correct]).slice(0, 160)
      }
    });
    if (!s.cats[cat]) s.cats[cat] = { ok: 0, total: 0 };
    s.cats[cat].total++;
    if (s.answers) s.answers.push({ q: q, chosen: chosen, ok: ok });
    if (!ok) {
      s.wrong++;
      if (q.word) SP5.addMistake(q.word[0], q.word[1], s.mod.title);
    } else {
      s.score++;
      s.cats[cat].ok++;
    }
    saveTestSession('active');
    showTestAnswer(s, chosen, true);
  }

  function nextTest() {
    const s = state.test;
    if (!s || !s.answered) return;
    if (s.owner !== answerOwner()) {
      closeModal(testModal);
      SP5.toast('Класс или ученик изменился. Открой тест заново.');
      return;
    }
    if (s.i >= s.qs.length - 1) { finishTest(); return; }
    s.i++;
    s.answered = false;
    saveTestSession('active');
    renderTest();
  }

  function finishTest() {
    const s = state.test;
    if (!s) return;
    const list = tests();
    saveTestSession('complete');
    const testName = s.final ? 'Итоговый тест за 5 класс' : s.mod.title;
    list.push({
      module: s.final ? 'Exam prep' : s.mod.title,
      final: !!s.final,
      label: testName,
      score: s.score,
      total: s.qs.length,
      date: new Date().toISOString(),
      cats: s.cats
    });
    writeJSON('sp5.tests', list.slice(-80));
    const pct = Math.round((s.score / s.qs.length) * 100);
    track('test_complete', {
      module: s.final ? 'Exam prep' : s.mod.title,
      task_type: 'test',
      score: s.score,
      total: s.qs.length,
      correct: pct >= 80,
      meta: { final: !!s.final, cats: s.cats }
    });
    document.dispatchEvent(new CustomEvent('sp5:test-done', { detail: { module: s.mod.title, final: !!s.final } }));
    if (pct >= 80) setTimeout(boom, 160);
    const breakdown = Object.keys(s.cats).map(cat => {
      const c = s.cats[cat];
      const p = c.total ? Math.round((c.ok / c.total) * 100) : 0;
      return '<div class="test-cat-row"><span>' + esc(catLabel(cat)) + '</span>' +
        '<b>' + c.ok + ' / ' + c.total + '</b><i>' + p + '%</i></div>';
    }).join('');
    const body = $('#testBody');
    body.innerHTML =
      '<div class="sp5-head"><div><p class="eyebrow">Тест завершён</p><h2 id="testTitle">' + esc(testName) + '</h2></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body"><div class="test-done">' +
        '<div class="big">' + (pct >= 90 ? '🏆' : pct >= 70 ? '🌟' : '📚') + '</div>' +
        '<h3>' + (pct >= 80 ? 'Отличный результат!' : pct >= 60 ? 'Хорошая работа' : 'Есть что повторить') + '</h3>' +
        '<p>Правильно <span class="score">' + s.score + ' из ' + s.qs.length + '</span> (' + pct + '%). ' +
        (s.wrong ? 'Ошибочные слова сохранены — они появятся первыми в карточках.' : 'Ошибок нет — можно идти дальше.') + '</p>' +
        (breakdown ? '<div class="test-breakdown">' + breakdown + '</div>' : '') +
        '<div class="sp5-actions">' +
          '<button class="sp5-btn primary" type="button" data-restart-test>Пройти ещё раз</button>' +
          '<button class="sp5-btn" type="button" data-review-test>Посмотреть ответы</button>' +
          '<button class="sp5-btn" type="button" data-open-dash>Открыть результаты</button>' +
          '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button>' +
        '</div>' +
      '</div></div>';
    body.querySelector('[data-restart-test]').addEventListener('click', () => {
      clearTestSession(s.mod, s.final, s.owner);
      closeModal(testModal);
      if (s.final) openFinalTest(); else openTest(s.mod.id, s.exam);
    });
    body.querySelector('[data-review-test]').addEventListener('click', () => renderSavedTestReview());
    body.querySelector('[data-open-dash]').addEventListener('click', () => {
      closeModal(testModal);
      openDashboard();
    });
  }

  /* -------------------------------------------------------------- speaking */
  const SPEAK_CHUNK = 3000;
  const SPEAK_MODULE_LIMIT = 80;
  const SPEAK_UI_LABELS = {
    idle: 'Не записано', starting: 'Записываю…', recording: 'Записываю…',
    ready: 'Готово', sending: 'Отправляю…', sent: 'Отправлено', error: 'Ошибка'
  };
  let speakingModal = null;
  let speakState = null;

  function speakId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function speakModule(id, phrase) {
    const clean = String(phrase || '').replace(/\s+/g, ' ').trim();
    return ('SPEAK:' + id + ':' + clean).slice(0, SPEAK_MODULE_LIMIT);
  }

  function speakLesson(index, total) {
    return ('SPK-' + String(index).padStart(3, '0') + '-' + String(total).padStart(3, '0')).slice(0, 24);
  }

  function splitDataUrl(dataUrl, size) {
    const text = String(dataUrl || '');
    const chunks = [];
    for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
    return chunks;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Не удалось прочитать запись'));
      reader.readAsDataURL(blob);
    });
  }

  function speakingPhrases(node) {
    const out = [];
    const leaves = node.type === 'leaf' ? [node] : (node.children || []).flatMap(br => br.children || []);
    leaves.forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'phrase') (b.items || []).forEach(it => {
          if (it && it[0] && /[A-Za-z]/.test(String(it[0]))) out.push({ en: it[0], ru: it[1] });
        });
      });
    });
    return out;
  }

  function openSpeakingPicker() {
    const m = makeModal('pickSpeakModal',
      '<div class="modal-box sp5-box" role="dialog" aria-modal="true" aria-labelledby="pickSpeakTitle">' +
        '<div class="sp5-head"><div><p class="eyebrow">Говорение</p><h2 id="pickSpeakTitle">Выберите модуль для практики</h2>' +
        '<p>4 фразы: послушайте образец, запишите себя и сравните интонацию.</p></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body" id="pickSpeakBody"></div></div>'
    );
    const body = $('#pickSpeakBody', m);
    body.innerHTML = '<div class="read-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
      SP5.MODULES.filter(mod => speakingPhrases(mod).length).map(mod => '<button class="read-card" type="button" data-pick-speak="' + mod.id + '" style="--mc:' + mod.color + ';min-height:96px">' +
        '<span class="rc-mod">' + esc(mod.label) + '</span><h3>' + esc(mod.title) + '</h3>' +
        '<span class="rc-meta"><span>' + esc(mod.title) + '</span><span class="rc-go">Говорить ' + icon('arrow-right') + '</span></span>' +
      '</button>').join('') + '</div>';
    $$('[data-pick-speak]', body).forEach(b => b.addEventListener('click', () => {
      closeModal(m);
      openSpeaking(b.dataset.pickSpeak);
    }));
    openModal(m);
  }

  function ensureSpeakingModal() {
    if (speakingModal) return;
    speakingModal = makeModal('speakingModal',
      '<div class="modal-box" style="width:min(560px,100%)" role="dialog" aria-modal="true" aria-labelledby="speakTitle">' +
        '<div id="speakingBody"></div></div>'
    );
    speakingModal.addEventListener('click', e => {
      if (e.target === speakingModal || e.target.closest('[data-close-modal]')) cleanupSpeaking();
    });
  }

  function openSpeaking(targetId) {
    const target = SP5.NODES.get(targetId);
    if (!target) return;
    const mod = target.type === 'leaf' ? target.moduleNode : target;
    if (!mod) return;
    const phrases = speakingPhrases(target);
    if (!phrases.length) { SP5.toast('В этой теме пока нет фраз для говорения'); return; }
    cleanupSpeaking();
    speakState = {
      mod: mod, topic: target.type === 'leaf' ? target.title : '', items: shuffle(phrases).slice(0, 4), i: 0, rec: null, stream: null, chunks: [],
      url: null, blob: null, uploadId: null, phase: 'idle', message: ''
    };
    ensureSpeakingModal();
    renderSpeaking();
    openModal(speakingModal);
  }

  function renderSpeaking() {
    const s = speakState;
    if (!s) return;
    const item = s.items[s.i];
    const body = $('#speakingBody');
    body.innerHTML =
      '<div class="sp5-head"><div><p class="eyebrow">Говорение · ' + esc(s.mod.label) + '</p>' +
      '<h2 id="speakTitle">' + esc(s.mod.title) + '</h2>' +
      '<p>' + (s.topic ? esc(s.topic) + ' · ' : '') + 'Фраза ' + (s.i + 1) + ' из ' + s.items.length + ' · слушайте, повторяйте, записывайте</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body"><div class="speak-card">' +
        '<div class="speak-phrase">' + esc(item.en) + '</div>' +
        '<div class="speak-ru">' + esc(item.ru) + '</div>' +
        '<div class="sp5-actions">' +
          '<button class="sp5-btn primary" type="button" data-say-phrase>' + icon('volume') + 'Образец</button>' +
          '<button class="sp5-btn" type="button" data-record>' + icon('mic') + 'Записать</button>' +
          '<button class="sp5-btn" type="button" data-next-speak>Следующая ' + icon('arrow-right') + '</button>' +
        '</div>' +
        '<p class="speak-status" id="speakStatus" data-state="idle" role="status" aria-live="polite">' +
          '<span class="speak-state-label" data-speak-state-label></span>' +
          '<span class="speak-state-detail" data-speak-state-detail></span>' +
        '</p>' +
        '<audio class="speak-audio" id="speakAudio" controls hidden></audio>' +
        '<div class="speak-send-row" id="speakSendRow" hidden>' +
          '<button class="sp5-btn primary" type="button" data-send-speaking>Отправить учителю</button>' +
          '<span class="speak-send-note">Учитель увидит запись в кабинете, на вкладке «Голос».</span>' +
        '</div>' +
      '</div>' +
      '<p class="sp5-muted" style="margin-top:12px">Сравните с образцом: окончания слов, ударение, паузы. Запись можно перезаписать перед отправкой: учитель увидит только то, что вы отправите.</p></div>';

    $('[data-say-phrase]', body).addEventListener('click', () => SP5.speak(item.en));
    $('[data-record]', body).addEventListener('click', toggleRecording);
    $('[data-send-speaking]', body).addEventListener('click', sendSpeaking);
    $('[data-next-speak]', body).addEventListener('click', nextSpeaking);
    syncSpeakingUi();
  }

  function syncSpeakingUi() {
    const s = speakState;
    if (!s) return;
    const status = $('#speakStatus');
    if (!status) return;
    const rec = $('[data-record]');
    const send = $('[data-send-speaking]');
    const next = $('[data-next-speak]');
    const sendRow = $('#speakSendRow');
    const audio = $('#speakAudio');
    status.dataset.state = s.phase;
    const stateLabel = $('[data-speak-state-label]', status);
    if (stateLabel) stateLabel.textContent = SPEAK_UI_LABELS[s.phase] || '';
    const detail = $('[data-speak-state-detail]', status);
    if (detail) detail.textContent = s.message || (s.phase === 'idle'
      ? 'Микрофон не включён. Запишите фразу, прослушайте себя и при желании отправьте запись учителю.' : '');
    if (audio) {
      if (s.url) {
        if (audio.getAttribute('src') !== s.url) audio.src = s.url;
        audio.hidden = false;
      } else {
        if (audio.getAttribute('src')) { audio.removeAttribute('src'); if (audio.load) audio.load(); }
        audio.hidden = true;
      }
    }
    if (rec) {
      rec.disabled = s.phase === 'starting' || s.phase === 'sending';
      const label = s.phase === 'recording' ? 'Стоп' : (s.blob ? 'Записать ещё' : 'Записать');
      if (rec.dataset.label !== label) {
        rec.dataset.label = label;
        rec.innerHTML = s.phase === 'recording' ? '<span class="rec-dot"></span>Стоп' : icon('mic') + label;
      }
    }
    if (next) next.disabled = s.phase === 'starting' || s.phase === 'recording' || s.phase === 'sending';
    if (sendRow) sendRow.hidden = !(s.blob && s.phase !== 'starting' && s.phase !== 'recording');
    if (send) {
      send.disabled = s.phase === 'sending' || s.phase === 'sent';
      send.textContent = s.phase === 'sending' ? 'Отправляю…' : s.phase === 'sent' ? 'Отправлено' : 'Отправить учителю';
    }
  }

  async function toggleRecording() {
    const s = speakState;
    if (!s) return;
    if (s.phase === 'recording' && s.rec) {
      try { s.rec.stop(); } catch (e) {
        s.phase = 'error';
        s.message = 'Не удалось остановить запись. Попробуйте ещё раз.';
        syncSpeakingUi();
      }
      return;
    }
    if (s.phase === 'starting' || s.phase === 'sending') return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      s.phase = 'error';
      s.message = 'Этот браузер не поддерживает запись. Можно просто повторять вслух за образцом.';
      syncSpeakingUi();
      return;
    }
    s.phase = 'starting';
    s.message = 'Запрашиваю доступ к микрофону…';
    syncSpeakingUi();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      if (speakState !== s) return;
      s.phase = 'error';
      s.message = 'Микрофон недоступен. Разрешите доступ в браузере или просто повторяйте вслух.';
      syncSpeakingUi();
      return;
    }
    if (speakState !== s) { stream.getTracks().forEach(t => t.stop()); return; }
    if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
    let rec;
    try {
      rec = new MediaRecorder(stream);
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      s.phase = 'error';
      s.message = 'Не удалось начать запись в этом браузере. Попробуйте ещё раз.';
      syncSpeakingUi();
      return;
    }
    // Новая запись получает свой id и не перезаписывает предыдущую отправку.
    if (s.url) { URL.revokeObjectURL(s.url); s.url = null; }
    s.blob = null;
    s.uploadId = null;
    s.chunks = [];
    s.stream = stream;
    s.rec = rec;
    rec.ondataavailable = e => { if (e.data && e.data.size && s.rec === rec) s.chunks.push(e.data); };
    rec.onerror = () => {
      if (speakState !== s || s.rec !== rec) return;
      try { if (rec.state === 'recording') rec.stop(); } catch (e) {}
    };
    rec.onstop = () => {
      if (speakState !== s || s.rec !== rec) return;
      s.rec = null;
      if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
      const mime = rec.mimeType || (s.chunks[0] && s.chunks[0].type) || 'audio/webm';
      const blob = new Blob(s.chunks, { type: mime });
      s.chunks = [];
      if (!blob.size) {
        s.phase = 'error';
        s.message = 'Запись получилась пустой. Попробуйте ещё раз.';
        syncSpeakingUi();
        return;
      }
      s.blob = blob;
      s.uploadId = null;
      if (s.url) URL.revokeObjectURL(s.url);
      s.url = URL.createObjectURL(blob);
      s.phase = 'ready';
      s.message = 'Запись готова. Прослушайте себя или отправьте учителю.';
      syncSpeakingUi();
    };
    try {
      rec.start();
    } catch (e) {
      s.rec = null;
      stream.getTracks().forEach(t => t.stop());
      s.stream = null;
      s.phase = 'error';
      s.message = 'Не удалось начать запись в этом браузере. Попробуйте ещё раз.';
      syncSpeakingUi();
      return;
    }
    s.phase = 'recording';
    s.message = 'Идёт запись… Нажмите «Стоп», когда закончите.';
    syncSpeakingUi();
  }

  async function sendSpeaking() {
    const s = speakState;
    if (!s || !s.blob || s.phase === 'sending' || s.phase === 'sent') return;
    if (!window.SP5_STUDENT || !SP5_STUDENT.id || !SP5_STUDENT.submitAudio) {
      s.phase = 'error'; s.message = 'Войдите в аккаунт ученика, чтобы отправить запись.';
      syncSpeakingUi(); return;
    }
    const blob = s.blob, phrase = s.items[s.i].en;
    s.phase = 'sending'; s.message = 'Отправляю запись…'; syncSpeakingUi();
    try {
      await SP5_STUDENT.submitAudio(blob, phrase);
      if (speakState === s && s.blob === blob) {
        s.phase = 'sent'; s.message = 'Запись отправлена учителю. Она появится в кабинете на вкладке «Голос».';
        syncSpeakingUi();
      }
    } catch (err) {
      if (speakState === s && s.blob === blob) {
        s.phase = 'error'; s.message = 'Не удалось отправить запись. Проверьте интернет и повторите попытку.';
        syncSpeakingUi();
      }
    }
  }

  function nextSpeaking() {
    const s = speakState;
    if (!s) return;
    if (s.phase === 'starting' || s.phase === 'recording' || s.phase === 'sending') return;
    cleanupMedia();
    if (s.i >= s.items.length - 1) {
      $('#speakingBody').innerHTML =
        '<div class="sp5-head"><div><p class="eyebrow">Говорение завершено</p><h2>Хорошая работа!</h2></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body"><div class="test-done"><div class="big">🎤</div>' +
        '<h3>Вы проговорили 4 фразы</h3><p>Повторите запись через день — так речь становится увереннее.</p>' +
        '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-repeat-speak>Ещё раз</button>' +
        '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button></div></div></div>';
      const rep = $('[data-repeat-speak]');
      if (rep) rep.addEventListener('click', () => { cleanupMedia(); s.i = 0; renderSpeaking(); });
      return;
    }
    s.i++;
    renderSpeaking();
  }

  function cleanupMedia() {
    const s = speakState;
    if (!s) return;
    const rec = s.rec;
    s.rec = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
    }
    if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
    if (s.url) { URL.revokeObjectURL(s.url); s.url = null; }
    s.chunks = [];
    s.blob = null;
    s.uploadId = null;
    s.phase = 'idle';
    s.message = '';
  }

  function cleanupSpeaking() {
    cleanupMedia();
    speakState = null;
  }

  /* ------------------------------------------------------------------ CSV */
  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportCSV() {
    const rows = [
      ['Ученик', studentName() || ''],
      ['Дата выгрузки', new Date().toLocaleString('ru-RU')],
      [],
      ['Раздел', 'Тема', 'Изучено', 'Тест', 'Балл', 'Всего', 'Дата']
    ];
    SP5.MODULES.forEach(mod => {
      SP5.moduleLeaves(mod).forEach(lf => {
        rows.push([mod.title, lf.title, SP5.state.progress.has(lf.id) ? 'да' : 'нет', '', '', '', '']);
      });
    });
    tests()
      .slice()
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .forEach(t => rows.push([t.module, '— итоговый тест —', '', 'тест', t.score, t.total, dateLabel(t.date)]));
    const csv = '\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spotlight5-progress.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 600);
    SP5.toast('CSV скачан — откройте его в Excel');
  }

  function resetProgress() {
    if (!confirm('Сбросить весь прогресс, тесты и ошибки? Это действие нельзя отменить.')) return;
    ['sp5.progress', 'sp5.tests', 'sp5.mistakes'].forEach(k => localStorage.removeItem(window.SP5_STUDENT ? SP5_STUDENT.localKey(k) : k));
    if (window.SP5_STUDENT && SP5_STUDENT.id) SP5_STUDENT.saved('state:progress', []);
    const owner = answerOwner();
    const prefixes = ['sp5.practice.v1:' + owner + ':', 'sp5.test.session.v1:' + owner + ':'];
    const answerKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && prefixes.some(prefix => key.startsWith(prefix))) answerKeys.push(key);
    }
    answerKeys.forEach(key => {
      if (window.SP5_STUDENT && SP5_STUDENT.id) {
        const practicePrefix = 'sp5.practice.v1:' + owner + ':';
        const testPrefix = 'sp5.test.session.v1:' + owner + ':';
        if (key.startsWith(practicePrefix)) SP5_STUDENT.saved('practice:' + key.slice(practicePrefix.length), { deleted: true });
        else if (key.startsWith(testPrefix)) SP5_STUDENT.saved('test:' + key.slice(testPrefix.length), { deleted: true });
      }
      localStorage.removeItem(key);
    });
    state.test = null;
    SP5.state.progress.clear();
    SP5.updateProgress();
    renderDashboard();
    SP5.toast('Прогресс сброшен');
  }

  function printDashboard() {
    dashModal.classList.add('print-me');
    document.body.classList.add('printing');
    setTimeout(() => { window.print(); }, 80);
    setTimeout(() => {
      document.body.classList.remove('printing');
      dashModal.classList.remove('print-me');
    }, 1200);
  }

  function copyLink() {
    const url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => SP5.toast('Ссылка скопирована'), () => SP5.toast(url));
    } else {
      SP5.toast(url);
    }
  }

  /* ------------------------------------------------------- last / streak */
  function lastPlace() {
    const last = readJSON('sp5.last', null);
    if (!last || !last.id || !SP5.NODES.has(last.id)) return null;
    return last;
  }

  function streakInfo() {
    const s = readJSON('sp5.streak', {});
    return { last: s && s.last ? s.last : '', count: Number(s && s.count) || 0 };
  }

  function bumpStreak() {
    const s = streakInfo();
    const today = new Date().toDateString();
    if (s.last === today) return s;
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    const count = s.last === yesterday ? s.count + 1 : 1;
    const next = { last: today, count: count };
    writeJSON('sp5.streak', next);
    return next;
  }

  function streakLabel(info) {
    const n = (info && info.count) || 0;
    if (!n) return 'начни сегодня';
    const tail = n % 100 >= 11 && n % 100 <= 14 ? 'дней' : (n % 10 === 1 ? 'день' : (n % 10 >= 2 && n % 10 <= 4 ? 'дня' : 'дней'));
    return '🔥 ' + n + ' ' + tail + ' подряд';
  }

  function routeModule() {
    const last = lastPlace();
    if (last) {
      const lf = SP5.NODES.get(last.id);
      if (lf && lf.moduleNode) return lf.moduleNode;
    }
    return SP5.MODULES.find(mod => SP5.moduleLeaves(mod).some(lf => !SP5.state.progress.has(lf.id))) || SP5.MODULES[0];
  }

  function makeWordQuestion(w, words, pool) {
    const local = words.filter(x => x && x[1] && x[0].toLowerCase() !== String(w[0]).toLowerCase() && x[1] !== w[1]);
    const source = local.length >= 2 ? local : pool.filter(x => x && x[1] && x[0].toLowerCase() !== String(w[0]).toLowerCase() && x[1] !== w[1]);
    const distract = shuffle(source).slice(0, 2);
    const options = shuffle(Array.from(new Set([w[1]].concat(distract.map(x => x[1])))));
    return {
      kind: 'vocab',
      q: 'Как переводится <b>' + esc(w[0]) + '</b>?',
      options: options,
      correct: options.indexOf(w[1]),
      explain: '<b>' + esc(w[0]) + '</b> — ' + esc(w[1]),
      word: w
    };
  }

  function findRuleFor(mod) {
    let found = null;
    (mod.children || []).forEach(br => (br.children || []).forEach(lf => {
      if (found) return;
      (lf.data.blocks || []).forEach(b => {
        if (found) return;
        if (b.type === 'rule' && b.items && b.items.length) {
          found = { leaf: lf, rule: b.items[0] };
        }
      });
    }));
    return found;
  }

  function buildRoute() {
    const mod = routeModule();
    if (!mod) return null;
    const words = gameWords(mod, 8);
    const pool = allVocab();
    const picked = words.slice(0, 5);
    const wordQs = picked.map(w => makeWordQuestion(w, words, pool));
    const choices = shuffle(readingQuestions(mod)).slice(0, 3);
    const ruleInfo = findRuleFor(mod);
    return {
      mod: mod,
      words: picked,
      wordQs: wordQs,
      choices: choices,
      rule: ruleInfo ? ruleInfo.rule : null,
      ruleLeaf: ruleInfo ? ruleInfo.leaf : null,
      step: 'intro',
      qi: 0,
      ci: 0,
      score: 0,
      answered: false
    };
  }

  let routeModal = null;

  function ensureRouteModal() {
    if (routeModal) return;
    routeModal = makeModal('routeModal',
      '<div class="modal-box route-box" role="dialog" aria-modal="true" aria-labelledby="routeTitle">' +
        '<div id="routeBody"></div></div>'
    );
    routeModal.addEventListener('click', e => {
      const s = state.route;
      if (!s) return;
      if (e.target.closest('[data-route-start]')) { s.step = s.wordQs.length ? 'word' : (s.rule ? 'rule' : 'choice'); s.qi = 0; s.ci = 0; s.answered = false; s.score = 0; renderRoute(); return; }
      if (e.target.closest('[data-route-continue]')) { const last = lastPlace(); if (last) { closeModal(routeModal); SP5.openLeaf(last.id, { scroll: last.scroll }); } return; }
      if (e.target.closest('[data-route-opt]')) { answerRoute(parseInt(e.target.closest('[data-route-opt]').dataset.routeOpt, 10)); return; }
      if (e.target.closest('[data-route-next]')) { nextRoute(); return; }
      if (e.target.closest('[data-route-rule-done]')) { s.step = s.choices.length ? 'choice' : 'done'; s.ci = 0; s.answered = false; if (s.step === 'done') finishRoute(); else renderRoute(); return; }
      if (e.target.closest('[data-route-again]')) { openRoute(); return; }
      if (e.target.closest('[data-route-game]')) { closeModal(routeModal); openGame(s.mod.id); return; }
      if (e.target.closest('[data-route-speak]')) { const q = s.step === 'word' ? s.wordQs[s.qi] : s.choices[s.ci]; if (q && q.word) SP5.speak(q.word[0]); return; }
      if (e.target.closest('[data-route-close]')) closeModal(routeModal);
    });
  }

  function openRoute() {
    state.route = buildRoute();
    if (!state.route) { SP5.toast('Не удалось собрать маршрут'); return; }
    ensureRouteModal();
    renderRoute();
    openModal(routeModal);
  }

  function routeHead(title, subtitle) {
    return '<div class="sp5-head"><div><p class="eyebrow">5 минут английского</p><h2 id="routeTitle">' + esc(title) + '</h2>' +
      '<p>' + esc(subtitle) + '</p></div><button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>';
  }

  function renderRoute() {
    const s = state.route;
    if (!s) return;
    const body = $('#routeBody');
    const st = streakInfo();
    const total = s.wordQs.length + s.choices.length;
    const passed = s.score;
    if (s.step === 'intro') {
      body.innerHTML = routeHead('Пять минут — и есть результат', s.mod.label + ' · ' + s.mod.title) +
        '<div class="sp5-body">' +
          '<div class="route-intro">' +
            '<div class="route-steps">' +
              '<div><b>' + s.wordQs.length + '</b><span>слов</span></div>' +
              '<div><b>' + (s.rule ? '1' : '0') + '</b><span>правило</span></div>' +
              '<div><b>' + s.choices.length + '</b><span>задания</span></div>' +
            '</div>' +
            '<p class="route-note">Короткий маршрут: слова, одно правило и три вопроса. Без бесконечной прокрутки.</p>' +
            '<div class="route-streak">' + esc(streakLabel(st)) + '</div>' +
            (lastPlace() ? '<button class="route-last" type="button" data-route-continue><span>Продолжить с места</span><b>' + esc(lastPlace().title) + '</b></button>' : '') +
            '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-route-start>Начать 5 минут ' + icon('arrow-right') + '</button></div>' +
          '</div>' +
        '</div>';
      return;
    }
    if (s.step === 'word') {
      const q = s.wordQs[s.qi];
      if (!q) { s.step = s.rule ? 'rule' : 'choice'; renderRoute(); return; }
      body.innerHTML = routeHead('Слова', s.mod.title + ' · ' + (s.qi + 1) + ' из ' + s.wordQs.length) +
        '<div class="sp5-body">' +
          '<div class="test-progress"><i style="width:' + Math.round((s.qi / s.wordQs.length) * 100) + '%"></i></div>' +
          '<div class="route-count">Слово ' + (s.qi + 1) + ' из ' + s.wordQs.length + ' · верно: ' + s.score + '</div>' +
          '<div class="test-q">' + q.q + '</div>' +
          '<div class="test-options">' + q.options.map((o, i) => '<button class="test-opt" type="button" data-route-opt="' + i + '">' + esc(o) + '</button>').join('') + '</div>' +
          '<div id="routeFeedback"></div>' +
          '<div class="test-foot"><span class="test-count">' + (s.qi + 1) + ' / ' + s.wordQs.length + '</span>' +
          '<button class="sp5-btn primary" type="button" data-route-next disabled>Дальше ' + icon('arrow-right') + '</button></div>' +
        '</div>';
      return;
    }
    if (s.step === 'rule') {
      const r = s.rule;
      body.innerHTML = routeHead('Одно правило', s.mod.title + ' · ' + (r ? r.title : 'Правило')) +
        '<div class="sp5-body">' +
          '<div class="route-rule">' +
            '<p class="route-kicker">ЗАПОМНИ</p>' +
            '<h3>' + (r ? r.title : 'Правило') + '</h3>' +
            '<div>' + (r ? r.text : '') + '</div>' +
            (r && r.examples ? '<div class="route-examples">' + r.examples.map(e => '<div><b>' + esc(e[0]) + '</b><span>' + esc(e[1]) + '</span></div>').join('') + '</div>' : '') +
          '</div>' +
          '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-route-rule-done>Понятно, дальше ' + icon('arrow-right') + '</button></div>' +
        '</div>';
      return;
    }
    if (s.step === 'choice') {
      const q = s.choices[s.ci];
      if (!q) { s.step = 'done'; finishRoute(); return; }
      body.innerHTML = routeHead('Три вопроса', s.mod.title + ' · ' + (s.ci + 1) + ' из ' + s.choices.length) +
        '<div class="sp5-body">' +
          '<div class="test-progress"><i style="width:' + Math.round((s.ci / s.choices.length) * 100) + '%"></i></div>' +
          '<div class="route-count">Вопрос ' + (s.ci + 1) + ' из ' + s.choices.length + ' · верно: ' + s.score + '</div>' +
          '<div class="test-q">' + q.q + '</div>' +
          '<div class="test-options">' + q.options.map((o, i) => '<button class="test-opt" type="button" data-route-opt="' + i + '">' + esc(o) + '</button>').join('') + '</div>' +
          '<div id="routeFeedback"></div>' +
          '<div class="test-foot"><span class="test-count">' + (s.ci + 1) + ' / ' + s.choices.length + '</span>' +
          '<button class="sp5-btn primary" type="button" data-route-next disabled>Дальше ' + icon('arrow-right') + '</button></div>' +
        '</div>';
      return;
    }
    body.innerHTML = routeHead('Пять минут позади', s.mod.label + ' · ' + s.mod.title) +
      '<div class="sp5-body"><div class="route-done">' +
        '<div class="big">✨</div>' +
        '<h3>Хороший старт!</h3>' +
        '<p>Верно <b>' + passed + ' из ' + total + '</b> шагов. ' + esc(streakLabel(streakInfo())) + '</p>' +
        '<div class="sp5-actions">' +
          '<button class="sp5-btn primary" type="button" data-route-game>Играть 2 минуты</button>' +
          '<button class="sp5-btn" type="button" data-route-again>Ещё 5 минут</button>' +
          '<button class="sp5-btn" type="button" data-route-close>Закрыть</button>' +
        '</div>' +
      '</div></div>';
  }

  function answerRoute(chosen) {
    const s = state.route;
    if (!s || s.answered) return;
    if (s.step !== 'word' && s.step !== 'choice') return;
    const q = s.step === 'word' ? s.wordQs[s.qi] : s.choices[s.ci];
    if (!q) return;
    s.answered = true;
    const opts = $$('[data-route-opt]', $('#routeBody'));
    opts.forEach((b, i) => {
      b.disabled = true;
      if (i === q.correct) b.classList.add('is-correct');
    });
    const ok = chosen === q.correct;
    if (ok) {
      s.score++;
    } else {
      if (opts[chosen]) opts[chosen].classList.add('is-wrong');
      if (q.kind === 'vocab' && q.word) SP5.addMistake(q.word[0], q.word[1], s.mod.title);
    }
    const fb = $('#routeFeedback');
    if (fb) fb.innerHTML = '<div class="test-explain"><b>' + (ok ? 'Верно!' : 'Пока неверно.') + '</b> ' + (q.explain || ('Правильный ответ: ' + esc(q.options[q.correct]))) + '</div>';
    const next = $('[data-route-next]');
    if (next) { next.disabled = false; next.focus(); }
  }

  function nextRoute() {
    const s = state.route;
    if (!s || !s.answered) return;
    s.answered = false;
    if (s.step === 'word') {
      s.qi++;
      if (s.qi >= s.wordQs.length) s.step = s.rule ? 'rule' : 'choice';
      renderRoute();
      return;
    }
    if (s.step === 'choice') {
      s.ci++;
      if (s.ci >= s.choices.length) { finishRoute(); return; }
      renderRoute();
    }
  }

  function finishRoute() {
    const s = state.route;
    if (!s) return;
    const routes = readJSON('sp5.routes', []);
    const list = Array.isArray(routes) ? routes : [];
    list.push({ module: s.mod.title, score: s.score, total: s.wordQs.length + s.choices.length, date: new Date().toISOString() });
    writeJSON('sp5.routes', list.slice(-30));
    bumpStreak();
    s.step = 'done';
    renderRoute();
    renderNextHero();
    boom();
  }

  /* --------------------------------------------------------- memory game */
  let gameModal = null;

  function ensureGameModal() {
    if (gameModal) return;
    gameModal = makeModal('gameModal',
      '<div class="modal-box route-box" role="dialog" aria-modal="true" aria-labelledby="gameTitle">' +
        '<div id="gameBody"></div></div>'
    );
    gameModal.addEventListener('click', e => {
      if (e.target.closest('[data-game-again]')) {
        const g = state.game;
        const id = g ? g.mod.id : null;
        const mode = g ? g.mode : 'memory';
        closeModal(gameModal);
        if (id) {
          if (mode === 'match') openMatch(id);
          else if (mode === 'listen') openListen(id);
          else openGame(id);
        }
        return;
      }
      if (e.target.closest('[data-game-switch]')) {
        const id = state.game ? state.game.mod.id : null;
        const mode = e.target.closest('[data-game-switch]').dataset.gameSwitch;
        if (!id) return;
        if (mode === 'match') openMatch(id);
        else if (mode === 'listen') openListen(id);
        else openGame(id);
        return;
      }
      if (e.target.closest('[data-close-modal]') || e.target === gameModal) {
        if (state.game && state.game.timer) clearInterval(state.game.timer);
      }
      if (e.target.closest('[data-listen-play]')) { speakListen(); return; }
      const listenOpt = e.target.closest('[data-listen-opt]');
      if (listenOpt) { answerListen(parseInt(listenOpt.dataset.listenOpt, 10)); return; }
      if (e.target.closest('[data-listen-next]')) { nextListen(); return; }
      const en = e.target.closest('[data-match-en]');
      if (en) { matchSelect('en', en.dataset.matchEn); return; }
      const ru = e.target.closest('[data-match-ru]');
      if (ru) { matchSelect('ru', ru.dataset.matchRu); return; }
      const card = e.target.closest('[data-mem]');
      if (card) flipGame(parseInt(card.dataset.mem, 10));
    });
    gameModal.addEventListener('dragstart', e => {
      const en = e.target.closest('[data-match-en]');
      if (!en || !state.game || state.game.mode !== 'match') return;
      e.dataTransfer.setData('text/plain', en.dataset.matchEn);
      e.dataTransfer.effectAllowed = 'move';
      matchSelect('en', en.dataset.matchEn);
    });
    gameModal.addEventListener('dragover', e => {
      if (e.target.closest('[data-match-ru]')) e.preventDefault();
    });
    gameModal.addEventListener('drop', e => {
      const ru = e.target.closest('[data-match-ru]');
      if (!ru || !state.game || state.game.mode !== 'match') return;
      e.preventDefault();
      const key = e.dataTransfer.getData('text/plain');
      if (key === '') return;
      state.game.selectedEn = key;
      matchSelect('ru', ru.dataset.matchRu);
    });
  }

  function openGame(modId) {
    const mod = modId ? SP5.NODES.get(modId) : routeModule();
    if (!mod) return;
    const words = gameWords(mod, 6);
    if (words.length < 3) { SP5.toast('Для игры нужно больше слов'); return; }
    if (state.game && state.game.timer) clearInterval(state.game.timer);
    const cards = [];
    words.forEach((w, i) => {
      cards.push({ key: i, text: w[0], kind: 'en' });
      cards.push({ key: i, text: w[1], kind: 'ru' });
    });
    state.game = {
      mode: 'memory',
      mod: mod,
      cards: shuffle(cards),
      first: null,
      lock: false,
      matched: 0,
      moves: 0,
      left: 120,
      timer: null
    };
    ensureGameModal();
    renderGame();
    openModal(gameModal);
    state.game.timer = setInterval(() => {
      if (!state.game) return;
      state.game.left--;
      const t = $('#gameTime');
      if (t) t.textContent = formatTime(state.game.left);
      if (state.game.left <= 0) endGame(false);
    }, 1000);
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function renderGame() {
    const s = state.game;
    if (!s) return;
    const body = $('#gameBody');
    body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">Memory · 2 минуты</p><h2 id="gameTitle">' + esc(s.mod.title) + '</h2>' +
      '<p>Найди пары «слово — перевод». Открывай по две карточки.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' + gameTabs('memory') + '<div class="game-bar"><span>Пар: <b id="gamePairs">' + (s.matched / 2) + '/' + (s.cards.length / 2) + '</b></span>' +
      '<span>Ходы: <b id="gameMoves">' + s.moves + '</b></span>' +
      '<span>Время: <b id="gameTime">' + formatTime(s.left) + '</b></span></div>' +
      '<div class="game-grid">' + s.cards.map((c, i) =>
        '<button class="mem-card" type="button" data-mem="' + i + '" style="--mc:' + s.mod.color + '">' +
          '<span class="mem-front">?</span><span class="mem-text">' + esc(c.text) + '</span>' +
        '</button>').join('') + '</div>' +
      '<p class="sp5-muted" style="margin-top:12px">Подсказка: перевод и слово — разные карточки.</p></div>';
  }

  function flipGame(index) {
    const s = state.game;
    if (!s || s.lock) return;
    const card = s.cards[index];
    if (!card) return;
    const el = $('[data-mem="' + index + '"]');
    if (!el || el.classList.contains('is-open') || el.classList.contains('is-matched')) return;
    el.classList.add('is-open');
    if (s.first === null) { s.first = index; return; }
    if (s.first === index) return;
    const first = s.cards[s.first];
    s.moves++;
    const moves = $('#gameMoves');
    if (moves) moves.textContent = s.moves;
    if (first.key === card.key) {
      const a = $('[data-mem="' + s.first + '"]');
      if (a) a.classList.add('is-matched');
      el.classList.add('is-matched');
      s.matched += 2;
      const pairs = $('#gamePairs');
      if (pairs) pairs.textContent = (s.matched / 2) + '/' + (s.cards.length / 2);
      s.first = null;
      if (s.matched === s.cards.length) setTimeout(() => endGame(true), 250);
      return;
    }
    s.lock = true;
    const a = $('[data-mem="' + s.first + '"]');
    setTimeout(() => {
      if (a) a.classList.remove('is-open');
      el.classList.remove('is-open');
      s.first = null;
      s.lock = false;
    }, 680);
  }

  function gameTabs(active) {
    return '<div class="game-tabs">' +
      '<button type="button" data-game-switch="memory" class="' + (active === 'memory' ? 'is-active' : '') + '">Memory</button>' +
      '<button type="button" data-game-switch="match" class="' + (active === 'match' ? 'is-active' : '') + '">Пары</button>' +
      '<button type="button" data-game-switch="listen" class="' + (active === 'listen' ? 'is-active' : '') + '">Слушай</button>' +
    '</div>';
  }

  function openMatch(modId) {
    const mod = modId ? SP5.NODES.get(modId) : routeModule();
    if (!mod) return;
    const words = gameWords(mod, 6);
    if (words.length < 3) { SP5.toast('Для игры нужно больше слов'); return; }
    if (state.game && state.game.timer) clearInterval(state.game.timer);
    const pairs = words.map((w, i) => ({ key: String(i), en: w[0], ru: w[1] }));
    state.game = {
      mode: 'match',
      mod: mod,
      pairs: pairs,
      en: shuffle(pairs.map(p => ({ key: p.key, text: p.en }))),
      ru: shuffle(pairs.map(p => ({ key: p.key, text: p.ru }))),
      selectedEn: null,
      selectedRu: null,
      matched: 0,
      moves: 0,
      left: 120,
      timer: null
    };
    ensureGameModal();
    renderMatch();
    openModal(gameModal);
    state.game.timer = setInterval(() => {
      if (!state.game) return;
      state.game.left--;
      const t = $('#gameTime');
      if (t) t.textContent = formatTime(state.game.left);
      if (state.game.left <= 0) endGame(false);
    }, 1000);
  }

  function renderMatch() {
    const s = state.game;
    if (!s || s.mode !== 'match') return;
    const body = $('#gameBody');
    body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">Пары · 2 минуты</p><h2 id="gameTitle">' + esc(s.mod.title) + '</h2>' +
      '<p>Выбери слово, затем его перевод. Можно перетащить слово на перевод.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' + gameTabs('match') +
        '<div class="game-bar"><span>Пар: <b id="gamePairs">' + s.matched + '/' + s.pairs.length + '</b></span>' +
        '<span>Ходы: <b id="gameMoves">' + s.moves + '</b></span>' +
        '<span>Время: <b id="gameTime">' + formatTime(s.left) + '</b></span></div>' +
        '<div class="match-cols">' +
          '<div class="match-col">' + s.en.map(x =>
            '<button class="match-item" type="button" draggable="true" data-match-en="' + x.key + '" style="--mc:' + s.mod.color + '">' + esc(x.text) + '</button>'
          ).join('') + '</div>' +
          '<div class="match-col">' + s.ru.map(x =>
            '<button class="match-item match-ru" type="button" data-match-ru="' + x.key + '" style="--mc:' + s.mod.color + '">' + esc(x.text) + '</button>'
          ).join('') + '</div>' +
        '</div>' +
        '<p class="sp5-muted" style="margin-top:12px">На телефоне просто нажми слово, затем перевод. На компьютере можно перетащить.</p>' +
      '</div>';
  }

  function matchSelect(side, key) {
    const s = state.game;
    if (!s || s.mode !== 'match') return;
    const sel = side === 'en' ? '[data-match-en="' + key + '"]' : '[data-match-ru="' + key + '"]';
    const el = $(sel);
    if (!el || el.classList.contains('is-matched')) return;
    if (side === 'en') {
      if (s.selectedEn !== null) {
        const prev = $('[data-match-en="' + s.selectedEn + '"]');
        if (prev) prev.classList.remove('is-selected');
      }
      s.selectedEn = key;
    } else {
      if (s.selectedRu !== null) {
        const prev = $('[data-match-ru="' + s.selectedRu + '"]');
        if (prev) prev.classList.remove('is-selected');
      }
      s.selectedRu = key;
    }
    el.classList.add('is-selected');
    if (s.selectedEn !== null && s.selectedRu !== null) attemptMatch();
  }

  function attemptMatch() {
    const s = state.game;
    if (!s || s.mode !== 'match' || s.selectedEn === null || s.selectedRu === null) return;
    const enKey = s.selectedEn;
    const ruKey = s.selectedRu;
    const enEl = $('[data-match-en="' + enKey + '"]');
    const ruEl = $('[data-match-ru="' + ruKey + '"]');
    s.selectedEn = null;
    s.selectedRu = null;
    s.moves++;
    const moves = $('#gameMoves');
    if (moves) moves.textContent = s.moves;
    if (enKey === ruKey) {
      if (enEl) { enEl.classList.remove('is-selected'); enEl.classList.add('is-matched'); }
      if (ruEl) { ruEl.classList.remove('is-selected'); ruEl.classList.add('is-matched'); }
      s.matched++;
      const pairs = $('#gamePairs');
      if (pairs) pairs.textContent = s.matched + '/' + s.pairs.length;
      if (s.matched === s.pairs.length) setTimeout(() => endGame(true), 250);
      return;
    }
    if (enEl) { enEl.classList.remove('is-selected'); enEl.classList.add('is-wrong'); }
    if (ruEl) { ruEl.classList.remove('is-selected'); ruEl.classList.add('is-wrong'); }
    setTimeout(() => {
      if (enEl) enEl.classList.remove('is-wrong');
      if (ruEl) ruEl.classList.remove('is-wrong');
    }, 520);
  }

  function openListen(modId) {
    const mod = modId ? SP5.NODES.get(modId) : routeModule();
    if (!mod) return;
    const pool = gameWords(mod, 12);
    if (pool.length < 3) { SP5.toast('Для игры нужно больше слов'); return; }
    if (state.game && state.game.timer) clearInterval(state.game.timer);
    const picked = shuffle(pool).slice(0, 5);
    const qs = picked.map(w => {
      const distract = shuffle(pool.filter(x => x[0].toLowerCase() !== String(w[0]).toLowerCase() && x[1] !== w[1])).slice(0, 2);
      const options = shuffle(Array.from(new Set([w[1]].concat(distract.map(x => x[1])))));
      return { word: w, options: options, correct: options.indexOf(w[1]) };
    });
    state.game = {
      mode: 'listen',
      mod: mod,
      qs: qs,
      qi: 0,
      score: 0,
      answered: false,
      left: 120,
      timer: null
    };
    ensureGameModal();
    renderListen();
    openModal(gameModal);
    state.game.timer = setInterval(() => {
      if (!state.game) return;
      state.game.left--;
      const t = $('#gameTime');
      if (t) t.textContent = formatTime(state.game.left);
      if (state.game.left <= 0) endGame(false);
    }, 1000);
    setTimeout(() => { if (state.game && state.game.mode === 'listen') speakListen(); }, 350);
  }

  function renderListen() {
    const s = state.game;
    if (!s || s.mode !== 'listen') return;
    const q = s.qs[s.qi];
    if (!q) { endGame(true); return; }
    const body = $('#gameBody');
    body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">Слушай · 2 минуты</p><h2 id="gameTitle">' + esc(s.mod.title) + '</h2>' +
      '<p>Послушай слово и выбери его перевод.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' + gameTabs('listen') +
        '<div class="game-bar"><span>Вопрос: <b>' + (s.qi + 1) + '/' + s.qs.length + '</b></span>' +
        '<span>Верно: <b>' + s.score + '</b></span>' +
        '<span>Время: <b id="gameTime">' + formatTime(s.left) + '</b></span></div>' +
        '<div class="listen-card">' +
          '<button class="listen-orb" type="button" data-listen-play aria-label="Прослушать слово">' + icon('volume') + '</button>' +
          '<p>Нажми на динамик и выбери перевод</p>' +
        '</div>' +
        '<div class="test-options">' + q.options.map((o, i) =>
          '<button class="test-opt" type="button" data-listen-opt="' + i + '">' + esc(o) + '</button>'
        ).join('') + '</div>' +
        '<div id="listenFeedback"></div>' +
        '<div class="test-foot"><span class="test-count">' + (s.qi + 1) + ' / ' + s.qs.length + '</span>' +
        '<button class="sp5-btn primary" type="button" data-listen-next disabled>Дальше ' + icon('arrow-right') + '</button></div>' +
      '</div>';
  }

  function speakListen() {
    const s = state.game;
    if (!s || s.mode !== 'listen') return;
    const q = s.qs[s.qi];
    if (!q) return;
    SP5.speak(q.word[0]);
    const orb = $('[data-listen-play]');
    if (orb) {
      orb.classList.add('is-playing');
      setTimeout(() => orb.classList.remove('is-playing'), 1100);
    }
  }

  function answerListen(chosen) {
    const s = state.game;
    if (!s || s.mode !== 'listen' || s.answered) return;
    const q = s.qs[s.qi];
    if (!q) return;
    s.answered = true;
    const opts = $$('[data-listen-opt]', $('#gameBody'));
    opts.forEach((b, i) => {
      b.disabled = true;
      if (i === q.correct) b.classList.add('is-correct');
    });
    const ok = chosen === q.correct;
    if (ok) s.score++;
    else {
      if (opts[chosen]) opts[chosen].classList.add('is-wrong');
      SP5.addMistake(q.word[0], q.word[1], s.mod.title);
    }
    const fb = $('#listenFeedback');
    if (fb) fb.innerHTML = '<div class="test-explain"><b>' + (ok ? 'Верно!' : 'Пока неверно.') + '</b> ' +
      esc(q.word[0]) + ' — ' + esc(q.word[1]) + '</div>';
    const next = $('[data-listen-next]');
    if (next) { next.disabled = false; next.focus(); }
  }

  function nextListen() {
    const s = state.game;
    if (!s || s.mode !== 'listen' || !s.answered) return;
    s.qi++;
    s.answered = false;
    if (s.qi >= s.qs.length) { endGame(true); return; }
    renderListen();
    setTimeout(() => { if (state.game && state.game.mode === 'listen') speakListen(); }, 300);
  }

  function endGame(win) {
    const s = state.game;
    if (!s) return;
    if (s.timer) clearInterval(s.timer);
    s.timer = null;
    if (s.mode === 'listen') {
      if (win && s.score >= Math.ceil(s.qs.length * 0.6)) boom();
      const pct = Math.round((s.score / s.qs.length) * 100);
      const body = $('#gameBody');
      body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">Слушай · 2 минуты</p><h2 id="gameTitle">' + esc(s.mod.title) + '</h2></div>' +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
        '<div class="sp5-body"><div class="route-done">' +
          '<div class="big">🎧</div>' +
          '<h3>' + (win ? (pct >= 60 ? 'Хороший слух!' : 'Есть что потренировать') : 'Время вышло') + '</h3>' +
          '<p>Правильно <b>' + s.score + ' из ' + s.qs.length + '</b> (' + pct + '%).' +
          (win ? ' Слова с ошибками вернутся в карточках.' : ' Попробуй ещё раз — слушай первый звук слова.') + '</p>' +
          '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-game-again>Ещё раз</button>' +
          '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button></div>' +
        '</div></div>';
      return;
    }
    if (win) boom();
    const label = s.mode === 'match' ? 'Пары' : 'Memory';
    const body = $('#gameBody');
    body.innerHTML = '<div class="sp5-head"><div><p class="eyebrow">' + label + '</p><h2 id="gameTitle">' + esc(s.mod.title) + '</h2></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body"><div class="route-done">' +
        '<div class="big">' + (win ? '🎉' : '⏳') + '</div>' +
        '<h3>' + (win ? 'Все пары найдены!' : 'Время вышло') + '</h3>' +
        '<p>' + (win ? 'Ходов: <b>' + s.moves + '</b>. Отличная тренировка памяти.' : 'Попробуй ещё раз — с третьей попытки обычно быстрее.') + '</p>' +
        '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-game-again>Ещё раз</button>' +
        '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button></div>' +
      '</div></div>';
  }

  /* ------------------------------------------------------- next-step hero */
  function ensureNextHero() {
    const mh = document.querySelector('.mobile-home');
    if (!mh || $('#nextHero')) return;
    const hero = document.createElement('section');
    hero.className = 'mh-next';
    hero.id = 'nextHero';
    const anchor = mh.querySelector('.mh-hero');
    if (anchor) anchor.insertAdjacentElement('afterend', hero);
    else mh.insertBefore(hero, mh.firstChild);
  }

  function renderNextHero() {
    ensureNextHero();
    const hero = $('#nextHero');
    if (!hero) return;
    const last = lastPlace();
    const mod = routeModule();
    const st = streakInfo();
    const title = last ? 'Продолжить: ' + last.title : '5 минут английского';
    const sub = last ? (last.label || last.module || 'Твоя тема') : 'Слова, правило и 3 задания';
    hero.innerHTML =
      '<span class="mh-next-kicker">' + esc(streakLabel(st)) + '</span>' +
      '<h2>' + esc(title) + '</h2>' +
      '<p>' + esc(sub) + '</p>' +
      '<div class="mh-next-actions">' +
        '<button class="mh-next-primary" type="button" data-next-continue>' + (last ? 'Продолжить' : 'Начать 5 минут') + '</button>' +
        '<button class="mh-next-secondary" type="button" data-next-route>Мой маршрут</button>' +
      '</div>';
    $('[data-next-continue]', hero).addEventListener('click', () => {
      if (last) SP5.openLeaf(last.id, { scroll: last.scroll });
      else openRoute();
    });
    $('[data-next-route]', hero).addEventListener('click', () => {
      openRoute();
    });
  }

  function promoteMobileModules() {
    const mh = document.querySelector('.mobile-home');
    const grid = document.getElementById('mhGrid');
    if (!mh || !grid) return;
    const anchor = document.getElementById('nextHero') || mh.querySelector('.mh-hero');
    if (anchor && anchor.parentElement === mh && grid.previousElementSibling !== anchor) {
      anchor.insertAdjacentElement('afterend', grid);
    }
  }

  /* --------------------------------------------------------------- PWA */
  function installApp() {
    if (!deferredPrompt) { SP5.toast('Установка недоступна в этом браузере'); return; }
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => { deferredPrompt = null; renderDashboard(); });
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    const modal = $('#dashModal');
    if (modal && !modal.hidden) renderDashboard();
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; });

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  /* ----------------------------------------------------------- confetti */
  function boom() {
    let layer = $('#sp5Confetti');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'sp5Confetti';
      document.body.appendChild(layer);
    }
    const colors = ['#8fa2ff', '#43d9a3', '#ffd166', '#ff6b8a', '#b388ff', '#4cc9f0'];
    for (let i = 0; i < 46; i++) {
      const c = document.createElement('i');
      c.className = 'confetto';
      c.style.left = (Math.random() * 100) + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', (Math.random() * 180 - 90) + 'px');
      c.style.setProperty('--rot', (Math.random() * 720 + 180) + 'deg');
      c.style.animationDelay = (Math.random() * .35) + 's';
      c.style.animationDuration = (1.9 + Math.random() * 1.2) + 's';
      layer.appendChild(c);
    }
    setTimeout(() => { layer.innerHTML = ''; }, 4200);
  }

  /* ---------------------------------------------------------- onboarding */
  const welcomeModal = makeModal('welcomeModal',
    '<div class="modal-box welcome-box" role="dialog" aria-modal="true" aria-labelledby="welcomeTitle">' +
      '<div class="sp5-head"><div><p class="eyebrow">Spotlight 5 · старт</p><h2 id="welcomeTitle">Карта, которая показывает связи</h2>' +
      '<p>Три шага — и вы уже учитесь, а не просто листаете список тем.</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' +
        '<div class="welcome-steps">' +
          '<div class="welcome-step"><b>01</b><div><strong>Выберите раздел</strong>Нажмите на ветку вокруг центра — карта плавно перестроится.</div></div>' +
          '<div class="welcome-step"><b>02</b><div><strong>Откройте текст</strong>Кнопка «Тексты» на главном экране или книга внизу слева собирает 12 текстов с заданиями.</div></div>' +
          '<div class="welcome-step"><b>03</b><div><strong>Проверьте себя</strong>Кнопка-мишень внизу темы запускает тест, а кольцо прогресса или «Прогресс» на главном экране открывает результаты.</div></div>' +
        '</div>' +
        '<div class="sp5-actions"><button class="sp5-btn primary" type="button" data-close-modal>Начать</button>' +
        '<button class="sp5-btn" type="button" data-open-help>Как пользоваться</button></div>' +
        '<p class="sp5-muted" style="margin-top:12px">Это окно больше не появится. Настройки и экспорт — в прогресс-кольце вверху.</p>' +
      '</div></div>'
  );

  function showWelcome() {
    if (/[?&]still=1/.test(location.search)) return;
    if (readJSON('sp5.welcome', false)) return;
    if (document.querySelector('.sp5-modal:not([hidden])')) return;
    openModal(welcomeModal);
    writeJSON('sp5.welcome', true);
  }
  const helpBtn = $('[data-open-help]', welcomeModal);
  if (helpBtn) helpBtn.addEventListener('click', () => { closeModal(welcomeModal); const h = $('#helpBtn'); if (h) h.click(); });

  /* -------------------------------------------------------- top/dock tools */
  function addTools() {
    const top = document.querySelector('.top-actions');
    if (top) {
      const route = document.createElement('button');
      route.className = 'route-top';
      route.id = 'routeTopBtn';
      route.type = 'button';
      route.title = '5-минутный маршрут';
      route.innerHTML = icon('sparkles') + '<span>5 минут</span>';
      route.addEventListener('click', openRoute);
      top.insertBefore(route, top.firstChild);

      const b = document.createElement('button');
      b.className = 'icon-btn top-reading';
      b.id = 'readingTopBtn';
      b.type = 'button';
      b.title = 'Тексты для чтения';
      b.setAttribute('aria-label', 'Тексты для чтения');
      b.innerHTML = icon('book');
      b.addEventListener('click', openReading);
      top.insertBefore(b, top.firstChild);
    }
    const dock = document.querySelector('.dock');
    if (dock) {
      const route = document.createElement('button');
      route.className = 'dock-home route-dock';
      route.id = 'routeDockBtn';
      route.type = 'button';
      route.title = '5-минутный маршрут';
      route.setAttribute('aria-label', '5-минутный маршрут');
      route.innerHTML = icon('sparkles');
      route.addEventListener('click', e => { e.stopPropagation(); openRoute(); });
      dock.insertBefore(route, dock.firstChild);
      const rsep = document.createElement('span');
      rsep.className = 'dock-sep';
      dock.insertBefore(rsep, route.nextSibling);

      const b = document.createElement('button');
      b.className = 'dock-home';
      b.id = 'readingDockBtn';
      b.type = 'button';
      b.title = 'Тексты для чтения';
      b.setAttribute('aria-label', 'Тексты для чтения');
      b.innerHTML = icon('book');
      b.addEventListener('click', e => { e.stopPropagation(); openReading(); });
      dock.insertBefore(b, dock.firstChild);
      const sep = document.createElement('span');
      sep.className = 'dock-sep';
      dock.insertBefore(sep, b.nextSibling);
    }
    const mh = document.querySelector('.mobile-home');
    if (mh && !$('#mhTools')) {
      const tools = document.createElement('div');
      tools.className = 'mh-tools';
      tools.id = 'mhTools';
      tools.innerHTML =
        '<button type="button" data-mh-reading><span>' + icon('book') + '</span><b>Тексты</b><i>12 текстов</i></button>' +
        '<button type="button" data-mh-dash><span>' + icon('chart') + '</span><b>Прогресс</b><i>тесты</i></button>' +
        '<button type="button" data-mh-game><span>' + icon('grid') + '</span><b>Игра</b><i>2 минуты</i></button>';
      const hero = mh.querySelector('.mh-hero');
      if (hero && hero.nextSibling) mh.insertBefore(tools, hero.nextSibling);
      else mh.insertBefore(tools, mh.firstChild);
      $('[data-mh-reading]', tools).addEventListener('click', openReading);
      $('[data-mh-dash]', tools).addEventListener('click', openDashboard);
      $('[data-mh-game]', tools).addEventListener('click', () => openGame());
    }
  }

  /* --------------------------------------------------------------- init */
  function applyPrefs() {
    const size = readJSON('sp5.textSize', 'normal');
    const contrast = readJSON('sp5.contrast', 'normal');
    document.documentElement.dataset.textSize = size === 'lg' ? 'lg' : 'normal';
    document.documentElement.dataset.contrast = contrast === 'high' ? 'high' : 'normal';
  }

  if (/[?&]still=1/.test(location.search)) document.documentElement.dataset.still = '1';
  applyPrefs();
  addTools();
  renderNextHero();
  promoteMobileModules();
  document.addEventListener('sp5:last', renderNextHero);
  registerSW();
  setTimeout(showWelcome, 1100);

  const params = new URLSearchParams(location.search);
  if (params.get('debug') === '1') {
    const pre = document.createElement('pre');
    pre.id = 'sp5Debug';
    pre.style.cssText = 'position:fixed;z-index:999;left:0;top:0;max-width:100vw;max-height:100vh;overflow:auto;background:#000;color:#0f0;font:10px monospace;padding:8px;margin:0';
    pre.textContent = 'TOTAL=' + SP5.TOTAL_LEAVES + '\n' + JSON.stringify(SP5.MODULES.map(m => ({
      t: m.title, ch: m.children.length,
      br: m.children.map(b => [b.title, b.children.length]),
      lv: SP5.moduleLeaves(m).length
    })), null, 1);
    document.body.appendChild(pre);
  }
  setTimeout(() => {
    if (params.get('reading') === '1') openReading();
    if (params.get('dash') === '1') openDashboard();
    if (params.get('test')) openTest(params.get('test'));
    if (params.get('welcome') === '1') openModal(welcomeModal);
    if (params.get('route') === '1') openRoute();
    if (params.get('game') === '1') openGame();
    if (params.get('library') === 'words' || params.get('library') === 'phrases') openLibrary(params.get('library'));
    if (params.get('profile') === '1') openProfile();
    if (params.get('continue') === '1') {
      const last = lastPlace();
      if (last) SP5.openLeaf(last.id, { scroll: last.scroll });
    }
  }, 450);

  window.SP5UI = {
    openReading: openReading,
    openDashboard: openDashboard,
    openTest: openTest,
    openFinalTest: openFinalTest,
    openLibrary: openLibrary,
    openProfile: openProfile,
    profileStats: profileStats,
    openFlashcards: openFlashcards,
    openMistakeBook: openMistakeBook,
    openSpeaking: openSpeaking,
    openWelcome: () => { writeJSON('sp5.welcome', false); openModal(welcomeModal); }
  };

  if (new URLSearchParams(window.location.search).get('final') === '1') {
    setTimeout(openFinalTest, 450);
  }
})();
