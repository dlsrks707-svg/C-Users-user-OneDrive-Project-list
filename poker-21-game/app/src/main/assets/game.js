/*
 * 포커 21 — 게임 규칙 엔진
 * ------------------------------------------------------------------
 * 화면(DOM)과 완전히 분리된 순수 로직입니다. 브라우저에서는 window.Poker21,
 * Node.js 에서는 module.exports 로 노출되므로 규칙을 따로 시험할 수 있습니다.
 *
 * 규칙 요약
 *  - 21에 가까울수록 승리, 21 초과는 버스트(패배). 단, 21을 넘었다고 턴이 저절로
 *    끝나지는 않습니다. 히트만 잠기고, 능력으로 21 이하로 복구하거나 스탠드를 눌러
 *    턴을 마칠 수 있습니다. 21을 넘은 채로 스탠드(또는 20초 초과)하면 버스트 패배입니다.
 *  - A = 1 또는 11 (넘칠 때 자동으로 1), J·Q·K = 10.
 *  - 두 장으로 21 = 잭팟(자동 승리). 21 동점이면 카드 수가 적은 쪽 승리.
 *  - 플레이어/딜러가 각자 52장 개인 덱을 쓰고 매 라운드 새로 섞습니다.
 *  - J·Q·K 는 각 카드마다 라운드당 1회, 무늬별 능력을 씁니다.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.Poker21 = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  /** 화면에 표시하고 캐시된 옛 파일을 구분하는 데 쓰는 버전입니다. */
  var VERSION = '1.0.3';

  var SUITS = {
    H: { key: 'H', symbol: '♥', name: '하트', red: true, ability: '내 손패 1장 제거' },
    D: { key: 'D', symbol: '♦', name: '다이아', red: true, ability: '양옆 카드 값 2단계 내림' },
    C: { key: 'C', symbol: '♣', name: '클로버', red: false, ability: '양옆 카드 값 2단계 올림' },
    S: { key: 'S', symbol: '♠', name: '스페이드', red: false, ability: '덱에서 2장 중 1장으로 교체' }
  };

  var SUIT_KEYS = ['H', 'D', 'C', 'S'];
  var FACE_RANKS = { J: true, Q: true, K: true };
  var cardSeq = 0;

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function makeCard(suit, rank) {
    cardSeq += 1;
    return { id: cardSeq, suit: suit, rank: rank, faceDown: false, abilityUsed: false };
  }

  /** 52장(4무늬 × 13랭크) 새 덱을 만들어 섞어 돌려줍니다. */
  function makeDeck() {
    var deck = [];
    for (var s = 0; s < SUIT_KEYS.length; s++) {
      for (var r = 0; r < RANKS.length; r++) {
        deck.push(makeCard(SUIT_KEYS[s], RANKS[r]));
      }
    }
    return shuffle(deck);
  }

  function cardValue(rank) {
    if (rank === 'A') return 11;
    if (FACE_RANKS[rank]) return 10;
    return parseInt(rank, 10);
  }

  /**
   * 손패의 최선 합계. A 는 11로 두어도 21을 넘지 않을 때만 11로 계산합니다.
   * (A 두 장을 모두 11로 세면 22가 되므로 11은 최대 한 장)
   */
  function handValue(hand) {
    var base = 0;
    var aces = 0;
    for (var i = 0; i < hand.length; i++) {
      var rank = hand[i].rank;
      if (rank === 'A') {
        aces += 1;
        base += 1;
      } else {
        base += cardValue(rank);
      }
    }
    return aces > 0 && base + 10 <= 21 ? base + 10 : base;
  }

  /** A 를 11로 세는(소프트) 손패인지. */
  function isSoftHand(hand) {
    var base = 0;
    var aces = 0;
    for (var i = 0; i < hand.length; i++) {
      if (hand[i].rank === 'A') {
        aces += 1;
        base += 1;
      } else {
        base += cardValue(hand[i].rank);
      }
    }
    return aces > 0 && base + 10 <= 21;
  }

  function isJackpot(hand) {
    return hand.length === 2 && handValue(hand) === 21;
  }

  function isFace(card) {
    return !!card && FACE_RANKS[card.rank] === true;
  }

  /** A→2→…→K→A 순환에서 랭크를 steps 만큼 이동합니다. (steps 음수 = 내림) */
  function shiftRank(rank, steps) {
    var index = RANKS.indexOf(rank);
    if (index < 0) return rank;
    return RANKS[((index + steps) % 13 + 13) % 13];
  }

  /** 카드가 지금 쓸 수 있는 능력 상태: 'ready' | 'used' | 'none' */
  function abilityState(card) {
    if (!isFace(card)) return 'none';
    return card.abilityUsed ? 'used' : 'ready';
  }

  /**
   * options.autoStart === false 이면 카드를 배분하지 않고 'idle'(시작 화면) 상태로
   * 기다립니다. 앱은 '게임 시작' 버튼을 눌렀을 때만 startRound() 를 호출합니다.
   */
  function Game(options) {
    options = options || {};
    this.score = { win: 0, lose: 0, draw: 0 };
    this.round = 0;
    this.phase = 'idle';
    this.playerDeck = [];
    this.dealerDeck = [];
    this.playerHand = [];
    this.dealerHand = [];
    this.pending = null;
    this.result = null;
    this.dealerRevealed = false;
    if (options.autoStart !== false) this.startRound();
  }

  /** 아직 라운드가 시작되지 않은 시작 화면 상태인가. */
  Game.prototype.isIdle = function () {
    return this.phase === 'idle';
  };

  /** 시작 화면에서 '게임 시작'을 눌렀을 때. 이미 시작된 판에서는 아무 일도 하지 않습니다. */
  Game.prototype.startGame = function () {
    if (this.phase !== 'idle') return { ok: false, message: '이미 게임이 시작되었습니다.' };
    this.startRound();
    return { ok: true, round: this.round };
  };

  /** 새 라운드: 개인 덱을 새로 섞고, 플레이어 1장 / 딜러 1장(엎어서) 배분. */
  Game.prototype.startRound = function () {    this.round += 1;
    this.playerDeck = makeDeck();
    this.dealerDeck = makeDeck();
    this.playerHand = [];
    this.dealerHand = [];
    this.pending = null;
    this.result = null;
    this.dealerRevealed = false;
    this.phase = 'player';

    this.playerHand.push(this.playerDeck.pop());
    var hole = this.dealerDeck.pop();
    hole.faceDown = true;
    this.dealerHand.push(hole);
    return this;
  };

  Game.prototype.playerValue = function () {
    return handValue(this.playerHand);
  };

  /** 플레이어가 지금 21을 넘긴(버스트) 상태인지. 버스트여도 턴은 끝나지 않습니다. */
  Game.prototype.isBust = function () {
    return handValue(this.playerHand) > 21;
  };

  Game.prototype.dealerValue = function () {
    return handValue(this.dealerHand);
  };

  Game.prototype.canHit = function () {
    return this.phase === 'player' && handValue(this.playerHand) < 21 && this.playerDeck.length > 0;
  };

  Game.prototype.hit = function () {
    if (this.phase !== 'player') return { ok: false, message: '지금은 히트할 수 없습니다.' };
    if (handValue(this.playerHand) >= 21) return { ok: false, message: '21 이상에서는 히트할 수 없습니다.' };
    if (this.playerDeck.length === 0) return { ok: false, message: '덱에 남은 카드가 없습니다.' };

    var card = this.playerDeck.pop();
    this.playerHand.push(card);
    var value = handValue(this.playerHand);
    return {
      ok: true,
      card: card,
      value: value,
      bust: value > 21,
      jackpot: isJackpot(this.playerHand),
      twentyOne: value === 21
    };
  };

  Game.prototype.stand = function () {
    if (this.phase !== 'player') return { ok: false, message: '지금은 스탠드할 수 없습니다.' };
    this.phase = 'dealer';
    return { ok: true };
  };

  Game.prototype.findPlayerCard = function (cardId) {
    for (var i = 0; i < this.playerHand.length; i++) {
      if (this.playerHand[i].id === cardId) return this.playerHand[i];
    }
    return null;
  };

  /** 손패의 다른 카드 목록(하트 능력 대상 선택용). */
  Game.prototype.otherPlayerCards = function (cardId) {
    var list = [];
    for (var i = 0; i < this.playerHand.length; i++) {
      if (this.playerHand[i].id !== cardId) list.push(this.playerHand[i]);
    }
    return list;
  };

  /** 카드가 지금 능력을 쓸 수 있는지. */
  Game.prototype.canUseAbility = function (card) {
    return this.phase === 'player' && abilityState(card) === 'ready';
  };

  /** 능력 발동 대상 미리보기(다이아/클로버: 양옆 카드, 하트: 제거 후보 수, 스페이드: 덱 여유). */
  Game.prototype.abilityPreview = function (card) {
    if (!card || abilityState(card) !== 'ready') return { ok: false, message: '이미 사용했거나 능력이 없는 카드입니다.' };
    var index = this.playerHand.indexOf(card);
    if (card.suit === 'D' || card.suit === 'C') {
      var steps = card.suit === 'D' ? -2 : 2;
      var neighbors = [];
      if (index > 0) neighbors.push(this.playerHand[index - 1]);
      if (index >= 0 && index < this.playerHand.length - 1) neighbors.push(this.playerHand[index + 1]);
      if (!neighbors.length) return { ok: false, message: '옆에 카드가 없어 능력을 쓸 수 없습니다.' };
      return {
        ok: true,
        kind: 'shift',
        changes: neighbors.map(function (card2) {
          return { suit: card2.suit, from: card2.rank, to: shiftRank(card2.rank, steps) };
        })
      };
    }
    if (card.suit === 'H') {
      var others = this.otherPlayerCards(card.id);
      if (!others.length) return { ok: false, message: '제거할 다른 손패가 없습니다.' };
      return { ok: true, kind: 'remove', count: others.length };
    }
    if (card.suit === 'S') {
      if (this.playerDeck.length < 2) return { ok: false, message: '덱에 카드가 2장 미만이라 능력을 쓸 수 없습니다.' };
      return { ok: true, kind: 'swap' };
    }
    return { ok: false, message: '알 수 없는 능력입니다.' };
  };

  /**
   * 능력 발동.
   *  payload: { removeId }  (하트)
   *           {}            (다이아/클로버)
   *           { chosenId }  (스페이드: spadePreview 로 뽑은 2장 중 선택)
   */
  Game.prototype.useAbility = function (cardId, payload) {
    var card = this.findPlayerCard(cardId);
    if (!card) return { ok: false, message: '카드를 찾을 수 없습니다.' };
    if (this.phase !== 'player') return { ok: false, message: '플레이어 차례에만 능력을 쓸 수 있습니다.' };
    if (!isFace(card)) return { ok: false, message: 'J·Q·K 카드만 능력을 쓸 수 있습니다.' };
    if (card.abilityUsed) return { ok: false, message: '이 카드는 이번 라운드에 능력을 이미 사용했습니다.' };

    payload = payload || {};
    if (card.suit === 'H') return this._heart(card, payload);
    if (card.suit === 'D') return this._shiftNeighbors(card, -2);
    if (card.suit === 'C') return this._shiftNeighbors(card, 2);
    if (card.suit === 'S') return this._spadeChoose(card, payload);
    return { ok: false, message: '알 수 없는 능력입니다.' };
  };

  /** ♥ 능력을 쓴 카드를 제외한 손패 1장을 제거합니다. */
  Game.prototype._heart = function (card, payload) {
    var others = this.otherPlayerCards(card.id);
    if (!others.length) return { ok: false, message: '제거할 다른 손패가 없습니다.' };

    var target = null;
    for (var i = 0; i < others.length; i++) {
      if (others[i].id === payload.removeId) target = others[i];
    }
    if (!target) return { ok: false, message: '제거할 카드를 선택하세요.' };

    var keep = [];
    for (var j = 0; j < this.playerHand.length; j++) {
      if (this.playerHand[j].id !== target.id) keep.push(this.playerHand[j]);
    }
    this.playerHand = keep;
    card.abilityUsed = true;

    return { ok: true, kind: 'remove', removed: target, value: handValue(this.playerHand) };
  };

  /** ♦(steps -2) / ♣(steps +2): 양옆 카드의 랭크를 순환 이동합니다. 무늬는 유지. */
  Game.prototype._shiftNeighbors = function (card, steps) {
    var index = this.playerHand.indexOf(card);
    var neighbors = [];
    if (index > 0) neighbors.push(this.playerHand[index - 1]);
    if (index < this.playerHand.length - 1) neighbors.push(this.playerHand[index + 1]);
    if (!neighbors.length) return { ok: false, message: '옆에 카드가 없어 능력을 쓸 수 없습니다.' };

    var changes = [];
    for (var i = 0; i < neighbors.length; i++) {
      var neighbor = neighbors[i];
      var from = neighbor.rank;
      neighbor.rank = shiftRank(neighbor.rank, steps);
      // 랭크가 바뀐 카드는 J·Q·K 여부도 새로 판정합니다(새 J·Q·K 는 능력 보유).
      neighbor.abilityUsed = false;
      changes.push({ card: neighbor, suit: neighbor.suit, from: from, to: neighbor.rank });
    }
    card.abilityUsed = true;

    return { ok: true, kind: 'shift', changes: changes, value: handValue(this.playerHand) };
  };

  /** ♠: 덱에서 2장을 뽑아 보여줍니다(취소하면 덱으로 되돌림). */
  Game.prototype.spadePreview = function (cardId) {
    var card = this.findPlayerCard(cardId);
    if (!card) return { ok: false, message: '카드를 찾을 수 없습니다.' };
    if (card.suit !== 'S') return { ok: false, message: '스페이드 카드가 아닙니다.' };
    if (card.abilityUsed) return { ok: false, message: '이 카드는 능력을 이미 사용했습니다.' };
    if (this.phase !== 'player') return { ok: false, message: '플레이어 차례에만 능력을 쓸 수 있습니다.' };
    if (this.playerDeck.length < 2) return { ok: false, message: '덱에 카드가 2장 미만입니다.' };

    if (this.pending) this.cancelPending();
    var first = this.playerDeck.pop();
    var second = this.playerDeck.pop();
    this.pending = { cardId: card.id, cards: [first, second] };
    return { ok: true, cards: [first, second] };
  };

  /** 스페이드 미리보기를 취소하고 뽑은 2장을 덱으로 되돌립니다. */
  Game.prototype.cancelPending = function () {
    if (!this.pending) return;
    var pending = this.pending;
    this.pending = null;
    this.playerDeck.push(pending.cards[0]);
    this.playerDeck.push(pending.cards[1]);
    shuffle(this.playerDeck);
  };

  Game.prototype._spadeChoose = function (card, payload) {    if (!this.pending || this.pending.cardId !== card.id) {
      return { ok: false, message: '먼저 능력을 발동해 카드 2장을 뽑으세요.' };
    }
    var pending = this.pending;
    var chosen = null;
    var other = null;
    for (var i = 0; i < pending.cards.length; i++) {
      if (pending.cards[i].id === payload.chosenId) chosen = pending.cards[i];
      else other = pending.cards[i];
    }
    if (!chosen) return { ok: false, message: '교체할 카드를 선택하세요.' };

    var index = this.playerHand.indexOf(card);
    if (index < 0) {
      this.pending = null;
      return { ok: false, message: '카드를 찾을 수 없습니다.' };
    }
    chosen.abilityUsed = false;
    this.playerHand[index] = chosen;
    if (other) {
      this.playerDeck.push(other);
      shuffle(this.playerDeck);
    }
    this.pending = null;

    return {
      ok: true,
      kind: 'swap',
      chosen: chosen,
      returned: other,
      replaced: card,
      value: handValue(this.playerHand)
    };
  };

  /** 공개 API: spadePreview 로 뽑아둔 2장 중 하나를 골라 교체합니다. */
  Game.prototype.spadeChoose = function (chosenId) {
    if (!this.pending) return { ok: false, message: '먼저 능력을 발동해 카드 2장을 뽑으세요.' };
    var card = this.findPlayerCard(this.pending.cardId);
    if (!card) {
      this.pending = null;
      return { ok: false, message: '카드를 찾을 수 없습니다.' };
    }
    return this._spadeChoose(card, { chosenId: chosenId });
  };

  /** 딜러의 엎어둔 카드를 공개합니다. */
  Game.prototype.revealDealer = function () {
    this.dealerRevealed = true;
    for (var i = 0; i < this.dealerHand.length; i++) {
      this.dealerHand[i].faceDown = false;
    }
    return this.dealerHand;
  };

  /** 딜러가 한 장 더 받아야 하는가 (합계 17 미만이면 받음, A 를 11로 세도 동일). */
  Game.prototype.dealerWantsCard = function () {
    return this.dealerHand.length > 0 && handValue(this.dealerHand) < 17 && this.dealerDeck.length > 0;
  };

  Game.prototype.dealerDraw = function () {
    var card = this.dealerDeck.pop();
    this.dealerHand.push(card);
    return card;
  };

  /**
   * 승패 판정.
   *  - 21 초과 = 버스트 패배
   *  - 두 장 21 = 잭팟 (양쪽이면 카드 수도 같으므로 무승부)
   *  - 합계가 높은 쪽 승리, 합계가 같으면 카드 수가 적은 쪽 승리, 둘 다 같으면 무승부
   */
  Game.prototype.resolve = function () {
    if (this.phase === 'idle') return null;          // 시작 화면에서는 정산하지 않습니다.
    if (this.phase === 'result' && this.result) return this.result;

    var playerValue = handValue(this.playerHand);
    var dealerValue = handValue(this.dealerHand);
    var playerJackpot = isJackpot(this.playerHand);
    var dealerJackpot = isJackpot(this.dealerHand);

    var outcome;
    var title;
    var detail;

    if (playerValue > 21) {
      outcome = 'lose';
      title = '버스트';
      detail = '플레이어 ' + playerValue + ' — 21을 넘겼습니다.';
    } else if (dealerValue > 21) {
      outcome = 'win';
      title = '딜러 버스트';
      detail = '딜러 ' + dealerValue + ' — 21을 넘겼습니다.';
    } else if (playerJackpot && dealerJackpot) {
      outcome = 'draw';
      title = '잭팟 무승부';
      detail = '양쪽 모두 두 장으로 21을 만들었습니다.';
    } else if (playerJackpot) {
      outcome = 'win';
      title = '잭팟!';
      detail = '두 장으로 21 — 자동 승리입니다.';
    } else if (dealerJackpot) {
      outcome = 'lose';
      title = '딜러 잭팟';
      detail = '딜러가 두 장으로 21을 만들었습니다.';
    } else if (playerValue > dealerValue) {
      outcome = 'win';
      title = '승리';
      detail = playerValue + ' 대 ' + dealerValue;
    } else if (dealerValue > playerValue) {
      outcome = 'lose';
      title = '패배';
      detail = playerValue + ' 대 ' + dealerValue;
    } else if (this.playerHand.length < this.dealerHand.length) {
      outcome = 'win';
      title = '승리';
      detail = '동점 ' + playerValue + ' — 카드가 적은 쪽 우선 (' + this.playerHand.length + '장 대 ' + this.dealerHand.length + '장)';
    } else if (this.dealerHand.length < this.playerHand.length) {
      outcome = 'lose';
      title = '패배';
      detail = '동점 ' + playerValue + ' — 딜러 카드가 적습니다 (' + this.dealerHand.length + '장 대 ' + this.playerHand.length + '장)';
    } else {
      outcome = 'draw';
      title = '무승부';
      detail = playerValue + ' 대 ' + dealerValue + ' · 카드 수도 같습니다.';
    }

    this.score[outcome] += 1;

    this.result = {
      outcome: outcome,
      title: title,
      detail: detail,
      playerValue: playerValue,
      dealerValue: dealerValue,
      playerCards: this.playerHand.length,
      dealerCards: this.dealerHand.length,
      playerJackpot: playerJackpot,
      dealerJackpot: dealerJackpot
    };
    this.phase = 'result';
    return this.result;
  };

  return {
    VERSION: VERSION,
    Game: Game,
    RANKS: RANKS,
    SUITS: SUITS,
    SUIT_KEYS: SUIT_KEYS,
    makeDeck: makeDeck,
    cardValue: cardValue,
    handValue: handValue,
    isSoftHand: isSoftHand,
    isJackpot: isJackpot,
    isFace: isFace,
    abilityState: abilityState,
    shiftRank: shiftRank
  };
});
