import { h } from './dom.js';
import { policyDetail } from './policies.js';

const COLORS = ['#ff8a5c', '#5cc8ff', '#ffd84d', '#c49bff', '#6fe08a', '#ff7eb6', '#e8e4da', '#3fd6c1'];
const TEAM = { pac: 'Super PAC', citizen: 'Citizen' };
const money = (v) => (v ? `$${v}M` : '$0');
const goalOf = (g, c) => g.goals[c.place ?? Math.min(g.elected, g.goals.length - 1)];
const clockwise = (g) => { const at = g.players.findIndex((p) => p.id === g.first); return [...g.players.slice(at), ...g.players.slice(0, at)]; };
const list = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// What this browser remembers. None of it is sent to anyone.
let pick = {}, seenRound = null, seenGame = null, marks = {}, shownEnd = false;

export function renderGame(ctx) {
  const g = ctx.state.game, key = `${ctx.state.code}-${ctx.state.round}`;
  if (seenGame !== key) {
    seenGame = key; pick = {}; shownEnd = false; seenRound = g.donations.at(-1)?.round ?? 0;
    try { marks = JSON.parse(localStorage.getItem('superdark-marks'))?.[key] ?? {}; } catch { marks = {}; }
  }
  const view = g.phase === 'reveal' ? roleScreen(ctx, g) : g.phase === 'over' ? endScreen(ctx, g) : table(ctx, g);
  const last = g.donations.at(-1)?.round ?? 0;
  const roundDone = g.phase === 'over' || last < g.round;
  if (last > seenRound && roundDone && !ctx.sheetOpen()) { seenRound = last; queueMicrotask(() => reveal(ctx, g, last)); }
  return view;
}

const color = (g, id) => COLORS[g.players.findIndex((p) => p.id === id)];
const nameOf = (g, id) => (id === g.me ? 'You' : g.players.find((p) => p.id === id).name);
const online = (ctx, id) => ctx.state.players.find((p) => p.id === id)?.online;

// ---------- role ----------
function roleText(g) {
  const mates = g.players.filter((p) => p.role === 'pac' && p.id !== g.me).map((p) => p.name);
  return g.role === 'pac'
    ? [`Everything you give counts as dark money. Corrupt ${g.toWin} candidates to win.`, mates.length ? `On your side: ${list(mates)}.` : '']
    : [`Your money is clean. Get ${g.toWin} candidates elected without enough dark money to corrupt them.`, `${g.superPacs} of the ${g.players.length} players are Super PACs. They know each other.`];
}
const roleCard = (g) => h('.rolecard', { class: g.role }, h('small', 'You are a'), h('strong', TEAM[g.role]), roleText(g).map((t) => h('p', t)));

function roleScreen(ctx, g) {
  const ready = g.players.find((p) => p.id === g.me).done;
  const waiting = g.players.filter((p) => !p.done).map((p) => p.name);
  const cover = h('button.cover', { 'data-key': 'cover', onclick: (e) => { pick.peeked = true; e.currentTarget.replaceWith(roleCard(g)); go.disabled = false; go.textContent = 'I have seen my role'; } }, h('span', 'Tap to see your role'), h('small', 'Make sure nobody can see your screen'));
  const go = h('button.primary.big', { 'data-key': 'ready', disabled: !pick.peeked, onclick: () => ctx.act({ type: 'ready' }) }, pick.peeked ? 'I have seen my role' : 'Look at your role first');
  return h('.role', ctx.topbar, ready || pick.peeked ? roleCard(g) : cover,
    h('.dock', ready ? h('p.wait', `Waiting for ${list(waiting)}`) : go));
}

