import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../server/engine.js';
import { RULES } from '../server/rules.js';

const seeded = (n) => () => { n = (n * 1103515245 + 12345) % 2 ** 31; return n / 2 ** 31; };
const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const each = (s, f) => { for (const id of [...s.order]) f(id); };
function game(n = 5, config = {}, seed = 7) {
  const s = E.createGame({ players: people(n), rng: seeded(seed), config });
  each(s, (id) => E.act(s, id, { type: 'ready' }, 1000));
  return s;
}
const donate = (s, id, candidate, card = s.hands[id][0].id) => E.act(s, id, { type: 'donate', card, candidate });
const skip = (s, id) => E.act(s, id, { type: 'dark', card: null });
const hold = (s, id, value = 1) => { const c = { id: s.nextCard++, value, dark: true }; s.hands[id].push(c); return c.id; };
// Plays one round. `to` maps a player to a candidate; `dark` lists players who are handed a $1 dark card and add it.
function round(s, to, dark = []) {
  each(s, (id) => donate(s, id, typeof to === 'function' ? to(id) : to));
  for (const id of dark) hold(s, id);
  each(s, (id) => { if (s.phase === 'dark') E.act(s, id, { type: 'dark', card: dark.includes(id) ? s.hands[id].at(-1).id : null }); });
}
const pacs = (s) => s.order.filter((id) => s.roles[id] === 'pac');
const citizens = (s) => s.order.filter((id) => s.roles[id] === 'citizen');
const ones = { moneyDeck: { 1: 90 }, darkDeck: {}, candidates: RULES.candidates.value.map(({ name }) => ({ name })) }; // no policies unless a test asks for one

