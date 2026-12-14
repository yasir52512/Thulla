/* Bhabhi Thulla - rules engine (pure logic, no UI)
   Works in the browser (window.ThullaEngine) and in Node (require),
   so the same engine is used by the game and by train_ai.js self-play.
   Rules:
   - All 52 cards dealt. Holder of Ace of Spades (hukum ka ikka) leads it.
   - First trick: everyone plays (follow spades if possible), cards are
     discarded no matter what, Ace-of-Spades holder leads the next trick.
   - After that: follow the led suit if you can. If you cannot, you play
     any other suit = THULLA. The trick stops immediately and the player
     who played the highest card of the led suit picks up the whole trick
     and leads next.
   - If everyone follows suit, the trick is SAAF (discarded) and the
     highest card of the led suit leads next.
   - Empty your hand = safe. Last player still holding cards = BHABHI.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ThullaEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SUITS = ['S', 'H', 'D', 'C'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var SUIT_NAME = { S: 'Hukum', H: 'Paan', D: 'Eent', C: 'Chiri' };
  var RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

  function cardLabel(card) {
    return (RANK_LABEL[card.rank] || String(card.rank)) + SUIT_SYMBOL[card.suit];
  }
  function makeDeck() {
    var deck = [];
    SUITS.forEach(function (suit) {
      for (var rank = 2; rank <= 14; rank++) {
        deck.push({ id: suit + rank, suit: suit, rank: rank });
      }
    });
    return deck;
  }
  function shuffle(deck, rng) {
    rng = rng || Math.random;
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }
  function sortHand(hand) {
    var order = { S: 0, H: 1, D: 2, C: 3 };
    hand.sort(function (a, b) {
      return order[a.suit] - order[b.suit] || b.rank - a.rank;
    });
    return hand;
  }
  // playerDefs: [{name, isBot, personality}]  (index 0 is usually the human)
  function newGame(playerDefs, rng) {
    var deck = shuffle(makeDeck(), rng);
    var players = playerDefs.map(function (def, i) {
      return {
        id: i, name: def.name, isBot: !!def.isBot,
        personality: def.personality || null,
        hand: [], safe: false
      };
    });
    deck.forEach(function (card, i) { players[i % players.length].hand.push(card); });
    players.forEach(function (p) { sortHand(p.hand); });
    var leader = players.findIndex(function (p) {
      return p.hand.some(function (c) { return c.id === 'S14'; });
    });
    var state = {
      players: players,
      leader: leader,
      firstLeader: leader,
      turn: leader,
      trick: [],            // [{player, card}]
      leadSuit: null,
      participants: [],     // player ids in order for this trick
      firstTrick: true,
      phase: 'playing',     // 'playing' | 'over'
      bhabhi: null,
      safeOrder: [],
      discard: [],
      moveCount: 0,
      trickNo: 1
    };
    state.participants = participantsFrom(state, leader);
    return state;
  }
  function activePlayers(state) {
    return state.players.filter(function (p) { return p.hand.length > 0; });
  }
  function participantsFrom(state, leader) {
    var out = [];
    for (var k = 0; k < state.players.length; k++) {
      var p = state.players[(leader + k) % state.players.length];
      if (p.hand.length > 0) out.push(p.id);
    }
    return out;
  }
  function legalMoves(state, pid) {
    if (state.phase !== 'playing' || state.turn !== pid) return [];
    var hand = state.players[pid].hand;
    if (state.firstTrick && state.trick.length === 0) {
      return hand.filter(function (c) { return c.id === 'S14'; });
    }
    if (state.trick.length === 0) return hand.slice();
    var follow = hand.filter(function (c) { return c.suit === state.leadSuit; });
    return follow.length ? follow : hand.slice();
  }
  function highestOfLedSuit(state) {
    var best = null;
    state.trick.forEach(function (t) {
      if (t.card.suit === state.leadSuit && (!best || t.card.rank > best.card.rank)) best = t;
    });
    return best;
  }

  function resolveTrick(state, events, kind, thullaBy) {
    var trickCards = state.trick.map(function (t) { return t.card; });
    var nextLeader;
    if (kind === 'pickup') {
      var picker = highestOfLedSuit(state).player;
      trickCards.forEach(function (c) { state.players[picker].hand.push(c); });
      sortHand(state.players[picker].hand);
      nextLeader = picker;
      events.push({
        type: 'pickup', picker: picker, thullaBy: thullaBy,
        cards: trickCards.slice(), leadSuit: state.leadSuit
      });
    } else {
      trickCards.forEach(function (c) { state.discard.push(c); });
      nextLeader = state.firstTrick ? state.firstLeader : highestOfLedSuit(state).player;
      events.push({
        type: state.firstTrick ? 'firstTrickDone' : 'saaf',
        winner: nextLeader, cards: trickCards.slice(), leadSuit: state.leadSuit
      });
    }
    state.firstTrick = false;
    state.trick = [];
    state.leadSuit = null;
    state.trickNo++;

    // Who got safe?
    state.players.forEach(function (p) {
      if (p.hand.length === 0 && !p.safe) {
        p.safe = true;
        state.safeOrder.push(p.id);
        events.push({ type: 'safe', player: p.id });
      }
    });
    var active = activePlayers(state);
    if (active.length === 0) {
      state.phase = 'over'; state.bhabhi = null;
      events.push({ type: 'over', bhabhi: null });
      return;
    }
    if (active.length === 1) {
      state.phase = 'over'; state.bhabhi = active[0].id;
      events.push({ type: 'over', bhabhi: state.bhabhi });
      return;
    }
    // Leader must hold cards; if the winner just emptied their hand, pass on.
    var lead = nextLeader;
    while (state.players[lead].hand.length === 0) {
      lead = (lead + 1) % state.players.length;
    }
    state.leader = lead;
    state.turn = lead;
    state.participants = participantsFrom(state, lead);
  }

  // Returns array of events (play / thulla / pickup / saaf / safe / over).
  function applyMove(state, pid, cardId) {
    var legal = legalMoves(state, pid);
    var card = legal.find(function (c) { return c.id === cardId; });
    if (!card) throw new Error('Illegal move: ' + cardId + ' by player ' + pid);
    var player = state.players[pid];
    player.hand = player.hand.filter(function (c) { return c.id !== cardId; });
    if (state.trick.length === 0) state.leadSuit = card.suit;
    var isThulla = card.suit !== state.leadSuit;
    state.trick.push({ player: pid, card: card });
    state.moveCount++;
    var events = [{
      type: 'play', player: pid, card: card, leadSuit: state.leadSuit,
      isThulla: isThulla, firstTrick: state.firstTrick
    }];
    if (isThulla) events.push({ type: 'thulla', player: pid, card: card, leadSuit: state.leadSuit });

    if (isThulla && !state.firstTrick) {
      resolveTrick(state, events, 'pickup', pid);
    } else if (state.trick.length >= state.participants.length) {
      resolveTrick(state, events, 'saaf', null);
    } else {
      var played = {};
      state.trick.forEach(function (t) { played[t.player] = true; });
      state.turn = state.participants.find(function (id) { return !played[id]; });
    }
    return events;
  }

  return {
    SUITS: SUITS, SUIT_SYMBOL: SUIT_SYMBOL, SUIT_NAME: SUIT_NAME,
    cardLabel: cardLabel, makeDeck: makeDeck, shuffle: shuffle,
    sortHand: sortHand, newGame: newGame, legalMoves: legalMoves,
    applyMove: applyMove, activePlayers: activePlayers
  };
});
