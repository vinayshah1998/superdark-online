// The full story behind each policy, for the panel that opens when a candidate is tapped.
// Wording only: what a policy does is decided in server/engine.js, and these must match it.
import { h } from './dom.js';

const list = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const latest = ({ gave }) => gave.length > 0 && `The latest donor so far is ${gave.at(-1) === 'You' ? 'you' : gave.at(-1)}. Anyone who gives after that takes their place.`;

// means: what it does, step by step. use: why it matters.
// now: what it would do if this candidate were elected at this moment, from public facts only.
const POLICIES = {
  split: {
    means: ['Next round is played in two steps. First everyone picks a candidate, and all the picks are shown.', 'Then you all talk again, and each choose which money card to give. You cannot switch candidate.'],
    use: 'You find out where everyone is going before any money is chosen.',
  },
  refund: {
    means: ['Whoever gave to this candidate last takes their money card back into their hand.', 'If they added dark money on top, that extra card is not returned.', 'The money still counts for this election.'],
    use: 'Giving last costs nothing, because that card can be spent again.',
    now: latest,
  },
  bar: {
    means: ['Everyone who never gave to this candidate sits out the next round. They still draw cards, but cannot donate.', 'One donation in any round is enough to be safe, as long as it was counted.'],
    use: 'It rewards backing this candidate, and can silence one side for a round.',
    now: ({ gave, all }) => { const out = all.filter((n) => !gave.includes(n)); return out.length ? `${list(out)} would sit out unless they give first.` : 'Everyone has given, so nobody would sit out.'; },
  },
  repeat: {
    means: ['Turn order normally moves on by one player each round. After this election it stays the same for one more round.', 'Order matters because donations are counted in turn, and money that arrives after a candidate is elected is lost.'],
    use: 'It helps whoever likes their current place in the order.',
    now: ({ first }) => `${first} would go first again.`,
  },
  lower: {
    means: ['The next candidate to be elected needs $1M less dark money to be corrupted.', 'It affects only that one election.'],
    use: 'It helps the Super PACs in the next election.',
    now: ({ next }) => next && `The next line would drop from $${next.corruptAt}M to $${next.corruptAt - 1}M dark.`,
  },
  gift: {
    means: ['The money discarded in earlier rounds is shuffled. Everyone who gave to this candidate draws one card from it.', 'Everyone sees who got a card, but not which card. It can be dark money.'],
    use: 'Donors get an extra card to spend later.',
    now: ({ gave }) => gave.length > 0 && `Donors so far: ${list([...new Set(gave)])}.`,
  },
  halve: {
    means: ['The talking clock for the next round is cut in half.', 'The clock is a guide. It never forces anyone to donate.'],
    use: 'There is less time to question anyone.',
  },
  close: {
    means: ['Look each way from this candidate, in board order. The first one still running on each side is shut.', 'The board wraps round, so the last candidate sits next to the first.', 'Shut candidates cannot receive money until 2 more candidates are elected. They open sooner if nobody else is left to give to.'],
    use: 'It can stall a rival who is close to being elected.',
    now: ({ beside }) => beside.length > 0 && `${list(beside)} would be shut.`,
  },
  last: {
    means: ['Whoever gave to this candidate last goes first next round. Turn order then carries on from them.', 'Going first means your money is counted before anyone else\'s.'],
    use: 'It lets the last donor take the lead.',
    now: latest,
  },
};

export function policyDetail(g, c, nameOf) {
  if (!c.policy) return h('p', 'This candidate\'s policy is not known yet, so nothing happens when they are elected.');
  const p = POLICIES[c.policy.id], n = g.candidates.length;
  // The nearest candidate still running, looking one way along the board and then the other.
  const nearest = (step) => { for (let i = 1; i < n; i++) { const x = g.candidates[(c.id + i * step) % n]; if (!x.outcome) return x.name; } return null; };
  const now = !c.outcome && p?.now?.({
    gave: g.donations.filter((d) => d.candidate === c.id && d.counted).map((d) => nameOf(d.player)),
    all: g.players.map((x) => nameOf(x.id)), first: nameOf(g.first), next: g.goals[g.elected + 1],
    beside: [...new Set([nearest(1), nearest(n - 1)].filter(Boolean))],
  });
  return h('.policybox',
    h('small', c.outcome ? 'Policy, triggered when they were elected' : 'Policy, when elected'), h('h3', c.policy.title),
    p ? h('ul', p.means.map((t) => h('li', t))) : h('p', c.policy.text),
    p && h('p', h('b', 'Why it matters: '), p.use),
    now && h('p.now', h('b', 'If elected now: '), now),
    !c.outcome && h('p.quiet', 'This happens whether they are corrupted or resist.'));
}
