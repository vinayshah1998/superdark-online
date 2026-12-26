import { h, swap } from './dom.js';
import { connect, solo } from './net.js';
import { renderGame, howToPlay } from './game.js';

const $ = (id) => document.getElementById(id);
const screen = $('screen'), banner = $('banner'), toastEl = $('toast'), sheet = $('sheet');
let state = null, status = 'connecting', busy = false, toastTimer, seenChat = 0, chatOpen = false, clock = 0;

const invited = /^\/([a-z]{4})$/i.exec(location.pathname)?.[1]?.toUpperCase() ?? '';
const savedName = () => { try { return localStorage.getItem('superdark-name') ?? ''; } catch { return ''; } };

export function toast(text) {
  toastEl.textContent = text; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4500);
}

const net = connect({
  onState(s) {
    const fresh = !state || state.code !== s.code;
    state = s; clock = s.now - Date.now();
    if (fresh) { seenChat = s.chat.at(-1)?.n ?? 0; if (!solo) history.replaceState(null, '', `/${s.code}`); }
    render();
  },
  onStatus(s) { status = s; renderBanner(); if (!state) render(); },
  onSeatLost(message) { state = null; if (!solo) history.replaceState(null, '', '/'); closeSheet(); render(); toast(message); },
});

async function send(msg) {
  if (busy) return false;
  busy = true; document.body.classList.add('busy');
  try { await net.request(msg); return true; }
  catch (e) { toast(e.message); return false; }
  finally { busy = false; document.body.classList.remove('busy'); }
}
const act = (action) => send({ type: 'act', action });