// ---------- table ----------
function table(ctx, g) {
  const me = g.players.find((p) => p.id === g.me);
  if (pick.round !== g.round) pick = { round: g.round };
  const placed = g.phase === 'dark' || (g.phase === 'donate' && me.done);
  const naming = g.phase === 'party', fixed = g.split && !naming; // the candidate is already settled
  const card = g.hand.find((c) => c.id === (g.choice?.card ?? pick.card));
  const target = g.candidates.find((c) => c.id === (g.choice?.candidate ?? pick.candidate) && !c.outcome && !c.closed);
  const spare = g.role === 'pac' && g.choice ? g.hand.filter((c) => c.dark && c.id !== g.choice.card) : [];
  const waiting = `Waiting for ${list(g.players.filter((p) => !p.done).map((p) => (p.id === g.me ? 'you' : p.name) + (online(ctx, p.id) ? '' : ' (away)')))}`;
  const giving = card && target ? `${money(card.value)}${card.dark ? ' dark' : ''} to ${target.name}` : '';
  const looks = [
    h('button.only-small', { onclick: () => ctx.openSheet('Who gave what', ledger(ctx, g)), 'data-key': 'ledger' }, 'Who gave what'),
    h('button', { onclick: () => ctx.openSheet('Your role', roleCard(g)), 'data-key': 'role' }, 'My role')];
  if (ctx.solo) ctx.topbar.prepend(...looks); // no room code or chat there, so there is space

  let prompt, sub, buttons;
  const big = (label, action, on = true, cls = 'primary') => h(`button.big.${cls}`, { 'data-key': 'go', disabled: !on, onclick: () => ctx.act(action()) }, label);
  if (g.phase === 'dark') {
    // Everyone gets a button here, so nobody at the table can see who had a choice to make.
    if (me.done) { prompt = giving ? `You are giving ${giving}` : 'You sit out this round'; sub = waiting; }
    else if (spare.length) { prompt = 'Add dark money on top?'; sub = me.role === 'pac' && g.exposed.includes(g.me) ? 'You are already exposed.' : 'Everyone will see that you are a Super PAC.'; buttons = [big('Continue without', () => ({ type: 'dark', card: null })), [...new Map(spare.map((c) => [c.value, c])).values()].map((c) => h('button.big.darkbtn', { 'data-key': `dark${c.id}`, onclick: () => ctx.act({ type: 'dark', card: c.id }) }, `Add ${money(c.value)} dark`))]; }
    else { prompt = 'All donations are locked in'; sub = 'Super PACs may add dark money now. Everyone taps, so nobody stands out.'; buttons = big('Continue', () => ({ type: 'dark', card: null })); }
  } else if (me.barred) { prompt = 'You sit out this round'; sub = `You gave nothing to ${barredBy(g)}. ${waiting}.`; }
  else if (naming) {
    if (me.done) { prompt = `You chose ${target.name}`; sub = waiting; buttons = big('Change my mind', () => ({ type: 'undo' }), true, 'plain'); }
    else { prompt = target ? `Back ${target.name}?` : 'Choose a candidate first'; sub = target ? about(target) : 'Everyone shows their candidate, then you talk again and choose the money.'; buttons = big(target ? `Choose ${target.name}` : 'Choose', () => ({ type: 'party', candidate: target.id }), !!target); }
  } else if (me.done) { prompt = giving ? `You are giving ${giving}` : 'You have no money cards this round'; sub = waiting; buttons = giving && big('Change my mind', () => ({ type: 'undo' }), true, 'plain'); }
  else {
    if (!card) { prompt = g.mustGiveDark ? 'You drew dark money' : 'Choose one of your cards'; sub = g.mustGiveDark ? 'Citizens must give it this round. It counts towards corruption.' : fixed ? `It goes to ${target.name}.` : 'You keep the rest for later rounds.'; }
    else if (!target) { prompt = `Who gets your ${money(card.value)}?`; sub = 'Tap a candidate to see their policy.'; }
    else { prompt = `Give ${giving}?`; sub = about(target); }
    buttons = big(card && target ? `Give ${money(card.value)}` : 'Give', () => ({ type: 'donate', card: card.id, candidate: target.id }), !!(card && target));
  }

  return h('.table',
    ctx.topbar,
    h('.main',
      score(g),
      h('.candidates', { class: `n${g.candidates.length}` }, g.candidates.map((c) => candidate(g, c, {
        selected: target?.id === c.id, add: target?.id === c.id && card ? card.value : 0,
        onclick: () => {
          // A tap always explains the candidate. When they can be chosen it also chooses them, and the panel offers the next step.
          const open = !(c.outcome || c.closed > 0 || placed || me.barred || fixed || (naming && me.done));
          if (open) { pick.candidate = c.id; ctx.render(); }
          details(ctx, g, c, !open ? null : naming ? { label: `Choose ${c.name}`, action: { type: 'party', candidate: c.id } }
            : card ? { label: `Give ${money(card.value)}${card.dark ? ' dark' : ''}`, action: { type: 'donate', card: card.id, candidate: c.id } } : { label: 'Now choose a card' });
        },
      }))),
      h('ul.people', { 'aria-label': 'Players in turn order' }, clockwise(g).map((p, i) => h('li', { class: [p.done && 'done', !online(ctx, p.id) && 'away', g.exposed.includes(p.id) && 'exposed'].filter(Boolean).join(' '), style: `--c:${color(g, p.id)}`, title: p.barred ? 'Sits out this round' : p.done ? 'Ready' : 'Still choosing' },
        h('span.dot', p.done ? '✓' : ''), nameOf(g, p.id), i === 0 && h('small', '1st'), p.pledge !== null && h('small', `→ ${g.candidates[p.pledge].name.split(' ')[0]}`), g.exposed.includes(p.id) && h('small.pac', 'Super PAC'), p.barred && h('small', 'sits out'),
        marks[p.id] && h('i.mark', { class: marks[p.id] }, marks[p.id] === 'trust' ? '+' : '?'), !online(ctx, p.id) && h('small', 'away')))),
      h('.tools',
        !ctx.solo && looks,
        ctx.isHost && h('button', { onclick: () => confirmEnd(ctx), 'data-key': 'end' }, 'End game'))),
    h('aside.side', h('h2', 'Who gave what'), ledger(ctx, g)),
    h('.dock.play',
      h('.prompt', { 'aria-live': 'polite' }, h('strong', prompt), h('span', sub)),
      h('.hand', { role: 'group', 'aria-label': 'Your money cards' }, stacks(g).map((stack) => { const [c] = stack, on = stack.some((x) => x.id === card?.id); return h('button.cash', { class: `${c.dark ? 'black' : `v${c.value}`}${on ? ' on' : ''}`, 'aria-pressed': String(on), 'aria-label': `${c.value} million${c.dark ? ' dark money' : ''}, you hold ${stack.length}`, disabled: placed || naming || me.barred || (g.mustGiveDark && !c.dark), 'data-key': `cash${c.dark}${c.value}`, onclick: () => { pick.card = c.id; ctx.render(); } }, h('b', money(c.value)), c.dark && h('small', 'dark'), stack.length > 1 && h('i.many', `×${stack.length}`)); })),
      h('.go', buttons)));
}
// Identical cards share one slot, so a long game's hand still fits on a phone.
const stacks = (g) => { const by = new Map(); for (const c of [...g.hand].sort((a, b) => a.dark - b.dark || a.value - b.value)) { const k = `${c.dark}${c.value}`; by.set(k, [...(by.get(k) ?? []), c]); } return [...by.values()]; };
const about = (c) => (c.policy ? `${c.policy.title}: ${c.policy.text}` : 'This candidate\'s policy is not known yet, so nothing happens when they are elected.');
const barredBy = (g) => g.candidates[g.results.findLast((r) => g.candidates[r.candidate].policy?.id === 'bar')?.candidate]?.name ?? 'the last candidate';

