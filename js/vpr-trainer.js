/* VPR trainer. The bank is loaded separately and contains only locally usable items. */
(function () {
  'use strict';
  const categories = [
    ['listening', 'Аудирование', 'Понимание речи на слух'],
    ['reading', 'Чтение', 'Работа с текстом'],
    ['grammar_vocabulary', 'Грамматика и лексика', 'Формы слов и выражения'],
    ['writing', 'Письмо', 'Письменный ответ по критериям']
  ];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const bank = () => Array.isArray(window.SP5_VPR_BANK) ? window.SP5_VPR_BANK : [];
  const valid = x => x && typeof x.prompt === 'string' &&
    (x.category === 'writing' || (Array.isArray(x.options) && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < x.options.length));
  const shuffle = a => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const listeningSetId = x => x.listeningSetId || String(x.id).replace(/-[A-E]$/, '');
  function listeningSets(items) {
    const groups = new Map();
    items.filter(x => x.audio).forEach(x => {
      const key = listeningSetId(x);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    });
    return Array.from(groups.values())
      .filter(g => g.length === 5 && new Set(g.map(x => x.part)).size === 5 &&
        g.every(x => x.audio === g[0].audio))
      .map(g => g.slice().sort((a, b) => a.part.localeCompare(b.part)));
  }
  function textSets(items) {
    const groups = new Map();
    items.forEach(x => {
      if (!x.groupId) return;
      if (!groups.has(x.groupId)) groups.set(x.groupId, []);
      groups.get(x.groupId).push(x);
    });
    return Array.from(groups.values())
      .filter(g => g.length === 5 && new Set(g.map(x => x.part)).size === 5 &&
        g.every(x => x.passage === g[0].passage))
      .map(g => g.slice().sort((a, b) => a.part.localeCompare(b.part)));
  }
  const grouped = () => category === 'listening' || category === 'reading' || category === 'grammar_vocabulary';
  const setsFor = items => category === 'listening' ? listeningSets(items) : textSets(items);
  let loadingBank = null;
  let modal, body, previousFocus, queue = [], index = 0, result = [], category = '', year = 'all', sourceFilter = 'all', sessionSize = '10', answered = false;
  function mount() {
    if (modal) return;
    modal = document.createElement('div');
    modal.className = 'modal vpr-modal';
    modal.hidden = true;
    modal.innerHTML = '<section class="modal-box vpr-box" role="dialog" aria-modal="true" aria-labelledby="vpr-title"><button type="button" class="vpr-close" data-vpr="close" aria-label="Закрыть">×</button><div id="vpr-body"></div></section>';
    document.body.appendChild(modal);
    body = modal.querySelector('#vpr-body');
    modal.addEventListener('click', e => {
      if (e.target === modal) { close(); return; }
      const practice = e.target.closest('[data-coach-choice]');
      if (practice) { SP5_VPR_REVIEW.checkPractice(practice); return; }
      const replay = e.target.closest('[data-vpr-replay]');
      if (replay) {
        const audio=body.querySelector('audio');
        if(audio){audio.scrollIntoView({block:'center'});audio.focus();}
        return;
      }
      const b = e.target.closest('[data-vpr]');
      if (!b || b.disabled) return;
      const action = b.dataset.vpr;
      if (action === 'close') close();
      else if (action === 'reload') open();
      else if (action === 'home') { if (Array.isArray(window.SP5_VPR_BANK)) home(); else open(); }
      else if (action === 'guide') guide();
      else if (action === 'history') historyView();
      else if (action === 'history-more') historyView(historyLimit + 20);
      else if (action === 'category') { category = b.dataset.category; selectCategory(); }
      else if (action === 'start') start();
      else if (action === 'write') checkWriting();
      else if (action === 'check-set') checkSet();
      else if (action === 'next') { index += grouped() ? 5 : 1; showQuestion(); }
      else if (action === 'skip') {
        const count = grouped() ? 5 : 1;
        for (let i = 0; i < count; i++) result.push(null);
        index += count; showQuestion();
      }
      else if (action === 'retry') start();
    });
    modal.addEventListener('change', e => {
      if (e.target.matches('[data-vpr-year]')) { year = e.target.value; selectCategory(); }
      if (e.target.matches('[data-vpr-source]')) { sourceFilter = e.target.value; selectCategory(); }
      if (e.target.matches('[data-vpr-size]')) sessionSize = e.target.value;
    });
    document.addEventListener('keydown', e => {
      if (modal.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') {
        const all = Array.from(modal.querySelectorAll('button:not([disabled]), select, textarea, input, audio[controls], a[href]')).filter(x => x.getClientRects().length);
        if (!all.length) return;
        if (e.shiftKey && document.activeElement === all[0]) { e.preventDefault(); all[all.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === all[all.length - 1]) { e.preventDefault(); all[0].focus(); }
      }
    });
  }
  function open() {
    mount();
    if (modal.hidden) previousFocus = document.activeElement;
    modal.hidden = false;
    if (!window.SP5_VPR_COACH_DATA && !open.coachReady) {
      render(header('Тренажёр ВПР', 'Загрузка разбора…'));
      SP5_VPR_REVIEW.loadCoach().then(()=>{open.coachReady=true;if(!modal.hidden)open();});
      return;
    }
    if (Array.isArray(window.SP5_VPR_BANK)) { home(); return; }
    render(header('Тренажёр ВПР', 'Загрузка заданий…'));
    if (!loadingBank) loadingBank = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'data/vpr/bank.js?v=135';
      script.onload = () => Array.isArray(window.SP5_VPR_BANK) ? resolve() : reject(new Error('Invalid bank'));
      script.onerror = () => reject(new Error('Bank unavailable'));
      document.head.appendChild(script);
    });
    loadingBank.then(() => { if (!modal.hidden) home(); }, () => {
      loadingBank = null;
      if (!modal.hidden) render(header('Тренажёр ВПР', 'Не удалось загрузить задания.') +
        '<button type="button" data-vpr="reload">Повторить загрузку</button>');
    });
  }
  function close() {
    modal.hidden = true;
    SP5_VPR_REVIEW.release();
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
  }
  function render(html) {
    SP5_VPR_REVIEW.release();
    delete body.dataset.vprView;
    body.innerHTML = html;
    const title = body.querySelector('h2');
    if (title) { title.tabIndex = -1; title.focus(); }
    body.scrollTop = 0;
    modal.querySelector('.vpr-box').scrollTop = 0;
  }
  const header = (title, sub) => '<header class="vpr-header"><p class="vpr-kicker">Spotlight 5 · ВПР</p><h2 id="vpr-title">' + esc(title) + '</h2><p>' + esc(sub) + '</p></header>';
  function filtered(cat) {
    return bank().filter(x => valid(x) && x.category === cat &&
      (year === 'all' || (x.years || [x.year]).map(String).includes(year)) &&
      (sourceFilter === 'all' || x.sourceType === sourceFilter));
  }
  function home() {
    category = ''; year = 'all'; sourceFilter = 'all'; sessionSize = '10';
    render(header('Тренажёр ВПР', 'Выберите раздел и потренируйтесь в своём темпе.') +
      '<div class="vpr-categories">' + categories.map(c => {
        const count = filtered(c[0]).length;
        const detail = c[0] === 'listening' ? listeningSets(filtered(c[0])).length + ' комплектов по 5 вопросов'
          : c[0] === 'reading' || c[0] === 'grammar_vocabulary'
            ? textSets(filtered(c[0])).length + ' текстов по 5 вопросов'
            : count + ' писем в банке';
        return '<button type="button" data-vpr="category" data-category="' + c[0] + '"><b>' + esc(c[1]) + '</b><span>' + esc(c[2]) + '</span><small>' + detail + '</small></button>';
      }).join('') + '</div><div class="vpr-actions"><button type="button" data-vpr="guide">Гайд по подготовке</button>' +
      '<button type="button" data-vpr="history">История и ошибки</button></div>');
  }
  let historyLimit = 20;
  function historyView(limit) {
    historyLimit = Number.isInteger(limit) ? limit : 20;
    mount();
    if (modal.hidden) previousFocus = document.activeElement;
    modal.hidden = false;
    render(header('История ВПР', 'Результаты тренировок и разбор ответов.') +
      SP5_VPR_REVIEW.historyHTML(historyLimit) + '<div class="vpr-actions"><button type="button" data-vpr="home">Все разделы</button></div>');
    body.dataset.vprView='history';
    if (!window.SP5_VPR_COACH_DATA && !historyView.coachReady) {
      SP5_VPR_REVIEW.loadCoach().then(()=>{
        historyView.coachReady=true;
        if (!modal.hidden && body.dataset.vprView==='history') historyView(historyLimit);
      });
    }
  }
  function guide() {
    const sections = [
      ['Аудирование', 'Сначала прочитай все пять утверждений. Отметь имена, числа, время и места. При первом прослушивании пойми ситуацию. При втором проверь каждую деталь. После проверки открой скрипт и сравни его со своим ответом.', 'listening'],
      ['Чтение', 'Прочитай текст целиком и определи тему. Затем найди в тексте ответ на каждый вопрос. Обращай внимание на отрицания, даты и слова, которые передают тот же смысл другими словами.', 'reading'],
      ['Грамматика и лексика', 'Прочитай весь текст до выбора форм. Найди подлежащее и указатели времени. Повтори Present Simple, Past Simple, Future Simple, Present Continuous и Present Perfect. Проверь местоимения, множественное число, степени сравнения, притяжательную форму, some и any, предлоги времени и места. Повтори сочетания like/enjoy + -ing и образование слов.', 'grammar_vocabulary'],
      ['Письмо', 'Прочитай письмо друга и выдели все вопросы. Напиши приветствие, поблагодари за письмо, ответь на вопросы, добавь завершающую фразу и подпись. Проверь объём по условию, написание слов и знаки препинания.', 'writing']
    ];
    const topics='Семья и друзья, внешность и характер, увлечения, здоровье и питание, покупки, школа, каникулы, животные и погода, город и транспорт, Россия и страны изучаемого языка, праздники и известные писатели.';
    render(header('Гайд по подготовке к ВПР', 'План повторения английского для 5 класса.') +
      '<p>В работе четыре задания. В первых трёх обычно по пять ответов, затем нужно написать личное письмо. На работу отводится до 45 минут. Проверяй условия конкретного варианта.</p>' +
      '<h3>Темы для повторения</h3><p>' + esc(topics) + '</p>' +
      sections.map(([name,text,cat])=>'<details class="vpr-history-entry"><summary>'+esc(name)+'</summary><p>'+esc(text)+'</p>' +
        '<button type="button" data-vpr="category" data-category="'+cat+'">Тренировать раздел</button></details>').join('') +
      '<h3>Как распределить время</h3><p>Попробуй выделить 8 минут на аудирование, 10 на чтение, 10 на грамматику и 12 на письмо. Оставь 5 минут на проверку. Это пример плана, время можно менять.</p>' +
      '<p><a href="https://co8a.ru/wp-content/uploads/2025/08/VPR_EN-5_Opisanie_2026.pdf" target="_blank" rel="noopener noreferrer">Описание ВПР 2026, 5 класс (PDF)</a></p>' +
      '<div class="vpr-actions"><button type="button" data-vpr="home">Все разделы</button></div>');
  }
  function selectCategory() {
    const c = categories.find(x => x[0] === category);
    if (!c) { home(); return; }
    const years = Array.from(new Set(bank().filter(x => x.category === category).reduce((a, x) => a.concat(x.years || [x.year]), []).map(String))).sort();
    const list = filtered(category);
    const playable = grouped() ? setsFor(list) : list;
    const listening = category === 'listening';
    const sourceNames = {
      official_demo: 'Демоверсии', published_variant_unverified: 'Опубликованные варианты',
      published_training: 'Дополнительные тренировочные варианты'
    };
    render(header(c[1], c[2]) +
      '<label class="vpr-field">Год <select data-vpr-year><option value="all">Все годы</option>' +
      years.map(y => '<option value="' + esc(y) + '"' + (y === year ? ' selected' : '') + '>' + esc(y) + '</option>').join('') + '</select></label>' +
      '<label class="vpr-field">Материалы <select data-vpr-source><option value="all">Все материалы</option>' +
      Object.keys(sourceNames).map(k => '<option value="' + k + '"' + (sourceFilter === k ? ' selected' : '') + '>' + sourceNames[k] + '</option>').join('') + '</select></label>' +
      '<label class="vpr-field">Объём тренировки <select data-vpr-size>' +
      (listening
        ? [['5','Одна запись, 5 вопросов'], ['10','Две записи, 10 вопросов'], ['all','Все записи без повторов']]
        : grouped()
          ? [['5','Один текст, 5 вопросов'], ['10','Два текста, 10 вопросов'], ['all','Все тексты']]
          : [['5','До 5 писем'], ['10','До 10 писем'], ['all','Все письма']]).map(v =>
        '<option value="' + v[0] + '"' + (sessionSize === v[0] ? ' selected' : '') + '>' + v[1] + '</option>').join('') + '</select></label>' +
      '<p class="vpr-note">' + (listening
        ? 'Записей: ' + new Set(playable.map(g => g[0].audio)).size + '. Комплектов: ' + playable.length +
          '. К каждой записи пять утверждений. Если есть несколько комплектов, выбирается один.'
        : grouped() ? 'Текстов: ' + playable.length + '. К каждому тексту пять вопросов.'
          : 'Писем: ' + playable.length + '. Каждое письмо проверяется по критериям.') + '</p>' +
      '<div class="vpr-actions"><button type="button" data-vpr="home">Все разделы</button><button class="vpr-primary" type="button" data-vpr="start"' + (playable.length ? '' : ' disabled') + '>Начать тренировку</button></div>');
  }
  function start() {
    const items = filtered(category);
    if (grouped()) {
      let groups = shuffle(setsFor(items));
      if (category === 'listening') {
        const used = new Set();
        groups = groups.filter(g => {
          const audio = g[0].audio;
          if (used.has(audio)) return false;
          used.add(audio); return true;
        });
      }
      const count = sessionSize === 'all' ? groups.length : Number(sessionSize) / 5;
      queue = groups.slice(0, count).flat();
    } else {
      queue = shuffle(items).slice(0, sessionSize === 'all' ? items.length : Number(sessionSize));
    }
    index = 0; result = []; answered = false;
    if (!queue.length) { selectCategory(); return; }
    showQuestion();
  }
  function showQuestion() {
    answered = false;
    if (index >= queue.length) { finish(); return; }
    if (grouped()) { showSet(); return; }
    const x = queue[index];
    const content = '<p class="vpr-note">Письмо ' + (index + 1) + ' из ' + queue.length +
      ' · ' + sourceLabel(x) + '</p>' +
      '<h3 class="vpr-prompt">' + esc(x.prompt) + '</h3>' +
      (x.passage ? '<div class="vpr-passage">' + esc(x.passage) + '</div>' : '') +
      '<label class="vpr-field">Ваш ответ<textarea id="vpr-writing" rows="7" maxlength="12000"></textarea></label>' +
      '<button type="button" class="vpr-primary" data-vpr="write">Показать критерии</button>';
    render(header('Письмо', 'Напишите ответ на одно электронное письмо.') + content +
      '<div id="vpr-feedback" aria-live="polite"></div><div class="vpr-actions"><button type="button" data-vpr="home">Выйти</button><button type="button" data-vpr="skip">Пропустить</button></div>');
  }
  function sourceLabel(x) {
    return esc(year === 'all' ? (x.years || [x.year]).join(', ') : year) +
      (x.sourceType === 'official_demo' ? ' · Демоверсия' :
       x.sourceType === 'published_training' ? ' · Тренировочный вариант' : ' · Опубликованный вариант');
  }
  function showSet() {
    const set = queue.slice(index, index + 5), x = set[0];
    const listening = category === 'listening';
    const title = categories.find(c => c[0] === category)[1];
    const unit = listening ? 'Запись' : 'Текст';
    let content = '<p class="vpr-note">' + unit + ' ' + (Math.floor(index / 5) + 1) +
      ' из ' + Math.ceil(queue.length / 5) + ' · ' + sourceLabel(x) + '</p>';
    if (listening) {
      content += '<p>Прослушайте запись и выберите True или False для каждого утверждения.</p>';
      if (x.audioType === 'synthesized') content += '<p class="vpr-note">Учебная озвучка синтезированным голосом.</p>';
      content += SP5_VPR_REVIEW.audioHTML(x.audio, x.audioType === 'synthesized');
    } else {
      content += '<p>Прочитайте текст и ответьте на пять вопросов.</p>' +
        '<div class="vpr-passage">' + esc(x.passage) + '</div>';
    }
    content += set.map((q, i) =>
      '<fieldset class="vpr-set-question" data-set-question><legend>' +
      esc(q.part) + '. ' + esc(q.prompt) + '</legend><div class="vpr-set-options">' +
      q.options.map((o, j) => '<label><input type="radio" name="vpr-set-' + i +
        '" value="' + j + '"> ' + esc(o) + '</label>').join('') +
      '</div><div class="vpr-set-feedback" aria-live="polite"></div></fieldset>').join('');
    render(header(title, listening ? 'Одна запись, пять вопросов' : 'Один текст, пять вопросов') + content +
      '<div id="vpr-feedback" aria-live="polite"></div><div class="vpr-actions">' +
      '<button type="button" data-vpr="home">Выйти</button>' +
      '<button type="button" data-vpr="skip">Пропустить комплект</button>' +
      '<button type="button" class="vpr-primary" data-vpr="check-set">Проверить ответы</button></div>');
    if (listening) SP5_VPR_REVIEW.attachAudio(body);
  }
  function checkSet() {
    if (answered) return;
    const fields = Array.from(body.querySelectorAll('[data-set-question]'));
    if (fields.length !== 5) return;
    const selections = fields.map(f => f.querySelector('input:checked'));
    const missing = selections.findIndex(s => !s);
    if (missing !== -1) {
      body.querySelector('#vpr-feedback').textContent = 'Выберите ответ для каждого вопроса.';
      fields[missing].querySelector('input').focus(); return;
    }
    answered = true;
    let correct = 0;
    fields.forEach((f, i) => {
      const q = queue[index + i];
      const ok = Number(selections[i].value) === q.answer;
      result.push(ok); if (ok) correct++;
      f.querySelectorAll('input').forEach(input => { input.disabled = true; });
      const note = f.querySelector('.vpr-set-feedback');
      note.textContent = ok ? 'Верно' : 'Неверно. Ответ: ' + q.options[q.answer];
      note.classList.toggle('is-correct', ok);
      note.classList.toggle('is-wrong', !ok);
    });
    body.querySelector('[data-vpr="check-set"]').disabled = true;
    const record = SP5_VPR_REVIEW.record(category, queue.slice(index,index+5), selections.map(s=>Number(s.value)));
    const saved = SP5_VPR_REVIEW.save(record);
    feedback('Верных ответов: ' + correct + ' из 5.' + (saved ? '' : ' Не удалось сохранить историю на устройстве.'), '');
    body.querySelector('.vpr-feedback').insertAdjacentHTML('beforeend', '<h3>Подробный разбор</h3>' + SP5_VPR_REVIEW.reviewHTML(record));
    if (category==='listening') body.querySelector('.vpr-feedback').insertAdjacentHTML('beforeend',
      '<button type="button" data-vpr-replay>Вернуться к аудио</button>');
  }
  function checkWriting() {
    if (answered) return;
    const field = body.querySelector('#vpr-writing');
    if (!field || !field.value.trim()) { if (field) field.focus(); return; }
    answered = true; result.push(null); field.readOnly = true;
    const x = queue[index];
    const criteria = Array.isArray(x.criteria) ? x.criteria.join('\n') : (x.criteria || 'Проверьте содержание, структуру и язык письма.');
    const btn = body.querySelector('[data-vpr="write"]'); if (btn) btn.disabled = true;
    const record = SP5_VPR_REVIEW.record('writing',[x],[],field.value);
    const saved = SP5_VPR_REVIEW.save(record);
    feedback('Проверьте письмо самостоятельно или с учителем.\n' + criteria + (saved ? '' : '\nНе удалось сохранить историю на устройстве.'), '');
  }
  function feedback(message, transcript) {
    const box = body.querySelector('#vpr-feedback');
    box.innerHTML = '<div class="vpr-feedback">' + esc(message) + (transcript ? '<details><summary>Текст записи</summary>' + esc(transcript) + '</details>' : '') + '</div>' +
      '<button type="button" class="vpr-primary" data-vpr="next">Далее</button>';
    const skip = body.querySelector('[data-vpr="skip"]'); if (skip) skip.disabled = true;
    box.querySelector('[data-vpr="next"]').focus();
  }
  function finish() {
    const correct = result.filter(x => x === true).length;
    const wrong = result.filter(x => x === false).length;
    render(header('Тренировка завершена', 'Правильно: ' + correct + '. Ошибок: ' + wrong + '. Пропущено или на самопроверке: ' + (result.length - correct - wrong) + '.') +
      '<div class="vpr-actions"><button type="button" data-vpr="home">Все разделы</button><button type="button" class="vpr-primary" data-vpr="retry">Повторить</button></div>');
  }
  document.addEventListener('sp5:vpr-open', open);
  document.addEventListener('sp5:vpr-history', historyView);
})();
