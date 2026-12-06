/*
 * 포커 21 화면(UI) 테스트 — `node tests/ui.test.js`
 * 의존성: jsdom (`npm install jsdom`)
 *
 * 실제 index.html + style.css + game.js + app.js 를 jsdom 으로 띄워서
 * 시작 화면('게임 시작' 버튼), 카드 능력 4종, 타이머 자동 스탠드, 모달 취소/뒤로가기,
 * 버스트 후 턴 유지, 시작 실패 안내판을 검증합니다.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');

const ASSETS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const html = fs.readFileSync(path.join(ASSETS, 'index.html'), 'utf8');
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT_SYMBOL = { H: '♥', D: '♦', C: '♣', S: '♠' };
const ASSET_VERSION = /name="poker21-version" content="([^"]+)"/.exec(html)[1];
const GAME_VERSION = require(path.join(ASSETS, 'game.js')).VERSION;
const APP_JS_VERSION = /var APP_VERSION = '([^']+)'/.exec(
  fs.readFileSync(path.join(ASSETS, 'app.js'), 'utf8')
)[1];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function makeDom(seed, url) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    url: url || 'file://' + path.join(ASSETS, 'index.html'),
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      let state = (seed || 1) * 2654435761 % 2147483647;
      window.Math.random = function () {
        state = (state * 16807) % 2147483647;
        return (state - 1) / 2147483646;
      };
    }
  });
  return { dom, window: dom.window, doc: dom.window.document, errors };
}

async function waitFor(fn, label, timeout = 9000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = fn();
    if (v) return v;
    await sleep(30);
  }
  throw new Error('timeout: ' + label);
}

function rankOf(cardEl) { return cardEl.querySelector('.corner.tl .rank').textContent; }
function suitOf(cardEl) { return cardEl.querySelector('.corner.tl .suit').textContent; }

/** 시작 화면에서 '게임 시작'을 눌러 라운드 1을 시작합니다. */
async function pressStart(doc) {
  // app.js 의 boot() 가 끝나(이벤트가 연결되어) 있어야 클릭이 동작합니다.
  await waitFor(() => doc.defaultView.__poker21 && doc.defaultView.__poker21.game, 'boot hook');
  const btn = await waitFor(() => doc.querySelector('#btn-start'), '시작 버튼');
  btn.click();
  await waitFor(
    () => doc.querySelector('#player-hand') && doc.querySelector('#player-hand').children.length === 1,
    '게임 시작 후 배분'
  );
  await sleep(260);   // 시작 화면이 사라지는 애니메이션(220ms) 이후
}

let pass = 0;
const ok = (n) => { pass++; console.log('  ok  ' + n); };
const fail = (n, e) => { console.log('  FAIL ' + n + ' :: ' + e.message); process.exitCode = 1; };

/** 첫 카드가 조건을 만족하는 시드를 찾습니다. (이제 시작 버튼을 먼저 누릅니다) */
async function findSeed(predicate) {
  for (let seed = 1; seed < 500; seed++) {
    const { dom, doc } = makeDom(seed);
    try {
      await pressStart(doc);
      const first = doc.querySelector('#player-hand').children[0];
      if (first && predicate(first)) return seed;
    } finally {
      dom.window.close();
    }
  }
  throw new Error('조건에 맞는 시드를 찾지 못했습니다');
}

