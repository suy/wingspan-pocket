/* Wingspan Pocket — mobile-first interface (prototype).
 * Same contract as js/ui.js (boot, ask, render, announce, showResults), so
 * engine.js and data.js are untouched. Layout: one screen with a sticky
 * prompt, a contextual Turn screen, and read-only Supply, Flocks and Log views.
 */

const UI = (() => {
  let pending = null;       // current ask spec (with resolve)
  let selected = new Set(); // multi-select keys
  let view = 'turn', pick = null;
  const titles = { turn: 'Turn', supply: 'Supply & goals', players: 'All flocks', log: 'Game log' };
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- boot & setup ---------- */
  function boot() {
    $('loading').hidden = true;
    $('setup').hidden = false;
    const form = $('setup-form');
    let hotGoals = false;
    $('opt-goals').addEventListener('change', () => { hotGoals = $('opt-goals').checked; });
    const sync = () => {
      const solo = $('mode-solo').checked;
      $('solo-opts').hidden = !solo;
      $('hot-opts').hidden = solo;
      $('opt-goals').disabled = solo;
      $('opt-goals').checked = solo || hotGoals;
      const n = +$('hot-count').value;
      for (let i = 1; i <= 4; i++) $('hot-name-wrap-' + i).hidden = i > n;
    };
    form.addEventListener('change', sync);
    sync();
    form.addEventListener('submit', e => {
      e.preventDefault();
      const solo = $('mode-solo').checked;
      const names = solo ? [($('solo-name').value || 'You').trim()]
        : Array.from({ length: +$('hot-count').value }, (_, i) => ($('hot-name-' + (i + 1)).value || `Player ${i + 1}`).trim());
      start({ players: names, automa: solo, difficulty: $('difficulty').value, goals: $('opt-goals').checked, chooseStart: $('opt-choose').checked });
    });
    $('btn-rules') && $('btn-rules').addEventListener('click', () => $('rules').showModal());
    $('rules-close').addEventListener('click', () => $('rules').close());
    $('detail-close').addEventListener('click', () => $('detail').close());
    $('game').addEventListener('click', onClick);
    $('game').addEventListener('keydown', e => {
      if (['Enter', ' '].includes(e.key) && e.target.matches('[role="button"][data-key]')) { e.preventDefault(); e.target.click(); }
    });
    $('results').addEventListener('click', e => { if (e.target.id === 'again') showSetup(); });

    if (window.WS_AUTOSTART) start(window.WS_AUTOSTART);
  }

  function showSetup() {
    pending = null;
    G = null;
    view = 'turn'; pick = null;
    $('setup').hidden = false; $('game').hidden = true; $('results').hidden = true;
    $('setup-title').focus();
  }

  function start(opts) {
    newGame(opts);
    $('setup').hidden = true; $('game').hidden = false; $('results').hidden = true;
    const myGame = G;
    startGame().catch(err => { if (G === myGame) { console.error(err); announce('Something went wrong: ' + err.message); } });
  }

  /* ---------- ask / answer ---------- */
  function ask(spec) {
    return new Promise(resolve => {
      const game = G;
      pending = { ...spec, resolve: v => { if (G === game) resolve(v); } };
      view = 'turn'; pick = null;
      $('board').scrollTop = 0;
      selected = new Set(spec.multi ? (spec.multi.preselect || []) : []);
      render();
      announce(spec.title + '. ' + (G.flash ? G.flash + ' ' : '') + spec.prompt);
      if (window.WS_AUTOPLAY) { setTimeout(autoAnswer, 0); return; }
      revealTargets(spec);
      const h = $('prompt-title'); if (h) h.focus({ preventScroll: true });
    });
  }
  function revealTargets(spec) {
    const keys = spec.targets && spec.targets.length ? spec.targets : spec.multi ? spec.multi.keys : [];
    if (!keys.length) return;
    setTimeout(() => {
      const els = keys.map(k => document.querySelector(`[data-key="${k}"].selectable`)).filter(Boolean);
      if (els[0]) els[0].scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }, 30);
  }
  function answer(v) {
    const p = pending; if (!p) return;
    pending = null;
    if (v.id !== undefined || v.key !== undefined) G.flash = v.keepFlash ? G.flash : '';
    p.resolve(v);
  }
  function multiValid() {
    const m = pending && pending.multi; if (!m) return true;
    const arr = [...selected];
    if (m.min !== undefined && arr.length < m.min) return false;
    if (m.max !== undefined && arr.length > m.max) return false;
    return m.validate ? m.validate(arr) : true;
  }
  function isSelectable(key) {
    return view === 'turn' && !!pending && ((pending.targets || []).includes(key) || (pending.multi && pending.multi.keys.includes(key)));
  }
  function onClick(e) {
    const tab = e.target.closest('[data-view]');
    if (tab && !tab.disabled) { view = tab.dataset.view; render(); $('board').scrollTop = 0; $('prompt-title').focus(); return; }
    if (e.target.closest('[data-clear]')) { pick = null; selected.clear(); render(); return; }
    if (e.target.closest('[data-confirm]') && pick) { answer(pick); return; }
    const btn = e.target.closest('button[data-act]');
    if (btn && pending) {
      if (btn.disabled) return;
      answer({ id: btn.dataset.act, selected: [...selected] });
      return;
    }
    const info = e.target.closest('.info');
    if (info) { showDetail(info.closest('[data-key]').dataset.key); return; }
    const el = e.target.closest('[data-key]');
    if (!el) return;
    const key = el.dataset.key;
    if (!key || !isSelectable(key)) { showDetail(key); return; }
    if (pending.multi) {
      if (selected.has(key)) selected.delete(key);
      else if (selected.size >= pending.multi.max) { announce('Selection full. Deselect a card or clear the selection.'); return; }
      else selected.add(key);
      el.classList.toggle('chosen', selected.has(key));
      el.setAttribute('aria-pressed', selected.has(key));
      el.querySelector('.pick-badge').textContent = selected.has(key) ? '✓' : '＋';
      updateMultiStatus();
      return;
    }
    pick = pick?.key === key ? null : { key }; render();
  }
  function announce(msg) { const l = $('live'); if (!l) return; l.textContent = ''; setTimeout(() => { l.textContent = msg; }, 30); }

  /* test bot (window.WS_AUTOPLAY), same behaviour as js/ui.js */
  function autoAnswer() {
    const p = pending; if (!p) return;
    if (typeof window.WS_AUTOPLAY === 'function') { const v = window.WS_AUTOPLAY(p, [...selected], multiValid()); if (v) return answer(v); }
    const btns = (p.buttons || []).filter(b => !b.disabled);
    if (p.multi) {
      if (!multiValid()) { selected = new Set(p.multi.keys.slice(0, p.multi.min || 1)); }
      const b = btns.find(b => b.primary) || btns[0];
      return answer({ id: b.id, selected: [...selected] });
    }
    const targets = p.targets || [];
    const safe = btns.filter(b => b.id !== 'back');
    if (targets.length && (Math.random() < 0.85 || !safe.length)) return answer({ key: targets[Math.floor(Math.random() * targets.length)] });
    const pool = safe.length ? safe : btns;
    const pick = pool.find(b => b.primary && Math.random() < 0.6) || pool[Math.floor(Math.random() * pool.length)];
    answer({ id: pick.id });
  }

  /* ---------- card detail sheet ---------- */
  function showDetail(key) {
    if (!key || !G) return;
    const [kind, a, b] = key.split(':');
    let html = '', title = 'Card';
    if (kind === 'bird') {
      const s = G.players[+a].flock[+b];
      title = s.card.bird.name;
      html = fullBirdHTML(s.card) + eggStateHTML(s);
    } else if (kind === 'slot') {
      const c = G.slots[+a];
      if (!c) return;
      title = c.bird.name;
      html = fullBirdHTML(c) + `<p class="muted">Face-up in supply slot ${+a + 1}.</p>`;
    } else if (kind === 'res') {
      const pl = G.players[+a], r = pl.reserve[+b];
      if (!r) return;
      title = r.side === 'bird' ? r.card.bird.name : foodCardName(r.card);
      html = (r.side === 'bird' ? fullBirdHTML(r.card) : fullFoodHTML(r.card)) +
        `<p class="muted">In ${esc(pl.name)}'s Reserve${pl.automa ? ' (Automa)' : ''}.</p>`;
    } else if (kind === 'deck') {
      const i = +a, top = deckTop(i);
      title = `Food deck ${i + 1}`;
      html = top ? fullFoodHTML(top) + `<p class="muted">Top card of deck ${i + 1} (${G.decks[i].length} cards).</p>`
        : `<p>Food deck ${i + 1} is empty.</p>`;
    } else if (kind === 'nest') {
      const pl = G.players[+a];
      title = pl.automa ? "Automa's Nest" : 'Nest';
      html = `<p>${pl.automa ? 'Automa\'s Nest holds' : 'Your Nest holds'} <b>${pl.nestEggs}</b> of 3 eggs.</p>` +
        (pl.automa ? `<p class="muted">${pl.tucked.length} tucked cards · ${pl.reserve.length} food cards in Reserve. Automa scores 3 per bird and per Nest egg.</p>` : '');
    } else if (kind === 'hand') {
      const pl = G.players[+a], c = pl.hand[+b];
      title = c.bird.name;
      html = fullBirdHTML(c) + `<p class="muted">Starting hand card ${+b + 1}. Food side: ${esc(foodCardName(c))}.</p>`;
    }
    if (!html) return;
    $('detail-title').textContent = title;
    $('detail-body').innerHTML = html;
    $('detail').showModal();
  }
  function eggStateHTML(s) {
    return `<p>Eggs: <b>${s.eggs}</b> of ${s.card.bird.eggLimit}. Tucked cards: <b>${s.tucked.length}</b>.</p>`;
  }
  function fullBirdHTML(card) {
    const b = card.bird;
    const pw = b.power ? (b.power.green ? 'Green ongoing power: ' : 'Brown power: ') + powerText(b.power) : 'No power.';
    return `<div class="d-card">
      <img class="d-art" src="${ART.bird[b.id]}" alt="">
      <div class="d-rows">
        <p><b>Cost:</b> ${b.food.map(foodName).join(', ') || 'free'}${b.eggCost ? (b.food.length ? ' + ' : '') + b.eggCost + ' egg' : ''}</p>
        <p><b>${b.points} points</b> · egg limit ${b.eggLimit} · wingspan ${b.wingspan} cm</p>
        <p><b>Power:</b> ${esc(pw)}</p>
        <p class="muted"><i>${esc(b.sci)} — ${esc(b.fact)}</i></p>

      </div></div>`;
  }
  function fullFoodHTML(card) {
    return `<div class="d-card"><div class="d-food">${card.food.map(f => `<img class="d-ico" src="${ART.food[f]}" alt="">`).join('')}</div>
      <p><b>${esc(foodCardName(card))}</b> — a food card worth each of these foods.</p></div>`;
  }
  const foodCardName = c => c.food.map(f => cap(foodName(f))).join(' or ');

  function allPlayers() { return G.players.map(p => `<section class="sheet-player">${playerBoardHTML(p, true)}</section>`).join(''); }
  function targetCard(key) {
    const [kind, a, i] = key.split(':');
    if (kind === 'slot') return birdMini(G.slots[a], key);
    if (kind === 'deck') return deckBox(+a);
    const p = G.players[a];
    if (kind === 'nest') return nestCard(p);
    if (kind === 'hand') return birdMini(p.hand[i], key, { showFood: true });
    if (kind === 'bird') return birdMini(p.flock[i].card, key, { slot: p.flock[i] });
    const entry = p.reserve[i];
    return entry.side === 'bird' ? birdMini(entry.card, key) : foodChip(entry.card, key);
  }
  function location(key) {
    const [k, a, i] = key.split(':');
    if (k === 'slot' || k === 'deck') return `${k === 'slot' ? 'Bird slot' : 'Food deck'} ${+a + 1}`;
    return `${G.players[a].name} · ${{ res: 'Reserve', bird: 'Flock', nest: 'Nest', hand: 'Hand' }[k]}${i == null ? '' : ' ' + (+i + 1)}`;
  }

  /* ---------- render ---------- */
  function viewPlayer() {
    if (pending && pending.player !== undefined && !G.players[pending.player].automa) return G.players[pending.player];
    if (!G.players[G.cur].automa) return G.players[G.cur];
    return G.players.find(p => !p.automa);
  }

  function render() {
    if (!G) return;
    const me = viewPlayer();
    const turn = view === 'turn';
    for (const b of $('tabbar').querySelectorAll('[data-view]')) { b.disabled = b.dataset.view === view; b.setAttribute('aria-pressed', b.disabled); }
    $('prompt').innerHTML = `<small>Round ${G.round} · ${turn ? 'Turn' : 'Board reference'}</small>` + (turn ? promptHTML() : `<h2 id="prompt-title" tabindex="-1">${titles[view]}</h2><p>Inspect only · Return to Turn to continue.</p>`);
    const keys = pending?.targets || pending?.multi?.keys || [];
    $('board').innerHTML = !turn ? (view === 'supply' ? supplyHTML() : view === 'players' ? allPlayers() : `<ol class="loglist" reversed>${G.log.slice().reverse().map(l => `<li>${esc(l.msg)}</li>`).join('')}</ol>`) : keys.length ? `<div class="targets">${keys.map(k => `<div><small>${esc(location(k))}</small>${targetCard(k)}</div>`).join('')}</div>` : playerBoardHTML(me, false);
    $('actions').innerHTML = turn && pending ? actionHTML() : '';
    if (turn && pending?.multi) updateMultiStatus();
  }
  function updateMultiStatus() {
    const ok = multiValid();
    document.querySelectorAll('#actions button[data-needs-valid]').forEach(b => { b.disabled = !ok; });
    const st = $('multi-status');
    const m = pending.multi;
    if (st) st.textContent = m.max == null ? `${selected.size} selected · ${ok ? 'Cost covered' : 'Adjust payment'}` : `${selected.size} of ${m.max} selected`;
    $('actions').querySelector('[data-clear]').disabled = !selected.size;
    const confirm = $('actions').querySelector('[data-act="ok"]');
    if (confirm && m.eggPlacement) confirm.textContent = selected.size ? `Lay ${selected.size} egg${selected.size === 1 ? '' : 's'}` : 'Lay no eggs';
  }

  function promptHTML() {
    if (!pending) return `<h2 id="prompt-title" tabindex="-1">Working…</h2>`;
    const p = G.players[pending.player];
    const who = p ? `<span class="who ${p.automa ? 'automa' : ''}">${esc(p.name)}</span>` : '';
    let h = `<div class="prompt-head">${who}<h2 id="prompt-title" tabindex="-1">${esc(pending.title)}</h2></div>`;
    if (G.flash) h += `<p class="flash" role="status">${esc(G.flash)}</p>`;
    h += `<p class="prompt-text">${esc(pending.prompt)}</p>`;
    if (pending.automaTurn && G.automaCard) h += automaCardHTML(G.automaCard);
    return h;
  }
  function actionHTML() {
    const buttons = pending.buttons || [];
    const btns = buttons.filter(b => !pick || b.id === 'back').map(b => `<button type="button" data-act="${b.id}" class="${b.primary ? 'primary' : ''}"${b.disabled ? ' disabled' : ''}${b.needsValid ? ' data-needs-valid' : ''}>${esc(b.label)}</button>`).join('');
    if (pending.multi) return `<small id="multi-status" aria-live="polite"></small>${btns}<button type="button" data-clear>Clear selection</button>`;
    if (!pick) return (pending.targets?.length ? '<small>Tap a card, then confirm below.</small>' : '') + btns;
    return `<small>${esc(pick.key ? location(pick.key) : 'Discard matching food')}</small>${btns}<button data-clear>Clear pick</button><button class="primary" data-confirm>Confirm pick</button>`;
  }

  function automaCardHTML(ac) {
    const cells = [0, 1, 2, 3].map(i => `<span class="ac-cell">${ac.food.includes(i) ? 'Food' : ''}${ac.tuck.includes(i) ? (ac.food.includes(i) ? ' + ' : '') + 'Tuck' : ''}${!ac.food.includes(i) && !ac.tuck.includes(i) ? '—' : ''}</span>`).join('');
    return `<div class="automa-card" aria-label="Automa card ${esc(ac.id)}">
      <div class="ac-row"><span class="ac-n">1</span><span class="ac-label">Gain</span><span class="ac-grid">${cells}</span></div>
      <div class="ac-row"><span class="ac-n">2</span><span class="ac-label">Play</span><span>${ac.cost} food → ${ac.sel === 'goal' ? 'goal-based bird' : 'bird in slot ' + (ac.sel + 1)} <span class="ac-arrow">${ac.arrow === 'ltr' ? '→' : '←'}</span></span></div>
      <div class="ac-row"><span class="ac-n">3</span><span class="ac-label">Eggs</span><span>${ac.eggs ? eggRow(ac.eggs, ac.eggs) : 'none'}</span></div>
      <div class="ac-id">Card ${esc(ac.id)} · ${G.automaDeck.length} left in deck</div></div>`;
  }


  function playerBoardHTML(p, full) {
    const s = scorePlayer(p);
    const turn = G.players[G.cur] === p;
    let h = `<div class="p-head"><h2 class="sec-title">${esc(p.name)}${p.automa ? ' 🤖' : ''}</h2>
      ${turn ? '<span class="chip now">Turn</span>' : ''}
      <span class="chip">${p.flock.length}/6</span><span class="chip">★ ${s.total}</span></div>`;
    h += `<div class="row flock">` + nestCard(p) +
      p.flock.map((sl, i) => birdMini(sl.card, `bird:${p.id}:${i}`, { slot: sl, token: G.token.p === p.id && G.token.i === i })).join('') + `</div>`;
    if (p.reserve && (!p.automa || full)) {
      const birds = p.reserve.map((r, i) => ({ r, i })).filter(x => x.r.side === 'bird');
      const foods = p.reserve.map((r, i) => ({ r, i })).filter(x => x.r.side === 'food').sort((a, b) => a.r.card.food.join().localeCompare(b.r.card.food.join()));
      h += `<h3 class="sub-title">${full ? 'Reserve' : 'Your Reserve'} <small>${birds.length} bird${birds.length === 1 ? '' : 's'}, ${foods.length} food</small></h3>`;
      h += `<div class="row reserve">${birds.map(x => birdMini(x.r.card, `res:${p.id}:${x.i}`, {})).join('')}${foods.map(x => foodChip(x.r.card, `res:${p.id}:${x.i}`)).join('')}${!p.reserve.length ? '<p class="muted">Empty</p>' : ''}</div>`;
    }
    if (p.automa && full) h += `<p class="muted small">Automa: ${p.tucked.length} tucked · ${p.reserve.length} food in Reserve · scores 3/bird, 3/Nest egg.</p>`;
    return h;
  }

  /* ---------- card components ---------- */
  function wrapKey(key, cls, desc, inner, extra = '') {
    const sel = isSelectable(key);
    const chosen = sel && (pending.multi ? selected.has(key) : pick?.key === key);
    const attrs = key ? `data-key="${key}" role="button" tabindex="0"${sel ? ` aria-label="${esc(desc)}"${pending.multi ? ` aria-pressed="${!!chosen}"` : ''}` : ''}` : '';
    return `<div class="card ${cls}${sel ? ' selectable' : ''}${chosen ? ' chosen' : ''}" ${attrs} ${extra}>
      ${key ? `<button type="button" class="info" aria-label="Card details">i</button>` : ''}
      ${inner}
      ${sel ? `<span class="pick-badge" aria-hidden="true">${chosen ? '✓' : pending.multi ? '＋' : '●'}</span>` : ''}
      <span class="sr-only">${esc(desc)}</span>
    </div>`;
  }
  const icons = foods => foods.map(f => `<img class="ico" src="${ART.food[f]}" alt="" title="${esc(foodName(f))}">`).join('');
  function eggRow(n, capN) {
    let h = '';
    for (let i = 0; i < capN; i++) h += `<img class="egg" src="${i < n ? ART.egg : ART.eggOutline}" alt="">`;
    return h;
  }
  function birdDesc(card, slot) {
    const b = card.bird;
    const pw = b.power ? (b.power.green ? 'Green ongoing power: ' : 'Brown power: ') + powerText(b.power) : 'No power.';
    let s = `${b.name}. Cost: ${b.food.map(foodName).join(', ') || 'free'}${b.eggCost ? ` + ${b.eggCost} egg` : ''}. ${b.points} points. Egg limit ${b.eggLimit}. ${pw}`;
    if (slot) s += ` Eggs ${slot.eggs} of ${b.eggLimit}. Tucked: ${slot.tucked.length}.`;
    return s;
  }

  function birdMini(card, key, opts = {}) {
    const b = card.bird; const slot = opts.slot;
    const pw = b.power;
    const pcls = !pw ? 'none' : pw.green ? 'green' : 'brown';
    let inner = `
      <span class="cost">${icons(b.food)}${b.eggCost ? `<img class="ico" src="${ART.egg}" alt="">` : ''}</span>
      <span class="pts" title="points">${b.points}</span>
      <img class="art" src="${ART.bird[b.id]}" alt="">
      <span class="nm">${esc(b.name)}</span>
      <span class="pwband ${pcls}"></span>`;
    if (slot) inner += `<span class="eggs">${eggRow(slot.eggs, b.eggLimit)}${slot.tucked.length ? `<span class="tk">+${slot.tucked.length}</span>` : ''}</span>`;
    if (opts.showFood) inner += `<span class="fside">${icons(card.food)}</span>`;
    if (opts.token) inner = `<span class="token">▶</span>` + inner;
    return wrapKey(key, `card bird ${pcls}${opts.token ? ' is-token' : ''}`, birdDesc(card, slot), inner);
  }
  function foodChip(card, key) {
    return wrapKey(key, 'card foodchip', `Food card: ${foodCardName(card)}.`,
      `<span class="fico">${icons(card.food)}</span><span class="fnm">${esc(foodCardName(card))}</span>`);
  }
  function nestCard(p) {
    const key = 'nest:' + p.id;
    const inner = `<span class="nm">Nest</span><span class="negg">${eggRow(p.nestEggs, NEST_LIMIT)}</span>` +
      (p.automa ? `<span class="small">🤖 ${p.tucked.length} tucked</span>` : '');
    return wrapKey(key, `card nest${G.token.p === p.id && G.token.i === -1 ? ' is-token' : ''}`,
      `${p.name}'s Nest: ${p.nestEggs} of 3 eggs.`, inner);
  }
  function deckBox(i) {
    const d = G.decks[i]; const top = deckTop(i);
    const key = 'deck:' + i;
    const inner = top ? `<span class="fico">${icons(top.food)}</span><span class="fnm">${esc(foodCardName(top))}</span><span class="small">${d.length} left</span>`
      : `<span class="fnm">Empty</span><span class="small">Refills at turn end</span>`;
    const desc = top ? `Food deck ${i + 1}, ${d.length} cards. Top card: ${foodCardName(top)}.` : `Food deck ${i + 1} is empty.`;
    return wrapKey(key, 'card foodchip deck', desc, inner);
  }
  function supplyHTML() {
    let h = `<h2 class="sec-title">Supply</h2><div class="supply-grid">`;
    for (let i = 0; i < 4; i++) {
      h += `<div class="sup-col"><span class="sup-label">${i + 1}</span>${deckBox(i)}`;
      h += G.slots[i] ? birdMini(G.slots[i], 'slot:' + i, {}) : `<div class="card emptyslot">Slot ${i + 1} empty</div>`;
      h += `</div>`;
    }
    h += `</div><p class="small">Discard pile: ${G.discard.length} card${G.discard.length === 1 ? '' : 's'}${G.discard.length ? ` · Top: ${esc(foodCardName(G.discard[G.discard.length - 1]))}` : ''}</p>`;
    if (G.goals.length) {
      h += `<h3 class="sub-title">Goal display</h3><ul class="goals">${G.goals.map((g, i) => `<li><span class="g-n">${i + 1}</span><span>+1 per egg on birds with <b>${esc(g.text)}</b>${g.food ? ` <img class="ico" src="${ART.food[g.food]}" alt="">` : ''}${g.pct !== undefined ? ` <small>(${g.pct}% of birds${g.statNote ? ' ' + g.statNote : ''})</small>` : ''}</span></li>`).join('')}</ul>`;
    }
    return h;
  }

  /* ---------- results ---------- */
  function showResults(res) {
    const winners = res.filter(x => x.winner).map(x => x.p.name);
    const gl = G.goals.length;
    const rows = [['Birds', 'birds'], ['Eggs in Nest', 'nestEggs'], ['Eggs on birds', 'birdEggs'], ['Tucked cards', 'tucked']];
    let t = `<table><thead><tr><th>Category</th>${res.map(x => `<th>${esc(x.p.name)}</th>`).join('')}</tr></thead><tbody>`;
    rows.forEach(([lab, k]) => { t += `<tr><th scope="row">${lab}</th>${res.map(x => `<td>${x.s[k]}</td>`).join('')}</tr>`; });
    for (let i = 0; i < gl; i++) t += `<tr><th scope="row">Goal ${i + 1}</th>${res.map(x => `<td>${x.s.goalParts[i]}</td>`).join('')}</tr>`;
    t += `<tr class="total"><th scope="row">Total</th>${res.map(x => `<td>${x.s.total}</td>`).join('')}</tr></tbody></table>`;
    const r = $('results');
    r.innerHTML = `<h2 id="results-title" tabindex="-1">${winners.length > 1 ? 'Shared victory: ' + esc(winners.join(' and ')) : esc(winners[0]) + (winners[0] === 'You' ? ' win!' : ' wins!')}</h2>
      <div class="table-wrap">${t}</div><button type="button" class="primary big" id="again">New game</button>`;
    r.hidden = false;
    $('prompt').innerHTML = `<h2 tabindex="-1">Game over</h2><p class="prompt-text">Final scores are below.</p>`;
    $('results-title').focus();
    announce('Game over. ' + (winners.length > 1 ? 'Shared victory.' : winners[0] + ' won.') + ' ' + res.map(x => `${x.p.name} ${x.s.total} points`).join(', '));
  }

  return { boot, ask, render, announce, showResults };
})();

