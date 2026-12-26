/* =====================================================================
   SPOTLIGHT 5 — mind map engine
   ===================================================================== */
(function () {
  'use strict';

  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const attr = esc;
  const icon = (name) => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const FORCE_STILL = /[?&]still=1/.test(window.location.search);
  const prefersReduced = () => FORCE_STILL || document.documentElement.dataset.economy === '1' || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const STORE = {
    get(key, fallback) {
      try { const v = localStorage.getItem(window.SP5_STUDENT ? SP5_STUDENT.localKey(key) : key); return v ? JSON.parse(v) : fallback; }
      catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(window.SP5_STUDENT ? SP5_STUDENT.localKey(key) : key, JSON.stringify(value)); if (window.SP5_STUDENT && key === "sp5.progress") SP5_STUDENT.saved("state:progress", value); } catch (e) { /* noop */ }
    }
  };

  /* ------------------------------ state ------------------------------ */
  const state = {
    focusId: null,
    panelLeafId: null,
    panelLesson: null,
    lessonCode: null,
    view: STORE.get('sp5.view', 'grid'),
    panelOpen: false,
    panelReturnFocus: null,
    cardsOpen: false,
    cardsReturnFocus: null,
    progress: new Set(STORE.get('sp5.progress', [])),
    cam: { x: 0, y: 0, s: 1, fx: 0, fy: 0, fs: 1, tx: 0, ty: 0, ts: 1, t0: null, dur: 0 },
    searchItems: [],
    searchIndex: -1,
    suppressClick: false,
    booted: false
  };

  const NODES = new Map();
  const LESSONS = new Map();
  const WRITINGS_KEY = 'sp5.writings';
  let ROOT = null;
  let MODULES = [];
  let TOTAL_LEAVES = 0;
  let raf = null;
  const activeNodes = new Set();
  let toastTimer = null;

  const stage = $('#stage');
  const world = $('#world');
  const nodesLayer = $('#nodes');
  const linksSvg = $('#links');
  const panel = $('#panel');
  const panelHead = $('#panelHead');
  const panelBody = $('#panelBody');
  const panelFoot = $('#panelFoot');
  const scrim = $('#scrim');
  const crumbs = $('#crumbs');
  const dock = $('#dock');
  const searchInput = $('#searchInput');
  const searchBox = $('#search');
  const searchResults = $('#searchResults');
  const mapHintText = $('#mapHintText');

  const SVGNS = 'http://www.w3.org/2000/svg';

  /* --------------------------- colors --------------------------- */
  function rgb(hex) {
    let h = String(hex).replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function applyColor(el, hex) {
    const [r, g, b] = rgb(hex);
    el.style.setProperty('--mc', hex);
    [['08', .08], ['10', .10], ['12', .12], ['14', .14], ['16', .16], ['18', .18],
     ['22', .22], ['25', .25], ['30', .30], ['35', .35], ['40', .40], ['45', .45],
     ['55', .55], ['60', .60]].forEach(([k, a]) => {
      el.style.setProperty('--mc-' + k, 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')');
    });
  }

  /* --------------------------- build tree --------------------------- */
  function addNode(cfg) {
    const n = Object.assign({
      id: '', type: 'leaf', title: '', ru: '', icon: '', color: '#8fa2ff',
      parent: null, children: [], moduleNode: null, branchNode: null, data: null,
      el: null, link: null, w: 0, h: 0,
      x: 0, y: 0, s: .55, o: 0,
      tx: 0, ty: 0, ts: 1, to: 0,
      fx: 0, fy: 0, fs: .55, fo: 0,
      t0: null, dur: 0, delay: 0, visible: false, isRoot: false
    }, cfg);
    NODES.set(n.id, n);
    return n;
  }

  function applyExtras() {
    const extras = window.SPOTLIGHT_EXTRAS;
    if (!extras) return;
    (window.SPOTLIGHT.modules || []).forEach(md => {
      (md.branches || []).forEach(bd => {
        (bd.leaves || []).forEach(lf => {
          const ex = extras[md.title + '|' + lf.title];
          if (!ex) return;
          const blocks = (lf.blocks || []).slice();
          const firstIsLead = blocks[0] && blocks[0].type === 'lead';
          if (ex.why) blocks.splice(firstIsLead ? 1 : 0, 0, { type: 'why', text: ex.why });
          if (ex.mistake) blocks.push({ type: 'mistake', wrong: ex.mistake.wrong, right: ex.mistake.right, note: ex.mistake.note || '' });
          lf.blocks = blocks;
        });
      });
    });
  }

  function buildLessons() {
    const source = window.SPOTLIGHT_LESSONS || {};
    const textSource = window.SPOTLIGHT_LESSON_TEXTS || {};
    MODULES.forEach(mod => {
      const defs = source[mod.data.title] || [];
      const texts = textSource[mod.data.title] || {};
      const all = moduleLeaves(mod);
      const list = defs.map(def => {
        const leaves = (def.topics || [])
          .map(title => all.find(lf => lf.title === title))
          .filter(Boolean);
        const readingLeaf = def.reading ? all.find(lf => lf.title === def.reading) || null : null;
        return Object.assign({}, def, {
          leaves: leaves,
          readingLeaf: readingLeaf,
          text: texts[def.code] || null
        });
      }).filter(def => def.leaves.length || def.readingLeaf || def.test || def.text);
      if (list.length) LESSONS.set(mod.id, list);
    });
  }

  function applyGrammarPractice() {
    const packs = window.SPOTLIGHT_GRAMMAR_BY_LEAF || {};
    const extra = window.SPOTLIGHT_GRAMMAR_BY_LEAF_EXTRA || {};
    (window.SPOTLIGHT.modules || []).forEach(md => {
      const byLeaf = packs[md.title];
      const extraByLeaf = extra[md.title] || {};
      if (!byLeaf && !Object.keys(extraByLeaf).length) return;
      (md.branches || []).forEach(bd => {
        (bd.leaves || []).forEach(lf => {
          const items = (byLeaf && byLeaf[lf.title]) || extraByLeaf[lf.title];
          if (!items || !items.length) return;
          lf.blocks = (lf.blocks || []).concat([{
            type: 'choice',
            title: 'Грамматический тренажёр',
            intro: 'Задания только по этому правилу. Выбирай ответ и проверяй себя.',
            items: items
          }]);
        });
      });
    });
  }

  function stripUncheckableTasks() {
    (window.SPOTLIGHT.modules || []).forEach(md => {
      (md.branches || []).forEach(bd => {
        (bd.leaves || []).forEach(lf => {
          lf.blocks = (lf.blocks || []).filter(b => b && b.type !== 'task');
        });
      });
    });
  }

  function stripRussianNotes() {
    (window.SPOTLIGHT.modules || []).forEach(md => {
      (md.branches || []).forEach(bd => {
        (bd.leaves || []).forEach(lf => {
          lf.blocks = (lf.blocks || []).filter(b => !b || b.type !== 'note');
        });
      });
    });
  }

  function removeEmptyLeaves() {
    (window.SPOTLIGHT.modules || []).forEach(md => {
      (md.branches || []).forEach(bd => {
        bd.leaves = (bd.leaves || []).filter(lf => (lf.blocks || []).length > 0);
      });
    });
  }

  function applySpeakingTasks() {
    (window.SPOTLIGHT.modules || []).forEach((md, mi) => {
      (md.branches || []).forEach((bd, bi) => {
        if (!/^(Speaking|First phrases)$/i.test(bd.title || '')) return;
        (bd.leaves || []).forEach((lf, li) => {
          let count = 0;
          (lf.blocks || []).forEach(b => {
            if (b.type === 'phrase') (b.items || []).forEach(p => {
              if (p && p[0] && /[A-Za-z]/.test(String(p[0]))) count += 1;
            });
          });
          if (!count) return;
          lf.blocks.unshift({
            type: 'speaking',
            title: 'Задание на говорение',
            count: count,
            leafId: 'm' + mi + 'b' + bi + 'l' + li
          });
        });
      });
    });
  }

  function applyStudyTips() {
    const tips = window.SPOTLIGHT_STUDY_TIPS || {};
    Object.keys(tips).forEach(function (id) {
      const m = /^m(\d+)b(\d+)l(\d+)$/.exec(id);
      if (!m) return;
      const md = (window.SPOTLIGHT.modules || [])[+m[1]];
      const bd = md && (md.branches || [])[+m[2]];
      const lf = bd && (bd.leaves || [])[+m[3]];
      if (lf) lf.blocks = (lf.blocks || []).concat(tips[id]);
    });
  }

  function applyMiniGames() {
    const packs = window.SPOTLIGHT_MINI_GAMES || {};
    (window.SPOTLIGHT.modules || []).forEach(md => {
      const byLeaf = packs[md.title];
      if (!byLeaf) return;
      const blocks = [];
      Object.keys(byLeaf).forEach(function (key) {
        (byLeaf[key] || []).forEach(function (block) {
          block.__arenaModule = md.title;
          blocks.push(block);
        });
      });
      if (!blocks.length) return;
      md.branches = md.branches || [];
      md.branches.push({
        title: 'Мини-игры',
        ru: 'Игры для повторения слов и фраз',
        icon: '🎮',
        leaves: [{
          title: 'Мини-игры',
          ru: 'Найди пары и собери фразы',
          blocks: blocks
        }]
      });
    });
  }

  function applyReadingExtra() {
    const extra = window.SPOTLIGHT_READING_EXTRA || {};
    (window.SPOTLIGHT.modules || []).forEach((md, mi) => {
      (md.branches || []).forEach((bd, bi) => {
        (bd.leaves || []).forEach((lf, li) => {
          const items = extra['m' + mi + 'b' + bi + 'l' + li];
          const block = (lf.blocks || []).find(b => b.type === 'choice' && b.title === 'Понял ли ты текст?');
          if (items && block) block.items = (block.items || []).concat(items);
        });
      });
    });
  }

  function applyWritingBlocks() {
    (window.SPOTLIGHT.modules || []).forEach((md, mi) => {
      (md.branches || []).forEach((bd) => {
        (bd.leaves || []).forEach((lf) => {
          const blocks = lf.blocks || [];
          const promptBlocks = blocks.filter(b => b.type === 'task' && /Письменное задание/.test(b.title || ''));
          const modelBlocks = blocks.filter(b => b.type === 'task' && /Сверься с образцом/.test(b.title || ''));
          if (!promptBlocks.length) return;
          const prompts = [];
          const models = [];
          promptBlocks.forEach(b => (b.items || []).forEach(it => { if (it && it.q) prompts.push(it.q); }));
          modelBlocks.forEach(b => (b.items || []).forEach(it => { if (it && it.a) models.push(it.a); }));
          if (!prompts.length) return;
          const key = md.title + '|leaf|' + lf.title;
          const saved = readWritings()[key];
          const writeBlock = {
            type: 'write',
            title: 'Мини-письмо',
            prompt: prompts.join(' '),
            model: models.join(' '),
            draft: saved && saved.text ? saved.text : '',
            writeKey: key,
            modId: 'm' + mi,
            module: md.title,
            lessonCode: 'W' + mi,
            lessonTitle: lf.title
          };
          const writingFix = (window.SPOTLIGHT_WRITING_FIXES || {})[key];
          if (writingFix) writeBlock.model = writingFix;
          const out = [];
          let inserted = false;
          blocks.forEach(b => {
            if (b.type === 'task' && /Письменное задание|Сверься с образцом/.test(b.title || '')) {
              if (!inserted) { out.push(writeBlock); inserted = true; }
              return;
            }
            out.push(b);
          });
          lf.blocks = out;
        });
      });
    });
  }

  function supplementalCount(blocks) {
    let n = 0;
    (blocks || []).forEach(b => {
      if (b.type === 'choice' || b.type === 'gap' || b.type === 'task') n += (b.items || []).length;
    });
    return n;
  }

  function uniquePairs(list) {
    const seen = new Set();
    const out = [];
    (list || []).forEach(item => {
      if (!item || !item[0] || !item[1]) return;
      const key = String(item[0]).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    });
    return out;
  }

  function optionKey(value) {
    const key = String(value || '').toLowerCase()
      .replace(/\([^)]*\)/g, '')
      .replace(/[!?.,;:"'«»\s-]+/g, ' ')
      .trim();
    if (key === 'который час' || key === 'сколько времени') return 'time-question';
    return key;
  }

  function scopedOptions(correct, pool) {
    const variants = [];
    const seen = new Set([optionKey(correct)]);
    (pool || []).forEach(value => {
      const text = String(value);
      const key = optionKey(text);
      if (seen.has(key)) return;
      seen.add(key);
      variants.push(text);
    });
    const picked = shuffle(variants).slice(0, 3);
    if (!picked.length) return null;
    const options = shuffle([correct].concat(picked));
    return { options: options, correct: options.indexOf(correct) };
  }

  function makeSupplementalPractice(leaf, mod, limit) {
    const leafWords = [];
    const phrases = [];
    (leaf.blocks || []).forEach(b => {
      if (b.type === 'words') (b.items || []).forEach(w => { if (w && w[0] && w[1]) leafWords.push(w); });
      if (b.type === 'phrase') (b.items || []).forEach(p => { if (p && p[0] && p[1]) phrases.push(p); });
    });
    const words = uniquePairs(leafWords);
    const uniquePhrases = uniquePairs(phrases).filter(p => /[A-Za-z]/.test(String(p[0])));
    const wordPool = words.map(w => w[1]);
    const phrasePool = uniquePhrases.map(p => p[1]).concat(wordPool);
    const usedQ = new Set();
    const items = [];

    const addWord = (w) => {
      if (items.length >= limit) return;
      const q = 'Как переводится «' + w[0] + '»?';
      if (usedQ.has(q)) return;
      const pack = scopedOptions(String(w[1]), wordPool);
      if (!pack) return;
      usedQ.add(q);
      items.push({ q: q, options: pack.options, correct: pack.correct, explain: w[0] + ' — ' + w[1] });
    };

    const addPhrase = (p) => {
      if (items.length >= limit) return;
      const q = 'Что значит «' + p[0] + '»?';
      if (usedQ.has(q)) return;
      const pack = scopedOptions(String(p[1]), phrasePool);
      if (!pack) return;
      usedQ.add(q);
      items.push({ q: q, options: pack.options, correct: pack.correct, explain: p[0] + ' — ' + p[1] });
    };

    words.slice(0, 6).forEach(addWord);
    uniquePhrases.slice(0, 3).forEach(addPhrase);
    words.slice(6).forEach(addWord);
    uniquePhrases.slice(3).forEach(addPhrase);
    return items.slice(0, limit);
  }

  function makeNumbersPractice() {
    return {
      type: 'gap',
      title: 'Числа: написание и цифры',
      intro: 'Впиши английское слово или число цифрами. Проверка сразу покажет, верно ли написано.',
      items: [
        { q: 'Напиши по-английски число 3: ______.', answer: 'three', hint: '3' },
        { q: 'Напиши цифрами число twelve: ______.', answer: '12', hint: 'двенадцать' },
        { q: 'Напиши по-английски число 7: ______.', answer: 'seven', hint: '7' },
        { q: 'Напиши цифрами число fifteen: ______.', answer: '15', hint: 'пятнадцать' },
        { q: 'Напиши по-английски число 20: ______.', answer: 'twenty', hint: '20' },
        { q: 'Напиши цифрами число eighteen: ______.', answer: '18', hint: 'восемнадцать' },
        { q: 'Напиши по-английски число 11: ______.', answer: 'eleven', hint: '11' },
        { q: 'Напиши цифрами число thirteen: ______.', answer: '13', hint: 'тринадцать' },
        { q: 'Напиши по-английски число 5: ______.', answer: 'five', hint: '5' },
        { q: 'Напиши цифрами число two: ______.', answer: '2', hint: 'два' }
      ]
    };
  }

  function makeSpellingPractice(leaf, limit) {
    const raw = [];
    (leaf.blocks || []).forEach(b => {
      if (b.type === 'words') (b.items || []).forEach(w => { if (w && w[0] && w[1]) raw.push(w); });
    });
    const words = uniquePairs(raw);
    if (!words.length || limit < 1) return null;
    return {
      type: 'gap',
      title: 'Напиши слова по-английски',
      intro: 'Вспомни слово и впиши его. Регистр и лишние пробелы не важны.',
      items: words.slice(0, limit).map(w => ({
        q: 'Напиши по-английски: «' + String(w[1]).replace(/<[^>]+>/g, '') + '». Ответ: ______.',
        answer: String(w[0]),
        accepted: spellingVariants(w[0]),
        hint: 'Первая буква: ' + String(w[0]).charAt(0) + '.'
      }))
    };
  }

  function spellingVariants(answer) {
    const raw = String(answer || '').trim();
    const parts = raw.split(/\s*[—–\/|]\s*/).map(s => s.trim()).filter(Boolean);
    const out = [raw].concat(parts);
    parts.forEach(part => {
      if (/^the\s+/i.test(part)) out.push(part.replace(/^the\s+/i, ''));
    });
    const seen = new Set();
    return out.filter(part => {
      const key = normalizeAnswer(part);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function applySupplementalPractice() {
    (window.SPOTLIGHT.modules || []).forEach((md, mi) => {
      const mod = MODULES[mi];
      if (!mod) return;
      (md.branches || []).forEach(bd => {
        (bd.leaves || []).forEach(lf => {
          if (lf.title === 'Alphabet') return;
          if (md.title === 'Starter' && lf.title === 'Numbers 1–20') {
            lf.blocks = (lf.blocks || []).concat([makeNumbersPractice()]);
            return;
          }
          const auto = supplementalCount(lf.blocks);
          if (auto >= 8) return;
          const items = makeSupplementalPractice(lf, mod, Math.min(5, 8 - auto));
          if (items.length) {
            lf.blocks = (lf.blocks || []).concat([{
              type: 'choice',
              title: 'Дополнительная практика',
              intro: 'Задания только по словам и фразам этого раздела.',
              items: items
            }]);
          }
          const after = supplementalCount(lf.blocks);
          if (after < 9) {
            const spelling = makeSpellingPractice(lf, Math.min(3, 9 - after));
            if (spelling) lf.blocks = (lf.blocks || []).concat([spelling]);
          }
        });
      });
    });
  }

  const MAP_SHORT = {
    'My home, my castle': 'My home',
    'In all weathers': 'Weather',
    'Round the clock': 'Daily routine',
    'Modern living': 'Shopping'
  };

  function buildTree() {
    ROOT = addNode({
      id: 'root', type: 'root', title: 'Spotlight 5', ru: 'Английский язык · 5 класс',
      isRoot: true, color: '#8fa2ff'
    });

    (window.SPOTLIGHT.modules || []).forEach((md, mi) => {
      const modId = 'm' + mi;
      const mod = addNode({
        id: modId, type: 'module', title: md.title, mapTitle: MAP_SHORT[md.title] || md.title, ru: md.ru, icon: md.icon,
        color: md.color, data: md, parent: ROOT,
        badge: md.badge || String(mi), kind: md.kind || 'module',
        label: md.kind === 'start' ? 'Старт' : (md.kind === 'exam' ? 'Повторение' : 'Модуль ' + (md.badge || mi))
      });
      ROOT.children.push(mod);
      MODULES.push(mod);

      (md.branches || []).forEach((bd, bi) => {
        const br = addNode({
          id: modId + 'b' + bi, type: 'branch', title: bd.title, ru: bd.ru,
          icon: bd.icon, color: md.color, data: bd, parent: mod,
          moduleNode: mod, badge: ''
        });
        mod.children.push(br);

        (bd.leaves || []).forEach((lf, li) => {
          const leaf = addNode({
            id: modId + 'b' + bi + 'l' + li, type: 'leaf', title: lf.title, ru: lf.ru,
            color: md.color, data: lf, parent: br, moduleNode: mod, branchNode: br
          });
          br.children.push(leaf);
          const counts = countWords(lf);
          leaf.wordsCount = counts.words;
          leaf.phrasesCount = counts.phrases;
          TOTAL_LEAVES++;
        });
        br.count = br.children.length;
      });
      mod.count = mod.children.reduce((s, b) => s + b.children.length, 0);
    });
    const exam = addNode({
      id: 'vpr', type: 'module', title: 'ВПР', mapTitle: 'ВПР',
      ru: 'Подготовка по английскому', icon: icon('grid'),
      color: '#e1a65c', data: { title: 'ВПР' }, parent: ROOT, badge: 'ВПР',
      kind: 'vpr', label: 'Тренажёр', count: 4
    });
    ROOT.children.push(exam);
    MODULES.push(exam);
  }

  function openVpr() {
    document.dispatchEvent(new CustomEvent('sp5:vpr-open'));
  }

  function countWords(leaf) {
    let words = 0, phrases = 0;
    (leaf.blocks || []).forEach(b => {
      if (b.type === 'words') words += (b.items || []).length;
      if (b.type === 'phrase') phrases += (b.items || []).length;
    });
    return { words: words, phrases: phrases };
  }

  /* --------------------------- mount DOM --------------------------- */
  function mountAll() {
    const nodeBatch = document.createDocumentFragment();
    const linkBatch = document.createDocumentFragment();
    mountRoot(ROOT, nodeBatch);
    NODES.forEach(n => { if (n !== ROOT) mountNode(n, nodeBatch); });
    NODES.forEach(n => { if (n.parent) mountLink(n, linkBatch); });
    nodesLayer.insertBefore(nodeBatch, nodesLayer.firstChild);
    linksSvg.appendChild(linkBatch);
    NODES.forEach(n => {
      if (n === ROOT) return;
      n.w = n.el.offsetWidth || 200;
      n.h = n.el.offsetHeight || 46;
    });
    updateRootMeta();
  }

  function mountRoot(n, target) {
    const el = document.createElement('div');
    el.className = 'node';
    el.dataset.type = 'root';
    el.dataset.id = n.id;
    el.style.visibility = 'hidden';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Центр карты: Spotlight 5, английский язык, 5 класс');
    el.innerHTML =
      '<div class="root-ring"></div><div class="root-orbit o1"></div><div class="root-orbit o2"></div>' +
      '<div class="root-card">' +
        '<div class="root-kicker">Английский язык · 5 класс</div>' +
        '<div class="root-word">SPOTLIGHT</div>' +
        '<div class="root-five">5</div>' +
        '<div class="root-meta" id="rootMeta">12 разделов · 0 тем</div>' +
      '</div>';
    target.appendChild(el);
    n.el = el;
    n.w = 300; n.h = 300;
  }

  function updateRootMeta() {
    const meta = $('#rootMeta');
    if (meta) meta.innerHTML = '<b>' + MODULES.length + '</b> разделов · <b>' + totalLessons() + '</b> уроков · <b>' + TOTAL_LEAVES + '</b> тем';
    const sub = $('.mh-sub');
    if (sub) sub.innerHTML = '<b>' + MODULES.length + '</b> разделов · <b>' + totalLessons() + '</b> уроков · <b>' + TOTAL_LEAVES + '</b> тем';
  }

  function mountNode(n, target) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'node';
    el.dataset.type = n.type;
    el.dataset.id = n.id;
    el.tabIndex = -1;
    el.style.pointerEvents = 'none';
    el.style.visibility = 'hidden';
    applyColor(el, n.color);

    if (n.type === 'module') {
      const lessonCount = (LESSONS.get(n.id) || []).length;
      el.innerHTML =
        '<span class="node-card">' +
          '<span class="node-icon">' + n.icon + '</span>' +
          '<span class="node-copy">' +
            '<span class="node-module-label">' + esc(n.label) + '</span>' +
            '<span class="node-title">' + esc(n.mapTitle || n.title) + '</span>' +
            '<span class="node-ru">' + esc(n.ru) + '</span>' +
            (lessonCount ? '<span class="node-lessons">' + lessonCount + ' ' + (lessonCount === 1 ? 'урок' : lessonCount < 5 ? 'урока' : 'уроков') + '</span>' : '') +
          '</span>' +
          '<span class="node-count">' + n.count + '</span>' +
          '<span class="node-progress" style="--p:0%"></span>' +
        '</span>';
      el.setAttribute('aria-label', n.label + ': ' + n.title + ' — ' + n.ru + ', уроков: ' + lessonCount + ', тем: ' + n.count);
    } else if (n.type === 'branch') {
      const preview = n.children.length ? n.children[0].title : '';
      el.innerHTML =
        '<span class="node-card">' +
          '<span class="node-icon">' + (n.icon || '•') + '</span>' +
          '<span class="node-copy">' +
            '<span class="node-title">' + esc(n.title) + '</span>' +
            '<span class="node-ru">' + esc(n.ru) + '</span>' +
            '<span class="node-leaves">' + esc(preview) + '</span>' +
          '</span>' +
          '<span class="node-count">' + n.count + '</span>' +
        '</span>';
      el.setAttribute('aria-label', n.title + ' — ' + n.ru + ', тем: ' + n.count);
    } else {
      el.innerHTML =
        '<span class="node-card">' +
          '<span class="node-dot"></span>' +
          '<span class="node-title">' + esc(n.title) + '</span>' +
          '<span class="node-tick">' + icon('check') + '</span>' +
        '</span>';
      el.setAttribute('aria-label', n.title + ' — ' + n.ru);
      if (state.progress.has(n.id)) el.classList.add('is-studied');
    }

    target.appendChild(el);
    n.el = el;

    el.addEventListener('click', (e) => {
      if (state.suppressClick) return;
      e.stopPropagation();
      onNodeClick(n);
    });
    el.addEventListener('pointerenter', () => setLinkActive(n, true));
    el.addEventListener('pointerleave', () => setLinkActive(n, false));
  }

  function setLinkActive(n, on) {
    if (!n.link) return;
    n.link.classList.toggle('is-active', on);
  }

  function mountLink(child, target) {
    const parent = child.parent;
    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'link');
    const halo = document.createElementNS(SVGNS, 'path');
    halo.setAttribute('class', 'link-halo');
    halo.setAttribute('stroke', child.color);
    const core = document.createElementNS(SVGNS, 'path');
    core.setAttribute('class', 'link-core');
    core.setAttribute('stroke', child.color);
    g.appendChild(halo);
    g.appendChild(core);
    target.appendChild(g);
    child.link = g;
    child.linkHalo = halo;
    child.linkCore = core;
    g.style.opacity = '0';
    updateLink(child);
  }

  function updateLink(n) {
    if (!n.link || !n.parent) return;
    const p = n.parent, c = n;
    const dx = c.x - p.x, dy = c.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const mx = (p.x + c.x) / 2, my = (p.y + c.y) / 2;
    const bow = Math.min(110, len * 0.085);
    const cx = mx - (dy / len) * bow;
    const cy = my + (dx / len) * bow;
    const d = 'M ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) +
      ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) +
      ' ' + c.x.toFixed(1) + ' ' + c.y.toFixed(1);
    n.linkHalo.setAttribute('d', d);
    n.linkCore.setAttribute('d', d);
  }

  /* --------------------------- layout --------------------------- */
  function overviewRadii() {
    const vw = stage.clientWidth || window.innerWidth;
    const vh = stage.clientHeight || window.innerHeight;
    const ry = clamp(vh * 0.40, 270, 420);
    let rx = clamp(vw * 0.42, 450, 720);
    rx = Math.max(rx, ry * 1.25);
    return { rx: rx, ry: ry };
  }

  let cachedRing = null;
  function ellipseRing(n, rx, ry) {
    if (cachedRing && cachedRing.n === n && cachedRing.rx === rx && cachedRing.ry === ry) return cachedRing.points;
    const steps = 1440;
    const pts = [{ x: 0, y: -ry, acc: 0 }];
    let total = 0;
    let prevX = 0, prevY = -ry;
    for (let i = 1; i <= steps; i++) {
      const t = -Math.PI / 2 + (i / steps) * Math.PI * 2;
      const x = Math.cos(t) * rx, y = Math.sin(t) * ry;
      total += Math.hypot(x - prevX, y - prevY);
      pts.push({ x: x, y: y, acc: total });
      prevX = x; prevY = y;
    }
    const out = [];
    let j = 1;
    for (let k = 0; k < n; k++) {
      const target = (total * k) / n;
      while (j < pts.length - 1 && pts[j].acc < target) j++;
      const a = pts[j - 1], b = pts[j];
      const span = b.acc - a.acc || 1;
      const f = (target - a.acc) / span;
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    }
    cachedRing = { n: n, rx: rx, ry: ry, points: out };
    return out;
  }

  // Expand the ring until the actual card rectangles have enough clearance.
  // The centre stays fixed and every child keeps its order around the ring.
  function separatedRing(focus, kids, rx, ry, centerScale) {
    const pts = ellipseRing(kids.length, rx, ry);
    const boxes = [{ x: 0, y: 0, w: focus.w * centerScale, h: focus.h * centerScale }];
    kids.forEach((n, i) => boxes.push({ x: pts[i].x, y: pts[i].y, w: n.w, h: n.h }));
    let factor = 1;
    const gap = 24;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
        const needX = (a.w + b.w) / 2 + gap;
        const needY = (a.h + b.h) / 2 + gap;
        // Separation on either axis is sufficient.
        const ratio = Math.min(dx > 0.001 ? needX / dx : Infinity,
                               dy > 0.001 ? needY / dy : Infinity);
        if (Number.isFinite(ratio)) factor = Math.max(factor, ratio);
      }
    }
    return pts.map(p => ({ x: p.x * factor, y: p.y * factor }));
  }

  function computeLayout(focus) {
    const result = new Map();
    const centerScale = focus.type === 'root' ? 1 : 1.14;
    result.set(focus.id, { x: 0, y: 0, s: centerScale });
    const kids = focus.children;
    if (!kids.length) return result;

    const mobile = window.innerWidth < 820;
    if (mobile && focus.type !== 'root') {
      const gap = focus.type === 'module' ? 86 : 76;
      const total = (kids.length - 1) * gap;
      const topY = -total / 2 - 66;
      result.set(focus.id, { x: 0, y: topY, s: 1.06 });
      kids.forEach((c, i) => result.set(c.id, { x: 0, y: -total / 2 + i * gap, s: 1 }));
      return result;
    }

    const radii = focus.type === 'root' ? overviewRadii() :
      { rx: focus.type === 'module' ? 300 : 280, ry: focus.type === 'module' ? 300 : 280 };
    const pts = separatedRing(focus, kids, radii.rx, radii.ry, centerScale);
    kids.forEach((c, i) => result.set(c.id, { x: pts[i].x, y: pts[i].y, s: 1 }));
    return result;
  }

  /* --------------------------- animation --------------------------- */
  function applyNode(n) {
    n.el.style.transform = 'translate3d(' + n.x.toFixed(2) + 'px,' + n.y.toFixed(2) + 'px,0) translate(-50%,-50%) scale(' + n.s.toFixed(4) + ')';
    n.el.style.opacity = n.o.toFixed(3);
  }

  function tweenNode(n, now, dur, delay) {
    n.fx = n.x; n.fy = n.y; n.fs = n.s; n.fo = n.o;
    n.t0 = now + (delay || 0);
    n.dur = Math.max(1, dur);
    n.delay = delay || 0;
    if (dur <= 0) {
      n.x = n.tx; n.y = n.ty; n.s = n.ts; n.o = n.to;
      applyNode(n);
      n.el.style.visibility = n.to > 0 ? 'visible' : 'hidden';
      n.t0 = null;
      activeNodes.delete(n);
    } else {
      activeNodes.add(n);
    }
    startLoop();
  }

  function applyCam() {
    const c = state.cam;
    world.style.transform = 'translate3d(' + c.x.toFixed(2) + 'px,' + c.y.toFixed(2) + 'px,0) scale(' + c.s.toFixed(4) + ')';
  }

  function tweenCam(target, dur) {
    const c = state.cam;
    if (dur <= 0 || prefersReduced()) {
      c.x = target.x; c.y = target.y; c.s = target.s;
      c.t0 = null;
      applyCam();
      return;
    }
    c.fx = c.x; c.fy = c.y; c.fs = c.s;
    c.tx = target.x; c.ty = target.y; c.ts = target.s;
    c.t0 = performance.now();
    c.dur = dur;
    startLoop();
  }

  function setCam(x, y, s) {
    const c = state.cam;
    c.x = x; c.y = y; c.s = s;
    c.t0 = null;
    applyCam();
  }

  function startLoop() {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    let alive = false;
    const movingLinks = new Set();

    activeNodes.forEach(n => {
      if (n.t0 != null) {
        if (n.link) movingLinks.add(n);
        n.children.forEach(child => { if (child.link) movingLinks.add(child); });
        if (now < n.t0) { alive = true; return; }
        const p = Math.min(1, (now - n.t0) / n.dur);
        const e = easeOut(p);
        n.x = n.fx + (n.tx - n.fx) * e;
        n.y = n.fy + (n.ty - n.fy) * e;
        n.s = n.fs + (n.ts - n.fs) * e;
        n.o = n.fo + (n.to - n.fo) * e;
        applyNode(n);
        if (p < 1) {
          alive = true;
        } else {
          n.t0 = null;
          activeNodes.delete(n);
          if (n.to === 0) n.el.style.visibility = 'hidden';
        }
      }
    });

    movingLinks.forEach(n => {
      if (n.link && n.parent) {
        updateLink(n);
        n.link.style.opacity = (Math.min(n.o, n.parent.o)).toFixed(3);
      }
    });

    const c = state.cam;
    if (c.t0 != null) {
      const p = Math.min(1, (now - c.t0) / c.dur);
      const e = easeInOut(p);
      c.x = c.fx + (c.tx - c.fx) * e;
      c.y = c.fy + (c.ty - c.fy) * e;
      c.s = c.fs + (c.ts - c.fs) * e;
      applyCam();
      if (p < 1) alive = true; else c.t0 = null;
    }

    raf = alive ? requestAnimationFrame(tick) : null;
  }

  /* --------------------------- fit camera --------------------------- */
  function fitCamera(dur) {
    const vis = [];
    NODES.forEach(n => { if (n.visible) vis.push(n); });
    if (!vis.length) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    vis.forEach(n => {
      const w = n.w * n.ts, h = n.h * n.ts;
      minX = Math.min(minX, n.tx - w / 2); maxX = Math.max(maxX, n.tx + w / 2);
      minY = Math.min(minY, n.ty - h / 2); maxY = Math.max(maxY, n.ty + h / 2);
    });

    const vw = window.innerWidth, vh = window.innerHeight;
    const mobile = vw < 820;
    const panelW = state.panelOpen && vw > 820 ? 492 : 0;
    const rail = $('#lessonRail');
    const railH = rail && !rail.hidden ? rail.offsetHeight + 10 : 0;
    const availW = Math.max(160, vw - panelW - (mobile ? 40 : 150));
    const availH = Math.max(160, vh - (mobile ? 170 : 205) - railH);
    let s = Math.min(availW / (maxX - minX), availH / (maxY - minY));
    s = clamp(s, .18, 1.3);

    const screenX = (vw - panelW) / 2;
    const screenY = (vh + (mobile ? 44 : 70) + railH) / 2;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const target = { x: screenX - cx * s, y: screenY - cy * s, s: s };
    tweenCam(target, dur == null ? 800 : dur);
  }

  function zoomAt(px, py, factor) {
    const c = state.cam;
    const s0 = c.s;
    const s1 = clamp(s0 * factor, .18, 2.4);
    if (Math.abs(s1 - s0) < .0001) return;
    const x1 = px - (px - c.x) * (s1 / s0);
    const y1 = py - (py - c.y) * (s1 / s0);
    setCam(x1, y1, s1);
  }

  function zoomCenter(factor) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const panelW = state.panelOpen && vw > 820 ? 492 : 0;
    zoomAt((vw - panelW) / 2, vh / 2, factor);
  }

  /* --------------------------- focus --------------------------- */
  function applyFocus(id, opts) {
    if (id === 'vpr') { openVpr(); return; }
    opts = opts || {};
    if (!mapReady) finishMapBoot(true);
    const focus = id ? NODES.get(id) : ROOT;
    if (!focus) return;

    const layout = computeLayout(focus);
    const vis = new Set(layout.keys());
    const now = performance.now();
    const reduced = prefersReduced();

    state.focusId = id || null;
    $$('.link.is-active', linksSvg).forEach(g => g.classList.remove('is-active'));

    NODES.forEach(n => {
      const isVis = vis.has(n.id);
      const p = isVis ? layout.get(n.id) : null;

      n.el.style.pointerEvents = isVis && n.type !== 'root' ? 'auto' : 'none';
      if (n.type !== 'root') {
        n.el.tabIndex = isVis ? 0 : -1;
        n.el.setAttribute('aria-hidden', isVis ? 'false' : 'true');
      }

      if (isVis) {
        n.el.style.visibility = 'visible';
        if (!n.visible) {
          n.x = 0; n.y = 0; n.s = n.type === 'root' ? .9 : .5; n.o = 0;
          applyNode(n);
        }
        n.tx = p.x; n.ty = p.y; n.ts = p.s; n.to = 1;
        n.visible = true;
        let delay = 0;
        if (n.id !== focus.id) {
          const idx = focus.children.indexOf(n);
          delay = reduced ? 0 : 70 + Math.max(0, idx) * 44;
        }
        tweenNode(n, now, reduced ? 0 : 720, delay);
      } else {
        if (n.visible) {
          n.tx = 0; n.ty = 0; n.ts = .3; n.to = 0;
          tweenNode(n, now, reduced ? 0 : 380, 0);
        }
        n.visible = false;
      }
      n.el.classList.toggle('is-center', n.id === focus.id && n.type !== 'root');
    });

    // With animations disabled, no animation frame will update the SVG links.
    if (reduced) NODES.forEach(n => {
      if (!n.link || !n.parent) return;
      updateLink(n);
      n.link.style.opacity = Math.min(n.o, n.parent.o).toFixed(3);
    });

    updateDeco(focus);
    updateMobileHome();

    if (!opts.keepPanel) closePanel({ silent: true });
    updateCrumbs();
    updateDock();
    updateHint();
    updateLessonRail();
    requestAnimationFrame(() => fitCamera(reduced ? 0 : 850));
    startLoop();
  }

  function updateDeco(focus) {
    const deco = $('#deco');
    if (!deco) return;
    if (focus.type !== 'root') {
      deco.style.opacity = '0';
      return;
    }
    const r = overviewRadii();
    const o1 = $('#orbit1'), o2 = $('#orbit2');
    if (o1) { o1.setAttribute('rx', r.rx); o1.setAttribute('ry', r.ry); }
    if (o2) { o2.setAttribute('rx', r.rx * .58); o2.setAttribute('ry', r.ry * .58); }
    deco.style.opacity = '1';
  }

  function onNodeClick(n) {
    if (n.kind === 'vpr') { openVpr(); return; }
    if (n.type === 'module') {
      if (state.focusId === n.id) { goUp(); } else { applyFocus(n.id); }
    } else if (n.type === 'branch') {
      if (state.focusId === n.id) { goUp(); } else { applyFocus(n.id); }
    } else if (n.type === 'leaf') {
      openLeaf(n.id);
    }
  }

  function goUp() {
    if (!state.focusId) return;
    const n = NODES.get(state.focusId);
    if (n && n.type === 'branch') applyFocus(n.parent.id);
    else applyFocus(null);
  }

  /* =====================================================================
     UI: crumbs, dock, hint
     ===================================================================== */
  function tint(hex, a) {
    const c = rgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  function updateCrumbs() {
    if (!state.focusId) {
      crumbs.classList.remove('is-visible');
      crumbs.innerHTML = '';
      return;
    }
    const n = NODES.get(state.focusId);
    const mod = n.type === 'module' ? n : n.moduleNode;
    const parts = [];
    parts.push('<button class="crumb" type="button" data-crumb="root">' + icon('grid') + '<span>Вся карта</span></button>');
    if (n.type === 'branch') {
      parts.push('<span class="crumb-sep">›</span>');
      parts.push('<button class="crumb" type="button" data-crumb="' + mod.id + '" style="--mc:' + mod.color + '"><span class="dot"></span><span>' + esc(mod.label + ' · ' + mod.title) + '</span></button>');
      parts.push('<span class="crumb-sep">›</span>');
      parts.push('<span class="crumb is-current" style="--mc:' + mod.color + '"><span>' + esc(n.title) + '</span></span>');
    } else {
      parts.push('<span class="crumb-sep">›</span>');
      parts.push('<span class="crumb is-current" style="--mc:' + mod.color + '"><span class="dot"></span><span>' + esc(mod.label + ' · ' + mod.title) + '</span></span>');
    }
    crumbs.innerHTML = parts.join('');
    crumbs.classList.add('is-visible');
  }

  function buildMobileHome() {
    const grid = $('#mhGrid');
    if (!grid) return;
    const sub = $('.mh-sub');
    if (sub) sub.innerHTML = '<b>' + MODULES.length + '</b> разделов · <b>' + totalLessons() + '</b> уроков · <b>' + TOTAL_LEAVES + '</b> тем';
    grid.innerHTML = '';
    MODULES.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mh-card';
      b.dataset.mh = m.id;
      applyColor(b, m.color);
      const lessonCount = (LESSONS.get(m.id) || []).length;
      const meta = m.kind === 'vpr' ? '4 категории заданий' : m.kind === 'exam'
        ? 'Итоговый тест · ' + m.count + ' тем'
        : lessonCount + ' ' + (lessonCount === 1 ? 'урок' : lessonCount < 5 ? 'урока' : 'уроков') + ' · ' + m.count + ' тем';
      b.innerHTML =
        '<span class="mh-num">' + esc(m.badge) + '</span>' +
        '<span class="mh-icon">' + m.icon + '</span>' +
        '<span class="mh-module-label">' + esc(m.label) + '</span>' +
        '<span class="mh-title">' + esc(m.title) + '</span>' +
        '<span class="mh-ru">' + esc(m.ru) + '</span>' +
        '<span class="mh-meta">' + meta + '</span>' +
        '<i class="mh-bar"></i>';
      b.setAttribute('aria-label', m.label + ': ' + m.title + ' — ' + m.ru + ', ' + lessonCount + ' уроков, ' + m.count + ' тем');
      grid.appendChild(b);
    });
  }

  function updateMobileHome() {
    const mobile = window.innerWidth < 820;
    const show = !state.focusId && (mobile || state.view === 'grid');
    document.body.classList.toggle('is-mobile-home', show);
    const stage = document.getElementById('stage');
    if (stage) stage.inert = show;
    updateViewButton();
  }

  function updateViewButton() {
    const btn = $('#viewBtn');
    if (!btn) return;
    const label = btn.querySelector('span');
    const grid = state.view !== 'grid';
    if (label) label.textContent = grid ? 'Сетка' : 'Карта';
    btn.setAttribute('aria-label', grid ? 'Показать сетку модулей' : 'Показать карту');
    btn.setAttribute('aria-pressed', state.view === 'grid' ? 'true' : 'false');
  }

  function setView(view) {
    state.view = view === 'map' ? 'map' : 'grid';
    STORE.set('sp5.view', state.view);
    if (state.focusId) applyFocus(null);
    else if (state.view === 'map' && window.innerWidth >= 820 && !mapReady) finishMapBoot();
    else updateMobileHome();
    updateViewButton();
  }

  function buildDock() {
    dock.innerHTML = '';
    const home = document.createElement('button');
    home.type = 'button';
    home.className = 'dock-home';
    home.dataset.dock = 'root';
    home.title = 'Вся карта';
    home.setAttribute('aria-label', 'Вся карта');
    home.innerHTML = icon('grid');
    dock.appendChild(home);

    const sep = document.createElement('span');
    sep.className = 'dock-sep';
    dock.appendChild(sep);

    MODULES.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dock-item';
      b.dataset.dock = m.id;
      b.title = m.label + ': ' + m.title + ' — ' + m.ru;
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span>' + esc(m.badge) + '</span>';
      applyColor(b, m.color);
      dock.appendChild(b);
    });
  }

  function updateDock() {
    let active = null;
    if (state.focusId) {
      const n = NODES.get(state.focusId);
      active = n.type === 'module' ? n.id : n.moduleNode.id;
    }
    $$('.dock-item', dock).forEach(b => b.classList.toggle('is-active', b.dataset.dock === active));
    const home = $('.dock-home', dock);
    if (home) home.classList.toggle('is-active', !state.focusId);
  }

  function updateHint() {
    if (!mapHintText) return;
    let text = 'Нажмите на раздел, чтобы раскрыть темы';
    if (state.focusId) {
      const n = NODES.get(state.focusId);
      text = n.type === 'module'
        ? 'Выберите раздел: лексика, грамматика, речь, культура'
        : 'Нажмите на тему, чтобы открыть материал';
    }
    mapHintText.textContent = text;
  }

  /* =====================================================================
     Textbook lessons: 1a–1f + Progress Check
     ===================================================================== */
  function trackEvent(event, detail) {
    if (window.SP5_ANALYTICS && SP5_ANALYTICS.track) SP5_ANALYTICS.track(event, detail);
  }

  function lessonKey(mod, lesson) {
    return 'lesson:' + mod.data.title + '|' + lesson.code;
  }

  function readWritings() {
    const value = STORE.get(WRITINGS_KEY, {});
    return value && typeof value === 'object' ? value : {};
  }

  function writeWritings(value) {
    STORE.set(WRITINGS_KEY, value);
  }

  function deleteWriting(key) {
    const all = readWritings();
    delete all[key];
    writeWritings(all);
  }

  function wordsLabel(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    const word = mod10 === 1 && mod100 !== 11 ? 'слово'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'слова' : 'слов';
    return n + ' ' + word;
  }

  function totalLessons() {
    let n = 0;
    LESSONS.forEach(list => { n += list.length; });
    return n;
  }

  function updateLessonRail() {
    const rail = $('#lessonRail');
    const scroll = $('#lessonRailScroll');
    if (!rail || !scroll) return;
    const focus = state.focusId ? NODES.get(state.focusId) : null;
    const mod = focus ? (focus.type === 'module' ? focus : focus.moduleNode) : null;
    const list = mod ? LESSONS.get(mod.id) : null;
    if (!list || !list.length) {
      rail.hidden = true;
      rail.style.removeProperty('--mc');
      scroll.innerHTML = '';
      return;
    }
    rail.hidden = false;
    rail.style.setProperty('--mc', mod.color);
    applyColor(rail, mod.color);
    const kicker = $('#lessonRailKicker');
    if (kicker) kicker.textContent = mod.label + ' · уроки';
    scroll.innerHTML = list.map(lesson => {
      const done = state.progress.has(lessonKey(mod, lesson));
      const active = state.lessonCode === lesson.code;
      return '<button class="lesson-chip is-' + esc(lesson.kind || 'core') +
        (done ? ' is-done' : '') + (active ? ' is-active' : '') +
        '" type="button" data-lesson="' + esc(lesson.code) + '"' +
        ' aria-label="' + esc(lesson.code + ' ' + lesson.title + ' — ' + lesson.ru) + '"' +
        ' aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<span class="lc-code">' + esc(lesson.code) + '</span>' +
        '<span class="lc-title">' + esc(lesson.code === 'PC' ? 'Тест' : lesson.title) + '</span>' +
        '</button>';
    }).join('');
  }

  function stripTags(text) {
    return String(text || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function splitSentences(text) {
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

  function makeGapTasks(lesson) {
    if (!lesson.text) return null;
    const sentences = splitSentences(stripTags((lesson.text.paragraphs || []).join(' ')));
    const items = [];
    const seen = new Set();
    for (const pair of lesson.text.glossary || []) {
      const word = String(pair[0]);
      const key = word.toLowerCase();
      if (seen.has(key)) continue;
      const re = new RegExp('\\b' + escapeRegExp(word) + '\\b', 'i');
      const found = sentences.find(s => re.test(s));
      if (!found) continue;
      seen.add(key);
      items.push({
        q: esc(found.replace(re, '______')),
        answer: word,
        hint: pair[1]
      });
      if (items.length >= 3) break;
    }
    if (items.length < 2) return null;
    return {
      type: 'gap',
      title: 'Вставь слово',
      intro: 'Вспомни слово из текста и впиши его в пропуск. Проверка покажет, верно ли ты восстановил предложение.',
      items: items
    };
  }

  function makeLessonWriting(lesson, mod) {
    if (!lesson.text) return null;
    let sourceWords = (lesson.text.glossary || []).slice();
    if (!sourceWords.length) {
      lesson.leaves.forEach(lf => {
        if (sourceWords.length >= 3) return;
        (lf.data.blocks || []).forEach(b => {
          if (b.type === 'words') (b.items || []).forEach(w => { if (w && w[0] && sourceWords.length < 3) sourceWords.push(w); });
        });
      });
    }
    const words = sourceWords.slice(0, 3).map(g => g[0]);
    const key = mod.data.title + '|' + lesson.code;
    const saved = readWritings()[key];
    const prompt = 'Напиши 3–4 предложения по теме «' + (lesson.focus || lesson.title) + '».' +
      (words.length ? ' Используй слова: ' + words.join(', ') + '.' : '');
    return {
      type: 'write',
      title: 'Мини-письмо',
      prompt: prompt,
      model: (lesson.text.paragraphs || []).slice(0, 2).join(' '),
      draft: saved && saved.text ? saved.text : '',
      writeKey: key,
      modId: mod.id,
      module: mod.label + ' · ' + mod.title,
      lessonCode: lesson.code,
      lessonTitle: lesson.title
    };
  }

  function makeLessonQuiz(lesson, mod) {
    const seen = new Set();
    const own = [];
    lesson.leaves.forEach(lf => {
      if (lf.title === 'Alphabet') return;
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'words') {
          (b.items || []).forEach(it => {
            const key = String(it[0]).toLowerCase();
            if (!seen.has(key)) { seen.add(key); own.push(it); }
          });
        }
      });
    });
    if (lesson.readingLeaf) {
      (lesson.readingLeaf.data.blocks || []).forEach(b => {
        if (b.type === 'text' && b.glossary) {
          b.glossary.forEach(it => {
            const key = String(it[0]).toLowerCase();
            if (!seen.has(key)) { seen.add(key); own.push(it); }
          });
        }
      });
    }
    const examples = [];
    const exSeen = new Set();
    lesson.leaves.forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'rule') {
          (b.items || []).forEach(r => {
            (r.examples || []).forEach(ex => {
              const key = String(ex[0]).toLowerCase();
              if (!exSeen.has(key)) { exSeen.add(key); examples.push(ex); }
            });
          });
        }
        if (b.type === 'phrase') {
          (b.items || []).forEach(ex => {
            const key = String(ex[0]).toLowerCase();
            if (!exSeen.has(key)) { exSeen.add(key); examples.push(ex); }
          });
        }
      });
    });
    if (own.length < 3) return null;
    const optionPool = own;
    const source = own;
    const picked = [];
    const used = new Set();
    for (const w of source) {
      const k = String(w[0]).toLowerCase();
      if (used.has(k)) continue;
      used.add(k);
      picked.push(w);
      if (picked.length >= 5) break;
    }
    if (picked.length < 3) return null;
    const items = picked.map((w, i) => {
      const correct = String(w[1]);
      const variants = [];
      const vSeen = new Set([correct]);
      for (const cand of optionPool) {
        const ru = String(cand[1]);
        if (vSeen.has(ru)) continue;
        vSeen.add(ru);
        variants.push(ru);
        if (variants.length >= 8) break;
      }
      if (variants.length < 2) return null;
      const options = [correct];
      let cursor = (lesson.code.charCodeAt(0) + i * 3) % variants.length;
      while (options.length < 3 && options.length <= variants.length) {
        const ru = variants[cursor % variants.length];
        cursor++;
        if (!options.includes(ru)) options.push(ru);
      }
      if (options.length < 3) return null;
      const shift = (lesson.code.charCodeAt(lesson.code.length - 1) + i) % 3;
      const shuffled = options.slice(shift).concat(options.slice(0, shift));
      return {
        q: 'Что означает «' + esc(w[0]) + '»?',
        options: shuffled,
        correct: shuffled.indexOf(correct),
        explain: '<b>' + esc(w[0]) + '</b> — ' + esc(correct)
      };
    }).filter(Boolean);

    if (items.length < 3) return null;
    return {
      type: 'choice',
      title: 'Автопроверка',
      intro: 'Выбери правильный вариант. Ошибка сразу подсветится — вернись к теме и повтори правило или слово.',
      items: items
    };
  }

  function makeMistakeTasks(lesson) {
    const mistakes = [];
    lesson.leaves.forEach(lf => {
      (lf.data.blocks || []).forEach(b => {
        if (b.type === 'mistake' && b.wrong && b.right && mistakes.length < 2) {
          mistakes.push({
            q: 'Какой вариант правильный?',
            options: [b.wrong, b.right],
            correct: 1,
            explain: b.note || ('Правильно: ' + b.right)
          });
        }
      });
    });
    if (!mistakes.length) return null;
    return {
      type: 'choice',
      title: 'Найди ошибку',
      intro: 'В одном из вариантов есть типичная ошибка. Выбери правильный вариант и проверь себя.',
      items: mistakes
    };
  }

  function lessonTextHtml(text, mod) {
    const plain = String((text.paragraphs || []).join(' ')).replace(/<[^>]+>/g, ' ');
    const words = plain.split(/\s+/).filter(Boolean).length;
    const ps = (text.paragraphs || []).map(p => '<p>' + p + '</p>').join('');
    const gloss = (text.glossary || []).map(g =>
      '<button class="gloss" type="button" data-say="' + attr(g[0]) + '"><b>' + esc(g[0]) + '</b><span>' + esc(g[1]) + '</span>' + icon('volume') + '</button>').join('');
    return '<section class="block reading lesson-text">' +
      '<div class="reading-cover" style="--mc:' + mod.color + '">' +
        '<span class="rc-cover-kicker">Text · ' + esc(text.level || 'A1') + '</span>' +
        '<span class="rc-cover-title">' + esc(text.title || 'Текст урока') + '</span>' +
        '<span class="rc-cover-meta">' + words + ' слов · 5 класс</span>' +
      '</div>' +
      '<div class="reading-tools">' +
        '<button class="read-aloud" type="button" data-read-aloud>' + icon('volume') + '<span>Прослушать текст</span></button>' +
        '<button class="read-aloud" type="button" data-reading-mode>' + icon('book') + '<span>Режим чтения</span></button>' +
      '</div>' +
      ps +
    '</section>';
  }

  function renderLessonPanel(mod, lesson) {
    const done = state.progress.has(lessonKey(mod, lesson));
    if (lesson.test) {
      renderProgressCheckPanel(mod, lesson, done);
      return;
    }
    panel.style.setProperty('--mc', mod.color);
    panel.style.setProperty('--mc-08', tint(mod.color, .08));
    panel.style.setProperty('--mc-12', tint(mod.color, .12));
    panel.style.setProperty('--mc-18', tint(mod.color, .18));
    panel.style.setProperty('--mc-35', tint(mod.color, .35));
    panel.style.setProperty('--mc-45', tint(mod.color, .45));
    panel.style.setProperty('--mc-55', tint(mod.color, .55));

    const topics = lesson.leaves.length;
    const topicLabel = topics
      ? topics + ' ' + (topics === 1 ? 'тема' : 'темы')
      : (lesson.test ? 'итоговый тест' : 'чтение');
    const meta = [
      '<span class="panel-chip" style="--mc:' + mod.color + '"><span class="dot"></span>' + esc(lesson.code) + '</span>',
      '<span class="panel-chip">' + topicLabel + '</span>',
      (lesson.text || lesson.readingLeaf) ? '<span class="panel-chip">текст + задания</span>' : '',
      '<span class="panel-chip">автопроверка</span>',
      '<span class="panel-chip ' + (done ? 'is-good' : '') + '" data-lesson-chip>' + (done ? 'Изучено' : 'Не изучено') + '</span>'
    ].filter(Boolean).join('');

    panelHead.innerHTML =
      '<div class="panel-crumb" style="--mc:' + mod.color + '"><span class="dot"></span>' + esc(mod.label) + ' · ' + esc(mod.title) + '</div>' +
      '<h2 class="panel-title" id="panelTitle">' + esc(lesson.code) + ' · ' + esc(lesson.title) + '</h2>' +
      '<p class="panel-ru">' + esc(lesson.ru) + '</p>' +
      '<div class="panel-meta">' + meta + '</div>' +
      '<button class="icon-btn panel-close" type="button" data-close-panel aria-label="Закрыть урок">' + icon('x') + '</button>';

    const topicCards = lesson.leaves.map(lf =>
      '<button class="lesson-topic" type="button" data-open-topic="' + lf.id + '">' +
        '<span class="lt-code">' + esc((lf.branchNode && lf.branchNode.title) || 'Тема') + '</span>' +
        '<span class="lt-title">' + esc(lf.title) + '</span>' +
        '<span class="lt-ru">' + esc(lf.ru) + '</span>' +
        '<span class="lt-arrow">' + icon('arrow-right') + '</span>' +
      '</button>').join('');

    const readingCard = lesson.readingLeaf
      ? '<button class="lesson-topic lesson-reading" type="button" data-open-topic="' + lesson.readingLeaf.id + '">' +
          '<span class="lt-code">Reading & writing</span>' +
          '<span class="lt-title">' + esc(lesson.readingLeaf.title) + '</span>' +
          '<span class="lt-ru">' + esc(lesson.readingLeaf.ru) + '</span>' +
          '<span class="lt-arrow">' + icon('book') + '</span>' +
        '</button>'
      : '';

    const quiz = makeLessonQuiz(lesson, mod);
    const mistakes = makeMistakeTasks(lesson);
    const gap = makeGapTasks(lesson);
    const writing = makeLessonWriting(lesson, mod);
    const textQuiz = lesson.text && (lesson.text.choices || []).length
      ? renderBlocks([{
          type: 'choice',
          title: 'Понял ли ты текст?',
          intro: 'Прочитай текст ещё раз, если нужно, и выбери правильный вариант.',
          items: lesson.text.choices
        }], mod, null)
      : '';
    panelBody.innerHTML =
      '<p class="lead">' + esc(lesson.focus || '') + '</p>' +
      '<section class="block lesson-topic-block">' +
        '<h3 class="block-title">Что изучить</h3>' +
        '<div class="lesson-topic-grid">' + topicCards + '</div>' +
        (readingCard ? '<div class="lesson-topic-grid">' + readingCard + '</div>' : '') +
      '</section>' +
      (lesson.text ? lessonTextHtml(lesson.text, mod) : '') +
      textQuiz +
      (gap ? renderBlocks([gap], mod, null) : '') +
      (mistakes ? renderBlocks([mistakes], mod, null) : '') +
      (quiz ? renderBlocks([quiz], mod, null) : '') +
      (writing ? renderBlocks([writing], mod, null) : '') +
      '<div class="tip"><span class="tip-ico">💡</span><div>Сначала прочитай текст урока и открой темы, затем пройди проверку. Если ошибся — вернись к тексту или правилу, а не просто запоминай ответ.</div></div>';

    restorePracticeAnswers();

    renderLessonFoot(mod, lesson);
  }

  const PC_CATEGORIES = [
    ['vocab', 'Лексика в контексте', '6 вопросов'],
    ['grammar', 'Грамматика', '5 вопросов'],
    ['reading', 'Чтение', '6 вопросов'],
    ['word', 'Слова', '3 вопроса']
  ];
  const FINAL_CATEGORIES = [
    ['vocab', 'Лексика в контексте', '20 вопросов'],
    ['grammar', 'Грамматика', '10 вопросов'],
    ['reading', 'Чтение', '10 вопросов'],
    ['word', 'Слова', '10 вопросов']
  ];

  function lastModuleTest(mod, finalOnly) {
    const list = STORE.get('sp5.tests', []);
    if (!Array.isArray(list)) return null;
    const own = list.filter(t => t && t.module === mod.title && (!finalOnly || t.final));
    return own.length ? own[own.length - 1] : null;
  }

  function renderProgressCheckPanel(mod, lesson, done) {
    const isFinal = !!lesson.final;
    const categories = isFinal ? FINAL_CATEGORIES : PC_CATEGORIES;
    const totalQuestions = isFinal ? 50 : 20;
    const last = lastModuleTest(mod, isFinal);
    const pct = last && last.total ? Math.round((last.score / last.total) * 100) : null;
    const verdict = pct == null ? '' : pct >= 80 ? 'Материал освоен' : pct >= 60 ? 'Освоен частично' : 'Нужно повторить';
    const catRows = last && last.cats
      ? Object.keys(last.cats).map(cat => {
          const c = last.cats[cat];
          const cp = c.total ? Math.round((c.ok / c.total) * 100) : 0;
          return '<div class="test-cat-row"><span>' + esc((categories.find(x => x[0] === cat) || [cat, cat])[1]) + '</span>' +
            '<b>' + c.ok + ' / ' + c.total + '</b><i>' + cp + '%</i></div>';
        }).join('')
      : '';

    panel.style.setProperty('--mc', mod.color);
    panel.style.setProperty('--mc-08', tint(mod.color, .08));
    panel.style.setProperty('--mc-12', tint(mod.color, .12));
    panel.style.setProperty('--mc-18', tint(mod.color, .18));
    panel.style.setProperty('--mc-35', tint(mod.color, .35));
    panel.style.setProperty('--mc-45', tint(mod.color, .45));
    panel.style.setProperty('--mc-55', tint(mod.color, .55));

    panelHead.innerHTML =
      '<div class="panel-crumb" style="--mc:' + mod.color + '"><span class="dot"></span>' + esc(mod.label) + ' · ' + esc(mod.title) + '</div>' +
      '<h2 class="panel-title" id="panelTitle">' + (isFinal ? 'Final · Итоговый тест' : 'PC · Progress Check') + '</h2>' +
      '<p class="panel-ru">' + (isFinal ? 'Все модули 5 класса' : 'Проверь себя') + '</p>' +
      '<div class="panel-meta">' +
        '<span class="panel-chip" style="--mc:' + mod.color + '"><span class="dot"></span>' + (isFinal ? '5 класс' : 'итоговый тест') + '</span>' +
        '<span class="panel-chip">' + totalQuestions + ' вопросов</span>' +
        '<span class="panel-chip">порог 80%</span>' +
        '<span class="panel-chip ' + (pct != null && pct >= 80 ? 'is-good' : '') + '" data-lesson-chip>' + (pct != null ? verdict : 'Не пройден') + '</span>' +
      '</div>' +
      '<button class="icon-btn panel-close" type="button" data-close-panel aria-label="Закрыть проверку">' + icon('x') + '</button>';

    panelBody.innerHTML =
      '<p class="lead">' + (isFinal
        ? 'Итоговая проверка за весь 5 класс: 50 вопросов по всем модулям. Проверяются лексика в контексте, грамматика, чтение и слова.'
        : 'Итоговая проверка модуля: не только перевод слов, но и лексика в контексте, грамматика и понимание текстов. Задания идут блоками, в конце видно, какой блок просел.') + '</p>' +
      '<section class="block pc-block">' +
        '<h3 class="block-title">Что проверяет</h3>' +
        '<div class="pc-grid">' + categories.map(c =>
          '<div class="pc-card"><b>' + esc(c[1]) + '</b><span>' + esc(c[2]) + '</span></div>'
        ).join('') + '</div>' +
      '</section>' +
      '<section class="block pc-block">' +
        '<h3 class="block-title">Последний результат</h3>' +
        (last
          ? '<div class="pc-last">' +
              '<div class="pc-score"><b>' + last.score + ' / ' + last.total + '</b><span>' + pct + '% · ' + esc(verdict) + '</span></div>' +
              '<span class="pc-date">' + new Date(last.date).toLocaleDateString('ru-RU') + '</span>' +
            '</div>' +
            (catRows ? '<div class="test-breakdown">' + catRows + '</div>' : '') +
            '<button class="sp5-btn primary" type="button" data-start-progress>Пройти ещё раз</button>'
          : '<div class="dash-empty">Пока нет результата. Пройди тест — после него здесь появятся баллы по каждому блоку.</div>' +
            '<button class="sp5-btn primary" type="button" data-start-progress>Пройти тест из ' + totalQuestions + ' вопросов</button>') +
      '</section>' +
      '<div class="tip"><span class="tip-ico">💡</span><div>Смотри не только на общий балл: если просел один блок, вернись к урокам этого блока и пройди тест снова.</div></div>';

    panelFoot.innerHTML =
      '<button class="study-btn" type="button" data-start-progress>' + icon('target') + '<span>' + (last ? 'Пройти ещё раз' : 'Пройти тест') + '</span></button>' +
      '<span class="foot-count">' + totalQuestions + ' вопросов</span>' +
      '<button class="foot-btn" type="button" data-lesson-prev title="Предыдущий урок" aria-label="Предыдущий урок">' + icon('arrow-left') + '</button>';
  }

  function renderLessonFoot(mod, lesson) {
    const list = LESSONS.get(mod.id) || [];
    const idx = list.findIndex(x => x.code === lesson.code);
    const done = state.progress.has(lessonKey(mod, lesson));
    panelFoot.innerHTML =
      '<button class="study-btn ' + (done ? 'is-done' : '') + '" type="button" data-lesson-study>' +
        icon('check') + '<span>' + (done ? 'Урок изучен' : 'Отметить урок') + '</span>' +
      '</button>' +
      '<button class="foot-btn" type="button" data-lesson-test title="Тест по модулю" aria-label="Тест по модулю">' + icon('target') + '</button>' +
      '<span class="foot-count">' + (idx + 1) + ' / ' + list.length + '</span>' +
      '<button class="foot-btn" type="button" data-lesson-prev title="Предыдущий урок" aria-label="Предыдущий урок"' + (idx <= 0 ? ' disabled' : '') + '>' + icon('arrow-left') + '</button>' +
      '<button class="foot-btn" type="button" data-lesson-next title="Следующий урок" aria-label="Следующий урок"' + (idx >= list.length - 1 ? ' disabled' : '') + '>' + icon('arrow-right') + '</button>';
  }

  function openLesson(modId, code) {
    const mod = NODES.get(modId);
    const list = mod ? LESSONS.get(mod.id) : null;
    const lesson = list ? list.find(x => x.code === code) : null;
    if (!mod || !lesson) return;
    state.lessonCode = code;
    if (state.focusId !== mod.id) applyFocus(mod.id, { keepPanel: true });
    state.panelOpen = true;
    state.panelLesson = { modId: mod.id, code: code };
    state.panelLeafId = null;
    renderLessonPanel(mod, lesson);
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    if (window.innerWidth <= 820) scrim.classList.add('is-visible');
    NODES.forEach(n => n.el.classList.remove('is-active'));
    mod.el.classList.add('is-active');
    updateLessonRail();
    trackEvent('lesson_open', { module: mod.title, lesson: lesson.code, meta: { title: lesson.title } });
    fitCamera(620);
    startLoop();
  }

  function normalizeAnswer(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[’']/g, "'")
      .replace(/[.,!?;:()"]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Answers are scoped to this browser and to the exact lesson/question text.
  // An edited question therefore cannot accidentally inherit an old answer.
  function practiceOwner() {
    if (window.SP5_STUDENT && SP5_STUDENT.id) return 'auth:' + SP5_STUDENT.id;
    const cls = STORE.get('sp5.classCode', '') || '';
    const student = STORE.get('sp5.studentCode', '') || '';
    return encodeURIComponent(String(cls)) + ':' + encodeURIComponent(String(student));
  }
  function practiceStorageKey() {
    const prefix = 'sp5.practice.v1:' + practiceOwner() + ':';
    if (state.panelLesson) return prefix + 'lesson:' + state.panelLesson.modId + ':' + state.panelLesson.code;
    if (state.panelLeafId) return prefix + 'leaf:' + state.panelLeafId;
    return '';
  }

  function practiceItemKey(item) {
    const key = item.dataset.practiceKey;
    if (!key) return '';
    const peers = Array.from(panelBody.querySelectorAll('[data-practice-key]')).filter(el => el.dataset.practiceKey === key);
    return key + ':' + peers.indexOf(item);
  }

  function savePracticeAnswer(item, value) {
    const storageKey = practiceStorageKey(), itemKey = practiceItemKey(item);
    if (!storageKey || !itemKey) return;
    const previous = STORE.get(storageKey, {});
    const data = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
    if (value === null) delete data[itemKey]; else data[itemKey] = value;
    try { localStorage.setItem(storageKey, JSON.stringify(data)); if (window.SP5_STUDENT && SP5_STUDENT.id) SP5_STUDENT.saved("practice:" + storageKey.slice(("sp5.practice.v1:" + practiceOwner() + ":").length), data); }
    catch (error) { toast('Не удалось сохранить ответ на этом устройстве'); }
  }

  function addPracticeRetry(item) {
    if (item.querySelector('[data-practice-retry]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gap-check';
    button.dataset.practiceRetry = '1';
    button.textContent = 'Попробовать ещё раз';
    item.appendChild(button);
  }

  function showChoiceAnswer(item, chosen, restoring) {
    const opts = item.querySelectorAll('.choice-opt');
    if (!Number.isInteger(chosen) || chosen < 0 || chosen >= opts.length) return;
    const correct = parseInt(item.dataset.correct, 10) || 0;
    const ok = chosen === correct;
    item.classList.add('is-answered');
    opts.forEach((b, i) => { b.disabled = true; if (i === correct) b.classList.add('is-correct'); });
    if (!ok) opts[chosen].classList.add('is-wrong');
    const verdict = document.createElement('div');
    verdict.className = 'choice-verdict ' + (ok ? 'ok' : 'no');
    verdict.textContent = ok ? 'Правильно!' : 'Не совсем. Правильный вариант подсвечен.';
    const exp = item.querySelector('.choice-explain');
    item.insertBefore(verdict, exp);
    if (exp) exp.hidden = false;
    addPracticeRetry(item);
    if (!restoring) savePracticeAnswer(item, { chosen: chosen });
  }

  function restorePracticeAnswers() {
    const storageKey = practiceStorageKey();
    if (!storageKey) return;
    const saved = STORE.get(storageKey, {});
    if (!saved || typeof saved !== 'object') return;
    panelBody.querySelectorAll('[data-practice-key]').forEach(item => {
      const answer = saved[practiceItemKey(item)];
      if (!answer || typeof answer !== 'object') return;
      if (item.classList.contains('choice-item')) showChoiceAnswer(item, answer.chosen, true);
      else if (item.classList.contains('gap-item')) {
        const input = item.querySelector('.gap-input'), button = item.querySelector('[data-gap-check]');
        if (!input || !button || typeof answer.value !== 'string') return;
        input.value = answer.value;
        if (answer.checked) checkGap(button, true);
      }
    });
  }

  function checkGap(button, restoring) {
    const item = button.closest('.gap-item');
    if (!item) return;
    const input = item.querySelector('.gap-input');
    const result = item.querySelector('.gap-result');
    const answer = item.dataset.answer || '';
    const hint = item.dataset.hint || '';
    if (!input || !result) return;
    let accepted = [];
    try { accepted = JSON.parse(item.dataset.accept || '[]'); } catch (e) { accepted = []; }
    const given = normalizeAnswer(input.value);
    const ok = [answer].concat(accepted).some(value => normalizeAnswer(value) === given);
    item.classList.toggle('is-correct', ok);
    item.classList.toggle('is-wrong', !ok);
    result.hidden = false;
    result.className = 'gap-result ' + (ok ? 'ok' : 'no');
    result.innerHTML = ok
      ? 'Верно!'
      : 'Не совсем. Правильно: <b>' + esc(answer) + '</b>' + (hint ? ' — ' + esc(hint) : '');
    input.disabled = true;
    button.disabled = true;
    addPracticeRetry(item);
    if (!restoring) savePracticeAnswer(item, { value: input.value, checked: true });
    if (!restoring && state.panelLesson) {
      const mod = NODES.get(state.panelLesson.modId);
      trackEvent('practice_answer', {
        module: mod ? mod.title : '',
        lesson: state.panelLesson.code,
        task_type: 'gap',
        task_id: (item.querySelector('.gap-q') || {}).textContent || '',
        correct: ok
      });
    }
  }

  function toggleLessonStudied(mod, lesson) {
    const key = lessonKey(mod, lesson);
    if (state.progress.has(key)) state.progress.delete(key);
    else state.progress.add(key);
    STORE.set('sp5.progress', Array.from(state.progress));
    trackEvent('lesson_complete', { module: mod.title, lesson: lesson.code, meta: { done: state.progress.has(key) } });
    const y = panelBody.scrollTop;
    renderLessonPanel(mod, lesson);
    panelBody.scrollTop = y;
    updateLessonRail();
    updateProgress();
  }

  /* =====================================================================
     Panel
     ===================================================================== */
  function moduleLeaves(mod) {
    const out = [];
    mod.children.forEach(br => br.children.forEach(lf => out.push(lf)));
    return out;
  }

  function saveLast(leaf, scroll, notify) {
    if (!leaf) return;
    const payload = {
      id: leaf.id,
      title: leaf.title,
      ru: leaf.ru,
      module: leaf.moduleNode ? leaf.moduleNode.title : '',
      label: leaf.moduleNode ? leaf.moduleNode.label : '',
      color: leaf.moduleNode ? leaf.moduleNode.color : '',
      scroll: Math.max(0, Math.round(scroll || 0)),
      at: Date.now()
    };
    STORE.set('sp5.last', payload);
    if (notify) document.dispatchEvent(new CustomEvent('sp5:last', { detail: payload }));
  }

  function openLeaf(id, opts) {
    opts = opts || {};
    const leaf = NODES.get(id);
    if (!leaf) return;
    state.panelLesson = null;
    state.lessonCode = null;
    updateLessonRail();
    const br = leaf.parent;
    if (state.focusId !== br.id) applyFocus(br.id, { keepPanel: true });

    state.panelOpen = true;
    state.panelLeafId = id;
    if (!panel.contains(document.activeElement) && document.activeElement !== document.body) state.panelReturnFocus = document.activeElement;
    renderPanel(leaf, opts);
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    const panelTitle = $('#panelTitle');
    if (panelTitle) {
      panelTitle.tabIndex = -1;
      try { panelTitle.focus({ preventScroll: true }); } catch (error) { panelTitle.focus(); }
    }
    if (opts.scroll) requestAnimationFrame(() => { panelBody.scrollTop = Math.max(0, Number(opts.scroll) || 0); });
    if (window.innerWidth <= 820) scrim.classList.add('is-visible');

    NODES.forEach(n => n.el.classList.remove('is-active'));
    leaf.el.classList.add('is-active');
    fitCamera(640);
    startLoop();

    if (opts.highlight) setTimeout(() => highlightWord(opts.highlight), 420);
  }

  function closePanel(opts) {
    opts = opts || {};
    if (!state.panelOpen) return;
    const openLeaf = NODES.get(state.panelLeafId);
    if (openLeaf) saveLast(openLeaf, panelBody.scrollTop, false);
    state.panelOpen = false;
    state.panelLeafId = null;
    state.panelLesson = null;
    state.lessonCode = null;
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    scrim.classList.remove('is-visible');
    NODES.forEach(n => n.el.classList.remove('is-active'));
    updateLessonRail();
    if (!opts.silent) {
      const back = state.panelReturnFocus;
      state.panelReturnFocus = null;
      if (back && document.contains(back) && typeof back.focus === 'function' && back.getClientRects().length) {
        try { back.focus({ preventScroll: true }); } catch (error) {}
      }
    }
    if (!opts.silent) fitCamera(620);
  }

  function renderPanel(leaf, opts) {
    opts = opts || {};
    const mod = leaf.moduleNode;
    const br = leaf.branchNode;
    const done = state.progress.has(leaf.id);
    const hasText = (leaf.data.blocks || []).some(b => b.type === 'text');
    panel.style.setProperty('--mc', mod.color);
    panel.style.setProperty('--mc-08', tint(mod.color, .08));
    panel.style.setProperty('--mc-12', tint(mod.color, .12));
    panel.style.setProperty('--mc-18', tint(mod.color, .18));
    panel.style.setProperty('--mc-35', tint(mod.color, .35));
    panel.style.setProperty('--mc-45', tint(mod.color, .45));
    panel.style.setProperty('--mc-55', tint(mod.color, .55));

    panelHead.innerHTML =
      '<div class="panel-crumb" style="--mc:' + mod.color + '"><span class="dot"></span>' + esc(mod.label) + ' · ' + esc(mod.title) + '</div>' +
      '<h2 class="panel-title" id="panelTitle">' + esc(leaf.title) + '</h2>' +
      '<p class="panel-ru">' + esc(leaf.ru) + '</p>' +
      '<div class="panel-meta">' +
        '<span class="panel-chip" style="--mc:' + mod.color + '"><span class="dot"></span>' + esc(br.title) + '</span>' +
        (leaf.data.level ? '<span class="panel-chip">' + esc(leaf.data.level) + '</span>' : '') +
        (leaf.data.words ? '<span class="panel-chip">' + leaf.data.words + ' слов</span>' : '') +
        (leaf.wordsCount ? '<span class="panel-chip">' + leaf.wordsCount + ' слов</span>' : '') +
        (leaf.phrasesCount ? '<span class="panel-chip">' + leaf.phrasesCount + ' фраз</span>' : '') +
        (hasText ? '<span class="panel-chip">текст + задания</span>' : '<span class="panel-chip">задания</span>') +
        '<span class="panel-chip ' + (done ? 'is-good' : '') + '" data-study-chip>' + (done ? 'Изучено' : 'Не изучено') + '</span>' +
      '</div>' +
      '<button class="icon-btn panel-close" type="button" data-close-panel aria-label="Закрыть тему">' + icon('x') + '</button>';

    const grammarHero = br.data && br.data.title === 'Grammar'
      ? '<div class="grammar-hero">' +
          '<span class="gh-kicker">Grammar · ' + esc(mod.title) + '</span>' +
          '<b>Формула → примеры → 12 заданий</b>' +
          '<p>Сначала прочитай правило и разбери примеры. Затем пройди тренажёр: он проверит все основные аспекты грамматики модуля.</p>' +
        '</div>'
      : '';
    panelBody.innerHTML = grammarHero + renderBlocks(leaf.data.blocks || [], mod, leaf);
    restorePracticeAnswers();
    panelBody.scrollTop = Math.max(0, Number(opts.scroll) || 0);
    saveLast(leaf, panelBody.scrollTop, true);
    renderPanelFoot(leaf);
  }

  function renderBlocks(blocks, mod, leaf) {
    return blocks.map(b => {
      if (!b || !b.type) return '';
      if (b.type === 'lead') return '<p class="lead">' + b.text + '</p>';

      if (b.type === 'words') {
        const items = (b.items || []).map(it =>
          '<div class="word" data-say="' + attr(it[0]) + '" role="button" tabindex="0" aria-label="' + attr(it[0] + ' — ' + it[1]) + '">' +
            '<span class="word-en">' + esc(it[0]) + '</span>' +
            '<span class="word-ru">' + esc(it[1]) + '</span>' +
            '<button class="say" type="button" tabindex="-1" aria-label="Прослушать">' + icon('volume') + '</button>' +
          '</div>').join('');
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          '<div class="word-grid">' + items + '</div>' +
          (b.note ? '<div class="tip" style="margin-top:10px"><span class="tip-ico">💡</span><div>' + b.note + '</div></div>' : '') +
          '</section>';
      }

      if (b.type === 'phrase') {
        const items = (b.items || []).map(it =>
          '<div class="phrase" data-say="' + attr(it[0]) + '" role="button" tabindex="0" aria-label="' + attr('Прослушать: ' + it[0]) + '">' +
            '<button class="phrase-play" type="button" tabindex="-1" aria-label="Прослушать">' + icon('volume') + '</button>' +
            '<div class="phrase-copy"><span class="phrase-en">' + esc(it[0]) + '</span><span class="phrase-ru">' + esc(it[1]) + '</span></div>' +
          '</div>').join('');
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          '<div class="phrase-list">' + items + '</div></section>';
      }

      if (b.type === 'rule') {
        const rules = (b.items || []).map(r => {
          const ex = (r.examples || []).map(e =>
            '<div class="example">' +
              '<div class="example-en" data-say="' + attr(e[0]) + '" role="button" tabindex="0" aria-label="' + attr('Прослушать: ' + e[0]) + '">' + icon('volume') + '<span>' + esc(e[0]) + '</span></div>' +
              '<div class="example-ru">' + esc(e[1]) + '</div>' +
            '</div>').join('');
          return '<div class="rule">' +
            '<div class="rule-title">' + r.title + '</div>' +
            '<div class="rule-text">' + r.text + '</div>' +
            (ex ? '<div class="examples">' + ex + '</div>' : '') +
            '</div>';
        }).join('');
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          rules + '</section>';
      }

      if (b.type === 'table') {
        const head = (b.head || []).map(h => '<th>' + h + '</th>').join('');
        const rows = (b.rows || []).map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('');
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          '<div class="table-wrap"><table><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (b.note ? '<div class="tip" style="margin-top:10px"><span class="tip-ico">💡</span><div>' + b.note + '</div></div>' : '') +
          '</section>';
      }

      if (b.type === 'note') {
        const text = Array.isArray(b.text) ? b.text : (b.text ? [b.text] : []);
        const ps = text.map(p => '<p>' + p + '</p>').join('');
        const ul = b.bullets && b.bullets.length
          ? '<ul>' + b.bullets.map(li => '<li>' + li + '</li>').join('') + '</ul>' : '';
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          '<div class="note">' + ps + ul + '</div></section>';
      }

      if (b.type === 'tip') {
        return '<div class="block"><div class="tip"><span class="tip-ico">' + (b.icon || '💡') + '</span><div>' + b.text + '</div></div></div>';
      }

      if (b.type === 'why') {
        return '<div class="why"><span class="why-ico">💡</span><div><b>Зачем это нужно</b>' + b.text + '</div></div>';
      }

      if (b.type === 'mistake') {
        return '<div class="mistake">' +
          '<div class="mistake-head">⚠️ Так не говорят</div>' +
          '<div class="mistake-row bad"><span class="mark">✗</span><code>' + esc(b.wrong) + '</code></div>' +
          '<div class="mistake-row good"><span class="mark">✓</span><code>' + esc(b.right) + '</code></div>' +
          (b.note ? '<div class="mistake-note">' + b.note + '</div>' : '') +
          '</div>';
      }

      if (b.type === 'task') {
        const items = (b.items || []).map((it, i) =>
          '<div class="task-item">' +
            '<div class="task-q"><span class="task-num">' + (i + 1) + '</span><div>' + it.q + '</div></div>' +
            '<button class="task-reveal" type="button" data-reveal aria-expanded="false">Показать ответ</button>' +
            '<div class="task-answer" hidden><span class="lbl">Ответ</span>' + it.a + '</div>' +
          '</div>').join('');
        return '<section class="block task-block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          (b.intro ? '<p class="task-intro">' + b.intro + '</p>' : '') +
          '<div class="task-list">' + items + '</div></section>';
      }

      if (b.type === 'choice') {
        const items = (b.items || []).map((it, qi) => {
          const opts = (it.options || []).map((o, oi) =>
            '<button class="choice-opt" type="button" data-opt="' + oi + '">' + o + '</button>').join('');
          return '<div class="choice-item" data-practice-key="' + attr(JSON.stringify(['choice', it.q, it.options, it.correct || 0])) + '" data-correct="' + (it.correct || 0) + '">' +
            '<div class="choice-q"><span class="num">' + (qi + 1) + '.</span>' + it.q + '</div>' +
            '<div class="choice-options">' + opts + '</div>' +
            '<div class="choice-explain" hidden>' + (it.explain || '') + '</div>' +
          '</div>';
        }).join('');
        return '<section class="block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          (b.intro ? '<p class="task-intro">' + b.intro + '</p>' : '') +
          items + '</section>';
      }

      if (b.type === 'gap') {
        const items = (b.items || []).map((it, i) => {
          const sentence = String(it.q || '').replace('______',
            '<input class="gap-input" type="text" inputmode="text" autocomplete="off" spellcheck="false" aria-label="Впиши пропущенное слово">');
          return '<div class="gap-item" data-practice-key="' + attr(JSON.stringify(['gap', it.q, it.answer, it.accepted || []])) + '" data-answer="' + attr(it.answer) + '" data-accept="' + attr(JSON.stringify(it.accepted || [])) + '" data-hint="' + attr(it.hint || '') + '">' +
            '<div class="gap-q"><span class="num">' + (i + 1) + '.</span>' + sentence + '</div>' +
            '<button class="gap-check" type="button" data-gap-check>Проверить</button>' +
            '<div class="gap-result" hidden></div>' +
          '</div>';
        }).join('');
        return '<section class="block gap-block">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          (b.intro ? '<p class="task-intro">' + esc(b.intro) + '</p>' : '') +
          '<div class="gap-list">' + items + '</div></section>';
      }

      if (b.type === 'write') {
        const draft = b.draft || '';
        const count = draft.trim() ? wordsLabel(draft.trim().split(/\s+/).length) : wordsLabel(0);
        return '<section class="block write-block" data-write-key="' + attr(b.writeKey) + '" data-write-mod-id="' + attr(b.modId) + '" data-write-module="' + attr(b.module) + '" data-write-code="' + attr(b.lessonCode) + '" data-write-title="' + attr(b.lessonTitle) + '">' +
          (b.title ? '<h3 class="block-title">' + esc(b.title) + '</h3>' : '') +
          (b.prompt ? '<p class="task-intro">' + esc(b.prompt) + '</p>' : '') +
          '<textarea class="write-input" data-write-input rows="4" placeholder="Напиши здесь 3–4 предложения…" aria-label="Мини-письмо">' + esc(draft) + '</textarea>' +
          '<div class="write-actions"><button class="write-model-btn" type="button" data-write-model>Показать образец</button>' +
          '<button class="write-send-btn" type="button" data-write-submit>Отправить учителю</button>' +
          '<span class="write-count">' + count + '</span>' +
          '<span class="write-note" data-write-status>Сначала напиши сам, потом сравни с образцом.</span></div>' +
          '<div class="write-model" hidden><span class="lbl">Образец</span>' + (b.model || '') + '</div>' +
        '</section>';
      }

      if (b.type === 'speaking') {
        return '<section class="block speaking-launch">' +
          '<div class="speak-launch-icon" aria-hidden="true">🎙️</div>' +
          '<div class="speak-launch-copy">' +
            '<span class="speak-launch-kicker">Говорение</span>' +
            '<h3>' + esc(b.title || 'Задание на говорение') + '</h3>' +
            '<p>Послушай образец, запиши себя и отправь учителю. Фраз в этой теме: ' + (b.count || 0) + '.</p>' +
          '</div>' +
          '<button class="speak-launch-btn" type="button" data-open-speaking="' + attr(b.leafId) + '">Начать запись</button>' +
        '</section>';
      }

      if (b.type === 'match' || b.type === 'order') {
        return window.SP5_GAME_ARENA ? window.SP5_GAME_ARENA.launcherHtml(b) : '';
      }

      if (b.type === 'text') {
        const ps = (b.paragraphs || []).map(p => '<p>' + p + '</p>').join('');
        const gloss = (b.glossary || []).map(g =>
          '<button class="gloss" type="button" data-say="' + attr(g[0]) + '"><b>' + esc(g[0]) + '</b><span>' + esc(g[1]) + '</span>' + icon('volume') + '</button>').join('');
        const level = leaf && leaf.data && leaf.data.level ? leaf.data.level : '';
        const words = leaf && leaf.data && leaf.data.words ? leaf.data.words : '';
        return '<section class="block reading">' +
          '<div class="reading-cover" style="--mc:' + (mod ? mod.color : '#8fa2ff') + '">' +
            '<span class="rc-cover-kicker">Reading' + (level ? ' · ' + esc(level) : '') + '</span>' +
            '<span class="rc-cover-title">' + esc(b.title || (leaf ? leaf.title : 'Text')) + '</span>' +
            '<span class="rc-cover-meta">' + (words ? words + ' слов · ' : '') + '5 класс</span>' +
          '</div>' +
          '<div class="reading-tools">' +
            '<button class="read-aloud" type="button" data-read-aloud>' + icon('volume') + '<span>Прослушать текст</span></button>' +
            '<button class="read-aloud" type="button" data-reading-mode>' + icon('book') + '<span>Режим чтения</span></button>' +
          '</div>' +
          ps +
          '</section>';
      }

      if (b.type === 'project') return '';
      return '';
    }).join('');
  }

  function studyLabel(done) {
    if (done) return 'Изучено';
    return window.innerWidth < 560 ? 'Отметить' : 'Отметить как изученное';
  }

  function renderPanelFoot(leaf) {
    const mod = leaf.moduleNode;
    const list = moduleLeaves(mod);
    const idx = list.indexOf(leaf);
    const done = state.progress.has(leaf.id);
    panelFoot.innerHTML =
      '<button class="study-btn ' + (done ? 'is-done' : '') + '" type="button" data-study>' +
        icon('check') + '<span>' + studyLabel(done) + '</span>' +
      '</button>' +
      '<button class="foot-btn" type="button" data-cards title="Карточки слов" aria-label="Карточки слов">' + icon('cards') + '</button>' +
      '<button class="foot-btn" type="button" data-test title="Тест по модулю" aria-label="Тест по модулю">' + icon('target') + '</button>' +
      '<span class="foot-count">' + (idx + 1) + ' / ' + list.length + '</span>' +
      '<button class="foot-btn" type="button" data-prev title="Предыдущая тема" aria-label="Предыдущая тема"' + (idx === 0 ? ' disabled' : '') + '>' + icon('arrow-left') + '</button>' +
      '<button class="foot-btn" type="button" data-next title="Следующая тема" aria-label="Следующая тема"' + (idx === list.length - 1 ? ' disabled' : '') + '>' + icon('arrow-right') + '</button>';
  }

  function refreshStudyUI(leaf) {
    const done = state.progress.has(leaf.id);
    leaf.el.classList.toggle('is-studied', done);
    const btn = $('[data-study]', panelFoot);
    if (btn) {
      btn.classList.toggle('is-done', done);
      btn.innerHTML = icon('check') + '<span>' + studyLabel(done) + '</span>';
    }
    const chip = $('[data-study-chip]', panelHead);
    if (chip) {
      chip.classList.toggle('is-good', done);
      chip.textContent = done ? 'Изучено' : 'Не изучено';
    }
  }

  function toggleStudied(leaf) {
    if (!leaf) return;
    if (state.progress.has(leaf.id)) state.progress.delete(leaf.id);
    else state.progress.add(leaf.id);
    STORE.set('sp5.progress', Array.from(state.progress));
    refreshStudyUI(leaf);
    updateProgress();
  }

  function highlightWord(word) {
    const list = $$('.word, .gloss', panelBody).filter(el => el.dataset.say === word);
    const el = list[0];
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('is-hit');
    setTimeout(() => el.classList.remove('is-hit'), 1900);
  }

  /* =====================================================================
     Progress
     ===================================================================== */
  function updateProgress() {
    let done = 0;
    NODES.forEach(n => {
      if (n.type === 'leaf' && state.progress.has(n.id)) done++;
    });
    const pct = TOTAL_LEAVES ? Math.round((done / TOTAL_LEAVES) * 100) : 0;
    const arc = $('#ringArc');
    if (arc) arc.style.strokeDashoffset = String(97.4 * (1 - pct / 100));
    const label = $('#progressPct');
    if (label) label.textContent = pct + '%';
    const mhProgress = $('#mhProgress');
    if (mhProgress) mhProgress.style.width = pct + '%';

    MODULES.forEach(m => {
      const leaves = moduleLeaves(m);
      const d = leaves.filter(l => state.progress.has(l.id)).length;
      const p = leaves.length ? Math.round((d / leaves.length) * 100) : 0;
      const mhBar = $('.mh-card[data-mh="' + m.id + '"] .mh-bar');
      if (mhBar) mhBar.style.width = p + '%';
      if (m.el) {
        const bar = $('.node-progress', m.el);
        if (bar) bar.style.setProperty('--p', p + '%');
        m.el.setAttribute('aria-label', m.label + ': ' + m.title + ' — ' + m.ru + ', изучено ' + d + ' из ' + leaves.length);
      }
    });
    state.progressDone = done;
  }

  /* =====================================================================
     Speech
     ===================================================================== */
  let voices = [];
  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    voices = window.speechSynthesis.getVoices() || [];
  }
  function initSpeech() {
    if (!('speechSynthesis' in window)) return;
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
  const LETTER_NAMES = {
    A: 'ay', B: 'bee', C: 'see', D: 'dee', E: 'ee', F: 'eff', G: 'gee',
    H: 'aitch', I: 'eye', J: 'jay', K: 'kay', L: 'ell', M: 'em',
    N: 'en', O: 'oh', P: 'pee', Q: 'cue', R: 'ar', S: 'ess', T: 'tee',
    U: 'you', V: 'vee', W: 'double you', X: 'ex', Y: 'why', Z: 'zed'
  };

  function speechText(text) {
    const raw = String(text || '').trim();
    // Alphabet cards contain "Aa", "Bb", ... — never send both letters to TTS.
    if (/^[A-Za-z][A-Za-z]$/.test(raw) && raw[0].toLowerCase() === raw[1].toLowerCase()) {
      return { text: LETTER_NAMES[raw[0].toUpperCase()] || raw[0], alphabet: true };
    }
    return { text: raw, alphabet: false };
  }

  function speak(text) {
    if (!text) return;
    if (!('speechSynthesis' in window)) {
      toast('Озвучка не поддерживается этим браузером');
      return;
    }
    try {
      const spoken = speechText(text);
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(spoken.text);
      u.lang = 'en-GB';
      u.rate = spoken.alphabet ? .78 : .9;
      u.pitch = 1;
      const v = voices.find(x => /en-GB/i.test(x.lang)) || voices.find(x => /^en/i.test(x.lang));
      if (v) u.voice = v;
      window.speechSynthesis.speak(u);
    } catch (e) { /* noop */ }
  }

  /* =====================================================================
     Flashcards
     ===================================================================== */
  // Course blocks are final after boot. Give each game its own list to reorder.
  const wordLists = new WeakMap();
  function moduleWords(mod) {
    const cached = wordLists.get(mod);
    if (cached) return cached.slice();
    const seen = new Set();
    const out = [];
    moduleLeaves(mod).forEach(leaf => {
      (leaf.data.blocks || []).forEach(b => {
        if (b.type === 'words') {
          (b.items || []).forEach(it => {
            const key = it[0].toLowerCase();
            if (!seen.has(key)) { seen.add(key); out.push(it); }
          });
        } else if (b.type === 'text' && b.glossary) {
          b.glossary.forEach(it => {
            const key = it[0].toLowerCase();
            if (!seen.has(key)) { seen.add(key); out.push(it); }
          });
        }
      });
    });
    wordLists.set(mod, out);
    return out.slice();
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function readMistakes() {
    const list = STORE.get('sp5.mistakes', []);
    return Array.isArray(list) ? list : [];
  }

  function saveMistakes(list) {
    STORE.set('sp5.mistakes', list.slice(-160));
  }

  function addMistake(en, ru, mod) {
    if (!en) return;
    const list = readMistakes();
    const key = String(en).toLowerCase();
    const found = list.find(x => x && x.en && x.en.toLowerCase() === key && x.mod === mod);
    if (found) {
      found.ru = ru || found.ru;
      found.n = (found.n || 1) + 1;
    } else {
      list.push({ en: en, ru: ru || '', mod: mod || '', n: 1 });
    }
    saveMistakes(list);
  }

  function removeMistake(en, mod) {
    const key = String(en || '').toLowerCase();
    saveMistakes(readMistakes().filter(x => !(x && x.en && x.en.toLowerCase() === key && x.mod === mod)));
  }

  function openCards(modId) {
    const mod = NODES.get(modId);
    if (!mod) return;
    const words = moduleWords(mod);
    if (!words.length) { toast('В этом модуле нет карточек со словами'); return; }
    const bad = new Set(readMistakes().filter(x => x && x.mod === mod.title).map(x => String(x.en).toLowerCase()));
    const hard = shuffle(words.filter(w => bad.has(String(w[0]).toLowerCase())));
    const rest = shuffle(words.filter(w => !bad.has(String(w[0]).toLowerCase())));
    state.cards = { list: hard.concat(rest), i: 0, known: 0, flipped: false, mod: mod };
    state.cardsOpen = true;
    if (!document.getElementById('cardsModal').contains(document.activeElement)) state.cardsReturnFocus = document.activeElement;
    const content = $('#cardsContent');
    content.style.setProperty('--mc', mod.color);
    content.style.setProperty('--mc-14', tint(mod.color, .14));
    content.style.setProperty('--mc-18', tint(mod.color, .18));
    content.style.setProperty('--mc-30', tint(mod.color, .3));
    content.style.setProperty('--mc-35', tint(mod.color, .35));
    content.style.setProperty('--mc-45', tint(mod.color, .45));
    $('#cardsModal').hidden = false;
    renderCardsShell();
  }

  function renderCardsShell() {
    const s = state.cards;
    const content = $('#cardsContent');
    content.innerHTML =
      '<div class="cards-head">' +
        '<div><p class="eyebrow">Карточки · ' + esc(s.mod.label) + '</p><h2 id="cardsTitle">' + esc(s.mod.title) + '</h2></div>' +
        '<button class="icon-btn" type="button" data-close-cards aria-label="Закрыть">' + icon('x') + '</button>' +
      '</div>' +
      '<div class="cards-stage"><div class="flash" id="flashCard" tabindex="0" role="button" aria-label="Перевернуть карточку"><div class="flash-inner">' +
        '<div class="flash-face front"><span class="flash-word" id="flashWord"></span>' +
          '<button class="flash-speak" type="button" data-card-say aria-label="Прослушать">' + icon('volume') + '</button>' +
          '<span class="flash-hint">нажмите, чтобы перевернуть</span></div>' +
        '<div class="flash-face back"><span class="flash-ru" id="flashRu"></span><span class="flash-hint" id="flashHint"></span></div>' +
      '</div></div></div>' +
      '<div class="cards-controls">' +
        '<button class="again" type="button" data-card="again">Не знаю</button>' +
        '<span class="cards-count" id="cardsCount"></span>' +
        '<button class="know" type="button" data-card="know">Знаю</button>' +
      '</div>' +
      '<div class="cards-bar"><i id="cardsBar"></i></div>';
    fillCard();
    const flash = $('#flashCard');
    if (flash) {
      try { flash.focus({ preventScroll: true }); } catch (error) { flash.focus(); }
    }
  }

  function fillCard() {
    const s = state.cards;
    if (!s) return;
    const item = s.list[s.i];
    const flash = $('#flashCard');
    if (!flash) return;
    flash.classList.remove('is-flipped');
    s.flipped = false;
    $('#flashWord').textContent = item[0];
    $('#flashRu').textContent = item[1];
    $('#flashHint').textContent = item[0];
    $('#cardsCount').textContent = (s.i + 1) + ' / ' + s.list.length;
    $('#cardsBar').style.width = Math.round((s.i / s.list.length) * 100) + '%';
  }

  function flipCard() {
    if (!state.cards) return;
    const flash = $('#flashCard');
    if (!flash) return;
    state.cards.flipped = !state.cards.flipped;
    flash.classList.toggle('is-flipped', state.cards.flipped);
  }

  function advanceCard(known) {
    const s = state.cards;
    if (!s) return;
    const item = s.list[s.i];
    if (item) {
      if (known) removeMistake(item[0], s.mod.title);
      else addMistake(item[0], item[1], s.mod.title);
    }
    if (known) s.known++;
    s.i++;
    if (s.i >= s.list.length) { renderCardsDone(); return; }
    fillCard();
  }

  function renderCardsDone() {
    const s = state.cards;
    const content = $('#cardsContent');
    const all = s.known === s.list.length;
    content.innerHTML =
      '<div class="cards-head"><div><p class="eyebrow">Карточки · ' + esc(s.mod.label) + '</p><h2>' + esc(s.mod.title) + '</h2></div>' +
      '<button class="icon-btn" type="button" data-close-cards aria-label="Закрыть">' + icon('x') + '</button></div>' +
      '<div class="cards-done">' +
        '<div class="big">' + (all ? '🏆' : '✨') + '</div>' +
        '<h2>' + (all ? 'Все слова знаете!' : 'Хороший старт!') + '</h2>' +
        '<p>Знаю ' + s.known + ' из ' + s.list.length + ' слов. Повторите те, что вызвали сложности.</p>' +
        '<button type="button" data-restart>Пройти ещё раз</button>' +
      '</div>';
  }

  function restartCards() {
    if (!state.cards) return;
    state.cards.list = shuffle(state.cards.list);
    state.cards.i = 0;
    state.cards.known = 0;
    renderCardsShell();
  }

  function closeCards() {
    state.cardsOpen = false;
    state.cards = null;
    $('#cardsModal').hidden = true;
    const back = state.cardsReturnFocus;
    state.cardsReturnFocus = null;
    if (back && document.contains(back) && typeof back.focus === 'function' && back.getClientRects().length) {
      try { back.focus({ preventScroll: true }); } catch (error) {}
    }
  }

  /* =====================================================================
     Search
     ===================================================================== */
  let INDEX = null;

  function buildSearchIndex() {
    INDEX = [];
    const seen = new Set();
    MODULES.forEach(m => {
      INDEX.push({ kind: 'module', id: m.id, title: m.title, sub: m.ru, mark: m.icon, color: m.color });
      m.children.forEach(br => {
        INDEX.push({ kind: 'branch', id: br.id, title: br.title, sub: br.ru, ctx: m.title, mark: br.icon || '•', color: m.color });
        br.children.forEach(lf => {
          INDEX.push({ kind: 'leaf', id: lf.id, title: lf.title, sub: lf.ru, ctx: m.title, mark: '•', color: m.color, leaf: lf });
          (lf.data.blocks || []).forEach(b => {
            if (b.type === 'text' && b.glossary) {
              b.glossary.forEach(it => {
                const key = 'text|' + it[0].toLowerCase();
                if (seen.has(key)) return;
                seen.add(key);
                INDEX.push({
                  kind: 'word', id: lf.id, title: it[0], sub: it[1],
                  mark: 'Aa', color: m.color, leaf: lf, word: it[0]
                });
              });
              return;
            }
            if (b.type !== 'words' && b.type !== 'phrase') return;
            (b.items || []).forEach(it => {
              const key = b.type + '|' + it[0].toLowerCase();
              if (seen.has(key)) return;
              seen.add(key);
              INDEX.push({
                kind: b.type === 'phrase' ? 'phrase' : 'word',
                id: lf.id, title: it[0], sub: it[1],
                mark: b.type === 'phrase' ? '“”' : 'Aa',
                color: m.color, leaf: lf, word: it[0]
              });
            });
          });
        });
      });
    });
    LESSONS.forEach((list, modId) => {
      const mod = NODES.get(modId);
      if (!mod) return;
      list.forEach(lesson => {
        INDEX.push({
          kind: 'lesson', id: modId, code: lesson.code,
          title: lesson.code + ' · ' + lesson.title, sub: lesson.ru,
          ctx: mod.title, mark: '📘', color: mod.color
        });
      });
    });
    INDEX.forEach(item => {
      item.searchTitle = (item.title || '').toLowerCase();
      item.searchSub = (item.sub || '').toLowerCase();
    });
  }

  function markText(text, q) {
    const lower = text.toLowerCase();
    const i = lower.indexOf(q);
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }

  function runSearch(raw) {
    const q = String(raw || '').trim().toLowerCase();
    if (!q) { hideSearch(); return; }
    if (!INDEX) buildSearchIndex();
    const mods = [], lessons = [], topics = [], words = [], phrases = [];
    INDEX.forEach(item => {
      const t = item.searchTitle;
      const s = item.searchSub;
      if (item.kind === 'module') {
        if (t.includes(q) || s.includes(q)) mods.push(item);
      } else if (item.kind === 'lesson') {
        if (t.includes(q) || s.includes(q)) lessons.push(item);
      } else if (item.kind === 'branch' || item.kind === 'leaf') {
        if (t.includes(q) || s.includes(q)) topics.push(item);
      } else if (item.kind === 'word' && q.length >= 2) {
        if (t.includes(q) || s.includes(q)) words.push(item);
      } else if (item.kind === 'phrase' && q.length >= 2) {
        if (t.includes(q) || s.includes(q)) phrases.push(item);
      }
    });
    const rank = arr => arr.sort((a, b) => {
      const ia = a.searchTitle.indexOf(q);
      const ib = b.searchTitle.indexOf(q);
      return (ia === 0 ? -1 : 0) - (ib === 0 ? -1 : 0) || ia - ib;
    });
    rank(mods); rank(lessons); rank(topics); rank(words); rank(phrases);
    const groups = [];
    if (mods.length) groups.push({ label: 'Модули', items: mods.slice(0, 4) });
    if (lessons.length) groups.push({ label: 'Уроки', items: lessons.slice(0, 6) });
    if (topics.length) groups.push({ label: 'Темы', items: topics.slice(0, 6) });
    if (words.length) groups.push({ label: 'Слова', items: words.slice(0, 6) });
    if (phrases.length) groups.push({ label: 'Фразы', items: phrases.slice(0, 4) });

    if (!groups.length) {
      searchResults.innerHTML = '<div class="search-empty">Ничего не нашлось. Попробуйте <b>2a</b>, <b>Present</b>, <b>школа</b> или <b>food</b>.</div>';
    } else {
      searchResults.innerHTML = groups.map(g =>
        '<div class="search-group">' + g.label + '</div>' + g.items.map(item => {
          const kindLabel = item.kind === 'module' ? 'модуль' : item.kind === 'lesson' ? 'урок' : item.kind === 'branch' ? 'раздел' : item.kind === 'leaf' ? 'тема' : item.kind === 'phrase' ? 'фраза' : 'слово';
          let sub = (item.kind === 'word' || item.kind === 'phrase') ? item.leaf.title : item.sub;
          if ((item.kind === 'branch' || item.kind === 'leaf' || item.kind === 'lesson') && item.ctx) sub = item.sub + ' · ' + item.ctx;
          return '<button class="search-item" type="button" role="option" data-kind="' + item.kind + '" data-id="' + item.id + '"' +
            (item.code ? ' data-code="' + attr(item.code) + '"' : '') +
            (item.word ? ' data-word="' + attr(item.word) + '"' : '') +
            ' style="--mc:' + item.color + ';--mc-14:' + tint(item.color, .14) + '">' +
            '<span class="si-mark">' + esc(item.mark) + '</span>' +
            '<span class="si-copy"><span class="si-title">' + markText(item.title, q) + '</span><span class="si-sub">' + markText(sub, q) + '</span></span>' +
            '<span class="si-kind">' + kindLabel + '</span>' +
          '</button>';
        }).join('')
      ).join('');
    }
    searchResults.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    state.searchItems = $$('.search-item', searchResults);
    state.searchIndex = -1;
  }

  function hideSearch() {
    searchResults.hidden = true;
    searchInput.setAttribute('aria-expanded', 'false');
    state.searchIndex = -1;
    state.searchItems = [];
  }

  function selectSearch(delta) {
    if (!state.searchItems.length) return;
    state.searchIndex += delta;
    if (state.searchIndex < 0) state.searchIndex = state.searchItems.length - 1;
    if (state.searchIndex >= state.searchItems.length) state.searchIndex = 0;
    state.searchItems.forEach((el, i) => el.classList.toggle('is-selected', i === state.searchIndex));
    const el = state.searchItems[state.searchIndex];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function activateSearch() {
    const el = state.searchItems[state.searchIndex] || state.searchItems[0];
    if (el) pickSearch(el);
  }

  function pickSearch(el) {
    const kind = el.dataset.kind;
    const id = el.dataset.id;
    const word = el.dataset.word;
    hideSearch();
    searchInput.value = '';
    searchBox.classList.remove('has-value');
    searchInput.blur();
    if (kind === 'module' || kind === 'branch') applyFocus(id);
    else if (kind === 'lesson') openLesson(id, el.dataset.code);
    else if (kind === 'leaf') openLeaf(id);
    else if (kind === 'word') openLeaf(id, { highlight: word });
    else if (kind === 'phrase') openLeaf(id);
  }

  /* =====================================================================
     Toast, theme, help
     ===================================================================== */
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2600);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    STORE.set('sp5.theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f3f1ea' : '#05070f');
  }

  function initTheme() {
    const saved = STORE.get('sp5.theme', null);
    if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  }

  function openHelp() { $('#helpModal').hidden = false; }
  function closeHelp() { $('#helpModal').hidden = true; }

  /* =====================================================================
     Events
     ===================================================================== */
  function bindEvents() {
    const brand = $('#brandHome');
    if (brand) brand.addEventListener('click', e => { e.preventDefault(); applyFocus(null); });

    const economyMode = $('#economyMode');
    if (economyMode) {
      economyMode.checked = document.documentElement.dataset.economy === '1';
      economyMode.addEventListener('change', () => {
        document.documentElement.dataset.economy = economyMode.checked ? '1' : '0';
        STORE.set('sp5.economy', economyMode.checked);
      });
    }

    $('#themeBtn').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });

    const viewBtn = $('#viewBtn');
    if (viewBtn) viewBtn.addEventListener('click', () => {
      setView(state.view === 'grid' ? 'map' : 'grid');
    });

    $('#helpBtn').addEventListener('click', openHelp);
    $('#progressBtn').addEventListener('click', () => {
      if (window.SP5UI && window.SP5UI.openDashboard) { window.SP5UI.openDashboard(); return; }
      const done = state.progressDone || 0;
      toast('Изучено ' + done + ' из ' + TOTAL_LEAVES + ' тем · ' + Math.round((done / TOTAL_LEAVES) * 100) + '%');
    });

    $('#zoomIn').addEventListener('click', () => zoomCenter(1.18));
    $('#zoomOut').addEventListener('click', () => zoomCenter(1 / 1.18));
    $('#zoomFit').addEventListener('click', () => fitCamera(550));
    $('#zoomHome').addEventListener('click', () => applyFocus(null));

    dock.addEventListener('click', e => {
      const b = e.target.closest('[data-dock]');
      if (!b) return;
      if (b.dataset.dock === 'root') applyFocus(null);
      else applyFocus(b.dataset.dock);
    });

    const mhGrid = $('#mhGrid');
    if (mhGrid) {
      mhGrid.addEventListener('click', e => {
        const b = e.target.closest('[data-mh]');
        if (!b) return;
        state.view = 'map';
        STORE.set('sp5.view', 'map');
        updateViewButton();
        applyFocus(b.dataset.mh);
      });
    }

    crumbs.addEventListener('click', e => {
      const b = e.target.closest('[data-crumb]');
      if (!b) return;
      if (b.dataset.crumb === 'root') applyFocus(null);
      else applyFocus(b.dataset.crumb);
    });

    document.addEventListener('sp5:test-done', e => {
      if (!state.panelLesson) return;
      const mod = NODES.get(state.panelLesson.modId);
      const list = mod ? LESSONS.get(mod.id) : null;
      const lesson = list ? list.find(x => x.code === state.panelLesson.code) : null;
      if (mod && lesson && lesson.test && (!e.detail || e.detail.module === mod.title)) {
        renderProgressCheckPanel(mod, lesson, state.progress.has(lessonKey(mod, lesson)));
      }
    });

    const lessonRail = $('#lessonRail');
    if (lessonRail) {
      lessonRail.addEventListener('click', e => {
        const chip = e.target.closest('[data-lesson]');
        if (!chip) return;
        const focus = state.focusId ? NODES.get(state.focusId) : null;
        const mod = focus ? (focus.type === 'module' ? focus : focus.moduleNode) : null;
        if (mod) openLesson(mod.id, chip.dataset.lesson);
      });
    }

    panel.addEventListener('click', e => {
      if (e.target.closest('[data-close-panel]')) { closePanel(); return; }

      const speakOpen = e.target.closest('[data-open-speaking]');
      if (speakOpen) {
        if (window.SP5UI && window.SP5UI.openSpeaking) window.SP5UI.openSpeaking(speakOpen.dataset.openSpeaking);
        return;
      }

      const lessonTopic = e.target.closest('[data-open-topic]');
      if (lessonTopic) { openLeaf(lessonTopic.dataset.openTopic); return; }

      const retryPractice = e.target.closest('[data-practice-retry]');
      if (retryPractice) {
        const item = retryPractice.closest('[data-practice-key]');
        if (!item) return;
        savePracticeAnswer(item, null);
        item.classList.remove('is-answered', 'is-correct', 'is-wrong');
        item.querySelectorAll('.choice-opt').forEach(b => { b.disabled = false; b.classList.remove('is-correct', 'is-wrong'); });
        const verdict = item.querySelector('.choice-verdict');
        if (verdict) verdict.remove();
        const exp = item.querySelector('.choice-explain');
        if (exp) exp.hidden = true;
        const input = item.querySelector('.gap-input'), check = item.querySelector('[data-gap-check]'), result = item.querySelector('.gap-result');
        if (input) { input.disabled = false; input.value = ''; }
        if (check) check.disabled = false;
        if (result) { result.hidden = true; result.textContent = ''; }
        retryPractice.remove();
        return;
      }

      const gapCheck = e.target.closest('[data-gap-check]');
      if (gapCheck) { checkGap(gapCheck); return; }

      const writeSubmit = e.target.closest('[data-write-submit]');
      if (writeSubmit) {
        const block = writeSubmit.closest('[data-write-key]');
        const input = block && block.querySelector('[data-write-input]');
        const text = input ? input.value.trim() : '';
        if (!block || !text) { toast('Сначала напиши текст'); return; }
        if (!window.SP5_ANALYTICS || !SP5_ANALYTICS.submitWriting) { toast('Кабинет учителя не подключён'); return; }
        writeSubmit.disabled = true;
        writeSubmit.textContent = 'Отправляем…';
        const submit = window.SP5_STUDENT && SP5_STUDENT.id && SP5_STUDENT.submitWriting
          ? SP5_STUDENT.submitWriting({ modId: block.dataset.writeModId, code: block.dataset.writeCode, text: text })
          : SP5_ANALYTICS.submitWriting({ module: block.dataset.writeModule || '', lesson: block.dataset.writeCode || '', text: text });
        submit.then(() => {
          writeSubmit.textContent = 'Отправлено';
          const status = block.querySelector('[data-write-status]');
          if (status) status.textContent = 'Работа отправлена учителю.';
          toast('Работа отправлена учителю');
        }).catch(err => {
          writeSubmit.disabled = false;
          writeSubmit.textContent = 'Отправить учителю';
          toast('Не удалось отправить: ' + (err.message || err));
        });
        return;
      }

      const writeModel = e.target.closest('[data-write-model]');
      if (writeModel) {
        const block = writeModel.closest('.write-block');
        const model = block && block.querySelector('.write-model');
        if (model) {
          model.hidden = !model.hidden;
          writeModel.textContent = model.hidden ? 'Показать образец' : 'Скрыть образец';
        }
        return;
      }

      const lessonStudy = e.target.closest('[data-lesson-study]');
      if (lessonStudy && state.panelLesson) {
        const mod = NODES.get(state.panelLesson.modId);
        const list = mod ? LESSONS.get(mod.id) : null;
        const lesson = list ? list.find(x => x.code === state.panelLesson.code) : null;
        if (mod && lesson) toggleLessonStudied(mod, lesson);
        return;
      }

      if (e.target.closest('[data-start-progress]') && state.panelLesson) {
        const mod = NODES.get(state.panelLesson.modId);
        const list = mod ? LESSONS.get(mod.id) : null;
        const lesson = list ? list.find(x => x.code === state.panelLesson.code) : null;
        if (mod && lesson && lesson.final && window.SP5UI && SP5UI.openFinalTest) SP5UI.openFinalTest();
        else if (mod && window.SP5UI && SP5UI.openTest) SP5UI.openTest(mod.id);
        return;
      }

      if (e.target.closest('[data-lesson-test]') && state.panelLesson) {
        const mod = NODES.get(state.panelLesson.modId);
        const list = mod ? LESSONS.get(mod.id) : null;
        const lesson = list ? list.find(x => x.code === state.panelLesson.code) : null;
        if (mod && lesson && lesson.final && window.SP5UI && SP5UI.openFinalTest) SP5UI.openFinalTest();
        else if (mod && window.SP5UI && SP5UI.openTest) SP5UI.openTest(mod.id);
        return;
      }

      const lessonPrev = e.target.closest('[data-lesson-prev]');
      if (lessonPrev && state.panelLesson) {
        const mod = NODES.get(state.panelLesson.modId);
        const list = mod ? LESSONS.get(mod.id) : null;
        if (mod && list) {
          const i = list.findIndex(x => x.code === state.panelLesson.code);
          if (i > 0) openLesson(mod.id, list[i - 1].code);
        }
        return;
      }

      const lessonNext = e.target.closest('[data-lesson-next]');
      if (lessonNext && state.panelLesson) {
        const mod = NODES.get(state.panelLesson.modId);
        const list = mod ? LESSONS.get(mod.id) : null;
        if (mod && list) {
          const i = list.findIndex(x => x.code === state.panelLesson.code);
          if (i >= 0 && i < list.length - 1) openLesson(mod.id, list[i + 1].code);
        }
        return;
      }

      const study = e.target.closest('[data-study]');
      if (study) {
        const lf = NODES.get(state.panelLeafId);
        if (lf) toggleStudied(lf);
        return;
      }
      if (e.target.closest('[data-cards]')) {
        const lf = NODES.get(state.panelLeafId);
        if (lf) openCards(lf.moduleNode.id);
        return;
      }
      if (e.target.closest('[data-test]')) {
        const lf = NODES.get(state.panelLeafId);
        if (lf && window.SP5UI && SP5UI.openTest) SP5UI.openTest(lf.moduleNode.id);
        return;
      }
      if (e.target.closest('[data-read-aloud]')) {
        const sec = e.target.closest('.reading');
        const ps = sec ? $$('p', sec).map(p => p.textContent).join(' ') : '';
        if (ps) speak(ps);
        return;
      }
      if (e.target.closest('[data-reading-mode]')) {
        const sec = e.target.closest('.reading');
        if (!sec) return;
        const on = sec.classList.toggle('is-reading');
        const btn = e.target.closest('[data-reading-mode]');
        if (btn) {
          btn.classList.toggle('is-on', on);
          const label = btn.querySelector('span');
          if (label) label.textContent = on ? 'Обычный вид' : 'Режим чтения';
        }
        return;
      }
      const prev = e.target.closest('[data-prev]');
      if (prev) {
        const lf = NODES.get(state.panelLeafId);
        if (lf) {
          const list = moduleLeaves(lf.moduleNode);
          const i = list.indexOf(lf);
          if (i > 0) openLeaf(list[i - 1].id);
        }
        return;
      }
      const next = e.target.closest('[data-next]');
      if (next) {
        const lf = NODES.get(state.panelLeafId);
        if (lf) {
          const list = moduleLeaves(lf.moduleNode);
          const i = list.indexOf(lf);
          if (i < list.length - 1) openLeaf(list[i + 1].id);
        }
        return;
      }

      const reveal = e.target.closest('[data-reveal]');
      if (reveal) {
        const item = reveal.closest('.task-item');
        const answer = item && item.querySelector('.task-answer');
        if (answer) {
          const show = answer.hidden;
          answer.hidden = !show;
          reveal.textContent = show ? 'Скрыть ответ' : 'Показать ответ';
          reveal.setAttribute('aria-expanded', show ? 'true' : 'false');
          reveal.classList.toggle('is-open', show);
        }
        return;
      }

      const matchBtn = e.target.closest('.match-btn');
      if (matchBtn) {
        const block = matchBtn.closest('.match-block');
        if (!block || matchBtn.disabled || block.classList.contains('is-complete')) return;
        const side = matchBtn.dataset.matchSide;
        const current = block.querySelector('.match-btn.is-selected[data-match-side="' + side + '"]');
        if (current === matchBtn) { matchBtn.classList.remove('is-selected'); return; }
        if (current) current.classList.remove('is-selected');
        matchBtn.classList.add('is-selected');
        const en = block.querySelector('.match-btn.is-selected[data-match-side="en"]');
        const ru = block.querySelector('.match-btn.is-selected[data-match-side="ru"]');
        const status = block.querySelector('.match-status');
        if (en && ru) {
          en.classList.remove('is-selected');
          ru.classList.remove('is-selected');
          if (en.dataset.matchPair === ru.dataset.matchPair) {
            en.classList.add('is-matched');
            ru.classList.add('is-matched');
            en.disabled = true;
            ru.disabled = true;
            if (block.querySelectorAll('.match-btn:not(.is-matched)').length === 0) {
              block.classList.add('is-complete');
              if (status) status.textContent = 'Готово! Все пары собраны.';
            } else if (status) {
              status.textContent = 'Верно! Теперь найди следующую пару.';
            }
          } else {
            en.classList.add('is-wrong');
            ru.classList.add('is-wrong');
            if (status) status.textContent = 'Не совпало. Попробуй ещё раз.';
            setTimeout(() => { en.classList.remove('is-wrong'); ru.classList.remove('is-wrong'); }, 600);
          }
        } else if (status) {
          status.textContent = side === 'en' ? 'Теперь выбери перевод справа.' : 'Теперь выбери английское слово слева.';
        }
        return;
      }

      const orderToken = e.target.closest('.order-token');
      if (orderToken) {
        const item = orderToken.closest('.order-item');
        if (!item || item.classList.contains('is-correct')) return;
        const slot = item.querySelector('[data-order-answer-slot]');
        const bank = item.querySelector('[data-order-bank]');
        if (orderToken.closest('[data-order-bank]')) slot.appendChild(orderToken);
        else bank.appendChild(orderToken);
        item.classList.remove('is-wrong');
        const result = item.querySelector('[data-order-result]');
        if (result) result.textContent = '';
        return;
      }

      const orderCheck = e.target.closest('[data-order-check]');
      if (orderCheck) {
        const item = orderCheck.closest('.order-item');
        if (!item || item.classList.contains('is-correct')) return;
        const slot = item.querySelector('[data-order-answer-slot]');
        const result = item.querySelector('[data-order-result]');
        const built = Array.from(slot.querySelectorAll('.order-token')).map(b => b.textContent).join(' ');
        const ok = normalizeAnswer(built) === normalizeAnswer(item.dataset.orderAnswer || '');
        item.classList.toggle('is-correct', ok);
        item.classList.toggle('is-wrong', !ok);
        if (result) result.textContent = ok ? 'Верно!' : 'Пока не так. Переставь слова и проверь снова.';
        if (ok) slot.querySelectorAll('.order-token').forEach(b => { b.disabled = true; });
        return;
      }

      const opt = e.target.closest('.choice-opt');
      if (opt) {
        const item = opt.closest('.choice-item');
        if (!item || item.classList.contains('is-answered')) return;
        const chosen = parseInt(opt.dataset.opt, 10);
        showChoiceAnswer(item, chosen, false);
        return;
      }

      const say = e.target.closest('[data-say]');
      if (say) speak(say.getAttribute('data-say'));
    });

    panelBody.addEventListener('input', e => {
      const gapInput = e.target.closest('.gap-input');
      if (gapInput) {
        const item = gapInput.closest('.gap-item');
        if (item) savePracticeAnswer(item, { value: gapInput.value, checked: false });
        return;
      }
      const input = e.target.closest('[data-write-input]');
      if (!input) return;
      const block = input.closest('.write-block');
      if (!block) return;
      const key = block.dataset.writeKey;
      const text = input.value;
      const all = readWritings();
      if (text.trim()) {
        all[key] = {
          key: key,
          text: text,
          updated: new Date().toISOString(),
          modId: block.dataset.writeModId,
          module: block.dataset.writeModule,
          code: block.dataset.writeCode,
          title: block.dataset.writeTitle
        };
      } else {
        delete all[key];
      }
      writeWritings(all);
      const count = block.querySelector('.write-count');
      if (count) count.textContent = wordsLabel(text.trim() ? text.trim().split(/\s+/).length : 0) + ' · сохранено';
    });

    let lastScrollSave = 0;
    panelBody.addEventListener('scroll', () => {
      if (!state.panelLeafId) return;
      const now = Date.now();
      if (now - lastScrollSave < 350) return;
      lastScrollSave = now;
      const lf = NODES.get(state.panelLeafId);
      if (lf) saveLast(lf, panelBody.scrollTop, false);
    }, { passive: true });

    panelBody.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.closest('.gap-input')) {
        e.preventDefault();
        const btn = e.target.closest('.gap-item') && e.target.closest('.gap-item').querySelector('[data-gap-check]');
        if (btn && !btn.disabled) btn.click();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const spoken = e.target.closest('.word, .phrase, .example-en');
      if (spoken) { e.preventDefault(); speak(spoken.dataset.say); }
    });

    scrim.addEventListener('click', () => closePanel());

    const cardsModal = $('#cardsModal');
    cardsModal.addEventListener('click', e => {
      if (e.target === cardsModal) { closeCards(); return; }
      if (e.target.closest('[data-close-cards]')) { closeCards(); return; }
      if (e.target.closest('[data-restart]')) { restartCards(); return; }
      if (e.target.closest('[data-card-say]')) {
        e.stopPropagation();
        if (state.cards) speak(state.cards.list[state.cards.i][0]);
        return;
      }
      if (e.target.closest('#flashCard')) { flipCard(); return; }
      const act = e.target.closest('[data-card]');
      if (act) { advanceCard(act.dataset.card === 'know'); return; }
    });

    const helpModal = $('#helpModal');
    helpModal.addEventListener('click', e => {
      if (e.target === helpModal || e.target.closest('[data-close-modal]')) closeHelp();
    });

    searchInput.addEventListener('input', () => {
      searchBox.classList.toggle('has-value', searchInput.value.length > 0);
      runSearch(searchInput.value);
    });
    searchInput.addEventListener('focus', () => {
      if (state.panelOpen) closePanel();
      if (searchInput.value.trim()) runSearch(searchInput.value);
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (searchResults.hidden) runSearch(searchInput.value); selectSearch(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selectSearch(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); activateSearch(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideSearch(); searchInput.blur(); }
    });
    searchResults.addEventListener('click', e => {
      const el = e.target.closest('.search-item');
      if (el) pickSearch(el);
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('.search')) hideSearch();
    });

    document.addEventListener('keydown', e => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable);
      if (e.key === 'Escape') {
        if (state.cardsOpen) { closeCards(); return; }
        if (!$('#helpModal').hidden) { closeHelp(); return; }
        if (!searchResults.hidden) { hideSearch(); searchInput.blur(); return; }
        if (state.panelOpen) { closePanel(); return; }
        if (state.focusId) { goUp(); return; }
        return;
      }
      if (typing) return;
      if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault(); zoomCenter(1.15);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault(); zoomCenter(1 / 1.15);
      } else if (e.key === '?' ) {
        e.preventDefault(); openHelp();
      }
    });

    document.addEventListener('keydown', e => {
      if (!state.cardsOpen) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flipCard(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); advanceCard(true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); advanceCard(false); }
    });

    bindMapGestures();
  }

  function bindMapGestures() {
    const pointers = new Map();
    let drag = null;
    let pinch = null;
    let gestureFrame = null;

    function queueGestureCam(x, y, s) {
      const c = state.cam;
      c.x = x; c.y = y; c.s = s; c.t0 = null;
      if (gestureFrame !== null) return;
      gestureFrame = requestAnimationFrame(() => {
        gestureFrame = null;
        applyCam();
      });
    }

    function flushGestureCam() {
      if (gestureFrame === null) return;
      cancelAnimationFrame(gestureFrame);
      gestureFrame = null;
      applyCam();
    }

    stage.addEventListener('pointerdown', e => {
      if (e.button !== undefined && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, cx: state.cam.x, cy: state.cam.y, moved: false };
        state.cam.t0 = null;
      } else if (pointers.size === 2) {
        const p = Array.from(pointers.values());
        pinch = {
          d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1,
          s: state.cam.s,
          cx: (p[0].x + p[1].x) / 2,
          cy: (p[0].y + p[1].y) / 2,
          camx: state.cam.x,
          camy: state.cam.y
        };
        drag = null;
      }
    });

    window.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2 && pinch) {
        const p = Array.from(pointers.values());
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
        const s = clamp(pinch.s * (d / pinch.d), .3, 2.4);
        const cx = (p[0].x + p[1].x) / 2;
        const cy = (p[0].y + p[1].y) / 2;
        const x = cx - (pinch.cx - pinch.camx) * (s / pinch.s);
        const y = cy - (pinch.cy - pinch.camy) * (s / pinch.s);
        queueGestureCam(x, y, s);
        state.suppressClick = true;
      } else if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 4) {
          drag.moved = true;
          stage.classList.add('is-dragging');
        }
        if (drag.moved) {
          queueGestureCam(drag.cx + dx, drag.cy + dy, state.cam.s);
          state.suppressClick = true;
        }
      }
    });

    const release = e => {
      flushGestureCam();
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        stage.classList.remove('is-dragging');
        drag = null;
        pinch = null;
        if (state.suppressClick) {
          setTimeout(() => { state.suppressClick = false; }, 0);
        }
      } else if (pointers.size === 1) {
        const p = Array.from(pointers.values())[0];
        drag = { x: p.x, y: p.y, cx: state.cam.x, cy: state.cam.y, moved: false };
        pinch = null;
      }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);

    stage.addEventListener('wheel', e => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0014));
    }, { passive: false });

    stage.addEventListener('dblclick', e => {
      if (e.target.closest('.node')) return;
      fitCamera(550);
    });

    stage.addEventListener('click', e => {
      if (state.suppressClick) return;
      if (state.panelOpen && !e.target.closest('.node')) closePanel();
    });

    let rt = null;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        updateSearchPlaceholder();
        if (!mapReady) {
          if (window.innerWidth >= 820 && state.view === 'map' && !state.focusId) finishMapBoot();
          else updateMobileHome();
          return;
        }
        NODES.forEach(n => { n.w = n.el.offsetWidth || n.w; n.h = n.el.offsetHeight || n.h; });
        applyFocus(state.focusId, { keepPanel: true });
        if (state.panelOpen) fitCamera(400);
      }, 160);
    });
  }

  /* =====================================================================
     Boot
     ===================================================================== */
  function updateSearchPlaceholder() {
    if (searchInput) searchInput.placeholder = window.innerWidth < 560 ? 'Поиск…' : 'Найти модуль, тему или слово…';
  }

  let mapReady = false;

  function finishMapBoot(skipInitialFocus) {
    if (mapReady) return;
    mountAll();
    mapReady = true;

    NODES.forEach(n => {
      n.x = 0; n.y = 0; n.s = n.type === 'root' ? .9 : .5; n.o = 0;
      applyNode(n);
    });
    state.cam.x = window.innerWidth / 2;
    state.cam.y = window.innerHeight / 2;
    state.cam.s = .88;
    applyCam();

    updateProgress();
    updateHint();
    if (!skipInitialFocus) applyFocus(null);
    state.booted = true;
  }

  function boot() {
    initTheme();
    updateSearchPlaceholder();
    initSpeech();
    applyGrammarPractice();
    applyExtras();
    applyWritingBlocks();
    stripUncheckableTasks();
    stripRussianNotes();
    removeEmptyLeaves();
    applySpeakingTasks();
    applyStudyTips();
    applyMiniGames();
    applyReadingExtra();
    buildTree();
    applySupplementalPractice();
    buildLessons();
    const params = new URLSearchParams(window.location.search);
    const mapNeedsParam = ['focus', 'leaf', 'lesson', 'cards', 'q', 'theme', 'view'].some(key => params.get(key));
    if (window.innerWidth < 820 && !mapNeedsParam) {
      buildDock();
      buildMobileHome();
      bindEvents();
      state.cam.x = window.innerWidth / 2;
      state.cam.y = window.innerHeight / 2;
      state.cam.s = .88;
      applyCam();
      updateProgress();
      updateMobileHome();
      state.booted = true;
      return;
    }

    finishMapBoot();
    buildDock();
    buildMobileHome();
    bindEvents();

    if (params.get('theme') === 'light' || params.get('theme') === 'dark') applyTheme(params.get('theme'));
    const startView = params.get('view');
    if (startView === 'grid' || startView === 'map') {
      state.view = startView;
      STORE.set('sp5.view', startView);
      updateViewButton();
      updateMobileHome();
    }
    const startFocus = params.get('focus');
    const startLeaf = params.get('leaf');
    const startCards = params.get('cards');
    if (startFocus && NODES.has(startFocus)) applyFocus(startFocus);
    const startLesson = params.get('lesson');
    if (startLesson) {
      let found = null;
      LESSONS.forEach((list, modId) => {
        const lesson = list.find(x => x.code === startLesson);
        if (lesson && !found) found = { modId: modId, code: lesson.code };
      });
      if (found) openLesson(found.modId, found.code);
    }
    if (startLeaf && NODES.has(startLeaf)) openLeaf(startLeaf, { highlight: params.get('word') || '' });
    if (startCards && NODES.has(startCards)) setTimeout(() => openCards(startCards), 120);
    const startQuery = params.get('q');
    if (startQuery) {
      searchInput.value = startQuery;
      searchBox.classList.add('has-value');
      runSearch(startQuery);
    }

  }

  boot();

  window.SP5 = {
    state: state,
    NODES: NODES,
    MODULES: MODULES,
    LESSONS: LESSONS,
    ROOT: ROOT,
    TOTAL_LEAVES: TOTAL_LEAVES,
    openLeaf: openLeaf,
    openLesson: openLesson,
    setView: setView,
    readWritings: readWritings,
    deleteWriting: deleteWriting,
    openCards: openCards,
    closePanel: closePanel,
    applyFocus: applyFocus,
    moduleLeaves: moduleLeaves,
    moduleWords: moduleWords,
    speak: speak,
    toast: toast,
    updateProgress: updateProgress,
    readMistakes: readMistakes,
    addMistake: addMistake,
    removeMistake: removeMistake,
    icon: icon,
    esc: esc
  };
  document.dispatchEvent(new CustomEvent('sp5:ready'));
})();