async function testAbility(suitKey) {
  for (let seed = 1; seed < 400; seed++) {
    const { dom, doc, errors } = makeDom(seed);
    try {
      const $ = (s) => doc.querySelector(s);
      const $$ = (s) => Array.from(doc.querySelectorAll(s));
      await pressStart(doc);
      const first = $('#player-hand').children[0];
      if (!first || !first.classList.contains('ability')) { dom.window.close(); continue; }
      if (suitOf(first) !== SUIT_SYMBOL[suitKey]) { dom.window.close(); continue; }

      // 카드 한 장 더 받아 옆 카드를 만든다
      $('#btn-hit').click();
      await sleep(120);
      if ($('#player-hand').children.length !== 2) { dom.window.close(); continue; }

      const ranksBefore = $$('#player-hand .card').map(rankOf);
      $$('#player-hand .card.ability')[0].click();
      await sleep(200);
      if (!$('.sheet-title')) { dom.window.close(); continue; }  // 잭팟/버스트 등으로 턴이 끝난 경우 다음 시도

      const title = $('.sheet-title').textContent;
      if (suitKey === 'H') {
        if (title.indexOf('하트') < 0) throw new Error('wrong modal: ' + title);
        const picks = $$('.pick');
        if (picks.length !== 1) throw new Error('heart should offer 1 other card, got ' + picks.length);
        picks[0].click();
        await sleep(220);
        if ($('#player-hand').children.length !== 1) throw new Error('card not removed');
        ok('♥ 하트: 손패 2 → 1장');
      } else if (suitKey === 'S') {
        if (title.indexOf('스페이드') < 0) throw new Error('wrong modal: ' + title);
        const deckBefore = $('#deck-count').textContent;
        const picks = $$('.pick');
        if (picks.length !== 2) throw new Error('spade should show 2 cards');
        picks[0].click();
        await sleep(220);
        if ($('#player-hand').children.length !== 2) throw new Error('hand size changed');
        const newFirst = $('#player-hand').children[0];
        if (rankOf(newFirst) !== rankOf(picks[0])) throw new Error('chosen card not placed');
        ok('♠ 스페이드: 뽑은 2장 중 1장으로 교체 (덱 ' + deckBefore + ')');
      } else {
        const name = suitKey === 'D' ? '다이아' : '클로버';
        if (title.indexOf(name) < 0) throw new Error('wrong modal: ' + title);
        const rows = $$('.change-row');
        if (rows.length !== 1) throw new Error('expected 1 neighbor change, got ' + rows.length);
        const before = ranksBefore[1];
        const steps = suitKey === 'D' ? -2 : 2;
        const expected = RANKS[((RANKS.indexOf(before) + steps) % 13 + 13) % 13];
        $('#btn-confirm').click();
        await sleep(240);
        const after = rankOf($('#player-hand').children[1]);
        if (after !== expected) throw new Error('expected ' + expected + ' but got ' + after);
        ok((suitKey === 'D' ? '♦ 다이아' : '♣ 클로버') + ': ' + before + ' → ' + after);
      }

      if (errors.length) throw new Error(errors.join('; '));
      dom.window.close();
      return;
    } catch (e) {
      dom.window.close();
      throw e;
    }
  }
  throw new Error('no seed found for suit ' + suitKey);
}

/** ♠ 능력 모달을 취소하면 덱에서 뽑았던 2장이 되돌아와야 합니다. */
async function testSpadeCancel() {
  let tested = false;
  for (let seed = 1; seed < 400 && !tested; seed++) {
    const { dom, doc, errors } = makeDom(seed);
    try {
      const $ = (s) => doc.querySelector(s);
      await pressStart(doc);
      const first = $('#player-hand').children[0];
      if (!first.classList.contains('ability') || suitOf(first) !== '♠') { dom.window.close(); continue; }

      $('#btn-hit').click();
      await sleep(120);
      if ($('#player-hand').children.length !== 2) { dom.window.close(); continue; }

      const deckBefore = Number($('#deck-count').textContent.replace(/[^0-9]/g, ''));
      $('#player-hand .card.ability').click();
      await sleep(150);
      if (!$('.sheet-title')) { dom.window.close(); continue; }

      const deckWhileOpen = Number($('#deck-count').textContent.replace(/[^0-9]/g, ''));
      if (deckWhileOpen !== deckBefore - 2) throw new Error('deck not reduced while open: ' + deckBefore + ' → ' + deckWhileOpen);

      $('#btn-cancel').click();
      await sleep(260);
      const deckAfter = Number($('#deck-count').textContent.replace(/[^0-9]/g, ''));
      if (deckAfter !== deckBefore) throw new Error('deck not restored: ' + deckBefore + ' → ' + deckAfter);
      if ($('.overlay')) throw new Error('overlay still open');
      if (errors.length) throw new Error(errors.join('; '));
      ok('♠ 스페이드 취소: 뽑은 2장이 덱으로 복귀 (덱 ' + deckAfter + ')');
      tested = true;
    } finally {
      dom.window.close();
    }
  }
  if (!tested) throw new Error('스페이드 시드를 찾지 못했습니다');
}

/* ------------------------------------------------------------------ 시작 화면 */