function details(ctx, g, c, next) {
  const goal = goalOf(g, c), more = g.minDonors - c.donors;
  const standing = c.outcome ? `${c.outcome === 'corrupted' ? 'Elected and corrupted' : 'Elected, and resisted'}. ${money(c.raised)} raised.`
    : c.closed ? `Cannot receive money until ${c.closed} more ${c.closed === 1 ? 'candidate is' : 'candidates are'} elected.`
      : `${money(c.raised)} of the ${money(goal.target)} needed. ${more > 0 ? `Needs ${more} more ${more === 1 ? 'donor' : 'donors'}.` : 'Has enough donors.'}`;
  ctx.openSheet(c.name, h('.profile', badge(g, c), h('p', standing)), policyDetail(g, c, (id) => nameOf(g, id)),
    h('.actions', next && h('button.primary.big', { onclick: () => { ctx.closeSheet(); if (next.action) ctx.act(next.action); } }, next.label),
      h('button.big', { class: next ? 'plain' : 'primary', onclick: ctx.closeSheet }, next ? 'Back' : 'Close')));
}

function confirmEnd(ctx) {
  ctx.openSheet('End this game?', h('p', 'The game stops for everyone and nobody wins. You all go back to the lobby.'),
    h('.row', h('button', { onclick: ctx.closeSheet }, 'Keep playing'), h('button.primary', { onclick: async () => { if (await ctx.send({ type: 'end' })) ctx.closeSheet(); } }, 'End the game')));
}

