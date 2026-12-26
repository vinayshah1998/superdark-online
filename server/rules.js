// EVERY number and rule choice that the original game decides lives in this file.
//
// status 'confirmed'   = printed on the game's own components, or stated by its publisher
// status 'reported'    = from an AI-made summary of the official rules video (so worth
//                        checking), and not contradicted by the components
// status 'placeholder' = NOT known. A stand-in so the game can be played until the rulebook is
//                        read. Change `value` to correct it, then set the status.
// The in-game help lists everything that is not confirmed.

const rule = (status) => (value, note) => ({ value, note, status });
const confirmed = rule('confirmed'), reported = rule('reported'), placeholder = rule('placeholder');

// `original` names the card in the original game that a policy comes from. The people and the
// wording shown to players are this version's own. A candidate with no policy is one whose
// original card has not been read yet.
const candidates = [
  { name: 'Marlowe Finch', policy: 'split', title: 'Names first', text: 'Next round, everyone chooses and reveals a candidate first, then talks again and chooses the money.', original: 'Kijung Sienna, Trust But Verify' },
  { name: 'Odessa Quill', policy: 'refund', title: 'Kickback', text: 'The last player who gave to this candidate gets that card back. Dark money added on top is not returned.', original: 'Eli Marmalade, Favoritism' },
  { name: 'Bram Thackett', policy: 'bar', title: 'Donors only', text: 'Anyone who gave nothing to this candidate cannot donate next round.', original: 'Destiny Indigo, Law and Order' },
  { name: 'Ines Calloway', policy: 'repeat', title: 'Same again', text: 'Next round keeps the same turn order.', original: 'Boris Blush, Stagnation' },
  { name: 'Rufus Adeyemi', policy: 'lower', title: 'Slippery slope', text: 'The next candidate needs $1M less dark money to be corrupted.', original: 'Alfred Macintosh, Bad Apple' },
  { name: 'Junia Park', policy: 'gift', title: 'Thank-you gifts', text: 'The discards are shuffled, and everyone who gave to this candidate gets one card from them.', original: 'Luna Katz, Campaign Promise (likely reading of a blurry prototype card)' },
  { name: 'Tobias Wren', policy: 'halve', title: 'Cut the talk', text: 'Next round has half the time to talk.', original: 'Nnamdi Fusilli, Smooth Talker' },
  { name: 'Leocadia Voss', policy: 'close', title: 'Closed doors', text: 'The nearest candidate still running on each side cannot receive money until 2 others are elected.', original: 'Natalia Cerise, Dirty Tricks (the number of others may be hidden in the source)' },
  { name: 'Cosmo Lindqvist', policy: 'last', title: 'Last word', text: 'The last player who gave to this candidate goes first next round.', original: 'Steve Maraud, Short Memory' },
];

const small = [[10, 3], [7, 4], [14, 8], [13, 6], [17, 10]];
const large = [[10, 3], [7, 4], [11, 7], [13, 8], [15, 10], [14, 10], [18, 10]];