/** 앱을 켜면 시작 화면이 먼저 나오고, '게임 시작' 전에는 카드도 타이머도 없어야 합니다. */
async function testStartScreen() {
  const { dom, doc, errors } = makeDom(3);
  try {
    const $ = (s) => doc.querySelector(s);
    await waitFor(() => dom.window.__poker21 && dom.window.__poker21.game, 'boot hook');
    const start = await waitFor(() => $('#start-screen'), '시작 화면');
    const button = await waitFor(() => $('#btn-start'), '게임 시작 버튼');

    if (start.hidden) throw new Error('시작 화면이 숨겨져 있습니다');
    if (start.classList.contains('closing')) throw new Error('시작 화면이 닫히는 중입니다');
    if (!start.contains(button)) throw new Error('게임 시작 버튼이 시작 화면 안에 없습니다');
    if (button.textContent.indexOf('게임 시작') < 0) throw new Error('버튼 문구가 다릅니다: ' + button.textContent);
    if (!$('#start-screen .start-title') || $('#start-screen .start-title').textContent.trim() !== '포커 21') {
      throw new Error('시작 화면 제목이 없습니다');
    }
    if (!$('#btn-start-rules')) throw new Error('게임 방법 보기 버튼이 없습니다');

    // 아직 카드를 배분하지 않았고, 딜러 카드도 없다
    if ($('#player-hand').children.length !== 0) throw new Error('시작 전에 플레이어 카드가 배분되었습니다');
    if ($('#dealer-hand').children.length !== 0) throw new Error('시작 전에 딜러 카드가 배분되었습니다');
    if ($('#player-total').textContent.trim() !== '0') throw new Error('시작 전 합계 표시가 다릅니다: ' + $('#player-total').textContent);
    if ($('#btn-hit').disabled !== true) throw new Error('시작 전인데 히트가 눌립니다');
    if ($('#btn-stand').disabled !== true) throw new Error('시작 전인데 스탠드가 눌립니다');

    // 20초 타이머가 흐르지 않아야 한다
    const label0 = $('#timer-label').textContent;
    await sleep(1200);
    const label1 = $('#timer-label').textContent;
    if (label0 !== label1) throw new Error('시작 전에 타이머가 흐릅니다: ' + label0 + ' → ' + label1);
    if (label1.indexOf('초') >= 0) throw new Error('시작 전 타이머 표시가 카운트다운입니다: ' + label1);

    // 버전 표시
    if ($('#version-tag').textContent.trim() !== 'v' + ASSET_VERSION) {
      throw new Error('헤더 버전 표시가 다릅니다: ' + $('#version-tag').textContent);
    }
    if ($('#start-version').textContent.trim() !== 'v' + ASSET_VERSION) {
      throw new Error('시작 화면 버전 표시가 다릅니다: ' + $('#start-version').textContent);
    }

    // 2.5초 안전망 이후에도 오류 안내판이 뜨지 않아야 한다 (시작 화면 = 정상 부팅)
    await sleep(1500);
    if (!$('#boot-error').hidden) throw new Error('시작 화면에서 오류 안내판이 떴습니다: ' + $('#boot-error').textContent.trim().slice(0, 80));

    // '게임 시작' → 라운드 1, 새 덱, 20초 타이머
    button.click();
    await waitFor(() => $('#player-hand').children.length === 1, '게임 시작 후 배분');
    if ($('#dealer-hand').children.length !== 1) throw new Error('딜러 카드가 1장이 아닙니다');
    if (doc.querySelectorAll('#dealer-hand .card.facedown').length !== 1) throw new Error('딜러 카드가 엎어져 있지 않습니다');
    if (Number($('#deck-count').textContent.replace(/[^0-9]/g, '')) !== 51) throw new Error('새 덱이 아닙니다: ' + $('#deck-count').textContent);
    if ($('#btn-stand').disabled) throw new Error('시작 후 스탠드가 잠겨 있습니다');
    await sleep(320);
    if (!start.hidden) throw new Error('시작 후에도 시작 화면이 남아 있습니다');
    const t0 = $('#timer-label').textContent;
    await sleep(700);
    if ($('#timer-label').textContent === t0) throw new Error('시작 후 타이머가 흐르지 않습니다: ' + t0);

    // 두 번 눌러도 라운드가 다시 시작되지 않는다
    const roundBefore = dom.window.__poker21.game.round;
    button.click();
    await sleep(200);
    if (dom.window.__poker21.game.round !== roundBefore) throw new Error('게임 시작을 다시 눌러 라운드가 초기화됐습니다');
    if ($('#player-hand').children.length !== 1) throw new Error('게임 시작 재탭으로 카드가 다시 나눠졌습니다');

    if (errors.length) throw new Error(errors.join('; '));
    ok('시작 화면: 게임 시작 전 카드·타이머 없음 · 버튼 누르면 라운드 1 + 20초 시작 · 중복 시작 없음');
  } finally {
    dom.window.close();
  }
}

