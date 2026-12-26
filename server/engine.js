// The rules of play. Pure: state in, state out, no clocks or sockets.
//
// A round: everyone draws 2 and discusses; everyone locks in one money card and one candidate;
// Super PACs may then add a dark money card, which exposes them; donations are recorded clockwise
// from the first player, electing any candidate who meets the current goal straight away.
import { RULES, configFor, ruleNotes } from './rules.js';

export class RuleError extends Error {
  constructor(message, code = 'illegal') { super(message); this.name = 'RuleError'; this.code = code; }
}
const need = (ok, message) => { if (!ok) throw new RuleError(message); };

export const VERSION = 5; // raise when saved games from older code can no longer be read
export const MIN_PLAYERS = RULES.minPlayers.value;
export const MAX_PLAYERS = RULES.maxPlayers.value;
export const notes = ruleNotes();
export const isOver = (s) => s.phase === 'over';

// mulberry32, seeded once from the server's secure source. Kept in state so saved games stay consistent.
function random(s) {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
function shuffle(list, s) {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random(s) * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
const deck = (counts, dark) => Object.entries(counts).flatMap(([value, n]) => Array.from({ length: n }, () => ({ value: Number(value), dark })));
// A fresh id on every deal, so an id can never be used to recognise a card seen earlier.
const deal = (s, { value, dark }) => ({ id: s.nextCard++, value, dark });

export function createGame({ players, rng, config: overrides }) {
  need(players.length >= MIN_PLAYERS && players.length <= MAX_PLAYERS, `Superdark needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  const config = configFor(players.length, overrides);
  const s = { v: VERSION, config, seed: Math.floor(rng() * 2 ** 32) | 0, phase: 'reveal', round: 0, startedAt: 0, nextCard: 1, first: 0, elected: 0, winner: null, discard: [], donations: [], results: [], ready: [], choices: {}, roles: {}, hands: {}, exposed: [], barred: [], split: false, next: {}, order: players.map((p) => p.id), names: Object.fromEntries(players.map((p) => [p.id, p.name])) };
  // Drawn at random from the candidates whose policy is known. Others only fill seats left over.
  const known = shuffle(config.candidates.filter((c) => c.policy), s), others = shuffle(config.candidates.filter((c) => !c.policy), s);
  const running = shuffle([...known, ...others].slice(0, config.candidateCount), s);
  s.candidates = running.map((c, i) => ({ id: i, name: c.name, policy: c.policy ?? null, look: config.candidates.indexOf(c), raised: 0, dark: 0, outcome: null, place: null, closedUntil: 0 }));
  const roles = shuffle(s.order.map((_, i) => (i < config.superPacs ? 'pac' : 'citizen')), s);
  s.bank = shuffle([...deck(config.moneyDeck, false), ...deck(config.darkDeck, true)], s);
  s.order.forEach((id, i) => { s.roles[id] = roles[i]; s.hands[id] = []; });
  s.first = Math.floor(random(s) * s.order.length);
  return s;
}

// A player barred by a policy, or left with no money cards at all, sits the round out.
const sitsOut = (s, id) => s.barred.includes(id) || !s.hands[id].length;
const placed = (s, id) => sitsOut(s, id) || (s.choices[id]?.card ?? null) !== null;
const named = (s, id) => sitsOut(s, id) || id in s.choices;
const toWin = (s) => Math.ceil(s.candidates.length * s.config.winShare);
const count = (s, outcome) => s.candidates.filter((c) => c.outcome === outcome).length;

function startRound(s, now) {
  s.split = !!s.next.split; s.discussMs = s.config.discussMs / (s.next.halve ? 2 : 1); s.barred = s.next.barred ?? []; s.next = {};
  s.phase = s.split ? 'party' : 'donate'; s.round++; s.startedAt = now; s.choices = {}; s.ready = [];
  for (let i = 0; i < s.config.draw; i++) for (const id of clockwise(s)) {
    if (!s.bank.length) { s.bank = shuffle(s.discard, s); s.discard = []; }
    if (s.bank.length) s.hands[id].push(deal(s, s.bank.pop()));
  }
}
const mustGiveDark = (s, id) => s.roles[id] === 'citizen' && s.hands[id].some((c) => c.dark);
const clockwise = (s) => s.order.map((_, i) => s.order[(s.first + i) % s.order.length]);

export function act(s, player, action, now = 0) {
  need(player in s.roles, 'You are not in this game.');
  need(!isOver(s), 'The game is over.');
  const everyone = () => { if (!s.ready.includes(player)) s.ready.push(player); return s.ready.length === s.order.length; };

  if (action.type === 'ready') {
    need(s.phase === 'reveal', 'The game is already under way.');
    if (everyone()) startRound(s, now);
  } else if (action.type === 'party') {
    // Only in a "split" round: candidates are chosen and shown before any money is.
    need(s.phase === 'party', 'It is not time for that.');
    need(!s.barred.includes(player), 'You cannot donate this round.');
    s.choices[player] = { card: null, candidate: openCandidate(s, action.candidate).id, extra: null };
    if (s.order.every((id) => named(s, id))) { s.phase = 'donate'; s.startedAt = now; }
  } else if (action.type === 'donate') {
    need(s.phase !== 'reveal', 'Wait until everyone has seen their role.');
    need(s.phase !== 'party', 'Everyone chooses a candidate first this round.');
    need(s.phase === 'donate', 'Donations are already locked in.');
    need(!s.barred.includes(player), 'You cannot donate this round.');
    const held = s.hands[player].find((c) => c.id === action.card);
    need(held, 'You do not hold that card.');
    need(held.dark || !mustGiveDark(s, player), 'Citizens must give dark money in the round they draw it.');
    const candidate = openCandidate(s, action.candidate).id;
    need(!s.split || s.choices[player].candidate === candidate, 'You have already chosen your candidate this round.');
    s.choices[player] = { card: action.card, candidate, extra: null };
    if (s.order.every((id) => placed(s, id))) s.phase = 'dark';
  } else if (action.type === 'undo') {
    const mine = s.choices[player];
    need((s.phase === 'party' && mine) || (s.phase === 'donate' && mine && mine.card !== null), 'There is no donation to take back.');
    if (s.phase === 'donate' && s.split) mine.card = null; else delete s.choices[player];
  } else if (action.type === 'dark') {
    // Everybody answers this step, so nobody can tell who was holding dark money and let it pass.
    need(s.phase === 'dark', 'It is not time for that yet.');
    need(!s.ready.includes(player), 'You have already answered.');
    if (action.card !== null && action.card !== undefined) {
      need(s.roles[player] === 'pac', 'Only a Super PAC can add dark money.');
      need(s.choices[player], 'You have no donation to add it to.');
      need(action.card !== s.choices[player].card && s.hands[player].some((c) => c.id === action.card && c.dark), 'You do not hold that dark money.');
      s.choices[player].extra = action.card;
    }
    if (everyone()) record(s, now);
  } else need(false, 'Unknown move.');
}

const closed = (s, c) => !c.outcome && s.elected < c.closedUntil;
function openCandidate(s, id) {
  const candidate = s.candidates.find((c) => c.id === id);
  need(candidate, 'Choose a candidate.');
  need(!candidate.outcome, `${candidate.name} has already been elected.`);
  need(!closed(s, candidate), `${candidate.name} cannot receive money yet.`);
  return candidate;
}

const take = (hand, id) => hand.splice(hand.findIndex((c) => c.id === id), 1)[0];
const donors = (s, candidate) => new Set(s.donations.filter((d) => d.counted && d.candidate === candidate).map((d) => d.player)).size;

function record(s, now) {
  s.played = []; // this round's donated cards, discarded together at the end
  for (const player of clockwise(s)) {
    const choice = s.choices[player];
    if (!choice) continue;
    const candidate = s.candidates[choice.candidate];
    const cards = [take(s.hands[player], choice.card)];
    if (choice.extra !== null) {
      cards.push(take(s.hands[player], choice.extra));
      if (!s.exposed.includes(player)) s.exposed.push(player);
    }
    const counted = !candidate.outcome && !closed(s, candidate); // elected or shut earlier this round: discarded
    // Money stops at the goal, unless the candidate is over it already or still short of donors.
    const target = s.config.goals[s.elected][0];
    const enough = new Set([player, ...s.donations.filter((d) => d.counted && d.candidate === candidate.id).map((d) => d.player)]).size >= s.config.minDonors;
    const capped = s.config.capAtGoal && enough && candidate.raised < target;
    let used = 0;
    if (counted) for (const c of cards) {
      const elects = !c.dark || s.config.darkCountsToElect;
      const part = capped && elects ? Math.min(c.value, target - candidate.raised) : c.value;
      if (elects) { candidate.raised += part; used += part; }
      if (c.dark || s.roles[player] === 'pac') candidate.dark += s.config.capDarkToo ? part : c.value;
    }
    s.donations.push({ round: s.round, player, candidate: candidate.id, value: cards[0].value, dark: cards[0].dark, extra: cards[1]?.value ?? 0, counted, used });
    s.played.push(...cards.map(({ value, dark }) => ({ value, dark })));
    elect(s);
    if (isOver(s)) break;
  }
  s.discard.push(...s.played.splice(0));
  if (isOver(s)) return;
  if (s.config.undonated === 'discard') for (const id of s.order) s.discard.push(...s.hands[id].splice(0).map(({ value, dark }) => ({ value, dark })));
  s.first = s.next.first ?? (s.first + 1) % s.order.length;
  startRound(s, now);
}

// Goals belong to the 1st, 2nd, 3rd... election, so electing one candidate can put another over the next goal.
function elect(s) {
  while (!isOver(s)) {
    const [target, corruptAt] = s.config.goals[s.elected];
    const [c] = s.candidates.filter((x) => !x.outcome && !closed(s, x) && x.raised >= target && donors(s, x.id) >= s.config.minDonors).sort((a, b) => b.raised - a.raised || a.id - b.id);
    if (!c) return;
    c.outcome = c.dark >= corruptAt ? 'corrupted' : 'resisted';
    c.place = s.elected++;
    s.results.push({ round: s.round, candidate: c.id, outcome: c.outcome, place: c.place, after: s.donations.length, policy: null });
    if (count(s, 'corrupted') >= toWin(s)) s.winner = 'pac';
    else if (count(s, 'resisted') >= toWin(s)) s.winner = 'citizen';
    if (s.winner) { s.phase = 'over'; return; }
    s.results.at(-1).policy = enact(s, c);
    // Never leave the table with nobody to give to.
    const running = s.candidates.filter((x) => !x.outcome);
    if (running.every((x) => closed(s, x))) for (const x of running) x.closedUntil = 0;
  }
}

// Policies take effect as soon as the outcome is known. Returns what happened, for everyone to see.
function enact(s, c) {
  const gave = s.donations.filter((d) => d.counted && d.candidate === c.id);
  switch (c.policy) {
    case 'split': s.next.split = true; return {};
    case 'repeat': s.next.first = s.first; return {};
    case 'halve': s.next.halve = true; return {};
    case 'last': s.next.first = s.order.indexOf(gave.at(-1).player); return { players: [gave.at(-1).player] };
    case 'close': {
      const n = s.candidates.length, shut = new Set();
      for (const step of [1, n - 1]) for (let i = 1; i < n; i++) {
        const x = s.candidates[(c.id + i * step) % n];
        if (!x.outcome) { shut.add(x.id); break; }
      }
      for (const id of shut) s.candidates[id].closedUntil = Math.max(s.candidates[id].closedUntil, s.elected + s.config.closeUntil);
      return { candidates: [...shut] };
    }
    case 'lower': if (s.config.goals[s.elected]) s.config.goals[s.elected][1]--; return {};
    case 'bar': {
      const barred = s.order.filter((id) => !gave.some((d) => d.player === id));
      s.next.barred = barred;
      return { players: barred };
    }
    case 'refund': {
      const last = gave.at(-1), same = (x) => x.value === last.value && x.dark === last.dark;
      const pile = [s.played, s.discard].find((p) => p.some(same));
      if (!pile) return { players: [] };
      s.hands[last.player].push(deal(s, pile.splice(pile.findLastIndex(same), 1)[0]));
      return { players: [last.player], value: last.value };
    }
    case 'gift': {
      shuffle(s.discard, s);
      const thanked = clockwise(s).filter((id) => gave.some((d) => d.player === id)).slice(0, s.discard.length);
      for (const id of thanked) s.hands[id].push(deal(s, s.discard.pop()));
      return { players: thanked }; // who got a card is public, but not which card
    }
    default: return null;
  }
}

// Exactly what one player may know. Everything here is chosen field by field: secrets
// (roles, dark money, hands, unrevealed choices, the bank) must never be spread in.
export function view(s, me) {
  const over = isOver(s), role = s.roles[me] ?? null;
  const knows = (id) => over || id === me || s.exposed.includes(id) || (role === 'pac' && s.roles[id] === 'pac');
  const mine = s.choices[me];
  const policy = (c) => { const p = c.policy && s.config.candidates[c.look]; return p ? { id: p.policy, title: p.title, text: p.text } : null; };
  return {
    me, phase: s.phase, round: s.round, winner: s.winner, role,
    first: s.order[s.first], discussUntil: s.phase === 'donate' || s.phase === 'party' ? s.startedAt + s.discussMs : null,
    players: s.order.map((id) => ({ id, name: s.names[id], role: knows(id) ? s.roles[id] : null, done: s.phase === 'party' ? named(s, id) : s.phase === 'donate' ? placed(s, id) : s.ready.includes(id), barred: s.barred.includes(id), pledge: s.split && s.phase !== 'party' ? s.choices[id]?.candidate ?? null : null })),
    candidates: s.candidates.map((c) => ({ id: c.id, name: c.name, look: c.look, policy: policy(c), raised: c.raised, donors: donors(s, c.id), outcome: c.outcome, place: c.place, closed: closed(s, c) ? c.closedUntil - s.elected : 0, dark: over ? c.dark : null })),
    hand: (s.hands[me] ?? []).map(({ id, value, dark }) => ({ id, value, dark })),
    mustGiveDark: !isOver(s) && !!s.hands[me] && mustGiveDark(s, me),
    choice: mine ? { card: mine.card, candidate: mine.candidate } : null,
    donations: s.donations.map((d) => ({ round: d.round, player: d.player, candidate: d.candidate, value: d.value, dark: d.dark, extra: d.extra, counted: d.counted, used: d.used ?? d.value + d.extra })),
    results: s.results.map(({ round, candidate, outcome, place, after, policy: p }) => ({ round, candidate, outcome, place, after, policy: p && { ...p } })),
    goals: s.config.goals.map(([target, corruptAt]) => ({ target, corruptAt })), elected: s.elected,
split: s.split, exposed: [...s.exposed], minDonors: s.config.minDonors, toWin: toWin(s), superPacs: s.config.superPacs,
  };
}

// A computer player. It is given a view, so it cannot know more than a person would.
// Returns null when that seat has nothing to do.
export function botMove(v, rand = Math.random) {
  const me = v.players.find((p) => p.id === v.me), pac = v.role === 'pac';
  if (v.phase === 'over' || me.done) return null;
  if (v.phase === 'reveal') return { type: 'ready' };
  if (v.phase === 'dark') {
    const to = v.choice && v.candidates[v.choice.candidate], spare = v.hand.find((c) => c.dark && c.id !== v.choice?.card);
    const close = to && v.goals[v.elected].target - to.raised <= 5;
    return { type: 'dark', card: pac && to && spare && close && rand() < 0.4 ? spare.id : null };
  }
  const open = v.candidates.filter((c) => !c.outcome && !c.closed);
  const pick = (l) => l[Math.floor(rand() * l.length)];
  const high = v.hand.filter((c) => (v.mustGiveDark ? c.dark : !c.dark || !pac || rand() < 0.3)).sort((a, b) => b.value - a.value);
  if (!high.length) high.push(...v.hand);
  // Citizens back whoever has the least money from people they suspect: known Super PACs, and
  // donors to candidates who turned out corrupted. Super PACs pile in where their side already is.
  const doubt = (id) => {
    if (id === v.me) return 0;
    const p = v.players.find((x) => x.id === id);
    if (p.role) return p.role === 'pac' ? 1 : 0;
    let n = 0.35;
    for (const d of v.donations) if (d.player === id && d.counted) n += { corrupted: 0.12, resisted: -0.1 }[v.candidates[d.candidate].outcome] ?? 0;
    return Math.min(0.9, Math.max(0.05, n));
  };
  const score = (c) => {
    const gifts = v.donations.filter((d) => d.candidate === c.id && d.counted);
    const dark = gifts.reduce((n, d) => n + (d.dark ? d.value : d.value * doubt(d.player)) + d.extra, 0);
    // A candidate stuck past the goal for want of a third donor: give in sooner or later.
    const over = c.raised - v.goals[v.elected].target, stalled = over > 0 && !gifts.some((d) => d.player === v.me) ? 2 * over : 0;
    return (pac ? 1.2 * dark + 0.2 * c.raised : 0.4 * c.raised - 1.2 * dark) + stalled + rand() * 2;
  };
  const target = open.map((c) => [score(c), c]).reduce((a, b) => (b[0] > a[0] ? b : a))[1];
  if (v.phase === 'party') return { type: 'party', candidate: target.id };
  return { type: 'donate', card: (rand() < 0.75 ? high[0] : pick(high)).id, candidate: v.split ? v.choice.candidate : target.id };
}
