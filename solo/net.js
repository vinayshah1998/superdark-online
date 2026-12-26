// Stands in for the server connection: the same rooms and rules, run inside this page
// for one person against computer players. Everything stays in this browser.
import { Rooms } from './server/rooms.js';
import * as engine from './server/engine.js';

export const solo = true;
const KEY = 'superdark-solo';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (v) => { try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* not saved */ } };

export function connect({ onState, onStatus, onSeatLost }) {
  const store = {
    loadAll: () => { const r = read(); return r ? [r] : []; },
    save: ({ sockets, botTimer, ...room }) => write(room),
    remove: () => write(null),
  };
  const rooms = new Rooms(engine, { store, botDelay: 650 });
  let seat = null;
  const socket = { send: (m) => queueMicrotask(() => { if (seat) onState(structuredClone(m)); }), removed: () => { seat = null; queueMicrotask(() => onSeatLost('Game cleared.')); } };
  const sit = (code, token) => { seat = {}; seat = rooms.attach(code, token, socket); };

  async function request(msg) {
    if (msg.type !== 'create') return rooms.handle(seat.room, seat.playerId, msg);
    const cred = rooms.create(msg.name);
    sit(cred.code, cred.token);
    for (let i = 1; i < engine.MIN_PLAYERS; i++) rooms.handle(seat.room, seat.playerId, { type: 'addBot' });
  }
  const saved = [...rooms.rooms.values()][0];
  queueMicrotask(() => {
    onStatus('online');
    if (saved) sit(saved.code, saved.players.find((p) => !p.bot).token);
  });
  return { request, forget() {}, takeBack() {}, seat: null };
}