/** 시작 화면의 '게임 방법 보기'는 규칙만 보여주고 게임을 시작하지 않아야 합니다. */
async function testStartScreenRules() {
  const { dom, doc, errors } = makeDom(9);
  try {
    const $ = (s) => doc.querySelector(s);
    await waitFor(() => dom.window.__poker21 && dom.window.__poker21.game, 'boot hook');
    await waitFor(() => $('#btn-start-rules'), '게임 방법 버튼');
    $('#btn-start-rules').click();
    await waitFor(() => $('.sheet-title'), '규칙 모달');
    if ($('.sheet-title').textContent.indexOf('규칙') < 0) throw new Error('규칙 모달이 아닙니다: ' + $('.sheet-title').textContent);
    if ($('.rules .foot').textContent.indexOf('v' + ASSET_VERSION) < 0) {
      throw new Error('규칙 화면에 버전 표기가 없습니다: ' + $('.rules .foot').textContent);
    }
    $('#btn-close-rules').click();
    await sleep(300);
    if ($('.overlay')) throw new Error('규칙 모달이 닫히지 않았습니다');
    if ($('#player-hand').children.length !== 0) throw new Error('규칙을 봤을 뿐인데 게임이 시작됐습니다');
    if (!$('#start-screen') || $('#start-screen').hidden) throw new Error('규칙을 닫은 뒤 시작 화면이 사라졌습니다');
    if ($('#timer-label').textContent.indexOf('초') >= 0) throw new Error('규칙을 본 뒤 타이머가 흐르기 시작했습니다');
    if (errors.length) throw new Error(errors.join('; '));
    ok('시작 화면 → 게임 방법 보기 → 닫기: 게임은 시작되지 않음');
  } finally {
    dom.window.close();
  }
}

/** index.html 과 app.js 의 버전이 다르면(캐시된 옛 화면) 안내판으로 알려야 합니다. */
async function testVersionMismatchNotice() {
  const { dom, doc } = makeDom(4, 'file://' + path.join(ASSETS, 'index.html') + '?v=9.9.9');
  try {
    const $ = (s) => doc.querySelector(s);
    await waitFor(() => !$('#boot-error').hidden, '버전 불일치 안내');
    const text = $('#boot-error').textContent;
    if (text.indexOf('9.9.9') < 0 || text.indexOf('캐시') < 0) {
      throw new Error('안내 문구가 부족합니다: ' + text.trim().slice(0, 120));
    }
    ok('버전 불일치(옛 화면 캐시) 감지 → 안내판 표시');
  } finally {
    dom.window.close();
  }
}

/** 뒤로 가기 처리: 모달이 열려 있으면 닫고 true, 없으면 false */
async function testBackHandler() {
  const { dom, doc, errors } = makeDom(11);
  try {
    const $ = (s) => doc.querySelector(s);
    await waitFor(() => $('#btn-rules'), 'boot');
    await pressStart(doc);

    if (typeof dom.window.__poker21HandleBack !== 'function') throw new Error('back handler missing');
    if (dom.window.__poker21HandleBack() !== false) throw new Error('should return false when no modal');

    $('#btn-rules').click();
    await sleep(150);
    if (!$('.sheet-title')) throw new Error('rules modal did not open');
    if (dom.window.__poker21HandleBack() !== true) throw new Error('should close modal and return true');
    await sleep(260);
    if ($('.overlay')) throw new Error('overlay not closed');
    if (errors.length) throw new Error(errors.join('; '));
    ok('뒤로 가기: 모달만 닫히고 게임은 유지');
  } finally {
    dom.window.close();
  }
}