export function openSheet(title, ...body) {
  swap(sheet, h('.sheet-head', h('h2', title), h('button.icon', { onclick: closeSheet, 'aria-label': 'Close' }, '✕')), h('.sheet-body', body));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
export function closeSheet() { chatOpen = false; if (sheet.open) sheet.close(); }
sheet.addEventListener('close', () => { chatOpen = false; render(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

function renderBanner() {
  banner.hidden = status === 'online' || status === 'connecting';
  if (status === 'offline') swap(banner, 'Connection lost. Reconnecting. Your seat is saved.');
  if (status === 'replaced') swap(banner, 'This game is open in another tab. ', h('button', { onclick: () => net.takeBack() }, 'Play here instead'));
}

// Discussion clocks: any element with data-until counts down to that server time.
function tick() {
  for (const el of document.querySelectorAll('[data-until]')) {
    const left = Math.max(0, Math.ceil((el.dataset.until - Date.now() - clock) / 1000));
    el.textContent = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Time to decide';
  }
}
setInterval(tick, 500);

let homeDrawn = false;
function render() {
  document.body.dataset.view = !state ? 'home' : state.game ? 'game' : 'lobby';
  if (!state) { if (!homeDrawn) { homeDrawn = true; home(); } return; }
  homeDrawn = false;
  if (chatOpen) drawChat();
  const ctx = { state, act, send, toast, openSheet, closeSheet, sheetOpen: () => sheet.open, solo, render, me: state.you, isHost: canHost(), topbar: topbar() };
  if (state.game) swap(screen, renderGame(ctx)); else swap(screen, lobby());
  tick();
}

function canHost() {
  return state.you === state.hostId || !state.players.find((p) => p.id === state.hostId)?.online;
}

function home() {
  const net2 = net.seat; // a saved seat is being resumed: show that rather than an empty form
  if (net2 && status !== 'online') { homeDrawn = false; swap(screen, h('.home', wordmark(), h('p.lede', `Getting you back into room ${net2.code}…`))); return; }
  const name = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', placeholder: 'What friends call you', value: savedName() || (solo ? 'Player' : ''), required: true });
  const code = h('input.code', { id: 'code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCD', value: invited });
  const go = async (msg) => {
    if (!name.value.trim()) { name.focus(); toast('Enter your name first.'); return; }
    try { localStorage.setItem('superdark-name', name.value.trim()); } catch { /* fine */ }
    await send({ ...msg, name: name.value });
  };
  swap(screen, h('.home',
    wordmark(),
    solo && h('p.lede', 'You against computer players, on this device.'),
    !solo && h('p.lede', invited ? `You are invited to room ${invited}.` : 'Fund the candidates. Find out who is buying them. For 5 to 8 players, each on their own screen.'),
    h('form', { onsubmit: (e) => { e.preventDefault(); go(!solo && code.value.trim() ? { type: 'join', code: code.value } : { type: 'create' }); } },
      h('label', { for: 'name' }, 'Your name'), name,
      !solo && [h('label', { for: 'code' }, 'Room code'),
      h('.row', code, h('button.primary', { type: 'button', onclick: () => code.value.trim() ? go({ type: 'join', code: code.value }) : (code.focus(), toast('Enter the four-letter room code.')) }, 'Join room')),
      h('.or', 'or'),
      h('button', { type: 'button', onclick: () => go({ type: 'create' }) }, 'Start a new room')],
      solo && h('button.primary.big', 'Set up a game')),
    h('button.link', { onclick: () => openSheet('How to play', howToPlay(state)) }, 'How to play')));
  (savedName() && !solo ? code : name).focus({ preventScroll: true });
}
const wordmark = () => h('h1.wordmark', { 'aria-label': 'Superdark' }, h('span', 'super'), h('span.dark', 'dark'));

function topbar() {
  const unread = (state.chat.at(-1)?.n ?? 0) - seenChat;
  return h('header.topbar',
    !solo && h('button.roomcode', { onclick: share, 'data-key': 'share', title: 'Copy invite link' }, h('small', 'Room'), state.code),
    h('.spacer'),
    h('button.icon', { onclick: () => openSheet('How to play', howToPlay(state)), 'data-key': 'help', 'aria-label': 'How to play' }, '?'),
    !solo && h('button.icon.chatbtn', { onclick: openChat, 'data-key': 'chat', 'aria-label': unread > 0 ? `Chat, ${unread} new` : 'Chat' }, 'Chat', unread > 0 && !chatOpen && h('b.badge', String(unread))));
}

async function share() {
  const url = `${location.origin}/${state.code}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Superdark', text: `Join my Superdark room ${state.code}`, url }); return; }
    await navigator.clipboard.writeText(url); toast('Invite link copied.');
  } catch (e) { if (e.name !== 'AbortError') openSheet('Invite link', h('p', 'Send this to your friends:'), h('p.url', url)); }
}

function lobby() {
  const n = state.players.length, need = state.min - n, host = canHost();
  return h('.lobby', topbar(),
    !solo && h('section.invite', h('p', 'Friends join with this code'), h('.bigcode', state.code), h('button.primary', { onclick: share, 'data-key': 'copy' }, 'Share invite link')),
    h('section', h('h2', `Players, ${n} of ${state.max}`),
      h('ul.seats',
        state.players.map((p) => h('li', { class: p.online ? '' : 'away' }, h('span.dot'), h('span.name', p.name),
          h('small', [p.id === state.you && 'you', p.bot && 'computer', p.id === state.hostId && 'host', !p.online && 'away'].filter(Boolean).join(', ')),
          host && p.id !== state.you && h('button.link', { onclick: () => send({ type: 'kick', playerId: p.id }), 'aria-label': `Remove ${p.name}` }, 'Remove'))),
        Array.from({ length: Math.max(0, need) }, () => h('li.empty', 'Waiting for a player')))),
    host && n < state.max && h('section.bots', h('p', solo ? 'You can play with 5 to 8 in all.' : 'Short of people, or just trying it out?'), h('button', { onclick: () => send({ type: 'addBot' }), 'data-key': 'bot' }, 'Add a computer player')),
    state.notes.some((r) => r.status === 'placeholder') && h('p.standin', 'A few rules are stand-ins until the rulebook is checked. ', h('button.link', { onclick: () => openSheet('How to play', howToPlay(state)) }, 'See which')),
    h('.dock',
      host ? h('button.primary.big', { onclick: () => send({ type: 'start' }), disabled: need > 0, 'data-key': 'start' }, need > 0 ? `${need} more ${need === 1 ? 'player' : 'players'} needed` : `Start with ${n} players`)
        : h('p.wait', need > 0 ? `${need} more needed to start` : 'Waiting for the host to start'),
      h('button.link', { onclick: () => send({ type: 'leave' }) }, solo ? 'Start over' : 'Leave room')));
}

let chatList;
function openChat() {
  chatOpen = true;
  chatList = h('.chatlist', { 'aria-live': 'polite' });
  const input = h('input', { maxlength: 300, placeholder: 'Say something to everyone', 'aria-label': 'Message' });
  openSheet('Table talk', chatList, h('form.row', { onsubmit: async (e) => { e.preventDefault(); const text = input.value.trim(); if (text && await send({ type: 'chat', text })) { input.value = ''; input.focus(); } } }, input, h('button.primary', 'Send')));
  drawChat(); input.focus(); render();
}
function drawChat() {
  const have = Number(chatList.dataset.last ?? 0);
  for (const m of state.chat) if (m.n > have) chatList.append(h('p', { class: m.from === state.you ? 'mine' : '' }, h('b', m.name), ' ', m.text));
  if (!state.chat.length && !chatList.children.length) chatList.append(h('p.quiet', 'Everyone in the room can read this.'));
  chatList.dataset.last = seenChat = state.chat.at(-1)?.n ?? 0;
  chatList.scrollTop = chatList.scrollHeight;
}
render();
