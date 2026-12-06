/*
 * 포커 21 화면(UI) 테스트 — `node tests/ui.test.js`
 * 의존성: jsdom (`npm install jsdom`)
 *
 * 실제 index.html + style.css + game.js + app.js 를 jsdom 으로 띄워서
 * 카드 능력 4종, 타이머 자동 스탠드, 모달 취소/뒤로가기, 시작 실패 안내판을 검증합니다.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');

const ASSETS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const html = fs.readFileSync(path.join(ASSETS, 'index.html'), 'utf8');
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT_SYMBOL = { H: '♥', D: '♦', C: '♣', S: '♠' };

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function makeDom(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    url: 'file://' + path.join(ASSETS, 'index.html'),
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

let pass = 0;
const ok = (n) => { pass++; console.log('  ok  ' + n); };
const fail = (n, e) => { console.log('  FAIL ' + n + ' :: ' + e.message); process.exitCode = 1; };

/** 첫 카드가 조건을 만족하는 시드를 찾습니다. */
async function findSeed(predicate) {
  for (let seed = 1; seed < 500; seed++) {
    const { dom, doc } = makeDom(seed);
    try {
      await waitFor(() => doc.querySelector('#player-hand') && doc.querySelector('#player-hand').children.length === 1, 'deal');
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
      await waitFor(() => $('#player-hand') && $('#player-hand').children.length === 1, 'deal');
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
      await waitFor(() => $('#player-hand') && $('#player-hand').children.length === 1, 'deal');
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

/** 뒤로 가기 처리: 모달이 열려 있으면 닫고 true, 없으면 false */
async function testBackHandler() {
  const { dom, doc, errors } = makeDom(11);
  try {
    const $ = (s) => doc.querySelector(s);
    await waitFor(() => $('#btn-rules'), 'boot');
    await waitFor(() => $('#player-hand') && $('#player-hand').children.length > 0, 'deal');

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
    await waitFor(() => doc.querySelector('#player-hand') && doc.querySelector('#player-hand').children.length > 0, 'deal');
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
    await waitFor(() => $('#btn-stand') && !$('#btn-stand').disabled, 'boot');
    $('#btn-stand').click();
    await waitFor(() => $('#btn-next'), 'result sheet', 30000);
    const roundLabel = $('.result-kicker').textContent;
    $('#btn-next').click();
    await sleep(300);
    if ($('.overlay')) throw new Error('result sheet not closed');
    if (doc.querySelectorAll('#dealer-hand .card.facedown').length !== 1) throw new Error('new round should hide dealer card');
    if (doc.querySelectorAll('#player-hand .card').length !== 1) throw new Error('new round should deal 1 card');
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
    await waitFor(() => $('#player-hand') && $('#player-hand').children.length === 1, 'deal');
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
  await waitFor(() => ctx.window.__poker21 && ctx.window.__poker21.game, 'hook');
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
      await waitFor(() => $('#player-hand') && $('#player-hand').children.length === 1, 'deal');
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
      if (!$('#btn-stand').disabled === false) throw new Error('스탠드 버튼 상태 이상');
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

async function main() {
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
  try { await testBustStandSettles(); } catch (e) { fail('버스트 스탠드 정산', e); }
  try { await testThreeCard21WaitsForStand(); } catch (e) { fail('3장 21 스탠드 대기', e); }

  console.log('\n' + pass + ' UI checks passed');
}

main().then(() => setTimeout(() => process.exit(process.exitCode || 0), 300));