/** 정상 부팅 시 오류 안내판은 숨겨진 채로 있어야 합니다. */
async function testNoBootError() {
  const { dom, doc, errors } = makeDom(3);
  try {
    await pressStart(doc);
    await sleep(2600);   // 안전망 타이머(2.5초) 이후에도 오류가 없어야 함
    const box = doc.querySelector('#boot-error');
    if (!box) throw new Error('boot-error element missing');
    if (!box.hidden) throw new Error('boot error shown: ' + box.textContent.trim());
    if (doc.querySelectorAll('#dealer-hand .card').length < 1) throw new Error('dealer card missing');
    if (errors.length) throw new Error(errors.join('; '));
    ok('정상 부팅: 오류 안내판 숨김, 딜러/플레이어 카드 표시');
  } finally {
    dom.window.close();
  }
}

/** 결과 화면 → 다음 라운드가 정상 동작하는지 */
async function testNextRound() {
  const { dom, doc, errors } = makeDom(5);
  try {
    const $ = (s) => doc.querySelector(s);
    await pressStart(doc);
    await waitFor(() => !$('#btn-stand').disabled, '스탠드 가능');
    $('#btn-stand').click();
    await waitFor(() => $('#btn-next'), 'result sheet', 30000);
    const roundLabel = $('.result-kicker').textContent;
    $('#btn-next').click();
    await sleep(300);
    if ($('.overlay')) throw new Error('result sheet not closed');
    if (doc.querySelectorAll('#dealer-hand .card.facedown').length !== 1) throw new Error('new round should hide dealer card');
    if (doc.querySelectorAll('#player-hand .card').length !== 1) throw new Error('new round should deal 1 card');
    if ($('#btn-stand').disabled) throw new Error('다음 라운드에서 조작이 잠겨 있습니다');
    ok('결과 화면 → 다음 라운드 (' + roundLabel.trim() + ')');
    if (errors.length) throw new Error(errors.join('; '));
  } finally {
    dom.window.close();
  }
}

async function testAutoStand() {
  const { dom, doc, errors } = makeDom(7);
  try {
    const $ = (s) => doc.querySelector(s);
    await pressStart(doc);
    const label0 = $('#timer-label').textContent;
    await sleep(1000);
    const label1 = $('#timer-label').textContent;
    if (label0 === label1) throw new Error('timer not running: ' + label0 + ' / ' + label1);

    await waitFor(() => $('#btn-next'), 'auto stand result', 24000);
    if (doc.querySelectorAll('#dealer-hand .card.facedown').length) throw new Error('dealer not revealed');
    ok('20초 경과 → 자동 스탠드 및 결과 표시');
    if (errors.length) throw new Error(errors.join('; '));
  } finally {
    dom.window.close();
  }
}

/** 테스트용: 게임 상태를 직접 세팅하고 화면을 다시 그립니다. */
let cardSeq = 90000;
function testCard(rank, suit) {
  cardSeq += 1;
  return { id: cardSeq, suit: suit, rank: rank, faceDown: false, abilityUsed: false };
}

async function bootWithHand(seed, hand, deck) {
  const ctx = makeDom(seed);
  const { doc } = ctx;
  await pressStart(doc);
  const G = ctx.window.__poker21.game;
  G.playerHand = hand;
  if (deck) G.playerDeck = deck;
  G.phase = 'player';
  ctx.window.__poker21.render();
  await sleep(80);
  return ctx;
}

