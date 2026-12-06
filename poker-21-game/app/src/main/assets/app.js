/*
 * 포커 21 — 화면/진행 담당
 * 규칙은 game.js(Game)에 있고, 이 파일은 렌더링·20초 타이머·능력 모달·결과 화면만 맡습니다.
 */
(function () {
  'use strict';

  var P = window.Poker21;

  /** 화면에 표시하는 버전입니다. index.html 의 meta[name=poker21-version] 과 같아야 합니다. */
  var APP_VERSION = '1.0.3';

  function reportError(message) {
    if (typeof window.__poker21BootError === 'function') {
      window.__poker21BootError(message);
    } else if (window.console && window.console.error) {
      window.console.error(message);
    }
  }

  // game.js 가 로드되지 않으면 여기서 멈추고, 화면에 원인을 남깁니다.
  if (!P || typeof P.Game !== 'function') {
    reportError('게임 규칙 파일(game.js)을 불러오지 못했습니다.');
    return;
  }

  // 시작 화면 상태로 만듭니다. '게임 시작' 버튼을 누르기 전에는 카드도 타이머도 없습니다.
  var G = new P.Game({ autoStart: false });

  var TURN_MS = 20000;      // 결정당 20초
  var DEAL_DELAY = 420;     // 딜러 카드 간격
  var MAX_DEALER_DRAWS = 20;

  var busy = false;         // 딜러 연출/정산 중 입력 잠금
  var sheet = null;         // 열려 있는 모달 엘리먼트
  var seenCards = Object.create(null);
  var toastTimer = 0;

  var timer = { remain: TURN_MS, active: false, paused: false, last: 0, raf: 0 };

  // ---------------------------------------------------------------- 유틸

  function $(id) { return document.getElementById(id); }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function toast(message) {
    var node = $('toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('show'); }, 2100);
  }

  // ---------------------------------------------------------------- 타이머

  function startTimer() {
    stopTimer();
    if (G.phase !== 'player' || sheet) return;
    timer.remain = TURN_MS;
    timer.active = true;
    timer.paused = false;
    timer.last = performance.now();
    timer.raf = requestAnimationFrame(tickTimer);
    updateTimerUI();
  }

  function tickTimer(now) {
    if (!timer.active) return;
    var delta = now - timer.last;
    timer.last = now;
    if (!timer.paused) timer.remain -= delta;

    if (timer.remain <= 0) {
      timer.remain = 0;
      updateTimerUI();
      stopTimer();
      onTimeout();
      return;
    }
    updateTimerUI();
    timer.raf = requestAnimationFrame(tickTimer);
  }

  function stopTimer() {
    timer.active = false;
    timer.paused = false;
    if (timer.raf) cancelAnimationFrame(timer.raf);
    timer.raf = 0;
    updateTimerUI();
  }

  function pauseTimer() {
    if (timer.active) timer.paused = true;
  }

  function resumeTimer() {
    if (timer.active) {
      timer.paused = false;
      timer.last = performance.now();
    }
  }

  function restartTimer() {
    if (G.phase === 'player' && !sheet) startTimer();
    else stopTimer();
  }

  function updateTimerUI() {
    var ratio = Math.max(0, Math.min(1, timer.remain / TURN_MS));
    var fill = $('timer-fill');
    var label = $('timer-label');
    var wrap = $('timer');

    fill.style.width = (ratio * 100).toFixed(2) + '%';
    fill.className = 'timer-fill' + (ratio <= 0.25 ? ' danger' : ratio <= 0.55 ? ' warn' : '');
    label.textContent = G.phase === 'player' ? (timer.remain / 1000).toFixed(1) + '초' : '대기';
    wrap.style.opacity = G.phase === 'player' ? '1' : '0';
  }

  function onTimeout() {
    if (G.phase !== 'player' || sheet || busy) return;
    toast('시간 초과 — 자동으로 스탠드합니다');
    doStand(true);
  }

  // ---------------------------------------------------------------- 렌더링

  function cardHTML(card, owner) {
    var isNew = !seenCards[card.id];
    seenCards[card.id] = true;
    var anim = isNew ? '' : ' no-anim';

    if (card.faceDown) {
      return '<div class="card facedown' + anim + '"><span class="back-mono">♠</span></div>';
    }

    var suit = P.SUITS[card.suit];
    var cls = 'card ' + (suit.red ? 'red' : 'black') + anim;
    var badge = '';

    if (owner === 'player' && P.isFace(card)) {
      if (P.abilityState(card) === 'ready') {
        cls += ' ability';
        if (G.canUseAbility(card)) cls += ' tappable';
        badge = '<span class="badge">능력</span>';
      } else {
        cls += ' used';
        badge = '<span class="badge used">사용됨</span>';
      }
    }

    return '<div class="' + cls + '" data-card="' + card.id + '">' +
      '<span class="corner tl"><span class="rank">' + card.rank + '</span><span class="suit">' + suit.symbol + '</span></span>' +
      '<span class="pip">' + suit.symbol + '</span>' +
      '<span class="corner br"><span class="rank">' + card.rank + '</span><span class="suit">' + suit.symbol + '</span></span>' +
      badge +
      '</div>';
  }

  function setHand(hostId, hand, owner) {
    var host = $(hostId);
    host.innerHTML = hand.map(function (card) { return cardHTML(card, owner); }).join('');
    host.className = 'hand' + (hand.length >= 6 ? ' tight' : '') + (hand.length >= 8 ? ' tighter' : '');
  }

  function render() {
    setHand('dealer-hand', G.dealerHand, 'dealer');
    setHand('player-hand', G.playerHand, 'player');

    var dealerTotal = $('dealer-total');
    if (!G.dealerRevealed) {
      dealerTotal.textContent = '?';
      dealerTotal.className = 'total hidden-value';
    } else {
      var dv = G.dealerValue();
      dealerTotal.textContent = dv > 21 ? dv + ' 버스트' : String(dv);
      dealerTotal.className = 'total' + (dv > 21 ? ' bust' : '');
    }

    var pv = G.playerValue();
    var playerTotal = $('player-total');
    playerTotal.textContent = pv > 21 ? pv + ' 버스트' : String(pv);
    playerTotal.className = 'total' + (pv > 21 ? ' bust' : '');

    $('deck-count').textContent = '덱 ' + G.playerDeck.length;

    $('score').textContent = scoreText();
    var startScore = $('start-score');
    if (startScore) startScore.textContent = scoreText();

    var status = $('status');
    status.textContent = statusText();
    var busting = G.phase === 'player' && pv > 21;
    status.className = 'status' + (busting ? ' bust' : '');
    var bustBadge = $('bust-badge');
    if (bustBadge) bustBadge.hidden = !busting;

    updateButtons();
    updateTimerUI();
  }

  function statusText() {
    if (G.phase === 'idle') return '게임 시작 버튼을 누르면 라운드 1이 시작됩니다';
    if (G.phase === 'dealer') return '딜러가 카드를 확인하는 중…';
    if (G.phase === 'result') return G.result ? G.result.title : '라운드 종료';

    var value = G.playerValue();
    if (value > 21) {
      return hasReadyAbility()
        ? '버스트 상태 (21 초과) — 능력을 써서 복구하거나 스탠드를 누르세요'
        : '버스트 상태 (21 초과) — 스탠드를 누르면 턴이 끝납니다';
    }
    if (P.isJackpot(G.playerHand)) return '잭팟! 두 장으로 21';
    if (value === 21) return '21 — 스탠드하면 승부를 봅니다';
    if (hasReadyAbility()) return 'J·Q·K 카드를 탭하면 능력을 씁니다';
    if (value >= 17) return '히트 또는 스탠드 — 20초 안에 결정';
    return '히트 또는 스탠드';
  }

  function hasReadyAbility() {
    for (var i = 0; i < G.playerHand.length; i++) {
      if (P.abilityState(G.playerHand[i]) === 'ready') return true;
    }
    return false;
  }

  function scoreText() {
    return G.score.win + '승 · ' + G.score.lose + '패 · ' + G.score.draw + '무';
  }

  function updateButtons() {
    var canAct = G.phase === 'player' && !busy && !sheet;
    var busting = G.phase === 'player' && G.playerValue() > 21;
    $('btn-hit').disabled = !(canAct && G.playerValue() < 21 && G.playerDeck.length > 0);
    $('btn-stand').disabled = !canAct;

    // 버스트 상태에서는 히트가 잠기고 스탠드로 턴을 마무리한다는 것을 버튼에도 표시합니다.
    var hitSub = $('btn-hit-sub');
    if (hitSub) hitSub.textContent = busting ? '21 초과 — 불가' : '한 장 더';
    var standSub = $('btn-stand-sub');
    if (standSub) standSub.textContent = busting ? '버스트 확정 · 턴 종료' : '턴 종료';

    var tappable = document.querySelectorAll('#player-hand .card.tappable');
    if (!canAct) {
      for (var i = 0; i < tappable.length; i++) tappable[i].classList.remove('tappable');
    }
  }

  // ---------------------------------------------------------------- 시작 화면

  function showVersion() {
    var label = 'v' + APP_VERSION;
    var tag = $('version-tag');
    if (tag) tag.textContent = label;
    var startVersion = $('start-version');
    if (startVersion) startVersion.textContent = label;
  }

  /**
   * 앱이 APK 버전을 URL(?v=1.0.3)로 넘겨 줍니다.
   * 화면 파일(app.js)의 버전과 다르면 WebView 가 예전 파일을 캐시해서 보여주고 있다는 뜻입니다.
   */
  function versionFromUrl() {
    try {
      var match = /[?&]v=([^&]+)/.exec(window.location.search || '');
      return match ? decodeURIComponent(match[1]) : '';
    } catch (error) {
      return '';
    }
  }

  /** 시작 화면에서 '게임 시작'을 눌렀을 때만 라운드 1과 20초 타이머를 시작합니다. */
  function startGame() {
    if (busy) return;
    if (G.phase !== 'idle') return;      // 이미 시작된 판에서는 중복 탭을 무시합니다.

    closeSheet(true);                     // 시작 화면에서 규칙을 열어둔 채 시작하는 경우
    var start = $('start-screen');
    if (start) {
      start.classList.add('closing');
      setTimeout(function () {
        start.hidden = true;
        start.classList.remove('closing');
      }, 220);
    }

    G.startRound();
    seenCards = Object.create(null);
    busy = false;
    render();
    startTimer();
    toast('라운드 1 시작 — 20초 안에 결정하세요');
  }

  // ---------------------------------------------------------------- 모달

  function openSheet(innerHTML, options) {
    options = options || {};
    var previous = options.stack ? sheet : null;
    if (!options.stack) closeSheet(true);

    var overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = '<div class="sheet' + (options.sheetClass ? ' ' + options.sheetClass : '') + '">' + innerHTML + '</div>';
    overlay._prev = previous;
    overlay._onClose = (typeof options.onClose === 'function') ? options.onClose : null;
    if (previous) previous.style.display = 'none';
    document.body.appendChild(overlay);
    sheet = overlay;

    overlay.addEventListener('click', function (event) {
      if (event.target !== overlay) return;
      if (options.onBackdrop) options.onBackdrop();
      else closeSheet(true);
    });

    updateButtons();
    render();
    return overlay;
  }

  function closeSheet(silent) {
    if (!sheet) return;
    var overlay = sheet;
    var previous = overlay._prev || null;
    var onClose = overlay._onClose || null;
    overlay._onClose = null;
    sheet = previous;
    overlay.classList.add('closing');
    setTimeout(function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 150);
    if (previous) previous.style.display = '';

    // 모달을 닫을 때 뒷정리(스페이드 대기 카드 반환 등)를 먼저 합니다.
    if (onClose) {
      try {
        onClose();
      } catch (error) {
        reportError('모달 정리 중 오류: ' + (error && error.message ? error.message : error));
      }
    }

    updateButtons();
    render();

    // 타이머가 멈춰 있었다면(모달이 열린 채 시간이 끝난 경우 등) 다시 흐르게 합니다.
    if (!silent && G.phase === 'player' && !sheet) {
      if (timer.active) resumeTimer();
      else if (timer.remain > 0) startTimer();
    }
  }

  // ---------------------------------------------------------------- 진행

  function doHit() {
    if (busy || G.phase !== 'player' || sheet) return;
    pauseTimer();

    var result = G.hit();
    if (!result.ok) {
      toast(result.message);
      resumeTimer();
      return;
    }

    render();

    if (result.bust) {
      // 21을 넘어도 턴은 끝나지 않습니다. 능력으로 복구하거나 스탠드를 눌러야 정산됩니다.
      toast('버스트! 21을 넘었습니다 — 능력을 쓰거나 스탠드를 누르세요');
      startTimer();
      return;
    }
    if (result.jackpot) {
      toast('잭팟! 두 장으로 21 — 자동 승리');
      finishRound({ dealerDraws: false });
      return;
    }
    startTimer();
  }

  function doStand(auto) {
    if (busy || G.phase !== 'player' || sheet) return;
    stopTimer();
    G.stand();
    finishRound({ dealerDraws: true, auto: !!auto });
  }

  function finishRound(options) {
    options = options || {};
    if (busy) return;
    busy = true;
    stopTimer();
    closeSheet(true);

    if (G.phase === 'player') G.stand();
    if (G.pending) G.cancelPending();

    render();

    sleep(380).then(function () {
      G.revealDealer();
      render();
      return sleep(620);
    }).then(function drawLoop() {
      if (!options.dealerDraws) return null;
      if (G.dealerWantsCard()) {
        G.dealerDraw();
        render();
        return sleep(DEAL_DELAY + 160).then(drawLoop);
      }
      return null;
    }).then(function () {
      return sleep(320);
    }).then(function () {
      var result = G.resolve();
      render();
      saveStats();
      showResult(result);
      busy = false;
    }).catch(function (error) {
      // 정산 중 오류가 나도 게임이 잠긴 채 멈추지 않도록 되돌립니다.
      busy = false;
      reportError('라운드 정산 중 오류: ' + (error && error.message ? error.message : error));
      try {
        closeSheet(true);
        render();
        toast('오류가 발생해 라운드를 다시 시작합니다');
        nextRound();
      } catch (ignored) { /* 무시 */ }
    });
  }

  // ---------------------------------------------------------------- 결과 화면

  function showResult(result) {
    var icon = result.outcome === 'win' ? '🏆' : result.outcome === 'lose' ? '💥' : '🤝';
    var kicker = '라운드 ' + G.round + (result.playerJackpot ? ' · 잭팟' : '');

    var html =
      '<div class="result-kicker">' + escapeHtml(kicker) + '</div>' +
      '<div class="result-icon">' + icon + '</div>' +
      '<h2 class="result-title">' + escapeHtml(result.title) + '</h2>' +
      '<p class="result-detail">' + escapeHtml(result.detail) + '</p>' +
      '<div class="result-rows">' +
        '<div class="row"><span>플레이어</span><b>' + result.playerValue + ' <i>· ' + result.playerCards + '장</i></b></div>' +
        '<div class="row"><span>딜러</span><b>' + result.dealerValue + ' <i>· ' + result.dealerCards + '장</i></b></div>' +
        '<div class="row"><span>전적</span><b>' + G.score.win + '승 ' + G.score.lose + '패 ' + G.score.draw + '무</b></div>' +
      '</div>' +
      '<div class="sheet-actions">' +
        '<button class="btn primary" type="button" id="btn-next"><span class="btn-label">다음 라운드</span><span class="btn-sub">새 덱으로 다시</span></button>' +
        '<button class="btn ghost" type="button" id="btn-rules-result"><span class="btn-label">규칙</span><span class="btn-sub">게임 방법</span></button>' +
      '</div>';

    var overlay = openSheet(html, { sheetClass: 'result-sheet outcome-' + result.outcome });

    $('btn-next').addEventListener('click', nextRound);
    $('btn-rules-result').addEventListener('click', function () { openRules(); });
  }

  function nextRound() {
    closeSheet(true);
    G.startRound();
    seenCards = Object.create(null);
    busy = false;
    render();
    startTimer();
  }

  // ---------------------------------------------------------------- 카드 능력

  function onPlayerHandClick(event) {
    var target = event.target.closest ? event.target.closest('.card') : null;
    if (!target || !target.dataset.card) return;
    if (busy || G.phase !== 'player' || sheet) return;

    var cardId = Number(target.dataset.card);
    var card = G.findPlayerCard(cardId);
    if (!card) return;
    if (!P.isFace(card)) {
      toast('이 카드에는 능력이 없습니다');
      return;
    }
    if (card.abilityUsed) {
      toast('이번 라운드에 이미 사용한 능력입니다');
      return;
    }
    var preview = G.abilityPreview(card);
    if (!preview.ok) {
      toast(preview.message);
      return;
    }
    pauseTimer();
    if (preview.kind === 'remove') openHeartSheet(card);
    else if (preview.kind === 'shift') openShiftSheet(card, preview);
    else openSpadeSheet(card);
  }

  function suitChip(card) {
    var suit = P.SUITS[card.suit];
    return '<span class="change-chip' + (suit.red ? ' red' : '') + '">' + suit.symbol + ' ' + card.rank + '</span>';
  }

  function openHeartSheet(card) {
    var others = G.otherPlayerCards(card.id);
    var picks = others.map(function (other) {
      return '<button class="pick" type="button" data-remove="' + other.id + '">' +
        cardHTML(other, 'none') +
        '<span class="pick-label">제거</span>' +
        '</button>';
    }).join('');

    var overlay = openSheet(
      '<div class="sheet-head">' +
        '<span class="sheet-suit red">♥</span>' +
        '<div><h2 class="sheet-title">하트 능력</h2><p class="sheet-sub">' + suitChip(card) + ' 의 능력</p></div>' +
      '</div>' +
      '<p class="sheet-desc">이 카드만 남기고 <b>손패 1장을 제거</b>합니다. 제거한 카드는 이번 라운드 동안 돌아오지 않습니다.</p>' +
      '<div class="pick-grid">' + picks + '</div>' +
      '<div class="sheet-actions"><button class="btn ghost" type="button" id="btn-cancel"><span class="btn-label">취소</span></button></div>',
      { onBackdrop: function () { closeSheet(); } }
    );

    overlay.addEventListener('click', function (event) {
      var pick = event.target.closest ? event.target.closest('.pick') : null;
      if (pick && pick.dataset.remove) {
        var result = G.useAbility(card.id, { removeId: Number(pick.dataset.remove) });
        if (!result.ok) {
          toast(result.message);
          return;
        }
        applyAbility('♥ ' + P.SUITS[result.removed.suit].symbol + ' ' + result.removed.rank + ' 제거');
        return;
      }
      if (event.target.closest && event.target.closest('#btn-cancel')) {
        closeSheet();
      }
    });
  }

  function openShiftSheet(card, preview) {
    var suit = P.SUITS[card.suit];
    var steps = card.suit === 'D' ? -2 : 2;
    var rows = preview.changes.map(function (change) {
      var changeSuit = P.SUITS[change.suit];
      return '<div class="change-row">' +
        '<span class="change-chip' + (changeSuit.red ? ' red' : '') + '">' + changeSuit.symbol + ' ' + change.from + '</span>' +
        '<span class="change-arrow">→</span>' +
        '<span class="change-chip after">' + changeSuit.symbol + ' ' + change.to + '</span>' +
        '</div>';
    }).join('');

    var overlay = openSheet(
      '<div class="sheet-head">' +
        '<span class="sheet-suit' + (suit.red ? ' red' : '') + '">' + suit.symbol + '</span>' +
        '<div><h2 class="sheet-title">' + suit.name + ' 능력</h2><p class="sheet-sub">' + suitChip(card) + ' 의 능력</p></div>' +
      '</div>' +
      '<p class="sheet-desc">양옆 카드의 값을 <b>' + (steps < 0 ? '2단계 내림' : '2단계 올림') + '</b>합니다. ' +
        '(A→2→3→…→K→A 순환, 무늬는 그대로)</p>' +
      '<div class="change-list">' + rows + '</div>' +
      '<p class="change-note">바뀐 랭크가 21을 넘으면 버스트 상태가 되지만, 턴은 끝나지 않습니다.<br/>다른 능력으로 21 이하로 되돌리거나 스탠드를 눌러 턴을 마칠 수 있습니다.<br/>랭크가 바뀐 카드는 새 랭크 기준으로 능력 유무가 정해집니다.</p>' +
      '<div class="sheet-actions">' +
        '<button class="btn ghost" type="button" id="btn-cancel"><span class="btn-label">취소</span></button>' +
        '<button class="btn primary" type="button" id="btn-confirm"><span class="btn-label">발동</span></button>' +
      '</div>',
      { onBackdrop: function () { closeSheet(); } }
    );

    overlay.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('#btn-cancel')) { closeSheet(); return; }
      if (event.target.closest && event.target.closest('#btn-confirm')) {
        var result = G.useAbility(card.id, {});
        if (!result.ok) { toast(result.message); return; }
        var parts = result.changes.map(function (change) {
          return P.SUITS[change.suit].symbol + change.from + '→' + change.to;
        });
        applyAbility(suit.symbol + ' ' + parts.join(' · '));
      }
    });
  }

  function openSpadeSheet(card) {
    var preview = G.spadePreview(card.id);
    if (!preview.ok) {
      toast(preview.message);
      resumeTimer();
      return;
    }

    var picks = preview.cards.map(function (drawn) {
      var suit = P.SUITS[drawn.suit];
      return '<button class="pick" type="button" data-choose="' + drawn.id + '">' +
        cardHTML(drawn, 'none') +
        '<span class="pick-label">이 카드로 교체</span>' +
        '</button>';
    }).join('');

    var overlay = openSheet(
      '<div class="sheet-head">' +
        '<span class="sheet-suit">♠</span>' +
        '<div><h2 class="sheet-title">스페이드 능력</h2><p class="sheet-sub">' + suitChip(card) + ' 의 능력</p></div>' +
      '</div>' +
      '<p class="sheet-desc">덱에서 무작위로 뽑은 <b>2장 중 1장</b>을 골라 이 스페이드 카드와 교체합니다. 고르지 않은 카드는 덱으로 돌아갑니다.</p>' +
      '<div class="pick-grid">' + picks + '</div>' +
      '<div class="sheet-actions"><button class="btn ghost" type="button" id="btn-cancel"><span class="btn-label">취소</span></button></div>',
      {
        onClose: function () {
          // 어떤 방식으로 닫히든(취소·배경 탭·뒤로 가기) 뽑아둔 2장을 덱으로 돌려놓습니다.
          try { G.cancelPending(); } catch (error) { /* 무시 */ }
        },
        onBackdrop: function () { closeSheet(); }
      }
    );

    overlay.addEventListener('click', function (event) {
      var pick = event.target.closest ? event.target.closest('.pick') : null;
      if (pick && pick.dataset.choose) {
        var result = G.spadeChoose(Number(pick.dataset.choose));
        if (!result.ok) { toast(result.message); return; }
        var suit = P.SUITS[result.chosen.suit];
        applyAbility('♠ → ' + suit.symbol + ' ' + result.chosen.rank + ' 로 교체');
        return;
      }
      if (event.target.closest && event.target.closest('#btn-cancel')) {
        closeSheet();
      }
    });
  }

  /** 능력 적용 후 공통 처리: 모달 닫기, 버스트/잭팟 확인, 타이머 재시작. */
  function applyAbility(message) {
    closeSheet(true);
    render();
    toast(message);

    var value = G.playerValue();
    if (value > 21) {
      // 능력으로 21을 넘겨도 턴은 계속됩니다. 다른 능력으로 복구하거나 스탠드로 마무리합니다.
      setTimeout(function () {
        toast('아직 21을 넘었습니다 — 능력을 더 쓰거나 스탠드를 누르세요');
      }, 420);
      startTimer();
      return;
    }
    if (P.isJackpot(G.playerHand)) {
      setTimeout(function () { finishRound({ dealerDraws: false }); }, 520);
      return;
    }
    startTimer();
  }

  // ---------------------------------------------------------------- 규칙

  function openRules() {
    pauseTimer();

    var html =
      '<div class="sheet-head">' +
        '<span class="sheet-suit">♠</span>' +
        '<div><h2 class="sheet-title">게임 규칙</h2><p class="sheet-sub">21에 가까울수록 이기는 카드 게임</p></div>' +
      '</div>' +
      '<div class="rules">' +
        '<h3>목표</h3>' +
        '<p>21을 넘지 않으면서 최대한 21에 가까운 합계를 만들면 이깁니다. 21을 넘은 상태로 턴을 마치면(스탠드) <b>버스트</b> 패배입니다.</p>'+
        '<h3>카드 값</h3>' +
        '<ul>' +
          '<li><b>2 ~ 10</b> : 숫자 그대로</li>' +
          '<li><b>J · Q · K</b> : 10</li>' +
          '<li><b>A</b> : 1 또는 11 — 11로 두면 21을 넘을 때 자동으로 1로 계산</li>' +
        '</ul>' +
        '<h3>잭팟 · 승부 판정</h3>' +
        '<div class="table-like">' +
          '<div class="rule-card"><strong>잭팟</strong> — 두 장으로 21을 만들면 특수 승리(자동 승리).</div>' +
          '<div class="rule-card"><strong>21 동점</strong> — 카드 수가 적은 쪽이 승리합니다.</div>' +
          '<div class="rule-card"><strong>그 외</strong> — 21 이하에서 합계가 높은 쪽이 승리하고, 합계와 카드 수가 모두 같으면 무승부입니다.</div>' +
        '</div>' +
        '<h3>덱</h3>' +
        '<p>플레이어와 딜러가 각자 <b>52장 개인 덱</b>(♥ ♦ ♣ ♠ × A, 2~10, J, Q, K)을 쓰며, 매 라운드 시작 때 새로 섞입니다.</p>' +
        '<h3>턴 진행</h3>' +
        '<ul>' +
          '<li>라운드 시작: 플레이어는 덱에서 1장, 딜러는 1장을 엎어서 받습니다.</li>' +
          '<li><b>히트</b> : 카드 1장 추가 (합계가 21 이상이면 할 수 없음)</li>' +
          '<li><b>스탠드</b> : 턴을 마칩니다. 21을 넘은 상태에서 스탠드하면 버스트 패배입니다.</li>' +
          '<li><b>버스트</b> : 합계가 21을 넘어도 턴이 저절로 끝나지 않습니다. 히트만 잠기고, 남은 능력으로 21 이하로 복구하거나 스탠드를 누를 때까지 계속할 수 있습니다.</li>' +
          '<li>결정마다 <b>20초</b>가 주어지고, 넘기면 자동으로 스탠드됩니다. (버스트 상태에서도 결정 시간은 다시 20초입니다)</li>' +
        '</ul>' +
        '<h3>딜러</h3>' +
        '<p>플레이어 턴이 끝나면 엎어둔 카드를 공개하고, 합계가 <b>17 미만</b>인 동안 계속 뽑습니다. 17 이상이 되면 A를 11로 세는 경우라도 멈춥니다. 딜러는 카드 능력을 쓰지 않습니다.</p>' +
        '<h3>카드 능력 (J · Q · K)</h3>' +
        '<p>J·Q·K 카드는 무늬별 능력을 가지며, <b>카드마다 한 라운드에 1회</b> 사용할 수 있습니다. 내 턴에 카드를 탭해 발동합니다.</p>' +
        '<div class="table-like">' +
          '<div class="rule-card"><strong class="suit-h">♥ 하트</strong> — 내 손패 1장을 제거합니다. (능력을 쓴 카드 자신은 제외)</div>' +
          '<div class="rule-card"><strong class="suit-d">♦ 다이아</strong> — 양옆 카드의 값을 2단계 <b>내림</b>. 예) 2→K, 3→A</div>' +
          '<div class="rule-card"><strong class="suit-c">♣ 클로버</strong> — 양옆 카드의 값을 2단계 <b>올림</b>. 예) K→2, A→3</div>' +
          '<div class="rule-card"><strong class="suit-s">♠ 스페이드</strong> — 덱에서 무작위 2장을 뽑아 1장을 골라 이 카드와 교체. 나머지는 덱으로 돌아갑니다.</div>' +
        '</div>' +
        '<h3>능력 세부 규칙</h3>' +
        '<ul>' +
          '<li>다이아·클로버는 양옆 카드가 모두 대상이며, 끝에 있는 카드는 옆에 있는 한 장에만 적용됩니다. 옆 카드가 없으면 발동할 수 없습니다.</li>' +
          '<li>능력으로 합계가 21을 넘으면 <b>버스트 상태</b>가 되지만 라운드는 끝나지 않습니다. 다른 능력으로 21 이하로 되돌리거나 스탠드로 턴을 마칠 수 있습니다.</li>' +
          '<li>랭크가 바뀐 카드는 바뀐 랭크를 기준으로 능력 보유 여부가 정해집니다.</li>' +
          '<li>제거·교체로 손에서 빠진 카드는 이번 라운드 동안 돌아오지 않고, 다음 라운드에 새 덱으로 초기화됩니다.</li>' +
        '</ul>' +
        '<p class="foot">포커 21 v' + APP_VERSION + ' · 전적은 기기에 저장되며, 앱을 지우면 함께 사라집니다.</p>' +
      '</div>' +
      '<div class="sheet-actions"><button class="btn primary" type="button" id="btn-close-rules"><span class="btn-label">닫기</span></button></div>';

    var overlay = openSheet(html, {
      stack: !!sheet,
      onBackdrop: function () { closeSheet(); }
    });
    overlay.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('#btn-close-rules')) closeSheet();
    });
  }

  // ---------------------------------------------------------------- 저장

  function loadStats() {
    try {
      var raw = localStorage.getItem('poker21.stats');
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.win !== 'number') return null;
      return { win: data.win | 0, lose: data.lose | 0, draw: data.draw | 0 };
    } catch (error) {
      return null;
    }
  }

  function saveStats() {
    try {
      localStorage.setItem('poker21.stats', JSON.stringify({
        win: G.score.win, lose: G.score.lose, draw: G.score.draw
      }));
    } catch (error) { /* 저장 실패는 게임 진행에 영향 없음 */ }
  }

  // ---------------------------------------------------------------- 시작

  function boot() {
    var stats = loadStats();
    if (stats) G.score = stats;

    showVersion();

    // 화면 파일 버전 확인 — APK 는 새 버전인데 WebView 가 예전 파일을 보여주는 경우를 바로 알 수 있게 합니다.
    var declared = document.querySelector('meta[name="poker21-version"]');
    var declaredVersion = declared ? declared.getAttribute('content') : '';
    var apkVersion = versionFromUrl();
    if (declaredVersion && declaredVersion !== APP_VERSION) {
      reportError('화면 파일과 스크립트 버전이 다릅니다 (index.html ' + declaredVersion +
        ' / app.js ' + APP_VERSION + '). 앱을 완전히 종료한 뒤 다시 실행해 주세요.');
    } else if (apkVersion && apkVersion !== APP_VERSION) {
      reportError('이전 버전 화면이 캐시되어 있습니다 (앱 ' + apkVersion +
        ' / 화면 ' + APP_VERSION + '). 아래 "다시 시도"를 눌러 주세요.');
    }

    $('btn-start').addEventListener('click', function () { startGame(); });
    var startRules = $('btn-start-rules');
    if (startRules) startRules.addEventListener('click', openRules);

    $('btn-hit').addEventListener('click', function () { doHit(); });
    $('btn-stand').addEventListener('click', function () { doStand(false); });
    $('btn-rules').addEventListener('click', openRules);
    $('player-hand').addEventListener('click', onPlayerHandClick);

    // 안드로이드 뒤로 가기: 열린 모달이 있으면 앱을 끄지 않고 모달만 닫습니다.
    window.__poker21HandleBack = function () {
      try {
        if (sheet) {
          closeSheet();
          return true;
        }
        return false;
      } catch (error) {
        reportError('뒤로 가기 처리 중 오류: ' + (error && error.message ? error.message : error));
        return false;
      }
    };

    // 앱이 백그라운드로 갔다 오면 타이머를 잠시 멈추고, 돌아오면 이어서 흐르게 합니다.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        pauseTimer();
      } else if (G.phase === 'player' && !sheet) {
        if (timer.active) resumeTimer();
        else if (timer.remain > 0) startTimer();
      }
    });

    // 테스트/디버깅용 상태 노출 (게임 진행에는 쓰이지 않습니다)
    window.__poker21 = {
      game: G,
      version: APP_VERSION,
      render: render,
      startGame: startGame,
      statusText: statusText
    };

    render();
    // 시작 화면에서는 타이머를 켜지 않습니다. '게임 시작'을 누를 때 startGame() 이 켜줍니다.
    if (G.phase === 'player') startTimer();
  }

  function safeBoot() {
    try {
      boot();
    } catch (error) {
      reportError('게임 시작 중 오류: ' + (error && error.message ? error.message : error));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeBoot);
  } else {
    safeBoot();
  }
})();