function score(g) {
  const n = (o) => g.candidates.filter((c) => c.outcome === o).length;
  const track = (cls, label) => h('.track', { class: cls, 'aria-label': `${label}: ${n(cls)} of ${g.toWin}` }, h('span', label), h('span.pips', Array.from({ length: g.toWin }, (_, i) => h('i', { class: i < n(cls) ? 'on' : '' }))));
  const now = g.goals[g.elected];
  return [h('.score', track('resisted', 'Resisted'), h('span.round', `Round ${g.round}`, g.discussUntil && h('time', { 'data-until': g.discussUntil, title: 'Time to talk' })), track('corrupted', 'Corrupted')),
    now && h('.goal', h('p', 'Next elected at ', h('b', money(now.target)), ` from ${g.minDonors} players. Corrupted by `, h('b.pac', `${money(now.corruptAt)} dark`), '.'),
      h('ol', { 'aria-label': 'Election goals in order' }, h('li.head', h('span', 'To elect'), h('small', 'To corrupt')), g.goals.map((x, i) => { const done = g.results.find((r) => r.place === i); return h('li', { class: done?.outcome ?? (i === g.elected ? 'now' : ''), title: `Election ${i + 1}: ${money(x.target)} to elect, ${money(x.corruptAt)} dark to corrupt` }, h('b', String(x.target)), h('small', String(x.corruptAt))); })))];
}

// ---------- candidate badges ----------
const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v); e.append(...kids.flat().filter(Boolean)); return e; };
const R = 45, LEN = 2 * Math.PI * R;
const arc = (from, size, stroke, extra = {}) => svg('circle', { cx: 50, cy: 50, r: R, fill: 'none', stroke, 'stroke-width': 8, 'stroke-dasharray': `${Math.max(0, size * LEN - 1.2)} ${LEN}`, 'stroke-dashoffset': -from * LEN, transform: 'rotate(-90 50 50)', ...extra });

