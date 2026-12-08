/* Wingspan Pocket — rules engine.
 * The engine is async: whenever a player must decide something it awaits
 * UI.ask(spec), which resolves with { id } for a button or { key } for a
 * board element (see keys below). Board keys:
 *   slot:i  deck:i  res:p:i  nest:p  bird:p:i
 */

let G = null;

const NEST_LIMIT = 3;
const rnd = n => Math.floor(Math.random() * n);
function shuffleArr(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const foodName = f => FOOD[f].name;
const foodList = arr => arr.map(foodName).join(', ');

function glog(msg, cls) { G.log.push({ msg, cls, turn: G.round }); UI.announce(msg); }
function flash(msg) { G.flash = msg; glog(msg, 'flash'); }

/* ---------- setup ---------- */
function newGame(opts) {
  const deck = shuffleArr(CARDS.map(c => ({ ...c })));
  G = {
    opts, players: [], decks: [[], [], [], []], slots: [null, null, null, null], discard: [],
    goals: [], cur: 0, first: 0, round: 1, endTriggered: false, over: false,
    log: [], flash: '', token: { p: -1, i: -1 }, copiedGreen: {}, automaCard: null, automaLog: [],
  };
  opts.players.forEach((name, i) => G.players.push({ id: i, name, automa: false, nestEggs: 1, flock: [], reserve: [], hand: deck.splice(0, 6), turns: 0 }));
  if (opts.automa) {
    G.players.push({ id: G.players.length, name: 'Automa', automa: true, nestEggs: 1, flock: [], reserve: [], tucked: [], turns: 0 });
    let set = AUTOMA_CARDS.slice();
    if (opts.difficulty === 'easy') set = set.filter(c => +c.id <= 6);
    if (opts.difficulty === 'hard') set = set.map(c => AUTOMA_HARD.find(h => h.id === c.id + ' HARD') || c);
    G.automaSet = set;
    G.automaDeck = [];
    automaReshuffle();
  }
  deck.forEach((c, i) => G.decks[i % 4].push(c));
  for (let i = 0; i < 4; i++) G.slots[i] = G.decks[i].pop();
  if (opts.goals || opts.automa) {
    const pool = shuffleArr(GOALS.filter(g => opts.automa ? g.automa : true).slice()).slice(0, 2);
    G.goals = pool.map(g => g.sides[rnd(2)]);
  }
  G.first = rnd(G.players.length);
  G.cur = G.first;
  return G;
}

async function startGame() {
  for (const p of G.players) {
    if (p.automa) continue;
    let birdIdx = [0, 1];
    if (G.opts.chooseStart) {
      UI.render();
      const r = await UI.ask({ player: p.id, title: `${p.name}: choose your starting birds`,
        prompt: 'Pick exactly 2 of your 6 cards to keep bird-side up. The other 4 become food.',
        startHand: p.id, multi: { keys: p.hand.map((c, i) => `hand:${p.id}:${i}`), min: 2, max: 2, preselect: ['hand:' + p.id + ':0', 'hand:' + p.id + ':1'] },
        buttons: [{ id: 'ok', label: 'Keep these birds', primary: true, needsValid: true }] });
      birdIdx = r.selected.map(k => +k.split(':')[2]);
    }
    p.reserve = p.hand.map((card, i) => ({ card, side: birdIdx.includes(i) ? 'bird' : 'food' }));
    delete p.hand;
  }
  glog(`${G.players[G.first].name} takes the first turn.`);
  while (!G.over) {
    const p = G.players[G.cur];
    G.flash = '';
    if (p.automa) await automaTurn(p); else await humanTurn(p);
    endOfTurn(p);
  }
  UI.render();
  UI.showResults(scoreAll());
}

/* ---------- supply ---------- */
function ensureDeck(i) {
  if (G.decks[i].length > 0) return;
  if (G.discard.length > 0) {
    const n = Math.ceil(G.discard.length / 2);
    G.decks[i] = shuffleArr(G.discard.splice(0, n));
    glog(`Food deck ${i + 1} ran out and was rebuilt from the bottom half of the discard pile.`);
    return;
  }
  let big = -1;
  G.decks.forEach((d, j) => { if (j !== i && (big < 0 || d.length > G.decks[big].length)) big = j; });
  if (big < 0 || G.decks[big].length <= 2) {
    if (!G.endTriggered) { G.endTriggered = true; glog('The food decks are exhausted. The game will end after this round.', 'flash'); }
    return;
  }
  const n = Math.floor(G.decks[big].length / 2);
  G.decks[i] = shuffleArr(G.decks[big].splice(0, n));
  glog(`Food deck ${i + 1} ran out and was rebuilt from the bottom half of deck ${big + 1}.`);
}
function deckTop(i) { return G.decks[i].at(-1) || null; }
function drawFromDeck(i) {
  const card = G.decks[i].pop();
  ensureDeck(i);
  return card;
}
function refillSlots() {
  for (let i = 0; i < 4; i++) {
    ensureDeck(i);
    if (!G.slots[i] && G.decks[i].length) { G.slots[i] = G.decks[i].pop(); ensureDeck(i); }
  }
}
function topSig(i) { const c = deckTop(i); return c ? c.food.slice().sort().join('/') : null; }
function tripleSig() {
  const counts = {};
  for (let i = 0; i < 4; i++) { const s = topSig(i); if (s) counts[s] = (counts[s] || 0) + 1; }
  return Object.keys(counts).find(s => counts[s] >= 3) || null;
}
function discardTriple() {
  const sig = tripleSig(); if (!sig) return;
  const matching = G.decks.flatMap((_, i) => topSig(i) === sig ? [i] : []);
  for (const i of matching) G.discard.push(G.decks[i].pop());
  for (const i of matching) ensureDeck(i);
  glog(`Discarded the matching ${sig.split('/').map(foodName).join(' or ')} cards from the top of the food decks.`);
}
function gainFromKey(p, key, side = 'food') {
  const [k, a] = key.split(':'); const i = +a;
  if (k === 'slot') { const c = G.slots[i]; G.slots[i] = null; p.reserve.push({ card: c, side: 'bird' }); glog(`${p.name} took ${c.bird.name} (bird) from the supply.`); return c; }
  const c = drawFromDeck(i);
  p.reserve.push({ card: c, side });
  glog(`${p.name} drew ${side === 'bird' ? `${c.bird.name} (bird)` : `a ${c.food.map(foodName).join(' / ')} food card`} from deck ${i + 1}.`);
  return c;
}
function supplyKeys() {
  const ks = [];
  G.slots.forEach((c, i) => { if (c) ks.push('slot:' + i); });
  G.decks.forEach((d, i) => { if (deckTop(i)) ks.push('deck:' + i); });
  return ks;
}

/* ---------- green powers ---------- */
function greensOf(p) {
  const out = [];
  p.flock.forEach(s => { const pw = s.card.bird.power; if (pw && pw.green && pw.t !== 'copy') out.push(pw); });
  (G.copiedGreen[p.id] || []).forEach(pw => out.push(pw));
  return out;
}
function wildFoods(p) { return new Set(greensOf(p).filter(g => g.t === 'wild').map(g => g.food)); }
function powAny(p, f) { return !!f && greensOf(p).some(g => g.t === 'powany' && g.food === f); }

/* ---------- payment ---------- */
function effectiveCost(p, bird) {
  const reqs = bird.food.slice();
  greensOf(p).filter(g => g.t === 'ignore').forEach(g => { const i = reqs.indexOf(g.food); if (i >= 0) reqs.splice(i, 1); });
  // specific foods first, wildcards last
  reqs.sort((a, b) => (a === 'W') - (b === 'W'));
  return reqs;
}
function matches(r, food, wild) { return r === 'W' || food.includes(r) || food.some(f => wild.has(f)); }
function solvePay(reqs, foods, wild) {
  if (!reqs.length) return foods.length === 0;
  if (foods.length < reqs.length || foods.length > reqs.length * 2) return false;
  const r = reqs[0], rest = reqs.slice(1);
  for (let i = 0; i < foods.length; i++) {
    if (matches(r, foods[i], wild) && solvePay(rest, foods.filter((_, k) => k !== i), wild)) return true;
  }
  for (let i = 0; i < foods.length; i++) for (let j = i + 1; j < foods.length; j++) {
    if (solvePay(rest, foods.filter((_, k) => k !== i && k !== j), wild)) return true;
  }
  return false;
}
function suggestPay(p, reqs) {
  const wild = wildFoods(p);
  const pool = p.reserve.map((r, i) => ({ r, i })).filter(x => x.r.side === 'food');
  // Find the maximum number of one-card payments before converting pairs.
  // Reassign a flexible card if a later requirement needs it more.
  pool.sort((a, b) => a.r.card.food.length - b.r.card.food.length ||
    Number(a.r.card.food.some(f => wild.has(f))) - Number(b.r.card.food.some(f => wild.has(f))));
  const assigned = new Map();
  function matchCost(index, tried) {
    for (const { r, i } of pool) {
      if (tried.has(i) || !matches(reqs[index], r.card.food, wild)) continue;
      tried.add(i);
      if (!assigned.has(i) || matchCost(assigned.get(i), tried)) {
        assigned.set(i, index);
        return true;
      }
    }
    return false;
  }
  reqs.forEach((_, i) => matchCost(i, new Set()));
  const needed = 2 * (reqs.length - assigned.size);
  const spare = pool.filter(({ i }) => !assigned.has(i)).slice(0, needed);
  return spare.length === needed ? [...assigned.keys(), ...spare.map(({ i }) => i)] : null;
}
function eggTotal(p) { return p.nestEggs + p.flock.reduce((a, s) => a + s.eggs, 0); }
function canAfford(p, bird) {
  if (eggTotal(p) < bird.eggCost) return false;
  return suggestPay(p, effectiveCost(p, bird)) !== null;
}

/* ---------- eggs ---------- */
function eggSpaceKeys(p, exclude = []) {
  const ks = [];
  if (p.nestEggs < NEST_LIMIT) ks.push('nest:' + p.id);
  p.flock.forEach((s, i) => { if (s.eggs < s.card.bird.eggLimit) ks.push(`bird:${p.id}:${i}`); });
  return ks.filter(k => !exclude.includes(k));
}
function eggHolderKeys(p) {
  const ks = [];
  if (p.nestEggs > 0) ks.push('nest:' + p.id);
  p.flock.forEach((s, i) => { if (s.eggs > 0) ks.push(`bird:${p.id}:${i}`); });
  return ks;
}
function addEgg(p, key) { if (key.startsWith('nest')) p.nestEggs++; else p.flock[+key.split(':')[2]].eggs++; }
function removeEgg(p, key) { if (key.startsWith('nest')) p.nestEggs--; else p.flock[+key.split(':')[2]].eggs--; }
function cardLabel(p, key) { return key.startsWith('nest') ? 'the Nest' : p.flock[+key.split(':')[2]].card.bird.name; }

/* ---------- human turn ---------- */
async function humanTurn(p) {
  G.token = { p: p.id, i: -1 };
  await chooseCopiedGreen(p);
  let done = false;
  while (!done) {
    const playable = p.reserve.some(r => r.side === 'bird' && canAfford(p, r.card.bird));
    const r = await UI.ask({ player: p.id, title: `${p.name}: choose a Nest action`,
      prompt: playable ? 'Play a bird, draw 2 cards, or lay up to 3 eggs.' : 'You cannot afford any bird in your Reserve right now. Draw 2 cards or lay up to 3 eggs.',
      buttons: [
        { id: 'play', label: 'Play a bird', disabled: !playable, primary: true },
        { id: 'draw', label: 'Draw 2 cards' },
        { id: 'lay', label: 'Lay up to 3 eggs' }] });
    if (r.id === 'play') done = await actPlay(p);
    else if (r.id === 'draw') done = await actDraw(p);
    else done = await actLay(p);
  }
  await activateFlock(p);
  G.token = { p: -1, i: -1 };
}

async function chooseCopiedGreen(p, newHost = null) {
  if (!newHost) G.copiedGreen[p.id] = [];
  const copiers = newHost ? [newHost] : p.flock.filter(s => s.card.bird.power?.green && s.card.bird.power.t === 'copy');
  for (const s of copiers) {
    const keys = [];
    G.players.forEach(q => { if (q.id !== p.id) q.flock.forEach((t, i) => { const pw = t.card.bird.power; if (pw && pw.green && pw.t !== 'copy') keys.push(`bird:${q.id}:${i}`); }); });
    if (!keys.length) continue;
    const r = await UI.ask({ player: p.id, title: `${s.card.bird.name}: copy a green power`,
      prompt: 'Choose a green power in another Flock. It works for you for this whole turn.', targets: keys,
      buttons: [{ id: 'skip', label: 'Do not copy' }] });
    if (r.key) {
      const [, q, i] = r.key.split(':'); const src = G.players[+q].flock[+i].card.bird;
      G.copiedGreen[p.id].push(src.power);
      glog(`${p.name}'s ${s.card.bird.name} copies the green power of ${src.name}.`);
    }
  }
}

async function actPlay(p) {
  const birdKeys = p.reserve.map((r, i) => (r.side === 'bird' && canAfford(p, r.card.bird)) ? `res:${p.id}:${i}` : null).filter(Boolean);
  const r = await UI.ask({ player: p.id, title: 'Play a bird', prompt: 'Choose a bird in your Reserve. Only birds you can afford are selectable.',
    targets: birdKeys, buttons: [{ id: 'back', label: 'Back' }] });
  if (r.id === 'back') return false;
  const ri = +r.key.split(':')[2];
  const bird = p.reserve[ri].card.bird;
  const reqs = effectiveCost(p, bird);
  const wild = wildFoods(p);
  let payIdx = [];
  if (reqs.length) {
    const sug = suggestPay(p, reqs) || [];
    const foodKeys = p.reserve.map((x, i) => x.side === 'food' ? `res:${p.id}:${i}` : null).filter(Boolean);
    const validate = keys => solvePay(reqs, keys.map(k => p.reserve[+k.split(':')[2]].card.food), wild);
    const reqText = reqs.map(foodName).join(', ');
    const pay = await UI.ask({ player: p.id, title: `Pay for ${bird.name}`,
      prompt: `Cost: ${reqText}${bird.eggCost ? ` + ${bird.eggCost} egg` : ''}. Select the food cards to discard. Any 2 food cards can stand in for 1 food. A suggestion is preselected.`,
      multi: { keys: foodKeys, preselect: sug.map(i => `res:${p.id}:${i}`), validate },
      buttons: [{ id: 'ok', label: 'Pay and play', primary: true, needsValid: true }, { id: 'back', label: 'Back' }] });
    if (pay.id === 'back') return false;
    payIdx = pay.selected.map(k => +k.split(':')[2]);
  }
  const eggKeys = [];
  for (let e = 0; e < bird.eggCost; e++) {
    const holders = eggHolderKeys(p).filter(k => eggKeys.filter(x => x === k).length < eggCountAt(p, k));
    const er = await UI.ask({ player: p.id, title: `Pay an egg for ${bird.name}`, prompt: 'Choose a card to remove 1 egg from.', targets: holders, buttons: [{ id: 'back', label: 'Cancel play' }] });
    if (er.id === 'back') return false;
    eggKeys.push(er.key);
  }
  // commit
  eggKeys.forEach(k => removeEgg(p, k));
  const card = p.reserve[ri].card;
  const paid = payIdx.map(i => p.reserve[i].card);
  p.reserve = p.reserve.filter((_, i) => i !== ri && !payIdx.includes(i));
  G.discard.push(...paid);
  p.flock.push({ card, eggs: 0, tucked: [] });
  glog(`${p.name} played ${bird.name}${paid.length ? `, discarding ${paid.length} food card${paid.length > 1 ? 's' : ''}` : ''}${eggKeys.length ? ` and ${eggKeys.length} egg` : ''}.`);
  if (bird.power && bird.power.green && bird.power.t === 'copy') await chooseCopiedGreen(p, p.flock.at(-1));
  return true;
}
function eggCountAt(p, k) { return k.startsWith('nest') ? p.nestEggs : p.flock[+k.split(':')[2]].eggs; }

async function actDraw(p) {
  let committed = false;
  for (let count = 0; count < 2;) {
    const targets = supplyKeys();
    if (!targets.length) break;
    const buttons = committed ? [] : [{ id: 'back', label: 'Cancel draw' }];
    if (tripleSig()) buttons.push({ id: 'triple', label: 'Discard matching food and continue' });
    const r = await UI.ask({ player: p.id, title: `Draw card ${count + 1} of 2`,
      prompt: 'Choose a card. Food is revealed immediately; bird spaces refill at turn end.', targets, buttons });
    if (r.id === 'back') return false;
    committed = true;
    if (r.id === 'triple') { discardTriple(); continue; }
    gainFromKey(p, r.key);
    count++;
  }
  return true;
}

async function actLay(p) {
  const keys = eggSpaceKeys(p);
  const r = await UI.ask({ player: p.id, title: 'Lay eggs', prompt: 'Select up to three different cards. Each selected card gets one egg.',
    multi: { keys, min: 0, max: Math.min(3, keys.length), eggPlacement: true },
    buttons: [{ id: 'ok', label: 'Lay eggs', primary: true, needsValid: true }, { id: 'back', label: 'Cancel laying' }] });
  if (r.id === 'back') return false;
  for (const key of r.selected) {
    addEgg(p, key);
    glog(`${p.name} laid an egg on ${cardLabel(p, key)}.`);
  }
  return true;
}

/* ---------- brown powers ---------- */
async function activateFlock(p) {
  for (let i = 0; i < p.flock.length; i++) {
    const s = p.flock[i]; const pw = s.card.bird.power;
    if (!pw || pw.green) continue;
    G.token = { p: p.id, i };
    const can = canActivate(p, pw);
    const r = await UI.ask({ player: p.id, title: `Activate ${s.card.bird.name}?`, prompt: powerText(pw) + (can ? '' : ' (No legal payment or copy target.)'),
      focusKey: `bird:${p.id}:${i}`,
      buttons: [{ id: 'yes', label: 'Activate', disabled: !can, primary: true }, { id: 'no', label: 'Skip' }] });
    if (r.id === 'yes') await runPower(p, s, pw);
  }
}

function canPayStep(p, st) {
  if (st.t === 'degg') return eggTotal(p) > 0;
  if (st.t === 'dcard' || st.t === 'tuck') return reserveKeys(p, st).length > 0;
  return true;
}
function payableCosts(p, pw) {
  return (pw.costChoices || [pw.cost]).filter(cost => cost.every(st => canPayStep(p, st)));
}
function canActivate(p, pw, seen = new Set()) {
  if (seen.has(pw) || !payableCosts(p, pw).length) return false;
  const copy = pw.gain.find(s => s.t === 'copy');
  return !copy || copyTargets(p, copy, new Set([...seen, pw])).length > 0;
}
function copyTargets(p, st, seen) {
  const n = G.players.length;
  const players = st.from === 'own' ? [p]
    : st.from === 'right' ? [G.players[(p.id + n - 1) % n]]
    : st.from === 'leftmostRecent' ? [G.players[(p.id + 1) % n]]
    : G.players.filter(q => q !== p);
  return players.flatMap(q => {
    let candidates = q.flock.flatMap((slot, i) => {
      const power = slot.card.bird.power;
      return power && !power.green ? [{ power, key: `bird:${q.id}:${i}` }] : [];
    });
    if (st.from === 'leftmostRecent') candidates = candidates.slice(-1);
    return candidates.filter(({ power }) => canActivate(p, power, seen)).map(({ key }) => key);
  });
}
function reserveKeys(p, st) {
  return p.reserve.map((r, i) => {
    let ok;
    if (st.what === 'any') ok = true;
    else if (st.what === 'bird') ok = r.side === 'bird';
    else ok = r.side === 'food' && (!st.food || st.food === 'W' || powAny(p, st.food) || r.card.food.includes(st.food));
    return ok ? `res:${p.id}:${i}` : null;
  }).filter(Boolean);
}

async function choosePowerOption(p, host, prompt, labels) {
  const r = await UI.ask({ player: p.id, title: host.card.bird.name, prompt,
    buttons: [...labels.map((label, i) => ({ id: String(i), label })), { id: 'skip', label: 'Skip' }] });
  return r.id === 'skip' ? -1 : Number(r.id);
}

async function runPower(p, host, pw, seen = new Set()) {
  if (!canActivate(p, pw, seen)) return;
  const visited = new Set([...seen, pw]);
  const costs = payableCosts(p, pw);
  const choice = costs.length === 1 ? 0 : await choosePowerOption(p, host, 'Choose one payment.',
    costs.map(cost => cost.map(stepText).join(' and ')));
  if (choice < 0) return;
  for (const st of costs[choice]) await doStep(p, host, st, true, visited);
  const remaining = pw.gain.slice();
  if (pw.chooseOne || pw.independent) {
    while (remaining.length) {
      const i = await choosePowerOption(p, host, pw.chooseOne ? 'Choose one benefit.' : 'Choose the next action, or stop.', remaining.map(stepText));
      if (i < 0) return;
      await doStep(p, host, remaining.splice(i, 1)[0], true, visited);
      if (pw.chooseOne) return;
    }
  } else {
    for (const st of remaining) await doStep(p, host, st, true, visited);
  }
}

function availableDeckKeys() { return G.decks.flatMap((_, i) => deckTop(i) ? ['deck:' + i] : []); }

function otherPlayerBenefit(q) {
  if (!G.discard.length) return;
  q.tucked.push(G.discard.pop());
  glog('Automa tucked a card from the discard pile under her Nest.');
}

async function allDraw(p, host, st, keys) {
  const r = await UI.ask({ player: p.id, title: host.card.bird.name,
    prompt: 'Choose one food deck for all players to draw from.', targets: keys });
  const deck = +r.key.split(':')[1];
  const first = await UI.ask({ player: p.id, title: host.card.bird.name,
    prompt: 'Who draws first? Continue clockwise from that player.',
    buttons: G.players.map(q => ({ id: String(q.id), label: q.name })) });
  for (let k = 0; k < G.players.length; k++) {
    const q = G.players[(Number(first.id) + k) % G.players.length];
    if (q.automa) otherPlayerBenefit(q);
    else if (deckTop(deck)) gainFromKey(q, `deck:${deck}`, st.what);
  }
}

async function doStep(p, host, st, mandatory, seen = new Set()) {
  const hostName = host.card.bird.name;
  const skip = mandatory ? [] : [{ id: 'skip', label: 'Skip' }];
  const title = `${hostName}: ${stepText(st)}`;
  switch (st.t) {
    case 'draw': {
      let keys;
      if (st.what === 'any') keys = supplyKeys();
      else if (st.what === 'bird') {
        const spans = G.slots.filter(Boolean).map(c => c.bird.wingspan);
        keys = G.slots.flatMap((c, i) => {
          if (!c || (st.food && !powAny(p, st.food) && !c.bird.food.includes(st.food))) return [];
          const b = c.bird;
          if (st.filter === 'largest' && b.wingspan !== Math.max(...spans)) return [];
          if (st.filter === 'smallest' && b.wingspan !== Math.min(...spans)) return [];
          if (st.filter === 'eggs1' && b.eggLimit !== 1) return [];
          if (st.filter === 'eggs2plus' && b.eggLimit < 2) return [];
          return ['slot:' + i];
        });
      }
      else keys = G.decks.map((d, i) => deckTop(i) && (st.food === 'W' || powAny(p, st.food) || deckTop(i).food.includes(st.food)) ? 'deck:' + i : null).filter(Boolean);
      if (!keys.length) { flash(`${hostName}: nothing in the supply matches.`); return; }
      const r = await UI.ask({ player: p.id, title, prompt: 'Choose a matching card from the supply.', targets: keys, buttons: skip });
      if (r.key) gainFromKey(p, r.key);
      return;
    }
    case 'tuck': {
      const keys = reserveKeys(p, st);
      if (!keys.length) { flash(`${hostName}: you have no matching card to tuck.`); return; }
      const r = await UI.ask({ player: p.id, title, prompt: `Choose a card in your Reserve to tuck behind ${hostName} (1 point).`, targets: keys, buttons: skip });
      if (r.key) { const i = +r.key.split(':')[2]; const c = p.reserve.splice(i, 1)[0]; host.tucked.push(c.card); glog(`${p.name} tucked a card behind ${hostName}.`); }
      return;
    }
    case 'hunt': {
      const keys = availableDeckKeys();
      if (!keys.length) return;
      const r = await UI.ask({ player: p.id, title, prompt: `Choose a food deck. Its top card's bird side is revealed: if the wingspan is under ${st.max} cm it is tucked behind ${hostName}; otherwise it is discarded.`, targets: keys, buttons: skip });
      if (!r.key) return;
      const deck = +r.key.split(':')[1];
      const c = G.decks[deck].pop();
      const success = c.bird.wingspan < st.max;
      (success ? host.tucked : G.discard).push(c);
      // A missed hunt is already in the discard when this deck is rebuilt.
      ensureDeck(deck);
      flash(success ? `Hunt success! ${c.bird.name} (${c.bird.wingspan} cm) was tucked behind ${hostName}.`
        : `Hunt failed. ${c.bird.name} (${c.bird.wingspan} cm) was too large and was discarded.`);
      return;
    }
    case 'lay': {
      const hostKey = `bird:${p.id}:${p.flock.indexOf(host)}`;
      const keys = eggSpaceKeys(p).filter(k => !st.where ||
        (st.where === 'host' ? k === hostKey : k.startsWith('bird:') && k !== hostKey));
      if (!keys.length) { flash(`${hostName}: no card has room for an egg.`); return; }
      const r = await UI.ask({ player: p.id, title, prompt: 'Choose a card with room for an egg.', targets: keys, buttons: skip });
      if (r.key) { addEgg(p, r.key); glog(`${p.name} laid an egg on ${cardLabel(p, r.key)}.`); }
      return;
    }
    case 'degg': {
      const r = await UI.ask({ player: p.id, title, prompt: 'Choose a card to discard 1 egg from.', targets: eggHolderKeys(p) });
      removeEgg(p, r.key); glog(`${p.name} discarded an egg from ${cardLabel(p, r.key)}.`);
      return;
    }
    case 'dcard': {
      const r = await UI.ask({ player: p.id, title, prompt: 'Choose a card in your Reserve to discard.', targets: reserveKeys(p, st) });
      const i = +r.key.split(':')[2]; const c = p.reserve.splice(i, 1)[0]; G.discard.push(c.card);
      glog(`${p.name} discarded a card from their Reserve.`);
      return;
    }
    case 'alldraw': {
      const keys = availableDeckKeys();
      if (keys.length) await allDraw(p, host, st, keys);
      return;
    }
    case 'alllay': {
      for (let k = 0; k < G.players.length; k++) {
        const q = G.players[(p.id + k) % G.players.length];
        if (q.automa) otherPlayerBenefit(q);
        else await doStep(q, host, { t: 'lay' }, true);
      }
      return;
    }
    case 'copy': {
      const keys = copyTargets(p, st, seen);
      if (!keys.length) return;
      const r = await UI.ask({ player: p.id, title, prompt: 'Choose a brown power to use as if it belonged to this bird.', targets: keys, buttons: skip });
      if (!r.key) return;
      const [, q, i] = r.key.split(':'); const src = G.players[+q].flock[+i].card.bird;
      glog(`${p.name}'s ${hostName} copies ${src.name}.`);
      await runPower(p, host, src.power, seen);
      return;
    }
  }
}

/* ---------- text ---------- */
function stepText(st) {
  switch (st.t) {
    case 'draw':
      if (st.what === 'any') return 'draw any 1 card';
      if (st.what === 'bird') {
        if (st.filter === 'largest' || st.filter === 'smallest') return `draw 1 bird with the ${st.filter} wingspan`;
        if (st.filter === 'eggs1') return 'draw 1 bird with an egg limit of 1';
        if (st.filter === 'eggs2plus') return 'draw 1 bird with an egg limit of 2 or more';
        return st.food ? `draw 1 bird with ${foodName(st.food)} in its cost` : 'draw 1 bird from the supply';
      }
      return st.food === 'W' ? 'draw 1 food card of any type' : `draw 1 ${foodName(st.food)} food card`;
    case 'tuck': return st.what === 'any' ? 'tuck any card from your Reserve' : st.what === 'bird' ? 'tuck a bird card from your Reserve' : `tuck a ${foodName(st.food)} card from your Reserve`;
    case 'hunt': return `hunt for a bird with wingspan under ${st.max} cm`;
    case 'lay': return 'lay 1 egg' + (st.where === 'host' ? ' on this bird' : st.where === 'other' ? ' on another bird' : '');
    case 'degg': return 'discard 1 egg';
    case 'dcard': return st.what === 'any' ? 'discard 1 card from your Reserve' : st.what === 'bird' ? 'discard 1 bird card from your Reserve' : `discard 1 ${foodName(st.food)} card`;
    case 'alldraw': return st.what === 'bird' ? 'all players draw 1 bird blind from the same food deck' : 'all players draw 1 food card from the same food deck';
    case 'alllay': return 'all players lay 1 egg';
    case 'copy': return ({ own: 'copy a brown power in your Flock', right: 'copy a brown power in the Flock to your right',
      leftmostRecent: 'copy the rightmost brown power in the Flock to your left' })[st.from] || 'copy a brown power in another Flock';
  }
  return '';
}
function powerText(pw) {
  if (!pw) return 'No power.';
  if (pw.green) {
    if (pw.t === 'ignore') return `Ongoing: ignore 1 ${foodName(pw.food)} in bird costs.`;
    if (pw.t === 'wild') return `Ongoing: use ${foodName(pw.food)} as any food when playing birds.`;
    if (pw.t === 'powany') return `Ongoing: ${foodName(pw.food)} in powers counts as any food.`;
    return 'Ongoing: copy 1 green power in another Flock.';
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  if (pw.cost.length) {
    const g = groupGain(pw.gain);
    const cost = (pw.costChoices || [pw.cost]).map(steps => steps.map(stepText).join(' and ')).join(' or ');
    return `${cap(cost)} to ${g}.`;
  }
  if (pw.chooseOne) return `${cap(pw.gain.map(stepText).join(' or '))}.`;
  if (pw.independent) return `${cap(pw.gain.map(stepText).join('; '))}. Use either or both, in any order.`;
  if (pw.either) return `${cap(pw.gain.map(stepText).join(', and/or '))}.`;
  return cap(groupGain(pw.gain)) + '.';
}
function groupGain(steps) {
  if (steps.length === 2 && stepText(steps[0]) === stepText(steps[1])) {
    const t = stepText(steps[0]);
    return t.replace('draw any 1 card', 'draw any 2 cards').replace('lay 1 egg', 'lay 2 eggs').replace(/\b1 /, '2 ');
  }
  return steps.map(stepText).join(' and ');
}

/* ---------- Automa ---------- */
function automaReshuffle() {
  G.automaDeck = shuffleArr(G.automaSet.slice());
  if (G.opts.difficulty !== 'easy') G.automaDeck.pop(); // set aside unseen
}
function automaGoalScore(card) {
  const fake = { card, eggs: 0, tucked: [] };
  return G.goals.filter(g => g.test(fake, [], 0, true)).length;
}
async function automaTurn(a) {
  if (!G.automaDeck.length) { automaReshuffle(); glog('Automa shuffled her deck.'); }
  const ac = G.automaDeck.pop();
  G.automaCard = ac;
  const steps = [];
  ac.food.forEach(i => { if (deckTop(i)) { const c = drawFromDeck(i); a.reserve.push({ card: c, side: 'food' }); steps.push(`Took a food card from deck ${i + 1}.`); } });
  ac.tuck.forEach(i => { const c = G.slots[i]; if (c) { G.slots[i] = null; a.tucked.push(c); steps.push(`Tucked ${c.bird.name} from supply slot ${i + 1} under her Nest.`); } });
  if (a.reserve.length >= ac.cost) {
    G.discard.push(...a.reserve.splice(0, ac.cost).map(r => r.card));
    let eggMsg = 'She had no egg to return.';
    if (a.nestEggs > 0) { a.nestEggs--; eggMsg = 'Returned 1 egg from her Nest.'; }
    else { const s = a.flock.find(s => s.eggs > 0); if (s) { s.eggs--; eggMsg = `Returned 1 egg from ${s.card.bird.name}.`; } }
    let pick = -1;
    const order = ac.arrow === 'ltr' ? [0, 1, 2, 3] : [3, 2, 1, 0];
    if (ac.sel === 'goal') {
      let best = -1, bestEgg = -1;
      for (const i of order) {
        const c = G.slots[i]; if (!c) continue;
        const sc = automaGoalScore(c);
        if (sc > best || (sc === best && c.bird.eggLimit > bestEgg)) { best = sc; bestEgg = c.bird.eggLimit; pick = i; }
      }
    } else {
      const start = order.indexOf(ac.sel);
      for (let k = 0; k < 4; k++) { const i = order[(start + k) % 4]; if (G.slots[i]) { pick = i; break; } }
    }
    if (pick >= 0) {
      const c = G.slots[pick]; G.slots[pick] = null;
      a.flock.push({ card: c, eggs: 0, tucked: [] });
      steps.push(`Paid ${ac.cost} food cards. ${eggMsg} Added ${c.bird.name} to her Flock (${ac.sel === 'goal' ? 'goal-based pick' : 'supply slot ' + (ac.sel + 1)}).`);
    } else steps.push(`Paid ${ac.cost} food cards. ${eggMsg} The bird supply was empty.`);
  } else steps.push(`She has ${a.reserve.length} food card${a.reserve.length === 1 ? '' : 's'}, short of ${ac.cost}, so she plays no bird.`);
  for (let e = 0; e < ac.eggs; e++) {
    let placed = false;
    for (let i = a.flock.length - 1; i >= 0; i--) { const s = a.flock[i]; if (s.eggs < s.card.bird.eggLimit) { s.eggs++; steps.push(`Laid an egg on ${s.card.bird.name}.`); placed = true; break; } }
    if (!placed && a.nestEggs < NEST_LIMIT) { a.nestEggs++; steps.push('Laid an egg in her Nest.'); placed = true; }
    if (!placed) steps.push('Had no room to lay an egg.');
  }
  G.automaLog = steps;
  glog(`Automa revealed card ${ac.id}. ` + steps.join(' '));
  await UI.ask({ player: a.id, automaTurn: true, title: `Automa's turn (card ${ac.id})`, prompt: steps.join(' '), buttons: [{ id: 'ok', label: 'Continue', primary: true }] });
}

/* ---------- end of turn & scoring ---------- */
function endOfTurn(p) {
  refillSlots();
  p.turns++;
  if (!G.endTriggered && G.players.some(q => q.flock.length >= 6)) {
    G.endTriggered = true;
    glog(`${p.name} has 6 birds. The game ends once every player has taken the same number of turns.`, 'flash');
  }
  const next = (G.cur + 1) % G.players.length;
  if (G.endTriggered && next === G.first) { G.over = true; glog('Game over!', 'flash'); return; }
  if (next === G.first) G.round++;
  G.cur = next;
}

function goalPoints(p) {
  return G.goals.map(g => p.flock.reduce((a, s, i) => a + (g.test(s, p.flock, i, p.automa) ? s.eggs : 0), 0));
}
function scorePlayer(p) {
  const gp = goalPoints(p);
  const goals = gp.reduce((a, b) => a + b, 0);
  const birdEggs = p.flock.reduce((a, s) => a + s.eggs, 0);
  if (p.automa) {
    const rows = { birds: p.flock.length * 3, nestEggs: p.nestEggs * 3, birdEggs, tucked: p.tucked.length, goals, goalParts: gp };
    rows.total = rows.birds + rows.nestEggs + rows.birdEggs + rows.tucked + goals;
    return rows;
  }
  const rows = { birds: p.flock.reduce((a, s) => a + s.card.bird.points, 0), nestEggs: p.nestEggs, birdEggs, tucked: p.flock.reduce((a, s) => a + s.tucked.length, 0), goals, goalParts: gp };
  rows.total = rows.birds + rows.nestEggs + rows.birdEggs + rows.tucked + goals;
  return rows;
}
function scoreAll() {
  const res = G.players.map(p => ({ p, s: scorePlayer(p), reserve: p.reserve.length }));
  const best = Math.max(...res.map(r => r.s.total));
  let top = res.filter(r => r.s.total === best);
  if (top.length > 1) { const br = Math.max(...top.map(r => r.reserve)); top = top.filter(r => r.reserve === br); }
  top.forEach(r => r.winner = true);
  return res;
}
