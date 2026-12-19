/* Spotlight 5: игровые экраны мини-игр в духе Wordwall. */
(function () {
  'use strict';

  var games = Object.create(null);
  var sequence = 0;
  var overlay = null;
  var current = null;
  var timerId = null;
  var lastFocus = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function plainCompare(value) {
    return String(value || '').toLowerCase()
      .replace(/[.,!?;:'"«»…—–\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function timeText(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
  }

  function form(block) {
    var isOrder = block.type === 'order';
    var exam = block.__arenaModule === 'Exam prep';
    var count = (block.items || []).length;
    return {
      isOrder: isOrder,
      exam: exam,
      title: isOrder ? 'Собери фразу' : (exam ? 'Неправильные глаголы' : 'Найди пару'),
      kicker: isOrder ? 'Шаблон · Собери фразу' : 'Шаблон · Найди пару',
      desc: isOrder
        ? 'Расставь слова по порядку. Каждая верная фраза приносит очки.'
        : (exam ? 'Соедини первую форму глагола со второй.' : 'Соедини английское слово с переводом. Собери все пары.'),
      meta: isOrder ? count + ' фразы' : (exam ? count + ' глаголов' : count + ' пар')
    };
  }

  function register(block) {
    if (!block.__arenaId) {
      block.__arenaId = 'arena-' + (++sequence);
      games[block.__arenaId] = {
        block: block,
        module: block.__arenaModule || 'Spotlight 5'
      };
    }
    return block.__arenaId;
  }

  function launcherHtml(block) {
    var id = register(block);
    var info = form(block);
    var art = info.isOrder
      ? '<span class="ww-art-token ww-art-token-a">?</span><span class="ww-art-token ww-art-token-b">!</span>'
      : '<span class="ww-art-card ww-art-card-a">A</span><span class="ww-art-card ww-art-card-b">Я</span>';
    return '<section class="block ww-launcher ' + (info.isOrder ? 'ww-launcher-order' : 'ww-launcher-match') + '">' +
      '<div class="ww-launcher-art" aria-hidden="true">' + art + '</div>' +
      '<div class="ww-launcher-copy">' +
        '<span class="ww-launcher-kicker">' + esc(info.kicker) + '</span>' +
        '<h3>' + esc(info.title) + '</h3>' +
        '<p>' + esc(info.desc) + '</p>' +
        '<div class="ww-launcher-meta"><span>' + esc(block.__arenaModule || 'Spotlight 5') + '</span><span>' + esc(info.meta) + '</span></div>' +
      '</div>' +
      '<button class="ww-play-btn" type="button" data-arena-open="' + id + '"><span class="ww-play-icon" aria-hidden="true">▶</span> Играть</button>' +
    '</section>';
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'ww-overlay';
    overlay.className = 'ww-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Мини-игра Spotlight 5');
    overlay.tabIndex = -1;
    overlay.addEventListener('click', onOverlayClick);
    document.body.appendChild(overlay);
    document.body.classList.add('sp5-arena-open');
    document.addEventListener('keydown', onKeyDown);
    return overlay;
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeArena();
    }
  }

  function startRound(id) {
    var game = games[id];
    if (!game) return;
    if (timerId) { clearInterval(timerId); timerId = null; }
    var block = game.block;
    current = {
      id: id,
      block: block,
      type: block.type,
      module: game.module,
      started: Date.now(),
      elapsed: 0,
      score: 0,
      done: 0,
      total: (block.items || []).length,
      matched: 0,
      locked: false,
      matchLeft: [],
      matchRight: [],
      orderIndex: 0,
      orderLocked: false,
      orderWords: [],
      orderAnswer: '',
      finished: false
    };
    if (block.type === 'match') {
      current.matchLeft = shuffle((block.items || []).map(function (_, i) { return i; }));
      current.matchRight = shuffle((block.items || []).map(function (_, i) { return i; }));
      renderMatch();
    } else {
      renderOrder();
    }
    tick();
    timerId = setInterval(tick, 250);
    if (overlay) overlay.focus({ preventScroll: true });
  }

  function openGame(id) {
    if (!games[id]) return;
    lastFocus = document.activeElement;
    ensureOverlay();
    startRound(id);
  }

  function closeArena() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (overlay) { overlay.remove(); overlay = null; }
    document.body.classList.remove('sp5-arena-open');
    document.removeEventListener('keydown', onKeyDown);
    current = null;
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }); } catch (error) {}
    }
    lastFocus = null;
  }

  function tick() {
    if (!current || current.finished || !overlay) return;
    current.elapsed = Date.now() - current.started;
    var el = overlay.querySelector('[data-ww-timer]');
    if (el) el.textContent = timeText(current.elapsed);
  }

  function topBar() {
    var isMatch = current.type === 'match';
    var labels = isMatch
      ? (current.module === 'Exam prep' ? ['Первая форма', 'Вторая форма'] : ['Английский', 'Перевод'])
      : [];
    return '<div class="ww-topbar">' +
        '<button type="button" class="ww-exit" data-ww-close><span aria-hidden="true">←</span> Назад</button>' +
        '<div class="ww-brand"><span class="ww-brand-mark" aria-hidden="true">✦</span> Spotlight 5 <span class="ww-brand-dot">•</span> Мини-игры</div>' +
        '<span class="ww-timer" data-ww-timer>0:00</span>' +
      '</div>' +
      '<div class="ww-head">' +
        '<div class="ww-head-copy">' +
          '<p class="ww-kicker">' + esc(current.module) + '</p>' +
          '<h1>' + esc(form(current.block).title) + '</h1>' +
          '<p class="ww-sub">' + (isMatch
            ? (current.module === 'Exam prep' ? 'Нажми на первую форму глагола, затем на вторую.' : 'Нажми на английское слово, затем на его перевод.')
            : 'Нажимай на слова в правильном порядке.') + '</p>' +
        '</div>' +
        '<div class="ww-stats">' +
          '<div class="ww-stat"><b data-ww-score>0</b><span>очков</span></div>' +
          '<div class="ww-stat"><b data-ww-progress>0 / ' + current.total + '</b><span>' + (isMatch ? 'пар' : 'фраз') + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="ww-progress" aria-hidden="true"><i data-ww-bar></i></div>' +
      (isMatch ? '<div class="ww-col-labels" aria-hidden="true"><span>' + labels[0] + '</span><span>' + labels[1] + '</span></div>' : '');
  }

  function updateStats() {
    if (!current || !overlay) return;
    var score = overlay.querySelector('[data-ww-score]');
    var progress = overlay.querySelector('[data-ww-progress]');
    var bar = overlay.querySelector('[data-ww-bar]');
    if (score) score.textContent = String(current.score);
    if (progress) progress.textContent = current.done + ' / ' + current.total;
    if (bar) bar.style.width = (current.total ? Math.round((current.done / current.total) * 100) : 0) + '%';
  }

  function setToast(text, kind) {
    if (!overlay) return;
    var el = overlay.querySelector('[data-ww-toast]');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'ww-toast' + (kind ? ' is-' + kind : '');
  }

  function renderMatch() {
    var block = current.block;
    var items = block.items || [];
    var left = current.matchLeft.map(function (i) {
      return '<button type="button" class="ww-tile ww-tile-en" data-ww-side="en" data-ww-pair="' + i + '">' + esc(items[i][0]) + '</button>';
    }).join('');
    var right = current.matchRight.map(function (i) {
      return '<button type="button" class="ww-tile ww-tile-alt" data-ww-side="alt" data-ww-pair="' + i + '">' + esc(items[i][1]) + '</button>';
    }).join('');
    overlay.setAttribute('data-game', 'match');
    overlay.innerHTML = '<div class="ww-arena">' +
      topBar() +
      '<section class="ww-board ww-match-board" aria-label="Найди пару">' +
        '<div class="ww-column">' + left + '</div>' +
        '<div class="ww-column">' + right + '</div>' +
      '</section>' +
      '<p class="ww-tip"><span aria-hidden="true">👆</span> Выбери слово в одном столбце, затем пару в другом.</p>' +
      '<div class="ww-toast" data-ww-toast role="status" aria-live="polite"></div>' +
    '</div>';
    updateStats();
  }

  function handleMatchClick(event) {
    if (!current || current.locked || current.finished) return;
    var tile = event.target.closest ? event.target.closest('.ww-tile') : null;
    if (!tile || !overlay.contains(tile) || tile.classList.contains('is-matched')) return;

    var side = tile.getAttribute('data-ww-side');
    var picked = overlay.querySelector('.ww-tile.is-picked');
    if (picked === tile) { picked.classList.remove('is-picked'); return; }
    if (picked && picked.getAttribute('data-ww-side') === side) picked.classList.remove('is-picked');
    tile.classList.add('is-picked');
    var selected = overlay.querySelectorAll('.ww-tile.is-picked');
    if (selected.length < 2) return;

    var first = selected[0];
    var second = selected[1];
    first.classList.remove('is-picked');
    second.classList.remove('is-picked');
    if (first.getAttribute('data-ww-pair') === second.getAttribute('data-ww-pair')) {
      first.classList.add('is-matched');
      second.classList.add('is-matched');
      first.disabled = true;
      second.disabled = true;
      current.matched += 1;
      current.done += 1;
      current.score += 10;
      updateStats();
      setToast('Верно! +10 очков', 'ok');
      if (current.matched >= current.total) {
        var finishedRound = current;
        setTimeout(function () { if (current === finishedRound) finishGame(); }, 520);
      }
    } else {
      first.classList.add('is-wrong');
      second.classList.add('is-wrong');
      current.locked = true;
      setToast('Не эта пара. Попробуй ещё раз.', 'bad');
      setTimeout(function () {
        first.classList.remove('is-wrong');
        second.classList.remove('is-wrong');
        if (current) current.locked = false;
      }, 520);
    }
  }

  function renderOrder() {
    var block = current.block;
    var item = (block.items || [])[current.orderIndex] || {};
    var words = (item.words && item.words.length ? item.words : String(item.answer || '').split(/\s+/)).filter(Boolean);
    current.orderWords = words.slice();
    current.orderAnswer = item.answer || words.join(' ');
    current.orderLocked = false;
    var order = shuffle(words.map(function (_, i) { return i; }));
    if (words.length > 1 && order.join(' ') === words.map(function (_, i) { return i; }).join(' ')) order.reverse();
    var tiles = order.map(function (i, pos) {
      return '<button type="button" class="ww-word c' + (pos % 4) + '" data-ww-word="' + i + '">' + esc(words[i]) + '</button>';
    }).join('');
    overlay.setAttribute('data-game', 'order');
    overlay.innerHTML = '<div class="ww-arena ww-arena-order">' +
      topBar() +
      '<section class="ww-order-panel">' +
        '<div class="ww-order-step">Фраза ' + (current.orderIndex + 1) + ' из ' + current.total + '</div>' +
        '<div class="ww-hint"><span>Перевод</span><p>' + esc(item.hint || 'Собери предложение из слов.') + '</p></div>' +
        '<div class="ww-answer-zone" data-ww-slot aria-label="Твоё предложение"></div>' +
        '<div class="ww-bank" data-ww-bank>' + tiles + '</div>' +
        '<div class="ww-order-actions">' +
          '<button class="ww-check-btn" type="button" data-ww-check disabled>Проверить</button>' +
          '<span class="ww-feedback" data-ww-feedback role="status" aria-live="polite"></span>' +
        '</div>' +
      '</section>' +
      '<div class="ww-toast" data-ww-toast role="status" aria-live="polite"></div>' +
    '</div>';
    updateStats();
    refreshCheck();
  }

  function refreshCheck() {
    if (!overlay || !current) return;
    var check = overlay.querySelector('[data-ww-check]');
    var slot = overlay.querySelector('[data-ww-slot]');
    if (!check || !slot) return;
    check.disabled = current.orderLocked || slot.children.length !== current.orderWords.length;
  }

  function setFeedback(text, kind) {
    if (!overlay) return;
    var el = overlay.querySelector('[data-ww-feedback]');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'ww-feedback' + (kind ? ' is-' + kind : '');
  }

  function handleOrderClick(event) {
    if (!current || current.finished) return;
    var token = event.target.closest ? event.target.closest('.ww-word') : null;
    if (token) {
      if (current.orderLocked) return;
      var slot = overlay.querySelector('[data-ww-slot]');
      var bank = overlay.querySelector('[data-ww-bank]');
      if (!slot || !bank) return;
      if (token.parentElement === bank) slot.appendChild(token);
      else bank.appendChild(token);
      slot.classList.remove('is-wrong');
      setFeedback('', '');
      refreshCheck();
      return;
    }
    var check = event.target.closest ? event.target.closest('[data-ww-check]') : null;
    if (!check || check.disabled || current.orderLocked) return;
    var answerSlot = overlay.querySelector('[data-ww-slot]');
    var tokens = answerSlot.querySelectorAll('.ww-word');
    var built = Array.prototype.map.call(tokens, function (t) { return t.textContent; }).join(' ');
    if (plainCompare(built) === plainCompare(current.orderAnswer)) {
      current.orderLocked = true;
      answerSlot.classList.add('is-correct');
      setFeedback('Верно! +10 очков', 'ok');
      current.score += 10;
      current.done += 1;
      updateStats();
      refreshCheck();
      var thisRound = current;
      setTimeout(function () {
        if (current !== thisRound) return;
        if (current.done >= current.total) finishGame();
        else {
          current.orderIndex += 1;
          renderOrder();
        }
      }, 950);
    } else {
      current.orderLocked = true;
      answerSlot.classList.add('is-wrong');
      setFeedback('Пока не так. Поменяй слова местами и попробуй ещё раз.', 'bad');
      refreshCheck();
      setTimeout(function () {
        if (!current) return;
        answerSlot.classList.remove('is-wrong');
        current.orderLocked = false;
        setFeedback('', '');
        refreshCheck();
      }, 650);
    }
  }

  function confettiMarkup() {
    var colors = ['#ffd45a', '#ff8fba', '#7ad7c4', '#8ea6ff', '#ffab66'];
    var out = '';
    for (var i = 0; i < 30; i += 1) {
      out += '<i style="--x:' + ((i * 37) % 100) + '%;--c:' + colors[i % colors.length] +
        ';--d:-' + ((i % 10) * 0.23).toFixed(2) + 's;--r:' + (i % 2 ? 28 : -22) + 'deg"></i>';
    }
    return out;
  }

  function finishGame() {
    if (!current || current.finished) return;
    current.finished = true;
    current.elapsed = Date.now() - current.started;
    if (timerId) { clearInterval(timerId); timerId = null; }
    var info = form(current.block);
    var heading = current.type === 'match'
      ? (current.module === 'Exam prep' ? 'Глаголы собраны!' : 'Все пары найдены!')
      : 'Все фразы собраны!';
    overlay.innerHTML = '<div class="ww-arena ww-win-arena">' +
      '<div class="ww-win-top">' +
        '<button type="button" class="ww-exit" data-ww-choose><span aria-hidden="true">←</span> К играм</button>' +
        '<span class="ww-win-brand">Spotlight 5 · Мини-игры</span>' +
        '<span></span>' +
      '</div>' +
      '<div class="ww-confetti" aria-hidden="true">' + confettiMarkup() + '</div>' +
      '<div class="ww-win-card">' +
        '<div class="ww-win-stars" aria-hidden="true"><span>★</span><span>★</span><span>★</span></div>' +
        '<div class="ww-win-emoji" aria-hidden="true">🎉</div>' +
        '<h1>' + heading + '</h1>' +
        '<p class="ww-win-sub">Игра «' + esc(info.title) + '» · ' + esc(current.module) + '</p>' +
        '<div class="ww-win-stats">' +
          '<div><b>' + current.score + '</b><span>очков</span></div>' +
          '<div><b>' + timeText(current.elapsed) + '</b><span>время</span></div>' +
        '</div>' +
        '<div class="ww-win-actions">' +
          '<button type="button" class="ww-btn ww-btn-primary" data-ww-replay>Играть ещё раз</button>' +
          '<button type="button" class="ww-btn ww-btn-ghost" data-ww-choose>К играм</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function onOverlayClick(event) {
    if (event.target.closest('[data-ww-close], [data-ww-choose]')) {
      closeArena();
      return;
    }
    if (event.target.closest('[data-ww-replay]')) {
      if (current) startRound(current.id);
      return;
    }
    if (!current || current.finished) return;
    if (current.type === 'match') handleMatchClick(event);
    else handleOrderClick(event);
  }

  document.addEventListener('click', function (event) {
    var opener = event.target.closest ? event.target.closest('[data-arena-open]') : null;
    if (opener) openGame(opener.getAttribute('data-arena-open'));
  });

  window.SP5_GAME_ARENA = {
    launcherHtml: launcherHtml,
    open: openGame,
    close: closeArena
  };
})();
