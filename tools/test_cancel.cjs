// Run with: node tools/test_cancel.cjs
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const assert = require('node:assert/strict');
const source = ['data', 'engine'].map(name => readFileSync(join(__dirname, '../js', name + '.js'), 'utf8')).join('\n');
runInNewContext(source + `
(async () => {
  const answers = [];
  const UI = globalThis.UI = { ask: async spec => { assert(answers.length); return answers.shift()(spec); }, announce() {} };
  newGame({ players: ['Alice', 'Bob'] });
  const p = G.players[0];
  p.flock.push({ card: p.hand.pop(), eggs: 0, tucked: [] });
  const before = JSON.stringify(G);
  const cancel = spec => { assert(spec.buttons.some(b => b.id === 'back')); return { id: 'back' }; };
  answers.push(cancel);
  assert.equal(await actDraw(p), false);
  assert.equal(JSON.stringify(G), before);
  answers.push(cancel);
  assert.equal(await actLay(p), false);
  assert.equal(JSON.stringify(G), before);
  answers.push(spec => { assert.equal(spec.multi.max, 2); return { id: 'ok', selected: ['nest:0', 'bird:0:0'] }; });
  assert.equal(await actLay(p), true);
  assert.equal(p.nestEggs, 2); assert.equal(p.flock[0].eggs, 1);
  answers.push(spec => { assert.equal(spec.multi.min, 2); assert.equal(spec.multi.max, 2); return { id: 'ok', selected: ['deck:0', 'slot:0'] }; });
  assert.equal(await actDraw(p), true);
  assert.equal(p.reserve.length, 2);
  assert.equal(deckTop(0), null);
  assert(!availableDeckKeys().includes('deck:0'));
  assert(!supplyKeys().includes('slot:0'));
  endOfTurn(p);
  assert(deckTop(0)); assert(G.slots[0]);
  G.decks.slice(0, 3).forEach(d => { d[d.length - 1] = { ...d[d.length - 1], food: ['S'] }; });
  const beforeDiscard = JSON.stringify(G);
  answers.push(() => ({ id: 'triple' }), spec => { assert(!spec.multi.keys.includes('deck:0')); return cancel(spec); });
  assert.equal(await actDraw(p), false); assert.equal(JSON.stringify(G), beforeDiscard);
  // Even taking the last card doesn't rebuild an empty deck early.
  G.decks[1] = [G.decks[1][0]];
  G.discard.push(G.decks[2].pop());
  drawFromDeck(1);
  assert.equal(G.decks[1].length, 0); assert.equal(G.discard.length, 1);
  endOfTurn(p); assert(deckTop(1)); assert.equal(G.discard.length, 0);
})()`, { assert }).then(() => console.log('Cancellation checks passed')).catch(error => { console.error(error); process.exitCode = 1; });
