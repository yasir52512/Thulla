/* Bhabhi Thulla - bot AI
   Har bot ka apna "dimagh" hai:
   1) MEMORY  - public information yaad rakhta hai: kaun se cards discard ho
      gaye, kis player ne kis suit par thulla diya (matlab us ke paas wo suit
      nahi hai = void), kis ne kaun se cards uthaye (wo cards ab usi ke paas
      hain), aur kis ne mujhe thulla de kar phasaya tha (badla list).
      Bot dusron ke haath NAHI dekh sakta - sirf apne cards + public info.
   2) POLICY MODEL - har legal card ke liye features nikalta hai (rank, suit
      ki lambai, thulla ka risk, aage wala void hai ya nahi, trap ka chance,
      picker ke cards kitne kam hain, badla, waghera) aur trained weights se
      score deta hai. Sab se zyada score wala card khelta hai.
      Weights haath se guess nahi kiye gaye: train_ai.js me self-play
      (bots vs bots, hazaron games) se evolutionary training karke seekhe
      gaye hain. Dobara train karna ho to:  node train_ai.js
   3) PERSONALITY - har bot weights ko apne style se scale karta hai:
      koi trapper hai, koi safe khelta hai, koi badla leta hai.
*/
(function (root, factory) {
  var engine = (typeof module === 'object' && module.exports)
    ? require('./engine.js') : root.ThullaEngine;
  if (typeof module === 'object' && module.exports) module.exports = factory(engine);
  else root.ThullaAI = factory(engine);
})(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';

  // Trained by self-play (see train_ai.js). Feature order = FEATURE_NAMES.
  var WEIGHTS = /*__TRAINED_WEIGHTS__*/[0.755,0.047,-0.2,0.329,-3.174,0.516,1.315,-4.982,0.262,2.058,-0.265,0.57,3.667,-2.995,-3.019,-0.689,2.491,-0.105,1.696,1.235,-0.216,0.31,2.693,2.545,0.404,-1.021,0.705,0.09,-0.26,1.307,0.493,1.648,3.833,1.299,-1.484]/*__END_WEIGHTS__*/;
  // Sensible hand-set starting point used as the training baseline/opponent.
  var BASELINE_WEIGHTS = [
    -0.6,  // rankNorm (aam tor par bara card bachao)
    -0.8,  // isHighCard
    -0.4,  // suitLenNorm
     1.2,  // createsVoid
    -0.5,  // highestRemaining
     0.0,  // leading
     2.2,  // leadLowTrap (chota lead, aage void wala thulla dega, beech wala phansega)
    -3.0,  // leadVoidImmediate (agla hi void hai to khud uthao ge)
     1.4,  // leadVoidLater
     1.0,  // leadSuitShort (choti suit khatam karo taake khud void ho jao)
    -1.0,  // willBeHighest
     1.2,  // staysBelowMax
     3.0,  // rank * isLastToPlay (aakhri ho to bara card saaf phenko)
    -2.5,  // rank * knownVoidAfter
    -1.5,  // willBeHighest * playersAfter
    -3.5,  // willBeHighest * thullaRisk
     2.0,  // staysBelow * knownVoidAfter
     0.0,  // thullaMove
     2.6,  // thullaDumpRank (thulla me sab se bara card do)
     1.6,  // thullaCreatesVoid
     1.8,  // thullaGiveAceKing
     1.5,  // thullaBurdenLowPicker
     1.2,  // revenge
     2.0,  // leadHighWhenSafe
     0.8,  // followFromLongSuit * rank
    -2.0,  // leadGivesThullaToLowPlayer (kam cards wale ko thulla ka chance mat do)
     1.4,  // endgameShedHigh
     1.0,  // dumpAceOfSpades
     1.6,  // trapRevengeTarget
     2.0,  // knownHigherAfterShed (aage wale ke paas bara card maloom hai, wo phanse ga)
     1.0,  // leadVoidCount (jitne zyada void, utna trap pakka)
     1.2,  // thullaGiveSuitPickerVoid (picker ko wo suit do jis me wo void tha)
     2.2,  // leadTrapKnownHigh (maloom bare card wale ko void wale se pehle phansao)
     0.8,  // twoPlayerShedHigh
    -1.5   // followAceNotLast (ikka beech me phenkna khatarnak)
  ];
  var FEATURE_NAMES = [
    'rankNorm','isHighCard','suitLenNorm','createsVoid','highestRemaining',
    'leading','leadLowTrap','leadVoidImmediate','leadVoidLater','leadSuitShort',
    'willBeHighest','staysBelowMax','rankXisLast','rankXknownVoidAfter',
    'highestXplayersAfter','highestXthullaRisk','staysBelowXvoidAfter',
    'thullaMove','thullaDumpRank','thullaCreatesVoid','thullaGiveAceKing',
    'thullaBurdenLowPicker','revenge','leadHighWhenSafe','followLongSuitRank',
    'leadGivesThullaToLowPlayer','endgameShedHigh','dumpAceOfSpades','trapRevengeTarget',
    'knownHigherAfterShed','leadVoidCount','thullaGiveSuitPickerVoid',
    'leadTrapKnownHigh','twoPlayerShedHigh','followAceNotLast'
  ];

  var PERSONALITIES = {
    ustad:  { label: 'Ustad',  style: 'Trapper',      aggression: 1.35, caution: 0.9,  revenge: 1.0, noise: 0.05, pitch: 0.75, rate: 0.95 },
    chacha: { label: 'Chacha', style: 'Safe / Hoshiyar', aggression: 0.75, caution: 1.45, revenge: 0.6, noise: 0.03, pitch: 0.6,  rate: 0.88 },
    bhaijan:{ label: 'Bhaijan',style: 'Badla lene wala', aggression: 1.1,  caution: 1.0,  revenge: 2.2, noise: 0.07, pitch: 1.0,  rate: 1.05 },
    don:    { label: 'Don',    style: 'Card counter', aggression: 1.15, caution: 1.2,  revenge: 1.3, noise: 0.02, pitch: 0.5,  rate: 0.92 }
  };

  function createMemory(selfId, playerIds) {
    var mem = {
      selfId: selfId,
      discarded: {},          // cardId -> true (game se bahar)
      knownInHand: {},        // cardId -> playerId (uthaye hue cards, yaad hain)
      voids: {},              // playerId -> {suit:true} (thulla diya = suit nahi hai)
      revenge: {},            // playerId -> kitni dafa mujhe phasaya
      thullaCount: {},        // playerId -> total thullay diye
      pickedCount: {}         // playerId -> kitni dafa uthaye
    };
    playerIds.forEach(function (id) {
      mem.voids[id] = {}; mem.revenge[id] = 0;
      mem.thullaCount[id] = 0; mem.pickedCount[id] = 0;
    });
    return mem;
  }

  function observe(mem, events) {
    events.forEach(function (ev) {
      if (ev.type === 'play') {
        delete mem.knownInHand[ev.card.id];
        if (mem.voids[ev.player]) delete mem.voids[ev.player][ev.card.suit];
        if (ev.isThulla && mem.voids[ev.player]) {
          mem.voids[ev.player][ev.leadSuit] = true;   // is ke paas ye suit nahi
          mem.thullaCount[ev.player]++;
        }
      } else if (ev.type === 'pickup') {
        ev.cards.forEach(function (c) { mem.knownInHand[c.id] = ev.picker; });
        mem.voids[ev.picker] = {};                    // naye cards aaye, void khatam
        mem.pickedCount[ev.picker]++;
        if (ev.picker === mem.selfId && ev.thullaBy !== mem.selfId) {
          mem.revenge[ev.thullaBy]++;                  // is ne mujhe phasaya, yaad rakho
        }
      } else if (ev.type === 'saaf' || ev.type === 'firstTrickDone') {
        ev.cards.forEach(function (c) {
          mem.discarded[c.id] = true;
          delete mem.knownInHand[c.id];
        });
      }
    });
  }

  function features(state, pid, card, mem) {
    var me = state.players[pid];
    var hand = me.hand;
    var suitLen = hand.filter(function (c) { return c.suit === card.suit; }).length;
    var rankNorm = (card.rank - 2) / 12;
    var leading = state.trick.length === 0;
    var leadSuit = leading ? card.suit : state.leadSuit;
    var isThulla = !leading && card.suit !== state.leadSuit;

    // Order of players still to play in this trick (after me)
    var playedIds = {};
    state.trick.forEach(function (t) { playedIds[t.player] = true; });
    var myPos = state.participants.indexOf(pid);
    var afterMe = state.participants.filter(function (id, idx) {
      return idx > myPos && !playedIds[id];
    });
    if (leading) afterMe = state.participants.slice(1);
    var isLast = !leading && afterMe.length === 0;

    // Current highest of led suit on the table
    var currentMax = 0, currentMaxPlayer = null;
    state.trick.forEach(function (t) {
      if (t.card.suit === leadSuit && t.card.rank > currentMax) {
        currentMax = t.card.rank; currentMaxPlayer = t.player;
      }
    });
    var willBeHighest = !leading && !isThulla && card.rank > currentMax;
    var staysBelow = !leading && !isThulla && card.rank < currentMax;

    // Unseen cards of a suit: na mere paas, na discard, na kisi ke known haath me
    function unseenOfSuit(suit) {
      var n = 0;
      for (var r = 2; r <= 14; r++) {
        var id = suit + r;
        if (mem.discarded[id] || mem.knownInHand[id] !== undefined) continue;
        if (hand.some(function (c) { return c.id === id; })) continue;
        if (state.trick.some(function (t) { return t.card.id === id; })) continue;
        n++;
      }
      return n;
    }
    function higherUnseenExists() {
      for (var r = card.rank + 1; r <= 14; r++) {
        var id = card.suit + r;
        if (mem.discarded[id]) continue;
        if (hand.some(function (c) { return c.id === id; })) continue;
        return true; // kisi aur ke paas ho sakta hai (known ya unseen)
      }
      return false;
    }
    var highestRemaining = !higherUnseenExists();

    // Void knowledge about players after me (for the suit being led / followed)
    var voidPositions = []; // index within afterMe
    afterMe.forEach(function (id, idx) {
      if (mem.voids[id] && mem.voids[id][leadSuit]) voidPositions.push(idx);
    });
    var knownVoidAfter = voidPositions.length > 0;
    var voidImmediate = leading && voidPositions.indexOf(0) !== -1;
    var voidLater = voidPositions.some(function (i) { return i >= 1; });

    // Thulla risk estimate: aage walon ke paas led suit ke kitne cards bache honge?
    var thullaRisk = 0;
    if (!leading && !isThulla && afterMe.length) {
      if (knownVoidAfter) thullaRisk = 1;
      else {
        var unseen = unseenOfSuit(leadSuit);
        var cardsAfter = afterMe.reduce(function (s, id) {
          return s + state.players[id].hand.length;
        }, 0);
        var totalOther = state.players.reduce(function (s, p) {
          return s + (p.id === pid ? 0 : p.hand.length);
        }, 0) || 1;
        var expected = unseen * (cardsAfter / totalOther);
        thullaRisk = Math.exp(-expected / Math.max(1, afterMe.length));
        if (unseen === 0) thullaRisk = 1;
      }
    }

    // Leading: kam cards wale player ko thulla ka mauqa dena bura hai
    var givesThullaToLow = 0;
    if (leading) {
      afterMe.forEach(function (id) {
        if (mem.voids[id] && mem.voids[id][card.suit] &&
            state.players[id].hand.length <= 3) givesThullaToLow = 1;
      });
    }
    // Trap revenge target: badle wala void wale se pehle khele ga,
    // to thulla par sab se bara card usi ka ho sakta hai -> wahi uthaye ga.
    var trapRevenge = 0;
    if (leading && voidLater) {
      var firstVoidPos = Math.min.apply(null, voidPositions.filter(function (i) { return i >= 1; }));
      afterMe.forEach(function (id, idx) {
        if (idx < firstVoidPos && mem.revenge[id] > 0) trapRevenge = 1;
      });
    }
    var pickerId = isThulla ? currentMaxPlayer : null;
    var revengeVal = 0;
    if (isThulla && pickerId !== null && mem.revenge[pickerId] > 0) revengeVal = 1;
    if (leading && trapRevenge) revengeVal = 1;

    var leadHighSafe = 0;
    if (leading && highestRemaining && !knownVoidAfter &&
        unseenOfSuit(card.suit) >= afterMe.length) leadHighSafe = rankNorm;

    // Known cards (uthaye hue) se inference: aage wale ke paas bara card hai?
    function knownCardsOf(playerId) {
      var out = [];
      Object.keys(mem.knownInHand).forEach(function (id) {
        if (mem.knownInHand[id] === playerId) {
          out.push({ id: id, suit: id[0], rank: parseInt(id.slice(1), 10) });
        }
      });
      return out;
    }
    var knownHigherAfter = 0;
    if (!leading && !isThulla) {
      afterMe.forEach(function (id) {
        knownCardsOf(id).forEach(function (kc) {
          if (kc.suit === leadSuit && kc.rank > card.rank && kc.rank > currentMax) {
            knownHigherAfter = rankNorm;
          }
        });
      });
    }
    var leadTrapKnownHigh = 0;
    if (leading && voidLater) {
      var fvp = Math.min.apply(null, voidPositions.filter(function (i) { return i >= 1; }));
      afterMe.forEach(function (id, idx) {
        if (idx >= fvp) return;
        knownCardsOf(id).forEach(function (kc) {
          if (kc.suit === card.suit && kc.rank >= 12) leadTrapKnownHigh = 1 - rankNorm;
        });
      });
    }

    return [
      rankNorm,
      card.rank >= 13 ? 1 : 0,
      suitLen / 13,
      suitLen === 1 ? 1 : 0,
      highestRemaining ? 1 : 0,
      leading ? 1 : 0,
      leading && voidLater ? (1 - rankNorm) : 0,
      voidImmediate ? 1 : 0,
      leading && voidLater ? 1 : 0,
      leading && suitLen <= 2 ? 1 : 0,
      willBeHighest ? 1 : 0,
      staysBelow ? 1 : 0,
      isLast ? rankNorm : 0,
      knownVoidAfter ? rankNorm : 0,
      willBeHighest ? afterMe.length / 4 : 0,
      willBeHighest ? thullaRisk : 0,
      staysBelow && knownVoidAfter ? 1 : 0,
      isThulla ? 1 : 0,
      isThulla ? rankNorm : 0,
      isThulla && suitLen === 1 ? 1 : 0,
      isThulla && card.rank >= 13 ? 1 : 0,
      isThulla && pickerId !== null && state.players[pickerId].hand.length <= 3 ? rankNorm : 0,
      revengeVal,
      leadHighSafe,
      !leading && !isThulla && suitLen >= 5 ? rankNorm : 0,
      givesThullaToLow,
      hand.length <= 4 ? rankNorm : 0,
      card.id === 'S14' && !leading ? 1 : 0,
      trapRevenge ? (1 - rankNorm) : 0,
      knownHigherAfter,
      leading && voidLater ? voidPositions.length / 3 : 0,
      isThulla && pickerId !== null && mem.voids[pickerId] &&
        mem.voids[pickerId][card.suit] ? 1 : 0,
      leadTrapKnownHigh,
      state.participants.length === 2 ? rankNorm : 0,
      !leading && !isThulla && card.rank === 14 && !isLast ? 1 : 0
    ];
  }

  function scoreCard(state, pid, card, mem, personality, weights) {
    var f = features(state, pid, card, mem);
    var w = weights || WEIGHTS;
    var p = personality || {};
    var score = 0;
    for (var i = 0; i < f.length; i++) {
      var wi = w[i] || 0;
      // Personality scaling on the relevant feature groups
      if ([6, 8, 23, 28, 30, 32].indexOf(i) !== -1) wi *= (p.aggression || 1);
      if ([7, 13, 14, 15, 25, 34].indexOf(i) !== -1) wi *= (p.caution || 1);
      if ([22, 28].indexOf(i) !== -1) wi *= (p.revenge || 1);
      score += wi * f[i];
    }
    return score;
  }

  // Pakki tactical chaalain jo model ko kabhi miss nahi karni chahiye.
  // Ye sirf un positions par lagti hain jahan sahi card mathematically
  // clear hai; baaki har decision trained model ke score se hota hai.
  function tacticalMove(state, pid, mem, legal) {
    var hand = state.players[pid].hand;
    function suitLen(card) {
      return hand.filter(function (c) { return c.suit === card.suit; }).length;
    }
    function highest(cards) {
      return cards.slice().sort(function (a, b) {
        return b.rank - a.rank || suitLen(a) - suitLen(b);
      })[0];
    }
    var leading = state.trick.length === 0;
    var playedIds = {};
    state.trick.forEach(function (t) { playedIds[t.player] = true; });
    var myPos = state.participants.indexOf(pid);
    var afterMe = state.participants.filter(function (id, idx) {
      return idx > myPos && !playedIds[id];
    });

    if (!leading) {
      var isThulla = legal[0].suit !== state.leadSuit;
      if (isThulla) return highest(legal);        // thulla me sab se bara card do
      if (afterMe.length === 0) return highest(legal); // aakhri ho, bara card saaf phenko
      var currentMax = 0;
      state.trick.forEach(function (t) {
        if (t.card.suit === state.leadSuit && t.card.rank > currentMax) currentMax = t.card.rank;
      });
      var voidAfter = afterMe.some(function (id) {
        return mem.voids[id] && mem.voids[id][state.leadSuit];
      });
      if (voidAfter) {
        var below = legal.filter(function (c) { return c.rank < currentMax; });
        if (below.length) return highest(below);  // thulla pakka hai, neeche raho
      }
      return null;
    }
    // Lead: agla banda jis suit me void hai, wo suit lead karna matlab
    // khud hi uthana hai. Agar koi aur suit hai to wahi lead karo.
    var nextId = state.participants[1];
    if (nextId !== undefined && mem.voids[nextId]) {
      var safe = legal.filter(function (c) { return !mem.voids[nextId][c.suit]; });
      if (safe.length && safe.length < legal.length) return { restrictTo: safe };
    }
    return null;
  }

  function chooseMove(state, pid, mem, personality, weights, rng) {
    rng = rng || Math.random;
    var legal = Engine.legalMoves(state, pid);
    if (!legal.length) return null;
    if (legal.length === 1) return legal[0];
    var tactical = tacticalMove(state, pid, mem, legal);
    if (tactical && !tactical.restrictTo) return tactical;
    if (tactical && tactical.restrictTo) legal = tactical.restrictTo;
    var noise = personality ? (personality.noise || 0) : 0.1;
    var best = null, bestScore = -Infinity;
    legal.forEach(function (card) {
      var s = scoreCard(state, pid, card, mem, personality, weights)
            + (rng() * 2 - 1) * noise;
      if (s > bestScore) { bestScore = s; best = card; }
    });
    return best;
  }

  return {
    WEIGHTS: WEIGHTS, BASELINE_WEIGHTS: BASELINE_WEIGHTS,
    FEATURE_NAMES: FEATURE_NAMES, PERSONALITIES: PERSONALITIES,
    createMemory: createMemory, observe: observe,
    features: features, scoreCard: scoreCard, chooseMove: chooseMove
  };
});