/** 실제 히트로 21을 넘겨도 결과 화면으로 넘어가지 않고 턴이 계속되어야 합니다. */
async function testBustKeepsTurn() {
  for (let seed = 1; seed < 400; seed++) {
    const { dom, doc, errors } = makeDom(seed);
    try {
      const $ = (s) => doc.querySelector(s);
      await pressStart(doc);
      let busted = false;
      for (let i = 0; i < 8; i++) {
        if ($('#btn-hit').disabled) break;
        $('#btn-hit').click();
        await sleep(140);
        if ($('#btn-next')) break;                       // 잭팟으로 자동 종료된 판
        if ($('#player-total').textContent.indexOf('버스트') >= 0) { busted = true; break; }
      }
      if (!busted) { dom.window.close(); continue; }

      if ($('.overlay')) throw new Error('버스트 직후 모달이 열렸습니다: ' + $('.overlay').textContent.trim().slice(0, 50));
      if (!$('#btn-hit').disabled) throw new Error('21 초과인데 히트가 열려 있습니다');
      if ($('#btn-stand').disabled) throw new Error('21 초과인데 스탠드가 잠겨 있습니다');
      if ($('#status').textContent.indexOf('버스트 상태') < 0) throw new Error('상태 표시가 버스트가 아닙니다: ' + $('#status').textContent);
      if ($('#bust-badge').hidden) throw new Error('버스트 배지가 숨겨져 있습니다');
      if ($('#btn-stand-sub').textContent.indexOf('버스트') < 0) throw new Error('스탠드 버튼 설명이 바뀌지 않았습니다');

      const remain = parseFloat($('#timer-label').textContent);
      if (!(remain > 15)) throw new Error('버스트 후 타이머가 20초로 다시 시작하지 않았습니다: ' + $('#timer-label').textContent);

      await sleep(500);
      if ($('.overlay')) throw new Error('버스트 후 라운드가 저절로 끝났습니다');
      if ($('#btn-stand').disabled) throw new Error('스탠드 버튼이 잠겼습니다');
      if (dom.window.__poker21.game.phase !== 'player') throw new Error('버스트 후 phase 가 player 가 아닙니다: ' + dom.window.__poker21.game.phase);
      if (errors.length) throw new Error(errors.join('; '));
      ok('버스트 후 턴 계속: 결과 화면 없음 · 히트 잠김 · 스탠드 가능 · 타이머 20초 재시작');
      dom.window.close();
      return;
    } catch (e) {
      dom.window.close();
      throw e;
    }
  }
  throw new Error('버스트가 나오는 시드를 찾지 못했습니다');
}

/** 버스트 상태에서도 남은 능력을 써서 21 이하로 복구할 수 있어야 합니다. */
async function testBustAbilityRecover() {
  const heart = testCard('Q', 'H');
  const nine = testCard('9', 'D');
  const six = testCard('6', 'S');
  const { dom, doc, errors } = await bootWithHand(2, [heart, nine, six]);
  try {
    const $ = (s) => doc.querySelector(s);
    if ($('#player-total').textContent.indexOf('25') < 0) throw new Error('합계가 25가 아닙니다: ' + $('#player-total').textContent);
    if (!$('#btn-hit').disabled) throw new Error('버스트인데 히트가 열려 있습니다');

    const heartEl = $('#player-hand .card[data-card="' + heart.id + '"]');
    if (!heartEl) throw new Error('하트 카드가 화면에 없습니다');
    if (!heartEl.classList.contains('tappable')) throw new Error('버스트 상태에서 능력 카드가 탭할 수 없는 상태입니다');

    heartEl.click();
    await waitFor(() => $('.sheet-title'), 'heart sheet');
    if ($('.sheet-title').textContent.indexOf('하트') < 0) throw new Error('하트 모달이 아닙니다: ' + $('.sheet-title').textContent);

    const pick = $('.pick[data-remove="' + six.id + '"]');
    if (!pick) throw new Error('제거할 6 카드가 목록에 없습니다');
    pick.click();
    await sleep(260);

    if ($('.overlay')) throw new Error('능력 사용 후 모달이 닫히지 않았습니다');
    if ($('#player-total').textContent.indexOf('19') < 0) throw new Error('복구 후 합계가 19가 아닙니다: ' + $('#player-total').textContent);
    if ($('#btn-hit').disabled) throw new Error('21 이하로 복구됐는데 히트가 잠겨 있습니다');
    if ($('#status').textContent.indexOf('버스트') >= 0) throw new Error('복구 후에도 상태가 버스트입니다: ' + $('#status').textContent);
    if (!$('#bust-badge').hidden) throw new Error('복구 후에도 버스트 배지가 보입니다');

    $('#btn-hit').click();
    await sleep(160);
    if ($('#player-hand').children.length !== 3) throw new Error('복구 후 히트가 동작하지 않았습니다 (손패 ' + $('#player-hand').children.length + '장)');
    if (errors.length) throw new Error(errors.join('; '));
    ok('버스트 → ♥ 능력으로 19 복구 → 히트 다시 가능');
  } finally {
    dom.window.close();
  }
}