export const RULES = {
  minPlayers: confirmed(5, 'At least 5 players.'),
  maxPlayers: confirmed(8, 'At most 8 players.'),
  draw: confirmed(2, 'Everyone draws 2 money cards each round.'),
  discussMs: confirmed(5 * 60 * 1000, 'Discuss for five minutes. The clock is shown but does not force anyone.'),
  moneyDeck: confirmed({ 1: 26, 2: 21, 3: 16 }, 'Money cards, in millions.'),
  darkDeck: confirmed({ 1: 6, 2: 4 }, 'Dark money cards, in millions.'),
  candidateCount: confirmed({ 5: 6, 6: 6, 7: 8, 8: 8 }, 'Candidates in play at each player count.'),
  goals: confirmed({ 5: small, 6: small, 7: large, 8: large }, 'For the 1st, 2nd, 3rd... candidate elected: millions needed to elect, and dark millions needed to corrupt.'),
  winShare: confirmed(1 / 2, 'Super PACs win when half the candidates are corrupted.'),

  citizensWinAtHalf: reported(true, 'Citizens win when half the candidates have resisted.'),
  minDonors: reported(3, 'A candidate needs money from at least 3 different players to be elected.'),
  darkAlwaysDark: reported(true, 'A dark money card counts towards corrupting a candidate whoever gives it. So does everything a Super PAC gives.'),
  citizensMustGiveDark: reported(true, 'A Citizen who draws dark money must give it that same round.'),
  addingExposes: reported(true, 'A Super PAC may hold dark money and add it on top of a donation. That shows everyone they are a Super PAC.'),
  lateMoney: reported('lost', 'If a candidate is elected before your donation is counted, your donation is discarded.'),
  capAtGoal: reported(true, 'The donation that elects a candidate only counts up to the goal. Every elected candidate in the photos sits exactly on it.'),
  discardWhen: confirmed('end of round', 'Donated money cards are discarded after all donations are recorded.'),
  audit: reported('automatic', 'After an election the table learns only whether the candidate resisted. The audit cards allow no choice, so the game plays them for you.'),

  superPacs: placeholder({ 5: 2, 6: 2, 7: 3, 8: 3 }, 'How many Super PACs there are with 5, 6 or 7 players. The box holds 3 Super PAC and 5 Citizen cards, so 8 players must be 3 against 5.'),
  undonated: placeholder('keep', 'What happens to the money card you do not donate. Here you keep it.'),
  darkCountsToElect: placeholder(true, 'Whether dark money also helps to elect the candidate. Here it does.'),
  capDarkToo: placeholder(true, 'Whether the part of a donation above the goal still counts as dark. Here it does not.'),
  overWithoutDonors: placeholder(true, 'What happens to money above the goal while a candidate still needs more donors. Here it all counts.'),
  chainOrder: placeholder('most money', 'If the next goal is lower and several candidates already meet it, who is elected first. Here it is whoever has most, then board order.'),
  firstPlayer: placeholder('random', 'Who goes first in round one. Here it is random.'),
  reshuffle: placeholder(true, 'What happens when the bank runs out. Here the discards are reshuffled.'),
  policies: reported(true, 'A candidate\'s policy takes effect as soon as they are elected, whether or not they resisted. The nine in play were read from the campaign video, card photos and the rules video summary, and a few words were hidden.'),
  candidates: placeholder(candidates, 'The other 7 candidates in the box. Their text could only be partly read, so they are left out. Each game draws from the 9 that are known.'),
  closeUntil: placeholder(2, 'How many others must be elected before candidates shut by "Closed doors" can receive money again. Here it is 2, or sooner if nobody else is left to give to. Money already on its way to them is discarded.'),
  twoDark: placeholder('one a round', 'What a Citizen does with two dark money cards at once. Here they give one, then the other next round.'),
  barredPlayers: placeholder('draw, keep', 'What players who must sit out a round do. Here they still draw, and a Citizen keeps any dark money until they can donate again.'),
  splitTiming: placeholder('after money', 'When dark money can be added in a round where candidates are shown first. Here it is after the money is locked in.'),
  policiesCombine: placeholder('all apply', 'What happens when two policies come from the same round. Here both apply, and if both change who goes first, the later election decides.'),
  refundSource: placeholder('discards', 'Where a returned donation comes from if it was given in an earlier round. Here it comes from the discards, if a matching card is still there. A card given this round is simply handed back.'),
};

export const ruleNotes = () => Object.values(RULES).map(({ note, status }) => ({ note, status }));

// Flat values for one game, stored inside the game so that editing this file never alters a game in progress.
export function configFor(players, overrides = {}) {
  const c = Object.fromEntries(Object.entries(RULES).map(([k, r]) => [k, structuredClone(r.value)]));
  for (const k of ['superPacs', 'candidateCount', 'goals']) c[k] = c[k][players];
  return Object.assign(c, overrides);
}
