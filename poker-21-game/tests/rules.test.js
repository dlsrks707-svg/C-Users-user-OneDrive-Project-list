/* 포커 21 규칙 엔진 테스트 — `node tests/rules.test.js` 로 실행 */
const assert = require('assert');
const path = require('path');
const P = require(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'game.js'));

let pass = 0;
function check(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

function card(rank, suit) {
  return { id: ++cardCounter, suit: suit || 'S', rank: rank, faceDown: false, abilityUsed: false };
}
let cardCounter = 10000;

function deckPick(deck, rank, suit) {
  const i = deck.findIndex((c) => c.rank === rank && (!suit || c.suit === suit));
  if (i < 0) throw new Error('card not found ' + rank + suit);
  return deck.splice(i, 1)[0];
}

console.log('\n[값 계산]');
check('A + 10 = 21', () => assert.strictEqual(P.handValue([card('A'), card('10')]), 21));
check('A + A + K = 12 (A 두 장은 11 두 번 불가)', () => assert.strictEqual(P.handValue([card('A'), card('A'), card('K')]), 12));
check('A + 9 = 20 (소프트)', () => assert.strictEqual(P.handValue([card('A'), card('9')]), 20));
check('A + 9 + 5 = 15 (자동 1 전환)', () => assert.strictEqual(P.handValue([card('A'), card('9'), card('5')]), 15));
check('J Q K = 30', () => assert.strictEqual(P.handValue([card('J'), card('Q'), card('K')]), 30));
check('빈 손패 = 0', () => assert.strictEqual(P.handValue([]), 0));
check('isSoftHand: A+6 true, A+6+K false', () => {
  assert.strictEqual(P.isSoftHand([card('A'), card('6')]), true);
  assert.strictEqual(P.isSoftHand([card('A'), card('6'), card('K')]), false);
});
check('잭팟 판정: 2장 21 true, 3장 21 false', () => {
  assert.strictEqual(P.isJackpot([card('A'), card('K')]), true);
  assert.strictEqual(P.isJackpot([card('7'), card('7'), card('7')]), false);
  assert.strictEqual(P.isJackpot([card('10'), card('6')]), false);
});
check('랭크 순환: 2-2=K, 3-2=A, A+2=3, K+2=2', () => {
  assert.strictEqual(P.shiftRank('2', -2), 'K');
  assert.strictEqual(P.shiftRank('3', -2), 'A');
  assert.strictEqual(P.shiftRank('A', 2), '3');
  assert.strictEqual(P.shiftRank('K', 2), '2');
  assert.strictEqual(P.shiftRank('10', 2), 'Q');
});

console.log('\n[덱]');
check('52장, 무늬/랭크 중복 없음', () => {
  const deck = P.makeDeck();
  assert.strictEqual(deck.length, 52);
  const set = new Set(deck.map((c) => c.suit + c.rank));
  assert.strictEqual(set.size, 52);
});
check('라운드마다 개인 덱 52장 재생성', () => {
  const g = new P.Game();
  assert.strictEqual(g.playerDeck.length, 51);
  assert.strictEqual(g.dealerDeck.length, 51);
  assert.strictEqual(g.playerHand.length, 1);
  assert.strictEqual(g.dealerHand.length, 1);
  assert.strictEqual(g.dealerHand[0].faceDown, true);
  const firstIds = g.playerDeck.map((c) => c.id).join(',');
  g.startRound();
  assert.strictEqual(g.playerDeck.length, 51);
  assert.notStrictEqual(g.playerDeck.map((c) => c.id).join(','), firstIds);
});

console.log('\n[하트 능력]');
check('능력을 쓴 카드를 제외한 손패 1장 제거', () => {
  const g = new P.Game();
  const heart = card('Q', 'H');
  const target = card('9', 'S');
  g.playerHand = [heart, target, card('5', 'D')];
  const r = g.useAbility(heart.id, { removeId: target.id });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(g.playerHand.length, 2);
  assert.ok(!g.playerHand.some((c) => c.id === target.id));
  assert.strictEqual(heart.abilityUsed, true);
});
check('같은 카드 재사용 불가', () => {
  const g = new P.Game();
  const heart = card('Q', 'H');
  g.playerHand = [heart, card('9', 'S')];
  assert.strictEqual(g.useAbility(heart.id, { removeId: g.playerHand[1].id }).ok, true);
  g.playerHand.push(card('4', 'S'));
  const again = g.useAbility(heart.id, { removeId: g.playerHand[1].id });
  assert.strictEqual(again.ok, false);
});

console.log('\n[다이아/클로버 능력]');
check('다이아: 양옆 카드 2단계 내림, 무늬 유지', () => {
  const g = new P.Game();
  const left = card('2', 'H');
  const dia = card('K', 'D');
  const right = card('3', 'C');
  g.playerHand = [left, dia, right];
  const r = g.useAbility(dia.id, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(left.rank, 'K');
  assert.strictEqual(right.rank, 'A');
  assert.strictEqual(left.suit, 'H');
  assert.strictEqual(right.suit, 'C');
});
check('클로버: 양옆 카드 2단계 올림', () => {
  const g = new P.Game();
  const left = card('K', 'H');
  const club = card('J', 'C');
  const right = card('A', 'S');
  g.playerHand = [left, club, right];
  g.useAbility(club.id, {});
  assert.strictEqual(left.rank, '2');
  assert.strictEqual(right.rank, '3');
});
check('끝 카드는 한쪽 이웃에만 적용', () => {
  const g = new P.Game();
  const dia = card('Q', 'D');
  const right = card('5', 'H');
  g.playerHand = [dia, right];
  const r = g.useAbility(dia.id, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(right.rank, '3');
  assert.strictEqual(r.changes.length, 1);
});
check('옆 카드가 없으면 발동 불가', () => {
  const g = new P.Game();
  const dia = card('Q', 'D');
  g.playerHand = [dia];
  const r = g.useAbility(dia.id, {});
  assert.strictEqual(r.ok, false);
});
check('랭크가 J/Q/K 로 바뀌면 새 능력 보유', () => {
  const g = new P.Game();
  const left = card('J', 'H');       // J +2 => K
  const club = card('J', 'C');
  g.playerHand = [left, club];
  g.useAbility(club.id, {});
  assert.strictEqual(left.rank, 'K');
  assert.strictEqual(P.abilityState(left), 'ready');
});

console.log('\n[스페이드 능력]');
check('2장 뽑아 1장 교체, 나머지는 덱으로', () => {
  const g = new P.Game();
  const spade = card('K', 'S');
  g.playerHand = [spade, card('4', 'H')];
  g.playerDeck = P.makeDeck();
  const before = g.playerDeck.length;
  const preview = g.spadePreview(spade.id);
  assert.strictEqual(preview.ok, true);
  assert.strictEqual(g.playerDeck.length, before - 2);
  const chosenId = preview.cards[0].id;
  const r = g.spadeChoose(chosenId);
  assert.strictEqual(r.ok, true);
  assert.ok(g.playerHand.some((c) => c.id === chosenId));
  assert.ok(!g.playerHand.some((c) => c.id === spade.id));
  assert.strictEqual(g.playerDeck.length, before - 1);
  assert.strictEqual(g.pending, null);
});
check('미리보기 취소 시 2장 모두 덱으로 복귀', () => {
  const g = new P.Game();
  const spade = card('K', 'S');
  g.playerHand = [spade, card('4', 'H')];
  g.playerDeck = P.makeDeck();
  const before = g.playerDeck.length;
  g.spadePreview(spade.id);
  g.cancelPending();
  assert.strictEqual(g.playerDeck.length, before);
  assert.strictEqual(spade.abilityUsed, false);
});

console.log('\n[히트 / 딜러 규칙]');
check('21 이상에서는 히트 불가', () => {
  const g = new P.Game();
  g.playerHand = [card('K', 'H'), card('A', 'S')];
  assert.strictEqual(g.hit().ok, false);
});
check('딜러는 17 미만이면 뽑고 17 이상이면 멈춤', () => {
  const g = new P.Game();
  g.dealerDeck = P.makeDeck();
  g.dealerHand = [card('10', 'H'), card('6', 'S')];
  assert.strictEqual(g.dealerWantsCard(), true);
  g.dealerDraw();
  const v = g.dealerValue();
  assert.ok(v >= 17);
  assert.strictEqual(g.dealerWantsCard(), false);
});
check('소프트 17(A+6)에서도 멈춤', () => {
  const g = new P.Game();
  g.dealerDeck = P.makeDeck();
  g.dealerHand = [card('A', 'H'), card('6', 'S')];
  assert.strictEqual(g.dealerValue(), 17);
  assert.strictEqual(g.dealerWantsCard(), false);
});

console.log('\n[승부 판정]');
function resolveWith(playerHand, dealerHand) {
  const g = new P.Game();
  g.playerHand = playerHand;
  g.dealerHand = dealerHand;
  return g.resolve();
}
check('플레이어 버스트는 무조건 패배', () => {
  const r = resolveWith([card('K'), card('Q'), card('5')], [card('2'), card('3')]);
  assert.strictEqual(r.outcome, 'lose');
});
check('딜러 버스트는 플레이어 승리', () => {
  const r = resolveWith([card('2'), card('3')], [card('K'), card('Q'), card('5')]);
  assert.strictEqual(r.outcome, 'win');
});
check('두 장 21 = 잭팟 승리', () => {
  const r = resolveWith([card('A'), card('K')], [card('10'), card('9')]);
  assert.strictEqual(r.outcome, 'win');
  assert.ok(r.playerJackpot);
});
check('21 동점이면 카드 수가 적은 쪽 승리 (플레이어 2장 vs 딜러 3장)', () => {
  const r = resolveWith([card('A'), card('Q')], [card('7'), card('7'), card('7')]);
  assert.strictEqual(r.outcome, 'win');
});
check('21 동점, 딜러 카드가 적으면 패배', () => {
  const r = resolveWith([card('7'), card('7'), card('7')], [card('A'), card('Q')]);
  assert.strictEqual(r.outcome, 'lose');
});
check('양쪽 잭팟이면 무승부', () => {
  const r = resolveWith([card('A'), card('K')], [card('A'), card('Q')]);
  assert.strictEqual(r.outcome, 'draw');
});
check('합계와 카드 수가 모두 같으면 무승부', () => {
  const r = resolveWith([card('10'), card('8')], [card('9'), card('9')]);
  assert.strictEqual(r.outcome, 'draw');
});
check('합계가 높은 쪽 승리', () => {
  assert.strictEqual(resolveWith([card('10'), card('9')], [card('10'), card('8')]).outcome, 'win');
  assert.strictEqual(resolveWith([card('10'), card('7')], [card('10'), card('8')]).outcome, 'lose');
});
check('전적 집계', () => {
  const g = new P.Game();
  g.playerHand = [card('K'), card('Q')];
  g.dealerHand = [card('2'), card('3')];
  g.resolve();
  assert.strictEqual(g.score.win, 1);
  assert.strictEqual(g.phase, 'result');
  // 같은 라운드에서 다시 resolve 해도 집계가 중복되지 않는다
  g.resolve();
  assert.strictEqual(g.score.win, 1);
});

console.log('\n[에이스 여러 장 / 잭팟 경계]');
check('A + A + 9 = 21', () => assert.strictEqual(P.handValue([card('A'), card('A'), card('9')]), 21));
check('A + A + 10 = 12', () => assert.strictEqual(P.handValue([card('A'), card('A'), card('10')]), 12));
check('A + A + A = 13', () => assert.strictEqual(P.handValue([card('A'), card('A'), card('A')]), 13));
check('3장 21 은 잭팟이 아니다', () => {
  const g = new P.Game();
  g.playerHand = [card('7'), card('7'), card('7')];
  assert.strictEqual(P.isJackpot(g.playerHand), false);
  assert.strictEqual(g.playerValue(), 21);
});
check('3장 21 두 장 21: 카드 수가 적은 딜러 승리', () => {
  const g = new P.Game();
  g.playerHand = [card('7'), card('7'), card('7')];
  g.dealerHand = [card('K'), card('A')];
  assert.strictEqual(g.resolve().outcome, 'lose');
});
check('3장 21 vs 딜러 20: 플레이어 승리', () => {
  const g = new P.Game();
  g.playerHand = [card('7'), card('7'), card('7')];
  g.dealerHand = [card('K'), card('Q')];
  assert.strictEqual(g.resolve().outcome, 'win');
});

console.log('\n[능력 불가 상황 — 멈추지 않고 안내]');
check('하트: 손패가 1장뿐이면 미리보기가 거부하고 상태를 바꾸지 않는다', () => {
  const g = new P.Game();
  const heart = card('Q', 'H');
  g.playerHand = [heart];
  const preview = g.abilityPreview(heart);
  assert.strictEqual(preview.ok, false);
  assert.strictEqual(g.useAbility(heart.id, { removeId: 12345 }).ok, false);
  assert.strictEqual(g.playerHand.length, 1);
  assert.strictEqual(heart.abilityUsed, false);
});
check('다이아: 카드가 하나뿐이면 발동 불가, 손패/랭크 그대로', () => {
  const g = new P.Game();
  const dia = card('Q', 'D');
  g.playerHand = [dia];
  assert.strictEqual(g.abilityPreview(dia).ok, false);
  assert.strictEqual(g.useAbility(dia.id, {}).ok, false);
  assert.strictEqual(dia.rank, 'Q');
  assert.strictEqual(dia.abilityUsed, false);
});
check('다이아: 왼쪽 끝 카드는 오른쪽 한 장에만 적용', () => {
  const g = new P.Game();
  const dia = card('Q', 'D');
  const right = card('9', 'S');
  g.playerHand = [dia, right];
  const r = g.useAbility(dia.id, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.changes.length, 1);
  assert.strictEqual(right.rank, '7');
});
check('다이아/클로버: 손패에 없는 카드로는 발동 불가', () => {
  const g = new P.Game();
  const ghost = card('Q', 'D');
  g.playerHand = [card('9', 'S'), card('3', 'H')];
  assert.strictEqual(g.useAbility(ghost.id, {}).ok, false);
  assert.strictEqual(g.playerHand[0].rank, '9');
});
check('스페이드: 덱이 1장이면 미리보기/발동 모두 거부', () => {
  const g = new P.Game();
  const spade = card('K', 'S');
  g.playerHand = [spade, card('4', 'H')];
  g.playerDeck = [card('2', 'C')];
  assert.strictEqual(g.abilityPreview(spade).ok, false);
  assert.strictEqual(g.spadePreview(spade.id).ok, false);
  assert.strictEqual(g.playerDeck.length, 1);
  assert.strictEqual(spade.abilityUsed, false);
});
check('스페이드: 대기 카드 없이 선택하면 안내만 하고 덱은 그대로', () => {
  const g = new P.Game();
  g.playerDeck = P.makeDeck();
  const before = g.playerDeck.length;
  const r = g.spadeChoose(1);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(g.playerDeck.length, before);
});
check('플레이어 덱이 비면 히트 불가', () => {
  const g = new P.Game();
  g.playerHand = [card('2', 'H')];
  g.playerDeck = [];
  const r = g.hit();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(g.playerHand.length, 1);
});
check('딜러 덱이 비면 더 뽑지 않고 종료', () => {
  const g = new P.Game();
  g.dealerHand = [card('5', 'H')];
  g.dealerDeck = [];
  assert.strictEqual(g.dealerWantsCard(), false);
});

console.log('\n[능력으로 버스트되는 경우]');
check('클로버로 21 초과 → 손패 값이 21 초과로 계산된다', () => {
  const g = new P.Game();
  const club = card('J', 'C');
  const left = card('9', 'H');
  const right = card('2', 'S');
  g.playerHand = [left, club, right];
  assert.strictEqual(g.playerValue(), 21);
  g.useAbility(club.id, {});
  assert.strictEqual(left.rank, 'J');
  assert.strictEqual(right.rank, '4');
  assert.strictEqual(g.playerValue(), 24);
});

console.log('\n[버스트 후 턴 계속 — 능력으로 복구]');
check('21을 넘어도 phase 는 player 이고 히트만 잠긴다', () => {
  const g = new P.Game();
  g.playerHand = [card('K', 'H'), card('Q', 'S'), card('5', 'D')];   // 25
  assert.strictEqual(g.playerValue(), 25);
  assert.strictEqual(g.isBust(), true);
  assert.strictEqual(g.phase, 'player');
  assert.strictEqual(g.canHit(), false);
  assert.strictEqual(g.hit().ok, false);
  assert.strictEqual(g.result, null);
});
check('3장 21 도 저절로 끝나지 않고 스탠드를 기다린다', () => {
  const g = new P.Game();
  g.playerHand = [card('7'), card('7'), card('7')];
  assert.strictEqual(g.playerValue(), 21);
  assert.strictEqual(g.phase, 'player');
  assert.strictEqual(g.canHit(), false);
  assert.strictEqual(g.result, null);
});
check('버스트 후 ♥ 능력으로 21 이하 복구 → 히트 다시 가능', () => {
  const g = new P.Game();
  const heart = card('Q', 'H');
  const drop = card('6', 'S');
  g.playerHand = [heart, card('9', 'D'), drop];                      // 25
  g.playerDeck = P.makeDeck();
  const deckBefore = g.playerDeck.length;
  assert.strictEqual(g.isBust(), true);
  const r = g.useAbility(heart.id, { removeId: drop.id });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(g.playerValue(), 19);
  assert.strictEqual(g.isBust(), false);
  assert.strictEqual(g.phase, 'player');
  assert.strictEqual(g.canHit(), true);
  assert.strictEqual(g.playerDeck.length, deckBefore);
});
check('버스트 후 ♦ 능력으로 21 이하 복구', () => {
  const g = new P.Game();
  const dia = card('J', 'D');
  g.playerHand = [card('8', 'H'), dia, card('6', 'C')];               // 24
  assert.strictEqual(g.playerValue(), 24);
  // ♦: 8→6, 6→4 → 6+10+4 = 20
  assert.strictEqual(g.useAbility(dia.id, {}).ok, true);
  assert.strictEqual(g.playerValue(), 20);
  assert.strictEqual(g.canHit(), true);
});
check('버스트 후 ♠ 능력도 사용할 수 있고, 복구되지 않아도 턴은 계속된다', () => {
  const g = new P.Game();
  const spade = card('K', 'S');
  g.playerHand = [spade, card('Q', 'H'), card('7', 'C')];             // 27
  g.playerDeck = P.makeDeck();
  const pv = g.spadePreview(spade.id);
  assert.strictEqual(pv.ok, true);
  const r = g.spadeChoose(pv.cards[0].id);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(g.phase, 'player');
  assert.strictEqual(g.isBust(), g.playerValue() > 21);
  assert.strictEqual(g.stand().ok, true);
});
check('버스트 후 ♣ 능력도 막히지 않는다', () => {
  const g = new P.Game();
  const club = card('J', 'C');
  g.playerHand = [card('9', 'H'), club, card('8', 'S')];             // 27
  assert.strictEqual(g.useAbility(club.id, {}).ok, true);
  assert.strictEqual(g.phase, 'player');
});
check('버스트 상태에서 스탠드하면 버스트 패배로 정산', () => {
  const g = new P.Game();
  g.playerHand = [card('K'), card('Q'), card('5')];
  g.dealerHand = [card('2'), card('3')];
  assert.strictEqual(g.stand().ok, true);
  const r = g.resolve();
  assert.strictEqual(r.outcome, 'lose');
  assert.strictEqual(r.title, '버스트');
  assert.strictEqual(g.phase, 'result');
});
check('능력으로 2장 21을 만들면 잭팟으로 판정된다', () => {
  const g = new P.Game();
  const spade = card('K', 'S');
  g.playerHand = [spade, card('10', 'H')];                            // 20
  g.playerDeck = [card('2', 'C'), card('A', 'D')];
  const pv = g.spadePreview(spade.id);
  const ace = pv.cards.filter((c) => c.rank === 'A')[0];
  assert.ok(ace, 'A 카드를 뽑지 못했습니다');
  assert.strictEqual(g.spadeChoose(ace.id).ok, true);
  assert.strictEqual(g.playerValue(), 21);
  assert.strictEqual(g.playerHand.length, 2);
  assert.strictEqual(P.isJackpot(g.playerHand), true);
});

console.log('\n[시작 화면 — 게임 시작 전에는 아무것도 시작되지 않음]');
check('버전 상수 = 1.0.3', () => assert.strictEqual(P.VERSION, '1.0.3'));
check('autoStart:false → idle, 라운드 0, 카드 없음', () => {
  const g = new P.Game({ autoStart: false });
  assert.strictEqual(g.phase, 'idle');
  assert.strictEqual(g.isIdle(), true);
  assert.strictEqual(g.round, 0);
  assert.strictEqual(g.playerHand.length, 0);
  assert.strictEqual(g.dealerHand.length, 0);
  assert.strictEqual(g.playerDeck.length, 0);
  assert.strictEqual(g.dealerDeck.length, 0);
  assert.strictEqual(g.playerValue(), 0);
  assert.strictEqual(g.dealerRevealed, false);
  assert.strictEqual(g.result, null);
});
check('idle 에서는 히트·스탠드·능력을 할 수 없다', () => {
  const g = new P.Game({ autoStart: false });
  assert.strictEqual(g.canHit(), false);
  assert.strictEqual(g.hit().ok, false);
  assert.strictEqual(g.stand().ok, false);
  assert.strictEqual(g.resolve(), null);              // 시작 전 정산 호출도 아무 일도 하지 않습니다.
  assert.strictEqual(g.score.win + g.score.lose + g.score.draw, 0);
});
check('idle 에서 능력 사용 시도는 거절된다', () => {
  const g = new P.Game({ autoStart: false });
  const face = card('Q', 'H');
  g.playerHand = [face, card('9', 'S')];
  const r = g.useAbility(face.id, { removeId: g.playerHand[1].id });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(face.abilityUsed, false);
});
check('startGame() → 라운드 1, 개인 덱 51장씩, 딜러 카드 엽음', () => {
  const g = new P.Game({ autoStart: false });
  const r = g.startGame();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(g.phase, 'player');
  assert.strictEqual(g.round, 1);
  assert.strictEqual(g.playerHand.length, 1);
  assert.strictEqual(g.dealerHand.length, 1);
  assert.strictEqual(g.dealerHand[0].faceDown, true);
  assert.strictEqual(g.playerDeck.length, 51);
  assert.strictEqual(g.dealerDeck.length, 51);
  assert.strictEqual(new Set(g.playerDeck.map((c) => c.id)).size, 51);
});
check('startGame() 를 다시 불러도 라운드가 새로 시작되지 않는다', () => {
  const g = new P.Game({ autoStart: false });
  g.startGame();
  const hand = g.playerHand.map((c) => c.id).join(',');
  const r = g.startGame();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(g.round, 1);
  assert.strictEqual(g.playerHand.map((c) => c.id).join(','), hand);
});
check('버스트 후에도 4무늬 능력이 모두 사용 가능하다', () => {
  const suits = ['H', 'D', 'C', 'S'];
  for (const suit of suits) {
    const g = new P.Game();
    const own = { id: ++cardCounter, suit: suit, rank: 'K', faceDown: false, abilityUsed: false };
    g.playerHand = [card('9', 'H'), own, card('9', 'S')];        // 28
    g.playerDeck = P.makeDeck();
    if (suit === 'S') {
      const pv = g.spadePreview(own.id);
      assert.strictEqual(pv.ok, true, '버스트 후 ♠ 미리보기');
      g.cancelPending();
      continue;
    }
    const preview = g.abilityPreview(own);
    assert.strictEqual(preview.ok, true, '버스트 후 ' + suit + ' 능력 미리보기');
    assert.strictEqual(g.canUseAbility(own), true, '버스트 후 ' + suit + ' 사용 가능');
    const r = suit === 'H'
      ? g.useAbility(own.id, { removeId: g.playerHand[0].id })
      : g.useAbility(own.id, {});
    assert.strictEqual(r.ok, true, '버스트 후 ' + suit + ' 발동');
    assert.strictEqual(g.phase, 'player', '버스트 후 ' + suit + ' 발동 뒤에도 player');
  }
});

console.log('\n[랜덤 시뮬레이션 3000 라운드]');
check('규칙 위반 없이 항상 결과가 나온다', () => {
  const g = new P.Game();
  for (let round = 0; round < 3000; round++) {
    g.startRound();
    let guard = 0;
    let steps = 0;
    while (g.phase === 'player' && guard++ < 50) {
      // 가끔 능력 사용
      const faces = g.playerHand.filter((c) => P.abilityState(c) === 'ready');
      if (faces.length && Math.random() < 0.45) {
        const c = faces[Math.floor(Math.random() * faces.length)];
        const preview = g.abilityPreview(c);
        if (preview.ok) {
          if (preview.kind === 'remove') {
            const others = g.otherPlayerCards(c.id);
            g.useAbility(c.id, { removeId: others[Math.floor(Math.random() * others.length)].id });
          } else if (preview.kind === 'shift') {
            g.useAbility(c.id, {});
          } else {
            const pv = g.spadePreview(c.id);
            if (Math.random() < 0.5) g.cancelPending();
            else g.spadeChoose(pv.cards[Math.floor(Math.random() * 2)].id);
          }
          steps++;
          if (g.playerValue() > 21) break;
          continue;
        }
      }
      const v = g.playerValue();
      if (v >= 21 || Math.random() < 0.45) break;
      const r = g.hit();
      assert.strictEqual(r.ok, true);
      steps++;
      if (r.bust) break;
    }
    if (g.phase === 'player') g.stand();
    g.revealDealer();
    let draws = 0;
    while (g.dealerWantsCard() && draws++ < 30) g.dealerDraw();
    assert.ok(g.dealerValue() >= 17 || g.dealerDeck.length === 0, '딜러 17 미만 종료');
    const res = g.resolve();
    assert.ok(['win', 'lose', 'draw'].includes(res.outcome));
    assert.ok(steps < 50, '무한 루프 없음');
  }
  assert.strictEqual(g.score.win + g.score.lose + g.score.draw, 3000);
});

console.log('\n' + pass + ' tests passed' + (process.exitCode ? ' (with failures)' : ''));