/** 능력(♣ +2) 때문에 21을 넘겨도 턴이 끝나지 않고, 다른 능력을 그대로 쓸 수 있어야 합니다. */
async function testAbilityCausesBustKeepsTurn() {
  const nine = testCard('9', 'H');
  const club = testCard('J', 'C');
  const two = testCard('2', 'S');
  // 9 + J + 2 = 21 → ♣ 로 9→J, 2→4 ⇒ 10 + 10 + 4 = 24
  const { dom, doc, errors } = await bootWithHand(12, [nine, club, two]);
  try {
    const $ = (s) => doc.querySelector(s);
    if ($('#player-total').textContent.trim() !== '21') throw new Error('시작 합계가 21이 아닙니다: ' + $('#player-total').textContent);

    $('#player-hand .card[data-card="' + club.id + '"]').click();
    await waitFor(() => $('.sheet-title'), '클로버 모달');
    $('#btn-confirm').click();
    await sleep(300);

    if ($('.overlay')) throw new Error('능력 사용 후 결과 화면이 떴습니다');
    if ($('#player-total').textContent.indexOf('24') < 0) throw new Error('능력 후 합계가 24가 아닙니다: ' + $('#player-total').textContent);
    if ($('#status').textContent.indexOf('버스트 상태') < 0) throw new Error('버스트 상태 안내가 없습니다: ' + $('#status').textContent);
    if (!$('#btn-hit').disabled) throw new Error('버스트인데 히트가 열려 있습니다');
    if ($('#btn-stand').disabled) throw new Error('버스트인데 스탠드가 잠겨 있습니다');
    if (dom.window.__poker21.game.phase !== 'player') throw new Error('능력으로 버스트 후 phase 가 바뀌었습니다: ' + dom.window.__poker21.game.phase);

    await sleep(700);
    if ($('.overlay')) throw new Error('능력으로 버스트된 뒤 라운드가 저절로 끝났습니다');

    // 스탠드를 눌러야만 버스트 패배로 정산
    $('#btn-stand').click();
    await waitFor(() => $('#btn-next'), '버스트 정산', 30000);
    if ($('.result-title').textContent.indexOf('버스트') < 0) throw new Error('결과가 버스트가 아닙니다: ' + $('.result-title').textContent);
    if (errors.length) throw new Error(errors.join('; '));
    ok('♣ 능력으로 24 버스트 → 턴 유지(다른 능력 사용 가능) → 스탠드에서야 버스트 정산');
  } finally {
    dom.window.close();
  }
}

/** 버스트 상태에서 스탠드를 누르면 그때 버스트로 정산되어야 합니다. */
async function testBustStandSettles() {
  const hand = [testCard('K', 'H'), testCard('Q', 'S'), testCard('5', 'D')];
  const { dom, doc, errors } = await bootWithHand(4, hand);
  try {
    const $ = (s) => doc.querySelector(s);
    if ($('#player-total').textContent.indexOf('버스트') < 0) throw new Error('버스트 표시가 없습니다');
    $('#btn-stand').click();
    await waitFor(() => $('#btn-next'), 'result sheet', 30000);
    if ($('.result-title').textContent.indexOf('버스트') < 0) throw new Error('결과가 버스트가 아닙니다: ' + $('.result-title').textContent);
    if (!$('.result-sheet.outcome-lose')) throw new Error('패배 결과 화면이 아닙니다');
    if ($('.result-detail').textContent.indexOf('21을 넘겼습니다') < 0) throw new Error('상세 설명이 다릅니다: ' + $('.result-detail').textContent);
    if (errors.length) throw new Error(errors.join('; '));
    ok('버스트 상태에서 스탠드 → 버스트 패배로 정산');
  } finally {
    dom.window.close();
  }
}

/** 버스트 상태에서 모든 능력을 이미 썼어도 턴은 계속되고, 안내 문구만 바뀝니다. */
async function testBustNoAbilityLeft() {
  const king = testCard('K', 'S');
  const queen = testCard('Q', 'H');
  const six = testCard('6', 'D');
  king.abilityUsed = true;
  queen.abilityUsed = true;
  const { dom, doc, errors } = await bootWithHand(13, [king, queen, six]);  // 26
  try {
    const $ = (s) => doc.querySelector(s);
    if ($('#player-total').textContent.indexOf('버스트') < 0) throw new Error('버스트 표시가 없습니다');
    if ($('#status').textContent.indexOf('스탠드를 누르면') < 0) throw new Error('능력이 없을 때 안내가 다릅니다: ' + $('#status').textContent);
    if ($('#btn-stand').disabled) throw new Error('버스트인데 스탠드가 잠겨 있습니다');
    if (!$('#btn-hit').disabled) throw new Error('버스트인데 히트가 열려 있습니다');
    await sleep(400);
    if ($('.overlay')) throw new Error('버스트 후 라운드가 저절로 끝났습니다');
    if (errors.length) throw new Error(errors.join('; '));
    ok('능력이 남지 않은 버스트: 턴 유지 · 스탠드 대기');
  } finally {
    dom.window.close();
  }
}

