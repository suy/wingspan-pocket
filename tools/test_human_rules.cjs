// Base human-play checks. Goals and Automa are deliberately disabled.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const engine = ['workbook-deck', 'data', 'engine'].map(name =>
  readFileSync(join(__dirname, '../js', name + '.js'), 'utf8')).join('\n');

const context = vm.createContext({ assert });
vm.runInContext(engine, context);
const test = vm.runInContext(`(async () => {
  const card = (name, food, points = 0, eggLimit = 3, wingspan = 20) =>
    ({ food, bird: { name, points, eggLimit, wingspan } });
  const food = (...types) => ({ side: 'food', card: card('Food', types) });
  const slot = (points = 0, eggs = 0, tucked = []) => ({ card: card('Bird', [], points), eggs, tucked });
  const newHumanGame = count => newGame({ players: Array.from({ length: count }, (_, i) => 'Player ' + (i + 1)) });
  let response;
  globalThis.UI = { announce() {}, ask: spec => response(spec) };

  // Rulebook pp. 4, 7: one dual-food reverse cannot pay both costs.
  const expectPayment = (cost, pool, expectedCount) => {
    const p = { id: 0, flock: [], reserve: pool };
    const pick = suggestPay(p, cost);
    if (expectedCount === null) return assert.equal(pick, null);
    assert.equal(pick.length, expectedCount);
    assert.equal(new Set(pick).size, pick.length);
    assert(solvePay(cost, pick.map(i => pool[i].card.food), new Set()));
  };
  newHumanGame(2);
  expectPayment(['I', 'R'], [food('I', 'R')], null);
  expectPayment(['I', 'R'], [food('I', 'R'), food('I', 'S')], 2);
  expectPayment(['I', 'R'], [food('I', 'S'), food('I', 'R')], 2);
  expectPayment(['I', 'R'], [food('I'), food('S'), food('M')], 3);
  expectPayment(['I', 'W'], [food('I'), food('S')], 2);
  const payer = { id: 0, flock: [slot()], nestEggs: 0, reserve: [food('I', 'R'), food('I', 'S')] };
  assert.equal(canAfford(payer, { food: ['I', 'R'], eggCost: 1 }), false);
  payer.nestEggs = 1;
  assert(canAfford(payer, { food: ['I', 'R'], eggCost: 1 }));

  // pp. 4, 9, 11: payment is committed with the play; green powers apply immediately.
  const asBird = name => CARDS.find(c => c.bird.name === name);
  const human = G.players[0];
  const puffin = asBird('Atlantic Puffin');
  const foodCard = food('F');
  human.reserve = [{ card: puffin, side: 'bird' }, foodCard];
  human.flock = [asBird('Emperor Penguin'), asBird('Common Blackbird')]
    .map(card => ({ card, eggs: 1, tucked: [] }));
  G.decks = [['S', 'I'], ['R'], ['M'], ['S']].map(types => types.map(type => card('Supply', [type])));
  const choice = (title, result) => spec => {
    assert.match(spec.title, title);
    if (result.key) assert(spec.targets.includes(result.key));
    if (result.id) assert(spec.buttons.some(b => b.id === result.id && !b.disabled));
    return result;
  };
  const selectBird = choice(/^Play a bird$/, { key: 'res:0:0' });
  const selectFood = spec => {
    assert.match(spec.title, /^Pay for Atlantic Puffin$/);
    assert(spec.multi.validate(spec.multi.preselect));
    return { id: 'ok', selected: spec.multi.preselect };
  };
  let actions = [selectBird, selectFood, choice(/^Pay an egg/, { id: 'back' })];
  response = spec => {
    assert(actions.length, 'Unexpected prompt: ' + spec.title);
    return actions.shift()(spec);
  };
  const before = JSON.stringify(G);
  assert.equal(await actPlay(human), false);
  assert.equal(JSON.stringify(G), before);
  actions = [choice(/choose a Nest action$/, { id: 'play' }), selectBird, selectFood,
    choice(/^Pay an egg/, { key: 'bird:0:1' }),
    choice(/^Activate Emperor Penguin/, { id: 'yes' }),
    choice(/^Emperor Penguin:/, { key: 'deck:0' }),
    choice(/^Activate Common Blackbird/, { id: 'no' })];
  await humanTurn(human);
  assert.equal(actions.length, 0);
  assert.equal(G.discard[0], foodCard.card);
  assert.equal(human.flock[1].eggs, 0);
  assert.equal(human.nestEggs, 1);
  assert.equal(human.flock.at(-1).card, puffin);
  assert.equal(human.reserve[0].card.food[0], 'I', 'New green power applies to brown powers this turn');

  // Rulebook pp. 6, 10, 12: a failed hunt goes to discard before refilling.
  newHumanGame(2);
  const last = card('Too large', ['F'], 0, 3, 75);
  const hunter = slot();
  G.decks = [[last], [card('Donor', ['I'])], [card('Donor', ['S'])], [card('Donor', ['R'])]];
  response = spec => {
    assert(spec.targets.includes('deck:0'));
    return { key: 'deck:0' };
  };
  await runPower(G.players[0], hunter, parsePower('hunt:75'));
  assert.equal(hunter.tucked.length, 0);
  assert.equal(deckTop(0), last);
  assert.equal(G.discard.length, 0);
  assert.equal(G.endTriggered, false);
  drawFromDeck(0);
  assert.equal(G.endTriggered, true, 'An empty deck without a discard or viable donor ends the round');

  // p. 12: the first six-bird flock does not skip players later in the round.
  newHumanGame(3);
  G.first = G.cur = 1;
  const [a, b, c] = G.players;
  b.flock = Array.from({ length: 6 }, () => slot());
  endOfTurn(b);
  assert(G.endTriggered);
  assert(!G.over);
  assert.equal(G.cur, c.id);
  endOfTurn(c);
  assert(!G.over);
  assert.equal(G.cur, a.id);
  endOfTurn(a);
  assert(G.over);
  assert.equal(a.turns, b.turns);
  assert.equal(b.turns, c.turns);

  a.flock = [slot(3, 2, [last])]; a.nestEggs = 2; a.reserve = [food('I')];
  b.flock = [slot(7)]; b.nestEggs = 1; b.reserve = [food('I'), food('F')];
  c.flock = [slot(6, 1)]; c.nestEggs = 1; c.reserve = [food('S'), { side: 'bird', card: last }];
  assert.equal(scorePlayer(a).total, 8);
  assert.equal(scorePlayer(b).total, 8);
  assert.equal(scorePlayer(c).total, 8);
  assert.equal(scoreAll().filter(r => r.winner).map(r => r.p.id).join(','), '1,2');

  // Full games at each supported human player count with reproducible choices.
  let seed = 0x2545f491;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  function checkState() {
    const cards = [...G.slots.filter(Boolean), ...G.decks.flat(), ...G.discard];
    for (const p of G.players) {
      assert(p.nestEggs >= 0 && p.nestEggs <= NEST_LIMIT);
      if (p.hand) cards.push(...p.hand);
      for (const r of p.reserve) {
        assert(r.side === 'bird' || r.side === 'food');
        cards.push(r.card);
      }
      for (const s of p.flock) {
        assert(s.eggs >= 0 && s.eggs <= s.card.bird.eggLimit);
        cards.push(s.card, ...s.tucked);
      }
    }
    assert.equal(cards.length, CARDS.length, 'A physical card was lost or added');
    assert.equal(new Set(cards.map(c => c.id)).size, CARDS.length, 'A physical card was duplicated');
  }
  UI.render = () => {};
  UI.showResults = results => assert(results.some(r => r.winner));
  for (const count of [2, 3, 4]) {
    for (let game = 0; game < 10; game++) {
      newHumanGame(count);
      assert(G.slots.every(Boolean));
      assert(Math.max(...G.decks.map(d => d.length)) - Math.min(...G.decks.map(d => d.length)) <= 1);
      for (const p of G.players) {
        assert.equal(p.hand.length, 6);
        assert.equal(p.nestEggs, 1);
        assert.equal(p.flock.length, 0);
      }
      checkState();
      let prompts = 0;
      response = spec => {
        checkState();
        assert(++prompts < 4500, 'Game did not finish in reasonable time');
        const buttons = (spec.buttons || []).filter(b => !b.disabled && b.id !== 'back');
        if (spec.multi) {
          const { keys, min = 0, max = keys.length, validate, preselect } = spec.multi;
          const selected = preselect || keys.slice(0, max);
          assert(new Set(selected).size === selected.length && selected.every(k => keys.includes(k)));
          assert(min <= selected.length && selected.length <= max);
          assert(!validate || validate(selected), 'Engine offered an invalid payment suggestion');
          assert(buttons.some(b => b.id === 'ok'));
          return { id: 'ok', selected };
        }
        if (spec.targets?.length) {
          if (buttons.some(b => b.id === 'triple') && rnd(4) === 0) return { id: 'triple' };
          const birdKeys = spec.targets.filter(key => key.startsWith('slot:'));
          const targets = birdKeys.length && rnd(3) === 0 ? birdKeys : spec.targets;
          return { key: targets[rnd(targets.length)] };
        }
        if (spec.title.endsWith(': choose a Nest action')) {
          if (prompts === 1) {
            for (const p of G.players) {
              assert.equal(p.reserve.filter(r => r.side === 'bird').length, 2);
              assert.equal(p.reserve.filter(r => r.side === 'food').length, 4);
            }
          }
          if (buttons.some(b => b.id === 'play') && rnd(4) !== 0) return { id: 'play' };
          if (eggTotal(G.players[spec.player]) === 0) return { id: 'lay' };
          return { id: rnd(5) === 0 ? 'lay' : 'draw' };
        }
        assert(buttons.length, 'No legal response: ' + spec.title);
        return { id: buttons[rnd(buttons.length)].id };
      };
      await startGame();
      checkState();
      assert(G.over && G.endTriggered);
      assert.equal(new Set(G.players.map(p => p.turns)).size, 1, 'Unequal final turn counts');
    }
  }
})()`, context);
test.then(() => console.log('Base human rules checks passed (30 seeded games: 2–4 players)')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