const LOOKS = [
  ['#e9b44c', '#7a4a2b', '#2b1b12', 'M33 42c-2-17 8-22 18-22s19 6 16 21c-3-7-8-9-16-9s-14 3-18 10z'],
  ['#d96c5f', '#f0c7a0', '#5b2333', 'M30 58c-4-24 4-39 20-39s24 15 20 39c-4-3-5-12-6-20-9 0-18-2-22-8-2 9-6 24-12 28z'],
  ['#5f93b8', '#e8b48c', '#d8d4cc', 'M34 40c-1-8 1-11 3-13 0 6 2 8 3 9m26 4c1-8-1-11-3-13 0 6-2 8-3 9'],
  ['#7fa86b', '#a9693f', '#17131a', 'M32 44c-5-12 0-25 18-25s23 13 18 25c-2-6-4-10-8-12-7 3-20 2-22-1-3 3-5 8-6 13zM44 18a7 6 0 1 1 12 0z'],
  ['#c98bb0', '#5a3524', '#0f0c0c', 'M34 38c-1-14 7-18 16-18s17 4 16 18c-3-6-7-8-16-8s-13 2-16 8zM36 52c2 12 8 16 14 16s12-4 14-16c-4 5-8 6-14 6s-10-1-14-6z'],
  ['#d9c58b', '#f3d3b5', '#b5532a', 'M29 50c-3-9 1-14 3-17 2-10 10-15 19-14 10 0 16 6 17 14 4 4 5 11 2 17-4-3-5-9-6-14-8 1-20-1-26-6-2 9-4 16-9 20z'],
  ['#6d78c9', '#8a5a3a', '#e9e4d8', 'M33 40c0-15 8-20 17-20s17 5 17 20c-2-5-5-9-8-10l-4 3-5-4-5 4-4-3c-3 1-6 5-8 10z'],
  ['#b98a5e', '#f1cda9', '#8f8a86', 'M33 44c-3-14 3-24 17-24s20 9 17 24c-2-7-3-11-7-13-8 3-14 2-20 0-4 2-5 6-7 13zM40 58q10-7 20 0-10 3-20 0z'],
  ['#4fa39a', '#f0c9ae', '#3a1f45', 'M31 62c-5-10-3-22 1-31 3-8 10-12 18-12s15 4 18 12c4 9 6 21 1 31-3-6-3-18-6-24-9-2-13-5-17-9-2 5-6 9-9 10-2 7-3 17-6 23z'],
];
function portrait(id) {
  const [bg, skin, hair, path] = LOOKS[id % LOOKS.length];
  return [
    svg('clipPath', { id: 'face' }, svg('circle', { cx: 50, cy: 50, r: 38 })),
    svg('circle', { cx: 50, cy: 50, r: 38, fill: bg }),
    svg('g', { 'clip-path': 'url(#face)' },
      svg('path', { d: 'M16 96c2-20 16-27 34-27s32 7 34 27z', fill: '#1b1e2b' }),
      svg('path', { d: 'M42 62h16v9l-8 9-8-9z', fill: skin }),
      svg('path', { d: 'M42 71l8 9 8-9 4 3-7 13-5-5-5 5-7-13z', fill: '#f3ecdd' }),
      svg('ellipse', { cx: 50, cy: 47, rx: 15.5, ry: 19, fill: skin }),
      svg('path', { d: path, fill: hair }),
      svg('path', { d: 'M43 47h.1M57 47h.1', stroke: '#17131a', 'stroke-width': 3.4, 'stroke-linecap': 'round' }),
      svg('path', { d: 'M45 57q5 3.5 10 0', stroke: '#17131a', 'stroke-width': 1.8, fill: 'none', 'stroke-linecap': 'round' }))];
}
function badge(g, c, add = 0) {
  const { target } = goalOf(g, c); let at = 0;
  const parts = [];
  for (const d of g.donations.filter((x) => x.candidate === c.id && x.counted)) {
    const given = d.used, size = Math.min(given, target - at) / target;
    if (size > 0) parts.push(arc(at / target, size, color(g, d.player)));
    at += given;
  }
  if (add && at < target) parts.push(arc(at / target, Math.min(add, target - at) / target, '#fff', { class: 'preview' }));
  return svg('svg', { viewBox: '0 0 100 100', class: 'badge-art', 'aria-hidden': 'true' }, svg('circle', { cx: 50, cy: 50, r: R, fill: 'none', stroke: 'var(--line)', 'stroke-width': 8 }), parts, portrait(c.look));
}
function candidate(g, c, { selected, add, onclick }) {
  const goal = goalOf(g, c), short = g.minDonors - c.donors;
  const status = c.outcome ? (c.outcome === 'corrupted' ? 'Corrupted' : 'Resisted') : c.closed ? 'Shut' : `${money(c.raised)} of ${money(goal.target)}`;
  const need = c.closed ? `for ${c.closed} more ${c.closed === 1 ? 'election' : 'elections'}` : !c.outcome && c.raised > 0 && short > 0 && `${c.donors} of ${g.minDonors} donors`;
  return h('button.candidate', { class: `${c.outcome ?? (c.closed ? 'shut' : '')}${selected ? ' on' : ''}`, onclick, 'aria-pressed': String(!!selected), 'data-key': `cand${c.id}`, 'aria-label': `${c.name}, ${status}${need ? `, ${need}` : ''}. Policy: ${c.policy?.title ?? 'not known'}. Tap for details` },
    h('span.art', badge(g, c, add), (c.outcome || c.closed > 0) && h('span.stamp', status)),
    h('span.cname', c.name), !c.outcome && !c.closed && h('span.amount', status), h('span.policy', { class: c.policy ? '' : 'none' }, c.policy?.title ?? 'Policy unknown', c.policy && h('i.info', { 'aria-hidden': 'true' }, 'i')), need && h('span.need', need));
}