test('printed components: decks, goals and candidate counts', () => {
  assert.deepEqual(RULES.moneyDeck.value, { 1: 26, 2: 21, 3: 16 });
  assert.deepEqual(RULES.darkDeck.value, { 1: 6, 2: 4 });
  for (const n of [5, 6]) assert.deepEqual(RULES.goals.value[n], [[10, 3], [7, 4], [14, 8], [13, 6], [17, 10]]);
  for (const n of [7, 8]) assert.deepEqual(RULES.goals.value[n], [[10, 3], [7, 4], [11, 7], [13, 8], [15, 10], [14, 10], [18, 10]]);
  for (const [n, k] of [[5, 6], [6, 6], [7, 8], [8, 8]]) assert.equal(new Set(game(n).candidates.map((c) => c.name)).size, k);
});
test('player limits', () => {
  assert.throws(() => E.createGame({ players: people(4), rng: Math.random }), E.RuleError);
  assert.throws(() => E.createGame({ players: people(9), rng: Math.random }), E.RuleError);
});
test('teams: Citizens outnumber Super PACs, 3 of 8, and roles are shuffled', () => {
  const seen = new Set();
  for (let n = 5; n <= 8; n++) for (let seed = 1; seed < 40; seed++) {
    const s = game(n, {}, seed);
    assert.ok(citizens(s).length > pacs(s).length && pacs(s).length <= 3 && citizens(s).length <= 5);
    if (n === 8) assert.equal(pacs(s).length, 3);
    seen.add(`${n}:${pacs(s)}`);
  }
  assert.ok(seen.size > 30);
});
test('round one starts only after everyone has seen their role, with five minutes to talk', () => {
  const s = E.createGame({ players: people(5), rng: seeded(1) });
  for (const id of s.order.slice(1)) E.act(s, id, { type: 'ready' });
  assert.throws(() => E.act(s, 'p1', { type: 'donate', card: 1, candidate: 0 }), /seen their role/);
  E.act(s, 'p0', { type: 'ready' }, 5000);
  assert.equal(s.round, 1);
  assert.equal(E.view(s, 'p0').discussUntil, 305000);
});
test('everyone draws 2, donates 1 and keeps the other; the first player moves clockwise', () => {
  const s = game(5, { darkDeck: {}, goals: [[99, 1]] });
  const kept = s.hands.p0[1].id, first = s.first;
  each(s, (id) => assert.equal(s.hands[id].length, 2));
  round(s, 0);
  assert.equal(s.round, 2);
  assert.equal(s.first, (first + 1) % 5);
  each(s, (id) => assert.equal(s.hands[id].length, 3));
  assert.ok(s.hands.p0.some((c) => c.id === kept));
});
test('a donation can change until the last player locks in, and not after', () => {
  const s = game(5, ones);
  donate(s, 'p0', 0); donate(s, 'p0', 1);
  E.act(s, 'p0', { type: 'undo' });
  donate(s, 'p0', 2);
  for (const id of s.order.slice(1)) donate(s, id, 1);
  assert.equal(s.phase, 'dark');
  assert.equal(s.donations.length, 0);
  assert.throws(() => donate(s, 'p0', 1), /locked in/);
  assert.throws(() => E.act(s, 'p0', { type: 'undo' }), /no donation/);
  each(s, (id) => skip(s, id));
  assert.deepEqual(s.candidates.slice(0, 3).map((c) => c.raised), [0, 4, 1]);
});
test('illegal moves are refused and change nothing', () => {
  const s = game(5, ones);
  const before = JSON.stringify(s);
  assert.throws(() => donate(s, 'p0', 0, s.hands.p1[0].id), /do not hold/);
  assert.throws(() => donate(s, 'p0', 99), /Choose a candidate/);
  assert.throws(() => donate(s, 'p0', '0'), /Choose a candidate/);
  assert.throws(() => donate(s, 'stranger', 0, 1), /not in this game/);
  assert.throws(() => skip(s, 'p0'), /not time/);
  assert.throws(() => E.act(s, 'p0', { type: 'win' }), /Unknown move/);
  assert.equal(JSON.stringify(s), before);
});
test('a Citizen must give dark money the round they draw it; it counts as dark and as money', () => {
  const s = game(5, { ...ones, goals: [[99, 1]] });
  const [cit] = citizens(s), id = hold(s, cit, 2);
  assert.equal(E.view(s, cit).mustGiveDark, true);
  assert.throws(() => donate(s, cit, 0), /must give dark money/);
  donate(s, cit, 0, id);
  each(s, (p) => { if (p !== cit) donate(s, p, 1); });
  each(s, (p) => skip(s, p));
  assert.equal(s.candidates[0].dark, 2);
  assert.equal(s.candidates[0].raised, 2);
  assert.equal(E.view(s, citizens(s)[1]).donations.find((d) => d.player === cit).dark, true);
  assert.deepEqual(s.exposed, []);
});
test('a Super PAC may hold dark money, or give it alone without being exposed', () => {
  const s = game(5, { ...ones, goals: [[99, 1]] });
  const [a, b] = pacs(s), id = hold(s, a);
  hold(s, b);
  assert.equal(E.view(s, a).mustGiveDark, false);
  donate(s, a, 0, id);
  each(s, (p) => { if (p !== a) donate(s, p, 0); });
  each(s, (p) => skip(s, p));
  assert.deepEqual(s.exposed, []);
  assert.ok(s.hands[b].some((c) => c.dark));
});
test('adding dark money on top exposes the Super PAC to everyone, for good', () => {
  const s = game(5, { ...ones, goals: [[99, 1]] });
  const [pac] = pacs(s), [cit] = citizens(s);
  round(s, 0, [pac]);
  assert.equal(s.candidates[0].dark, 3); // two Super PAC donations and one card on top
  assert.equal(s.candidates[0].raised, 6);
  assert.equal(E.view(s, cit).players.find((p) => p.id === pac).role, 'pac');
  round(s, 1);
  assert.deepEqual(E.view(s, cit).exposed, [pac]);
});
test('only a Super PAC can add dark money, and only a dark card they hold', () => {
  const s = game(5, ones);
  const [pac] = pacs(s), [cit, other] = citizens(s);
  each(s, (id) => donate(s, id, 0));
  const c = hold(s, cit);
  assert.throws(() => E.act(s, cit, { type: 'dark', card: c }), /Only a Super PAC/);
  assert.throws(() => E.act(s, pac, { type: 'dark', card: c }), /do not hold/);
  assert.throws(() => E.act(s, pac, { type: 'dark', card: s.hands[pac][1].id }), /do not hold/);
  // Adding or passing looks the same to a Citizen until the donations are revealed.
  const mine = hold(s, pac), a = structuredClone(s), b = structuredClone(s);
  E.act(a, pac, { type: 'dark', card: mine }); skip(b, pac);
  assert.deepEqual(E.view(a, other), E.view(b, other));
  assert.throws(() => skip(a, pac), /already answered/);
});
test('the electing donation stops at the goal, for money and for dark money', () => {
  const s = game(5, { ...ones, moneyDeck: { 3: 90 }, goals: [[7, 3], [99, 9]] });
  const [pac] = pacs(s);
  s.first = (s.order.indexOf(pac) + 3) % 5; // two Citizens or more go before this Super PAC
  const before = [0, 1].map((i) => s.order[(s.first + i) % 5]);
  before.forEach((id) => { s.roles[id] = 'citizen'; });
  round(s, 0);
  assert.equal(s.candidates[0].raised, 7);
  assert.equal(s.candidates[0].dark, 1);
  assert.equal(s.candidates[0].outcome, 'resisted');
  assert.deepEqual(E.view(s, 'p0').donations.map((d) => d.used), [3, 3, 1, 0, 0]);
});
test('money above the goal all counts while a candidate is short of donors', () => {
  const s = game(5, { ...ones, goals: [[1, 9], [99, 9]] });
  round(s, (id) => (id < 'p2' ? 0 : id < 'p4' ? 1 : 2));
  assert.deepEqual(s.candidates.slice(0, 3).map((c) => [c.raised, c.outcome]), [[2, null], [2, null], [1, null]]);
});
test('nobody is elected without three different donors', () => {
  const s = game(5, { ...ones, goals: [[2, 9], [99, 1]] });
  s.first = 0;
  round(s, (id) => ({ p0: 0, p1: 0, p2: 1, p3: 2, p4: 3 })[id]);
  assert.equal(s.elected, 0);
  s.first = 0;
  round(s, (id) => ({ p0: 0, p1: 0, p2: 0, p3: 2, p4: 3 })[id]);
  assert.deepEqual(s.results.map((r) => r.candidate), [0]);
  assert.equal(E.view(s, 'p0').candidates[0].donors, 3);
});
test('exactly the printed dark amount corrupts', () => {
  for (const [corruptAt, outcome] of [[2, 'corrupted'], [3, 'resisted']]) {
    const s = game(5, { ...ones, goals: [[5, corruptAt], [99, 1]] });
    round(s, 0);
    assert.equal(s.candidates[0].outcome, outcome);
  }
});
test('recorded clockwise: a candidate is elected mid-round, and later money for them is lost', () => {
  const s = game(5, { ...ones, goals: [[3, 1], [99, 1]] });
  s.first = 3; // order p3 p4 p0 p1 p2
  round(s, 0);
  assert.deepEqual(s.donations.map((d) => [d.player, d.counted]), [['p3', true], ['p4', true], ['p0', true], ['p1', false], ['p2', false]]);
  assert.equal(s.candidates[0].raised, 3);
  assert.equal(s.results[0].after, 3);
});
test('goals follow election order, so a lower next goal can elect someone at once', () => {
  const s = game(5, { ...ones, goals: [[4, 9], [2, 9], [99, 1]] });
  s.first = 0;
  const to = { p0: 1, p1: 1, p2: 1, p3: 1, p4: 2 };
  s.candidates[3].raised = 2; s.candidates[4].raised = 3;
  for (const candidate of [3, 4]) for (const player of ['p0', 'p1', 'p2']) s.donations.push({ round: 1, player, candidate, value: 1, dark: false, extra: 0, counted: true });
  round(s, (id) => to[id]);
  assert.deepEqual(s.results.map((r) => [r.candidate, r.place]), [[1, 0], [4, 1]]);
  assert.equal(s.candidates[3].outcome, null);
  assert.equal(E.view(s, 'p0').elected, 2);
});
test('either side wins on reaching half the candidates', () => {
  for (const [corruptAt, winner] of [[1, 'pac'], [99, 'citizen']]) for (const [n, half] of [[5, 3], [8, 4]]) {
    const s = game(n, { ...ones, goals: Array(7).fill([n, corruptAt]) });
    for (let c = 0; c < half; c++) { assert.equal(E.isOver(s), false); round(s, c); }
    assert.equal(s.winner, winner);
    assert.equal(s.results.length, half);
    assert.throws(() => donate(s, 'p0', 5, 1), /over/);
  }
});
test('a view hides every secret until the end', () => {
  const s = game(7, { darkDeck: {} });
  round(s, (id) => Number(id[1]) % 7);
  donate(s, 'p0', 3);
  const me = citizens(s).find((id) => id !== 'p0'), pac = pacs(s)[0];
  assert.equal(E.view(s, me).players.filter((p) => p.role).length, 1);
  assert.deepEqual(E.view(s, pac).players.filter((p) => p.role).map((p) => p.id), pacs(s));
  // Change everything this Citizen may not know: their view must not change at all.
  const other = structuredClone(s);
  for (const id of other.order) if (id !== me) { other.roles[id] = other.roles[id] === 'pac' ? 'citizen' : 'pac'; other.hands[id] = [{ id: 900, value: 9 }]; }
  other.choices.p0 = { card: 1, candidate: 5, extra: 4 }; other.bank.reverse(); other.seed = 1;
  other.candidates.forEach((c) => { c.dark += 5; });
  assert.deepEqual(E.view(other, me), E.view(s, me));
});
const policy = (s, id) => { s.candidates[0].policy = id; s.candidates[0].look = RULES.candidates.value.findIndex((c) => c.policy === id); return s; };
const all = { goals: [[5, 9], [99, 5]], candidates: RULES.candidates.value };
test('candidates are drawn at random from the nine known policies, so no seat is blank', () => {
  const seen = new Set();
  for (const n of [5, 8]) for (let seed = 1; seed < 20; seed++) {
    const ids = E.view(game(n, {}, seed), 'p0').candidates.map((c) => c.policy.id);
    assert.equal(new Set(ids).size, ids.length);
    ids.forEach((id) => seen.add(id));
  }
  assert.deepEqual([...seen].sort(), ['bar', 'close', 'gift', 'halve', 'last', 'lower', 'refund', 'repeat', 'split']);
});
test('policy, halve: only the next round has half the time to talk', () => {
  const s = policy(game(5, { ...ones, ...all }), 'halve');
  round(s, 0); assert.equal(E.view(s, 'p0').discussUntil, 150000);
  round(s, 1); assert.equal(E.view(s, 'p0').discussUntil, 300000);
});
test('policy, last: the final donor goes first next round', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[3, 9], [99, 5]] }), 'last');
  s.first = 1; // counted p1 p2 p3, so p3 is the final donor
  round(s, 0);
  assert.equal(s.order[s.first], 'p3');
  assert.deepEqual(s.results[0].policy, { players: ['p3'] });
});
test('policy, close: the nearest candidates still running are shut, and reopen after two elections', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[3, 9], [3, 9], [3, 9], [99, 5]], winShare: 1 }), 'close');
  s.first = 0;
  s.candidates[1].outcome = 'resisted'; // already elected, so the next one along is shut instead
  round(s, (id) => (id === 'p4' ? 5 : 0));
  assert.deepEqual(s.results[0].policy, { candidates: [2, 5] });
  assert.equal(s.donations.at(-1).counted, false); // p4's money was on its way to a shut candidate
  assert.deepEqual(E.view(s, 'p0').candidates.map((c) => c.closed), [0, 0, 2, 0, 0, 2]);
  assert.throws(() => donate(s, 'p0', 2), /cannot receive money yet/);
  round(s, 3);
  assert.equal(E.view(s, 'p0').candidates[2].closed, 1);
  s.first = 0;
  round(s, 4);
  assert.equal(E.view(s, 'p0').candidates[2].closed ?? 0, 0);
});
test('policy, close: never leaves the table with nobody to give to', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[5, 9], [99, 5]] }), 'close');
  for (const c of [1, 2, 3]) s.candidates[c].outcome = 'resisted';
  round(s, 0);
  if (!E.isOver(s)) assert.ok(E.view(s, 'p0').candidates.some((c) => !c.outcome && !c.closed));
  const t = policy(game(5, { ...ones, ...all, goals: [[5, 9], [99, 5]], winShare: 1 }), 'close');
  for (const c of [1, 2, 3]) t.candidates[c].outcome = 'resisted';
  round(t, 0);
  assert.deepEqual(E.view(t, 'p0').candidates.map((c) => c.closed), [0, 0, 0, 0, 0, 0]);
  donate(t, 'p0', 4);
});
test('policy, repeat: turn order stays the same for one round', () => {
  const s = policy(game(5, { ...ones, ...all }), 'repeat'), first = s.first;
  round(s, 0); assert.equal(s.first, first);
  round(s, 1); assert.equal(s.first, (first + 1) % 5);
});
test('policy, lower: only the next corruption threshold drops by one', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[5, 9], [99, 5], [99, 5]] }), 'lower');
  round(s, 0);
  assert.deepEqual(E.view(s, 'p0').goals.map((g) => g.corruptAt), [9, 4, 5]);
});
test('policy, bar: players who gave nothing sit out one round, then return', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[3, 9], [99, 5]] }), 'bar');
  round(s, (id) => (id > 'p2' ? 1 : 0));
  assert.deepEqual(s.barred, ['p3', 'p4']);
  assert.deepEqual(E.view(s, 'p0').results[0].policy, { players: ['p3', 'p4'] });
  assert.throws(() => donate(s, 'p3', 1), /cannot donate this round/);
  assert.equal(E.view(s, 'p3').players[3].done, true);
  for (const id of ['p0', 'p1', 'p2']) donate(s, id, 1);
  each(s, (id) => skip(s, id));
  assert.equal(s.donations.filter((d) => d.round === 2).length, 3);
  assert.deepEqual(s.barred, []);
});
test('policy, refund: the last donor gets the card back, but not dark money added on top', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[6, 9], [99, 5]] }), 'refund');
  const [pac] = pacs(s);
  s.first = (s.order.indexOf(pac) + 1) % 5; // the Super PAC goes last
  round(s, 0, [pac]);
  assert.equal(s.elected, 1);
  assert.deepEqual(s.results[0].policy, { players: [pac], value: 1 });
  assert.equal(s.hands[pac].length, 2 - 1 + 1 + 2);
  assert.ok(s.hands[pac].every((c) => !c.dark));
  assert.ok(s.discard.some((c) => c.dark));
});
test('policy, gift: each donor draws one card from the shuffled discards, seen only by them', () => {
  const s = policy(game(5, { ...ones, ...all, goals: [[4, 9], [99, 5]] }), 'gift');
  s.first = 0;
  s.discard = [2, 2, 2, 2, 2].map((value) => ({ value, dark: true }));
  round(s, (id) => (id === 'p1' ? 1 : 0));
  assert.deepEqual(s.results[0].policy, { players: ['p0', 'p2', 'p3', 'p4'] });
  assert.deepEqual(s.order.map((id) => s.hands[id].length), [4, 3, 4, 4, 4]);
  for (const id of ['p0', 'p2', 'p3', 'p4']) assert.equal(s.hands[id].filter((c) => c.dark).length, 1); // old discards, never this round's cards
  assert.equal(s.discard.length, 6);
  assert.ok(!('value' in E.view(s, 'p1').results[0].policy));
});
test('policy, split: candidates are chosen and shown before the money', () => {
  const s = policy(game(5, { ...ones, ...all }), 'split');
  round(s, 0);
  assert.equal(s.phase, 'party');
  assert.throws(() => donate(s, 'p0', 1), /candidate first/);
  for (const id of ['p0', 'p1', 'p2', 'p3']) E.act(s, id, { type: 'party', candidate: 1 });
  assert.ok(E.view(s, 'p4').players.every((p) => p.pledge === null));
  E.act(s, 'p0', { type: 'undo' }); E.act(s, 'p0', { type: 'party', candidate: 3 });
  E.act(s, 'p4', { type: 'party', candidate: 2 }, 9000);
  assert.deepEqual(E.view(s, 'p4').players.map((p) => p.pledge), [3, 1, 1, 1, 2]);
  assert.equal(E.view(s, 'p4').discussUntil, 309000);
  assert.throws(() => donate(s, 'p0', 1), /already chosen your candidate/);
  donate(s, 'p0', 3); E.act(s, 'p0', { type: 'undo' });
  assert.equal(E.view(s, 'p0').choice.candidate, 3);
  each(s, (id) => donate(s, id, s.choices[id].candidate));
  each(s, (id) => skip(s, id));
  assert.equal(s.phase, 'donate');
});
test('2,000 random games finish, with every card accounted for', () => {
  const wins = {};
  for (let i = 0; i < 2000; i++) {
    const n = 5 + (i % 4), r = seeded(i + 1), s = game(n, {}, i + 1);
    let moves = 0;
    while (!E.isOver(s)) {
      const id = E.view(s, 'p0').players.find((p) => !p.done).id;
      E.act(s, id, E.botMove(E.view(s, id), r));
      assert.ok(++moves < 2000);
      assert.equal(s.bank.length + s.discard.length + Object.values(s.hands).flat().length, 73);
    }
    assert.ok(s.elected <= s.config.goals.length);
    wins[n] ??= { pac: 0, citizen: 0, rounds: 0 }; wins[n][s.winner]++; wins[n].rounds += s.round / 500;
  }
  console.log('bot results', JSON.stringify(wins));
});
