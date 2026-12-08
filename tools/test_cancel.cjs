// Run with: node tools/test_cancel.cjs
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const assert = require('node:assert/strict');
const source = ['workbook-deck', 'data', 'engine'].map(name => readFileSync(join(__dirname, '../js', name + '.js'), 'utf8')).join('\n');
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
  const firstFood = deckTop(0);
  answers.push(spec => { assert(spec.targets.includes('deck:0')); return { key: 'deck:0' }; },
    spec => { assert(spec.targets.includes('deck:0')); assert.notEqual(deckTop(0), firstFood); return { key: 'slot:0' }; });
  assert.equal(await actDraw(p), true);
  assert.equal(p.reserve.length, 2);
  assert(deckTop(0));
  assert(availableDeckKeys().includes('deck:0'));
  assert(!supplyKeys().includes('slot:0'));
  endOfTurn(p);
  assert(deckTop(0)); assert(G.slots[0]);
  G.decks.slice(0, 3).forEach(d => { d[d.length - 1] = { ...d[d.length - 1], food: ['S'] }; });
  const discarded = G.decks.slice(0, 3).map((_, i) => deckTop(i));
  answers.push(() => ({ id: 'triple' }), spec => {
    assert(!spec.buttons.some(b => b.id === 'back'));
    assert(discarded.every(c => G.discard.includes(c)));
    return { key: 'deck:0' };
  }, () => ({ key: 'deck:0' }));
  assert.equal(await actDraw(p), true);
  // Taking the last card rebuilds an empty deck immediately.
  G.decks[1] = [G.decks[1][0]];
  const replacement = G.decks[2].pop();
  G.discard = [replacement];
  drawFromDeck(1);
  assert.equal(deckTop(1), replacement);
  assert.equal(G.discard.length, 0);
})()`, { assert }).then(() => console.log('Cancellation checks passed')).catch(error => { console.error(error); process.exitCode = 1; });