// ---------- who gave what ----------
const gift = (d) => `${money(d.value)}${d.dark ? ' dark' : ''}${d.extra ? ` + ${money(d.extra)} dark` : ''}`;
function ledger(ctx, g) {
  const box = h('.ledger', { 'data-scroll': 'ledger' });
  const draw = () => {
    const rounds = [...new Set(g.donations.map((d) => d.round))].reverse(); // newest beside the names;
    box.replaceChildren(...[
      h('p.quiet', 'Tap a name to mark who you trust or suspect. Only you see your marks.'),
      h('.scroller', h('table',
        h('thead', h('tr', h('th', 'Player'), rounds.map((r) => h('th', `R${r}`)))),
        h('tbody', g.players.map((p) => h('tr',
          h('th', p.id === g.me ? h('span.who', { style: `--c:${color(g, p.id)}` }, 'You') : h('button.who', { style: `--c:${color(g, p.id)}`, onclick: () => { cycle(ctx, p.id); draw(); box.querySelectorAll('button.who')[g.players.filter((x) => x.id !== g.me).findIndex((x) => x.id === p.id)]?.focus(); }, 'aria-label': `${p.name}, ${marks[p.id] ?? 'not marked'}` }, p.name, marks[p.id] && h('i.mark', { class: marks[p.id] }, marks[p.id] === 'trust' ? '+' : '?'))),
          rounds.map((r) => { const d = g.donations.find((x) => x.round === r && x.player === p.id); if (!d) return h('td', ''); const c = g.candidates[d.candidate]; return h('td', { class: d.counted ? c.outcome ?? '' : '', title: `${gift(d)} to ${c.name}${d.counted ? '' : ', discarded'}` }, h('b', { class: d.counted ? '' : 'lost' }, `$${d.value + d.extra}M`, (d.dark || d.extra > 0) && h('i.blackdot', { title: 'Dark money card' })), h('small', c.name.split(' ')[0])); })))))),
      !rounds.length && h('p.quiet', 'Nobody has given anything yet.'),
      g.results.length > 0 && h('p.key', h('span.corrupted', 'Corrupted'), h('span.resisted', 'Resisted'), h('span', h('i.blackdot'), ' Dark money card'))].filter(Boolean));
  };
  draw();
  return box;
}
function cycle(ctx, id) {
  marks[id] = { undefined: 'suspect', suspect: 'trust', trust: undefined }[marks[id]];
  try { localStorage.setItem('superdark-marks', JSON.stringify({ [seenGame]: marks })); } catch { /* marks last until reload */ }
  if (!ctx.sheetOpen()) ctx.render();
}

// ---------- end of round and end of game ----------
function reveal(ctx, g, round) {
  // Donations in the order they were counted, with each election shown at the moment it happened.
  const rows = [];
  g.donations.forEach((d, at) => {
    if (d.round !== round) return;
    const i = rows.length;
    rows.push(h('li', { class: d.counted ? '' : 'lost', style: `--c:${color(g, d.player)};--i:${i}` }, h('span.who', nameOf(g, d.player)), h('b', gift(d)), h('span', `to ${g.candidates[d.candidate].name}`),
      !d.counted && h('small', 'Too late: elected or shut out first, so this is discarded.'),
      d.counted && d.used < d.value + d.extra && h('small', `Only ${money(d.used)} of it was needed to reach the goal.`),
      d.extra > 0 && h('small.pac', `${nameOf(g, d.player)} added dark money and ${d.player === g.me ? 'are' : 'is'} a Super PAC.`)));
    for (const r of g.results.filter((x) => x.after === at + 1)) rows.push(h('li.verdict', { class: r.outcome, style: `--i:${rows.length}` }, badge(g, g.candidates[r.candidate]), h('div', verdict(g, r))));
  });
  ctx.openSheet(`Round ${round}, in turn order`, h('ul.reveal', rows),
    h('button.primary.big', { onclick: ctx.closeSheet }, g.phase === 'over' ? 'See who was who' : 'Next round'));
}
function verdict(g, r) {
  const c = g.candidates[r.candidate], who = (r.policy?.players ?? []).map((id) => nameOf(g, id));
  const effect = r.policy && c.policy && {
    bar: who?.length ? `${list(who)} cannot donate next round.` : 'Everyone gave, so nobody sits out.',
    last: `${list(who)} ${who?.[0] === 'You' ? 'go' : 'goes'} first next round.`,
    close: r.policy.candidates?.length ? `${list(r.policy.candidates.map((id) => g.candidates[id].name))} cannot receive money for now.` : 'Nobody was left to shut out.',
    gift: who?.length ? `${list(who)} each got a card from the discards.` : 'There were no discards to give out.',
    refund: who?.length ? `${list(who)} got ${money(r.policy.value)} back.` : 'There was no matching card left to return.',
  }[c.policy.id] || (r.policy && c.policy?.text);
  return [h('strong', `${c.name} ${r.outcome === 'corrupted' ? 'was corrupted' : 'resisted'}`),
    h('span', r.outcome === 'corrupted' ? 'Enough of that money was dark.' : 'There was not enough dark money.'),
    effect && h('p', h('b', c.policy.title), ` ${effect}`)];
}