/** 3장 21 은 잭팟이 아니므로 자동 종료 없이 스탠드를 기다려야 합니다. */
async function testThreeCard21WaitsForStand() {
  const hand = [testCard('7', 'H'), testCard('7', 'D'), testCard('7', 'C')];
  const { dom, doc, errors } = await bootWithHand(6, hand);
  try {
    const $ = (s) => doc.querySelector(s);
    if ($('#player-total').textContent.trim() !== '21') throw new Error('합계가 21이 아닙니다: ' + $('#player-total').textContent);
    if ($('.overlay')) throw new Error('3장 21 에서 자동으로 라운드가 끝났습니다');
    if (!$('#btn-hit').disabled) throw new Error('21 인데 히트가 열려 있습니다');
    if ($('#btn-stand').disabled) throw new Error('21 인데 스탠드가 잠겨 있습니다');
    if ($('#status').textContent.indexOf('스탠드') < 0) throw new Error('스탠드 안내가 없습니다: ' + $('#status').textContent);
    await sleep(400);
    if ($('.overlay')) throw new Error('3장 21 이 저절로 정산됐습니다');
    if (errors.length) throw new Error(errors.join('; '));
    ok('3장 21: 자동 종료 없이 스탠드를 기다림');
  } finally {
    dom.window.close();
  }
}

/** index.html / app.js / game.js 의 버전 표기가 모두 같아야 합니다. */
function testVersionConsistency() {
  if (ASSET_VERSION !== APP_JS_VERSION) {
    throw new Error('index.html(' + ASSET_VERSION + ') 과 app.js(' + APP_JS_VERSION + ') 버전이 다릅니다');
  }
  if (GAME_VERSION !== APP_JS_VERSION) {
    throw new Error('game.js(' + GAME_VERSION + ') 와 app.js(' + APP_JS_VERSION + ') 버전이 다릅니다');
  }
  ok('버전 일치: index.html · app.js · game.js = v' + APP_JS_VERSION);
}

async function main() {
  try { testVersionConsistency(); } catch (e) { fail('버전 일치', e); }
  try { await testStartScreen(); } catch (e) { fail('시작 화면', e); }
  try { await testStartScreenRules(); } catch (e) { fail('시작 화면 규칙', e); }
  try { await testVersionMismatchNotice(); } catch (e) { fail('버전 불일치 안내', e); }
  for (const suit of ['H', 'D', 'C', 'S']) {
    const label = { H: '하트', D: '다이아', C: '클로버', S: '스페이드' }[suit];
    try { await testAbility(suit); }
    catch (e) { fail(label + ' 능력', e); }
  }
  try { await testSpadeCancel(); } catch (e) { fail('스페이드 취소', e); }
  try { await testBackHandler(); } catch (e) { fail('뒤로 가기', e); }
  try { await testNoBootError(); } catch (e) { fail('정상 부팅', e); }
  try { await testNextRound(); } catch (e) { fail('다음 라운드', e); }
  try { await testAutoStand(); } catch (e) { fail('자동 스탠드', e); }
  try { await testBustKeepsTurn(); } catch (e) { fail('버스트 후 턴 계속', e); }
  try { await testBustAbilityRecover(); } catch (e) { fail('버스트 후 능력 복구', e); }
  try { await testAbilityCausesBustKeepsTurn(); } catch (e) { fail('능력 버스트 후 턴 계속', e); }
  try { await testBustStandSettles(); } catch (e) { fail('버스트 스탠드 정산', e); }
  try { await testBustNoAbilityLeft(); } catch (e) { fail('능력 없는 버스트', e); }
  try { await testThreeCard21WaitsForStand(); } catch (e) { fail('3장 21 스탠드 대기', e); }

  console.log('\n' + pass + ' UI checks passed');
}

main().then(() => setTimeout(() => process.exit(process.exitCode || 0), 300));
