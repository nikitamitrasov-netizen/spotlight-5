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
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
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
    m.innerHTML = html;
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if (e.target === m) closeModal(m);
      if (e.target.closest('[data-close-modal]')) closeModal(m);
    });
    return m;
  }
  function openModal(m) {
    if (!m) return;
    m.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeModal(m) {
    if (!m) return;
    m.hidden = true;
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = $$('.sp5-modal:not([hidden])').pop();
    if (open) { e.preventDefault(); closeModal(open); }
    cleanupSpeaking();
    stopGameTimer();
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
      '<div class="sp5-actions">' +
        '<button class="sp5-btn primary" type="button" data-open-dash-test>' + icon('target') + 'Пройти тест</button>' +
        '<button class="sp5-btn" type="button" data-final-test>' + icon('target') + 'Итоговый тест · 50</button>' +
        '<button class="sp5-btn" type="button" data-teacher>' + icon('grid') + 'Кабинет учителя</button>' +
        '<button class="sp5-btn" type="button" data-join-class>' + icon('check') + 'Подключить класс</button>' +
        '<button class="sp5-btn" type="button" data-student-name>' + icon('user') + 'Имя для учителя</button>' +
        '<button class="sp5-btn" type="button" data-route>' + icon('sparkles') + '5 минут</button>' +
        '<button class="sp5-btn" type="button" data-game>' + icon('grid') + 'Игра 2 минуты</button>' +
        '<button class="sp5-btn" type="button" data-speaking>' + icon('mic') + 'Говорение</button>' +
        '<button class="sp5-btn" type="button" data-export>' + icon('download') + 'Экспорт CSV</button>' +
        '<button class="sp5-btn" type="button" data-print>' + icon('print') + 'Печать отчёта</button>' +
        '<button class="sp5-btn" type="button" data-copy>' + icon('book') + 'Скопировать ссылку</button>' +
        (deferredPrompt ? '<button class="sp5-btn" type="button" data-install>' + icon('download') + 'Установить приложение</button>' : '') +
        '<button class="sp5-btn danger" type="button" data-reset>Сбросить прогресс</button>' +
      '</div>' +
      '<p class="dash-note">Прогресс хранится в этом браузере. Если открыт класс, обезличенные события без имён отправляются в Supabase для отчёта учителю. ' +
      (window.SP5_ANALYTICS && SP5_ANALYTICS.getClassCode ? 'Класс: <b>' + esc(SP5_ANALYTICS.getClassCode()) + '</b>. ' : 'Класс не подключён. ') +
      'CSV можно открыть в Excel и передать учителю. Ссылка для телефона: <b>' + esc(location.href) + '</b></p>';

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
      '<div class="read-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
      SP5.MODULES.map(mod => '<button class="read-card" type="button" data-pick-test="' + mod.id + '" style="--mc:' + mod.color + ';min-height:96px">' +
        '<span class="rc-mod">' + esc(mod.label) + '</span><h3>' + esc(mod.title) + '</h3>' +
        '<span class="rc-meta"><span>' + SP5.moduleLeaves(mod).length + ' тем</span><span class="rc-go">Тест ' + icon('arrow-right') + '</span></span>' +
      '</button>').join('') + '</div>';
    $$('[data-pick-test]', body).forEach(b => b.addEventListener('click', () => {
      closeModal(m);
      openTest(b.dataset.pickTest);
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

  function buildTest(mod) {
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
    const modules = SP5.MODULES.filter(m => m.kind !== 'start' && m.kind !== 'exam');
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
    const exam = SP5.MODULES.find(m => m.kind === 'exam') || SP5.MODULES[SP5.MODULES.length - 1];
    const qs = buildFinalTest();
    if (!qs.length) { SP5.toast('Итоговый тест пока не собран'); return; }
    state.test = {
      mod: exam, qs: qs, i: 0, score: 0, answered: false, wrong: 0, cats: {}, final: true
    };
    track('test_start', { module: 'Exam prep', task_type: 'test', meta: { final: true, total: qs.length } });
    closeAllSp5();
    renderTest();
    openModal(testModal);
  }

  const testModal = makeModal('testModal',
    '<div class="modal-box" style="width:min(590px,100%)" role="dialog" aria-modal="true" aria-labelledby="testTitle">' +
      '<div id="testBody"></div>' +
    '</div>'
  );

  function openTest(modId) {
    const mod = SP5.NODES.get(modId);
    if (!mod) return;
    const qs = buildTest(mod);
    if (!qs.length) { SP5.toast('Для этого модуля пока нет вопросов'); return; }
    state.test = { mod: mod, qs: qs, i: 0, score: 0, answered: false, wrong: 0, cats: {}, final: false };
    track('test_start', { module: mod.title, task_type: 'test', meta: { final: false, total: qs.length } });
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
      '<p>Вопрос ' + (s.i + 1) + ' из ' + s.qs.length + ' · ' + esc(catLabel(q.cat)) + '</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body">' +
        '<div class="test-progress"><i style="width:' + pct + '%"></i></div>' +
        '<div class="test-q">' + q.q + '</div>' +
        '<div class="test-options" id="testOptions">' +
          q.options.map((o, i) => '<button class="test-opt" type="button" data-opt="' + i + '">' + esc(o) + '</button>').join('') +
        '</div>' +
        '<div id="testExplain"></div>' +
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
  }

  function answerTest(chosen) {
    const s = state.test;
    if (!s || s.answered) return;
    const q = s.qs[s.i];
    s.answered = true;
    const opts = $$('#testOptions [data-opt]');
    opts.forEach((b, i) => {
      b.disabled = true;
      if (i === q.correct) b.classList.add('is-correct');
    });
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
    if (!ok) {
      opts[chosen].classList.add('is-wrong');
      s.wrong++;
      if (q.word) SP5.addMistake(q.word[0], q.word[1], s.mod.title);
    } else {
      s.score++;
      s.cats[cat].ok++;
    }
    const ex = $('#testExplain');
    ex.innerHTML = '<div class="test-explain"><b>' + (ok ? 'Верно!' : 'Пока неверно.') + '</b> ' +
      (q.explain || ('Правильный ответ: ' + esc(q.options[q.correct]))) + '</div>';
    const next = $('[data-next-q]');
    if (next) { next.disabled = false; next.focus(); }
  }

  function nextTest() {
    const s = state.test;
    if (!s || !s.answered) return;
    if (s.i >= s.qs.length - 1) { finishTest(); return; }
    s.i++;
    s.answered = false;
    renderTest();
  }

  function finishTest() {
    const s = state.test;
    if (!s) return;
    const list = tests();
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
          '<button class="sp5-btn" type="button" data-open-dash>Открыть результаты</button>' +
          '<button class="sp5-btn" type="button" data-close-modal>Закрыть</button>' +
        '</div>' +
      '</div></div>';
    body.querySelector('[data-restart-test]').addEventListener('click', () => {
      closeModal(testModal);
      openTest(s.mod.id);
    });
    body.querySelector('[data-open-dash]').addEventListener('click', () => {
      closeModal(testModal);
      openDashboard();
    });
  }

  /* -------------------------------------------------------------- speaking */
  let speakingModal = null;
  let speakState = null;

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
      SP5.MODULES.map(mod => '<button class="read-card" type="button" data-pick-speak="' + mod.id + '" style="--mc:' + mod.color + ';min-height:96px">' +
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

  function openSpeaking(modId) {
    const mod = SP5.NODES.get(modId);
    if (!mod) return;
    const phrases = [];
    (mod.children || []).forEach(br => (br.children || []).forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'phrase') (b.items || []).forEach(it => phrases.push({ en: it[0], ru: it[1] }));
      });
    }));
    if (!phrases.length) { SP5.toast('В этом модуле пока нет фраз для говорения'); return; }
    cleanupSpeaking();
    speakState = { mod: mod, items: shuffle(phrases).slice(0, 4), i: 0, rec: null, stream: null, chunks: [], url: null };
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
      '<p>Фраза ' + (s.i + 1) + ' из ' + s.items.length + ' · слушайте, повторяйте, записывайте</p></div>' +
      '<button class="icon-btn" type="button" data-close-modal aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="sp5-body"><div class="speak-card">' +
        '<div class="speak-phrase">' + esc(item.en) + '</div>' +
        '<div class="speak-ru">' + esc(item.ru) + '</div>' +
        '<div class="sp5-actions">' +
          '<button class="sp5-btn primary" type="button" data-say-phrase>' + icon('volume') + 'Образец</button>' +
          '<button class="sp5-btn" type="button" data-record>' + icon('mic') + 'Записать</button>' +
          '<button class="sp5-btn" type="button" data-next-speak>Следующая ' + icon('arrow-right') + '</button>' +
        '</div>' +
        '<p class="speak-status" id="speakStatus">Микрофон не включён. Запись остаётся в браузере и никуда не отправляется.</p>' +
        '<audio class="speak-audio" id="speakAudio" controls hidden></audio>' +
      '</div>' +
      '<p class="sp5-muted" style="margin-top:12px">Сравните с образцом: окончания слов, ударение, паузы. Не бойтесь ошибиться — запись нужна только вам.</p></div>';

    $('[data-say-phrase]', body).addEventListener('click', () => SP5.speak(item.en));
    $('[data-record]', body).addEventListener('click', toggleRecording);
    $('[data-next-speak]', body).addEventListener('click', nextSpeaking);
  }

  async function toggleRecording() {
    const s = speakState;
    if (!s) return;
    const status = $('#speakStatus');
    const btn = $('[data-record]');
    if (s.rec && s.rec.state === 'recording') { s.rec.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      if (status) status.textContent = 'Этот браузер не поддерживает запись. Можно просто повторять вслух за образцом.';
      return;
    }
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.chunks = [];
      s.rec = new MediaRecorder(s.stream);
      s.rec.ondataavailable = e => { if (e.data && e.data.size) s.chunks.push(e.data); };
      s.rec.onstop = () => {
        if (!s.rec) return;
        const blob = new Blob(s.chunks, { type: s.rec.mimeType || 'audio/webm' });
        if (s.url) URL.revokeObjectURL(s.url);
        s.url = URL.createObjectURL(blob);
        if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
        const audio = $('#speakAudio');
        if (audio) { audio.src = s.url; audio.hidden = false; }
        if (status) status.textContent = 'Запись готова. Послушайте себя и сравните с образцом.';
        if (btn) btn.innerHTML = icon('mic') + 'Записать ещё';
      };
      s.rec.start();
      if (status) status.textContent = 'Идёт запись… Нажмите «Стоп», когда закончите.';
      if (btn) btn.innerHTML = '<span class="rec-dot"></span>Стоп';
    } catch (e) {
      if (status) status.textContent = 'Микрофон недоступен. Разрешите доступ в браузере или просто повторяйте вслух.';
    }
  }

  function nextSpeaking() {
    const s = speakState;
    if (!s) return;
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
      if (rep) rep.addEventListener('click', () => { s.i = 0; renderSpeaking(); });
      return;
    }
    s.i++;
    s.url = null;
    s.rec = null;
    renderSpeaking();
  }

  function cleanupMedia() {
    const s = speakState;
    if (!s) return;
    if (s.rec && s.rec.state === 'recording') { try { s.rec.stop(); } catch (e) {} }
    if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
    if (s.url) { URL.revokeObjectURL(s.url); s.url = null; }
    s.rec = null;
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
    ['sp5.progress', 'sp5.tests', 'sp5.mistakes'].forEach(k => localStorage.removeItem(k));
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
        '<button class="mh-next-secondary" type="button" data-next-route>' + (last ? 'Маршрут 5 минут' : 'Открыть карту') + '</button>' +
      '</div>';
    $('[data-next-continue]', hero).addEventListener('click', () => {
      if (last) SP5.openLeaf(last.id, { scroll: last.scroll });
      else openRoute();
    });
    $('[data-next-route]', hero).addEventListener('click', () => {
      if (last) openRoute();
      else if (SP5.setView) SP5.setView('map');
    });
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
    openWelcome: () => { writeJSON('sp5.welcome', false); openModal(welcomeModal); }
  };

  if (new URLSearchParams(window.location.search).get('final') === '1') {
    setTimeout(openFinalTest, 450);
  }
})();
