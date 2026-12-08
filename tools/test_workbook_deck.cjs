// Verify the checked-in deck without requiring the source workbook.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = path => fs.readFileSync(path, 'utf8');
const data = read('js/data.js');
for (const path of ['index.html', 'm.html']) {
  assert.match(read(path), /<script src="js\/workbook-deck\.js"><\/script>\s*<script src="js\/data\.js"><\/script>/);
}
const context = vm.createContext({ assert });
vm.runInContext([read('js/workbook-deck.js'), data, read('js/engine.js'), read('js/art.js')].join('\n'), context);
const portraits = vm.runInContext('BIRDS.map(b => [b.name, FIELD_GUIDE[b.sci]])', context);
const gallery = read('portraits.html');
const unique = new Set();
for (const [name, path] of portraits) {
  assert.match(path ?? '', /^assets\/birds\/.+\.svg$/, `${name} needs an SVG mapping`);
  assert(fs.existsSync(path), `${name}: missing ${path}`);
  assert(gallery.includes(`href="${path}"`), `${name}: missing gallery preview`);
  assert(!unique.has(path), `${name}: duplicate SVG assignment`);
  unique.add(path);
}
const test = vm.runInContext(`(async () => {
  assert.equal(CARDS.length, 106);
  assert.equal(new Set(CARDS.map(c => c.id)).size, 106);
  assert.equal(new Set(BIRDS.map(b => b.speciesId)).size, 106);
  assert.equal(CARDS.filter(c => c.food.length === 2).length, 41);
  const redstart = CARDS.find(c => c.bird.sci === 'Setophaga ruticilla');
  assert.deepEqual([...redstart.bird.food].join(''), 'IR');
  assert.equal(redstart.bird.eggCost, 1);
  assert.equal(redstart.food.join(''), 'I');
  assert.equal(redstart.bird.beak, 'L');
  assert.match(powerText(redstart.bird.power), / or /);
  assert(BIRDS.every((b, i) => b.power && b.power.green === WORKBOOK_ROWS[i].green && powerText(b.power)));
  const slot = name => ({ card: CARDS.find(c => c.bird.name === name), eggs: 0, tucked: [] });
  const actions = [];
  globalThis.UI = { announce() {}, ask: async prompt => {
    assert(actions.length, 'Unexpected prompt: ' + prompt.title);
    const result = actions.shift()(prompt);
    if (result.key) assert(prompt.targets.includes(result.key));
    if (result.id) assert(prompt.buttons.some(b => b.id === result.id && !b.disabled));
    return result;
  } };
  const deckCard = (food, wingspan = 20) => ({ food: [food], bird: { wingspan, name: 'Test bird' } });
  newGame({ players: ['Alice', 'Bob', 'Carol'] });
  const [p, left, right] = G.players;
  G.decks[0] = [deckCard('I'), deckCard('I')];
  G.decks[1] = [deckCard('R'), deckCard('R')];
  G.decks[2] = G.decks[3] = [deckCard('M')];
  actions.push(() => ({ id: '1' }), spec => {
    assert.equal(spec.targets.join(','), 'deck:1');
    return { key: 'deck:1' };
  });
  await runPower(p, { card: redstart }, redstart.bird.power);
  assert.equal(p.reserve.length, 1);
  assert.equal(p.reserve[0].card.food[0], 'R');

  const payer = slot('Little Grebe');
  p.flock = [payer];
  p.reserve = ['I', 'F'].map(food => ({ card: deckCard(food), side: 'food' }));
  actions.push(() => ({ id: '1' }), spec => {
    assert.equal(spec.targets.join(','), 'res:0:1');
    return { key: 'res:0:1' };
  }, () => ({ key: 'bird:0:0' }));
  await runPower(p, payer, payer.card.bird.power);
  assert.equal(payer.eggs, 1);
  assert.equal(p.reserve[0].card.food[0], 'I');
  assert.equal(payableCosts(p, payer.card.bird.power).length, 1);

  const tuck = slot('Barn Swallow');
  p.flock = [tuck];
  const paidTuck = parsePower('tuck:bird>draw:food:I');
  assert(!canActivate(p, paidTuck));
  p.reserve.push({ card: redstart, side: 'bird' });
  actions.push(() => ({ key: 'res:0:1' }), () => ({ key: 'deck:0' }));
  await runPower(p, tuck, paidTuck);
  assert.equal(tuck.tucked[0], redstart);
  const hunt = parsePower('hunt:75');
  G.decks[0].push(deckCard('I', 74), deckCard('I', 75));
  actions.push(() => ({ key: 'deck:0' }), () => ({ key: 'deck:0' }));
  await runPower(p, tuck, hunt);
  assert.equal(G.discard.at(-1).bird.wingspan, 75);
  await runPower(p, tuck, hunt);
  assert.equal(tuck.tucked.at(-1).bird.wingspan, 74);

  const copier = { card: { bird: { name: 'Copier', power: parsePower('copy:own') } }, eggs: 0 };
  const hostLay = { card: { bird: { power: parsePower('lay:host') } }, eggs: 0 };
  copier.card.bird.eggLimit = 1;
  p.flock = [copier, hostLay];
  left.flock = [hostLay, payer];
  right.flock = [tuck];
  assert.equal(copyTargets(p, { from: 'leftmostRecent' }, new Set()).join(','), 'bird:1:1');
  assert.equal(copyTargets(p, { from: 'right' }, new Set()).join(','), 'bird:2:0');
  actions.push(spec => { assert.equal(spec.targets.join(','), 'bird:0:1'); return { key: 'bird:0:1' }; },
    spec => { assert.equal(spec.targets.join(','), 'bird:0:0'); return { key: 'bird:0:0' }; });
  await runPower(p, copier, copier.card.bird.power);
  assert.equal(copier.eggs, 1);
  assert.equal(hostLay.eggs, 0);
  p.flock = [copier];
  assert(!canActivate(p, copier.card.bird.power));

  const blind = slot('Indian Peafowl');
  const expected = [deckCard('I'), deckCard('S'), deckCard('R')];
  G.decks[0] = [...expected].reverse();
  actions.push(() => ({ key: 'deck:0' }), () => ({ id: '2' }));
  await runPower(p, blind, blind.card.bird.power);
  [right, p, left].forEach((q, i) => {
    assert.equal(q.reserve.at(-1).card, expected[i]);
    assert.equal(q.reserve.at(-1).side, 'bird');
  });
  const automa = right;
  automa.automa = true;
  automa.tucked = [];
  const discarded = deckCard('F');
  G.discard.push(discarded);
  actions.push(() => ({ key: 'nest:0' }), () => ({ key: 'nest:1' }));
  await runPower(p, blind, parsePower('alllay'));
  assert.equal(p.nestEggs, 2);
  assert.equal(left.nestEggs, 2);
  assert.equal(automa.tucked[0], discarded);

  const independent = parsePower('draw:food:I+tuck:any');
  const saved = p.reserve.at(-1).card;
  actions.push(() => ({ id: '1' }), spec => ({ key: spec.targets.at(-1) }), () => ({ id: 'skip' }));
  await runPower(p, tuck, independent);
  assert.equal(tuck.tucked.at(-1), saved);
  p.flock = [{ card: { bird: { power: parsePower('g:powany:F') } } }];
  G.decks[1] = [deckCard('R'), deckCard('R')];
  actions.push(() => ({ key: 'deck:1' }));
  await runPower(p, tuck, parsePower('draw:food:F'));
  assert.equal(p.reserve.at(-1).card.food[0], 'R');
  assert.equal(actions.length, 0);
})()`, context);
test.then(() => console.log('Workbook deck and bird power checks passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