function endScreen(ctx, g) {
  const won = g.role === g.winner;
  const team = (role) => h('.team', { class: role }, h('h2', role === 'pac' ? 'Super PACs' : 'Citizens'), h('p', list(g.players.filter((p) => p.role === role).map((p) => nameOf(g, p.id)))));
  return h('.end', ctx.topbar,
    h('.headline', { class: g.winner }, h('h1', g.winner === 'pac' ? 'The Super PACs win' : 'The Citizens win'), h('p', won ? 'Your side won.' : 'Your side lost.')),
    h('.teams', team('citizen'), team('pac')),
    h('section', h('h2', 'Where the dark money went'),
      h('ul.dark', g.candidates.map((c) => h('li', { class: c.outcome ?? '' }, badge(g, c), h('div', h('strong', c.name), h('.bar', { role: 'img', 'aria-label': `${c.dark} million dark of ${c.raised} million` }, h('i', { style: `width:${Math.min(100, c.dark / Math.max(goalOf(g, c).target, c.raised) * 100)}%` }), c.outcome && h('u', { style: `left:${goalOf(g, c).corruptAt / Math.max(goalOf(g, c).target, c.raised) * 100}%` })), h('small', c.outcome ? `${money(c.dark)} dark of ${money(c.raised)}. ${c.outcome === 'corrupted' ? 'Corrupted' : 'Resisted'}: the line was ${money(goalOf(g, c).corruptAt)}.` : `${money(c.dark)} dark of ${money(c.raised)}. Not elected.`)))))),
    h('section', h('h2', 'Who gave what'), ledger(ctx, g)),
    h('.dock', ctx.isHost
      ? [h('button.primary.big', { onclick: () => ctx.send({ type: 'start' }), 'data-key': 'again' }, 'Play again'), h('button.link', { onclick: () => ctx.send({ type: 'lobby' }) }, 'Back to the lobby')]
      : h('p.wait', 'Waiting for the host to start another game')));
}

// ---------- help ----------
export function howToPlay(state) {
  const notes = (status) => state?.notes?.filter((n) => n.status === status) ?? [];
  const items = (l) => h('ul', l.map((n) => h('li', n.note)));
  return h('.help',
    h('h3', 'Two secret teams'), h('p', 'Most players are Citizens. A few are Super PACs, and only they know who is on their side. Whichever side gets half the candidates first wins.'),
    h('h3', 'Each round'), h('p', 'Draw two money cards and talk for up to five minutes. Everyone secretly locks in one card and one candidate. Then all donations are shown and counted one at a time, starting with the first player. The first player changes every round.'),
    h('h3', 'Elections'), h('p', 'A candidate is elected as soon as they reach the goal, with money from at least three players. If enough of it was dark they are corrupted, and if not they resisted. You learn which, but not how much was dark. Money above the goal does not count. The goal then changes, which can elect someone else at once. Money for a candidate who was just elected is discarded.'),
    h('h3', 'Dark money'), h('p', 'Everything a Super PAC gives counts as dark, though it looks like ordinary money. Dark money cards count as dark whoever gives them. A Citizen who draws one must give it that round. A Super PAC can keep it and add it on top of a later donation, but then everyone knows what they are.'),
    h('h3', 'Policies'), h('p', 'Some candidates change the game when they are elected. Tap one to read their policy.'),
    notes('placeholder').length > 0 && [h('h3', 'Stand-in rules'), h('p', 'These are not settled by any source yet, so the game uses a stand-in.'), items(notes('placeholder'))],
    notes('reported').length > 0 && [h('h3', 'Worth checking'), h('p', 'These come from photos, the campaign video and a summary of the rules video, not from the rulebook.'), items(notes('reported'))]);
}
