/* Self-play training for the Thulla bot policy.
   Bots play thousands of games against each other; an evolutionary
   algorithm keeps the weights that become Bhabhi least often and
   mutates them generation after generation.
   Run:  node train_ai.js            (prints trained weights)
         node train_ai.js --write    (also writes them into ai.js)
*/
'use strict';
const fs = require('fs');
const path = require('path');
const Engine = require('./engine.js');
const AI = require('./ai.js');

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Play one game. weightsPerPlayer: array of weight vectors (or null = baseline).
// Returns {bhabhi, safeOrder, moves}
function playGame(weightsPerPlayer, rng, numPlayers) {
  numPlayers = numPlayers || 4;
  const defs = [];
  const persKeys = Object.keys(AI.PERSONALITIES);
  for (let i = 0; i < numPlayers; i++) {
    defs.push({ name: 'Bot' + i, isBot: true, personality: persKeys[i % persKeys.length] });
  }
  const state = Engine.newGame(defs, rng);
  const mems = state.players.map(p => AI.createMemory(p.id, state.players.map(x => x.id)));
  let guard = 0;
  while (state.phase === 'playing' && guard++ < 3000) {
    const pid = state.turn;
    const pers = AI.PERSONALITIES[state.players[pid].personality];
    const card = AI.chooseMove(state, pid, mems[pid], pers, weightsPerPlayer[pid], rng);
    const events = Engine.applyMove(state, pid, card.id);
    mems.forEach(m => AI.observe(m, events));
  }
  if (state.phase !== 'over') { // safety cap: most cards = bhabhi
    let worst = state.players.reduce((a, b) => (b.hand.length > a.hand.length ? b : a));
    return { bhabhi: worst.id, safeOrder: state.safeOrder, moves: state.moveCount, capped: true };
  }
  return { bhabhi: state.bhabhi, safeOrder: state.safeOrder, moves: state.moveCount };
}

// Fitness of a candidate: rotate seats, opponents use opponentWeights.
function evaluate(candidate, opponentWeights, games, seed) {
  const rng = mulberry32(seed);
  let score = 0, bhabhiCount = 0;
  for (let g = 0; g < games; g++) {
    const numPlayers = [3, 4, 4, 5][g % 4];
    const seat = g % numPlayers;
    const weights = [];
    for (let i = 0; i < numPlayers; i++) weights.push(i === seat ? candidate : opponentWeights);
    const res = playGame(weights, rng, numPlayers);
    if (res.bhabhi === seat) { bhabhiCount++; score -= 2; }
    else {
      score += 1;
      const pos = res.safeOrder.indexOf(seat);
      if (pos !== -1) score += (numPlayers - pos) * 0.15; // jaldi safe = bonus
    }
  }
  return { fitness: score / games, bhabhiRate: bhabhiCount / games };
}

function mutate(weights, rng, sigma) {
  return weights.map(w => w + (rng() * 2 - 1) * sigma * (0.4 + Math.abs(w) * 0.5));
}

function train() {
  const rng = mulberry32(20261215);
  const POP = 16, GENS = 20, GAMES = 140;
  // Pichli training se aage barho (weights pehle se trained hain to wahi se shuru)
  let champion = (AI.WEIGHTS.length === AI.FEATURE_NAMES.length &&
    AI.WEIGHTS.some(w => w !== 0)) ? AI.WEIGHTS.slice() : AI.BASELINE_WEIGHTS.slice();
  let champEval = evaluate(champion, AI.BASELINE_WEIGHTS, 300, 999);
  console.log(`Baseline vs baseline: bhabhi rate ${(champEval.bhabhiRate * 100).toFixed(1)}% (fitness ${champEval.fitness.toFixed(3)})`);

  let population = [champion.slice()];
  for (let i = 1; i < POP; i++) population.push(mutate(champion, rng, 0.7));

  for (let gen = 1; gen <= GENS; gen++) {
    const scored = population.map((w, i) => ({
      w, ...evaluate(w, champion, GAMES, 1000 + gen * 100 + i)
    })).sort((a, b) => b.fitness - a.fitness);
    const best = scored[0];
    console.log(`Gen ${gen}: best fitness ${best.fitness.toFixed(3)}  bhabhi ${(best.bhabhiRate * 100).toFixed(1)}%  (vs current champion)`);
    champion = best.w;
    // Next generation: elites + mutations (sigma shrinks over time)
    const sigma = 0.55 * Math.pow(0.92, gen) + 0.05;
    population = scored.slice(0, 4).map(s => s.w);
    while (population.length < POP) {
      const parent = scored[Math.floor(rng() * 6)].w;
      population.push(mutate(parent, rng, sigma));
    }
  }

  const finalEval = evaluate(champion, AI.BASELINE_WEIGHTS, 1500, 424242);
  const baseEval = evaluate(AI.BASELINE_WEIGHTS, champion, 1500, 424242);
  console.log('\n=== Final (1500 games, 3/4/5 players) ===');
  console.log(`Trained bot bhabhi rate vs baseline bots: ${(finalEval.bhabhiRate * 100).toFixed(1)}%`);
  console.log(`Baseline bot bhabhi rate vs trained bots: ${(baseEval.bhabhiRate * 100).toFixed(1)}%`);
  console.log('\nTrained weights:');
  console.log(JSON.stringify(champion.map(w => Math.round(w * 1000) / 1000)));
  AI.FEATURE_NAMES.forEach((name, i) => {
    console.log(`  ${name.padEnd(28)} ${champion[i].toFixed(3)}`);
  });

  if (process.argv.includes('--write')) {
    const file = path.join(__dirname, 'ai.js');
    let src = fs.readFileSync(file, 'utf8');
    const rounded = champion.map(w => Math.round(w * 1000) / 1000);
    src = src.replace(/\/\*__TRAINED_WEIGHTS__\*\/\[.*?\]\/\*__END_WEIGHTS__\*\//,
      `/*__TRAINED_WEIGHTS__*/${JSON.stringify(rounded)}/*__END_WEIGHTS__*/`);
    fs.writeFileSync(file, src);
    console.log('\nWeights written into ai.js');
  }
  return champion;
}

if (require.main === module) train();
module.exports = { playGame, evaluate, mulberry32 };
