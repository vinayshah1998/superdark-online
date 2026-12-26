// Rooms, seats, reconnection and message handling. Knows nothing about the game's
// rules: it only calls the engine interface below.
//
//   engine.MIN_PLAYERS / MAX_PLAYERS
//   engine.createGame({ players: [{id, name}], rng })  -> state (plain JSON)
//   engine.act(state, playerId, action, now)           -> mutates state, throws RuleError
//   engine.view(state, playerId)                       -> only what that player may know
//   engine.VERSION                                     -> saved as state.v; older saved games are dropped
//   engine.isOver(state)                               -> boolean
//   engine.botMove(view)                               -> action (optional)
// Uses only Web Crypto, so the same file runs on the server and in the solo page.
const { crypto } = globalThis;
const randomInt = (n) => Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * n);

export class UserError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels: no accidental words, no 0/O or 1/I
const BOT_NAMES = ['Bolt (bot)', 'Cog (bot)', 'Dot (bot)', 'Fuse (bot)', 'Gizmo (bot)', 'Pixel (bot)', 'Rivet (bot)', 'Widget (bot)'];
const CHAT_LIMIT = 300;
const IDLE_MS = 12 * 60 * 60 * 1000;

const id = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const sameToken = (a, b) => {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length; // looks at every character, so timing says nothing about where they differ
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
export const cryptoRng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

function cleanName(raw) {
  const name = String(raw ?? '').normalize('NFC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim();
  const short = [...name].slice(0, 16).join('');
  if (!short) throw new UserError('bad_name', 'Enter a name first.');
  return short;
}

export class Rooms {
  constructor(engine, { rng = cryptoRng, store = null, now = Date.now, botDelay = 900 } = {}) {
    this.engine = engine; this.rng = rng; this.store = store; this.now = now; this.botDelay = botDelay;
    this.rooms = new Map();
    for (const saved of store?.loadAll() ?? []) {
      if (saved.game && saved.game.v !== engine.VERSION) saved.game = null; // from an older set of rules: back to the lobby
      this.rooms.set(saved.code, { ...saved, sockets: new Map() });
    }
  }

  create(name) {
    let code;
    do code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (this.rooms.has(code));
    const room = { code, players: [], hostId: null, game: null, chat: [], round: 0, touched: this.now(), sockets: new Map() };
    this.rooms.set(code, room);
    const seat = this.join(code, name);
    room.hostId = seat.id;
    this.changed(room);
    return seat;
  }

  get(code) {
    const room = this.rooms.get(String(code ?? '').toUpperCase().trim());
    if (!room) throw new UserError('no_room', 'No room has that code. Check it with whoever invited you.');
    return room;
  }

  join(code, rawName) {
    const room = this.get(code);
    const name = cleanName(rawName);
    if (room.game && !this.engine.isOver(room.game)) throw new UserError('in_progress', 'That game has already started. You can join once it ends.');
    if (room.players.length >= this.engine.MAX_PLAYERS) throw new UserError('full', 'That room is full.');
    if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new UserError('name_taken', 'Someone in that room already has that name.');
    const player = { id: id(6), token: id(24), name };
    room.players.push(player);
    this.changed(room);
    return { code: room.code, id: player.id, token: player.token };
  }

  // Attach a live connection to a seat. A newer connection replaces an older one.
  attach(code, token, socket) {
    const room = this.get(code);
    const player = room.players.find((p) => sameToken(p.token, token));
    if (!player) throw new UserError('no_seat', 'You no longer have a seat in this room.');
    const old = room.sockets.get(player.id);
    if (old && old !== socket) old.replaced?.();
    room.sockets.set(player.id, socket);
    this.changed(room);
    return { room, playerId: player.id };
  }

  detach(room, playerId, socket) {
    if (room.sockets.get(playerId) !== socket) return;
    room.sockets.delete(playerId);
    this.changed(room);
  }

  handle(room, playerId, msg) {
    if (!room.players.some((p) => p.id === playerId)) throw new UserError('no_seat', 'You no longer have a seat in this room.');
    const hostOnly = () => {
      // If the host is away, anyone still here may run the lobby so nobody is stuck.
      if (playerId !== room.hostId && room.sockets.has(room.hostId)) throw new UserError('not_host', 'Only the host can do that.');
    };
    const live = room.game && !this.engine.isOver(room.game);
    switch (msg.type) {
      case 'start': {
        hostOnly();
        if (live) throw new UserError('in_progress', 'The game is already running.');
        const n = room.players.length;
        if (n < this.engine.MIN_PLAYERS) throw new UserError('too_few', `You need at least ${this.engine.MIN_PLAYERS} players.`);
        room.game = this.engine.createGame({ players: room.players.map(({ id, name }) => ({ id, name })), rng: this.rng });
        room.round++;
        break;
      }
      case 'lobby':
        hostOnly();
        if (live) throw new UserError('in_progress', 'Finish the game first.');
        room.game = null;
        break;
      case 'end':
        hostOnly();
        room.game = null;
        break;
      case 'addBot': {
        hostOnly();
        if (live) throw new UserError('in_progress', 'Seats are locked while a game is running.');
        if (room.players.length >= this.engine.MAX_PLAYERS) throw new UserError('full', 'The room is full.');
        const name = BOT_NAMES.find((b) => !room.players.some((p) => p.name === b));
        room.players.push({ id: id(6), token: id(24), name, bot: true });
        break;
      }
      case 'leave':
      case 'kick': {
        const target = msg.type === 'leave' ? playerId : msg.playerId;
        if (msg.type === 'kick') hostOnly();
        if (live) throw new UserError('in_progress', 'Seats are locked while a game is running.');
        room.players = room.players.filter((p) => p.id !== target);
        room.sockets.get(target)?.removed?.();
        room.sockets.delete(target);
        const human = room.players.find((p) => !p.bot);
        if (!human) { this.drop(room); return; }
        if (room.hostId === target) room.hostId = human.id;
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').replace(/[\p{Cc}]/gu, ' ').trim().slice(0, CHAT_LIMIT);
        if (!text) return;
        room.chat.push({ n: (room.chat.at(-1)?.n ?? 0) + 1, from: playerId, name: room.players.find((p) => p.id === playerId).name, text });
        if (room.chat.length > 200) room.chat.shift();
        break;
      }
      case 'act':
        if (!room.game) throw new UserError('no_game', 'The game has not started.');
        this.engine.act(room.game, playerId, msg.action ?? {}, this.now());
        break;
      default:
        throw new UserError('bad_message', 'Unknown request.');
    }
    this.changed(room);
  }

  // The only thing ever sent to a client: built separately for each player.
  snapshot(room, playerId) {
    return {
      type: 'state', now: this.now(),
      code: room.code, you: playerId, hostId: room.hostId, round: room.round,
      min: this.engine.MIN_PLAYERS, max: this.engine.MAX_PLAYERS,
      players: room.players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, online: !!p.bot || room.sockets.has(p.id) })),
      chat: room.chat, notes: this.engine.notes ?? [],
      game: room.game ? this.engine.view(room.game, playerId) : null,
    };
  }

  changed(room) {
    room.touched = this.now();
    this.store?.save(room);
    for (const [pid, socket] of room.sockets) socket.send(this.snapshot(room, pid));
    this.wakeBots(room);
  }

  // Computer players act one at a time, on the same view a person in that seat would get.
  wakeBots(room) {
    if (room.botTimer || !room.sockets.size || !room.game || this.engine.isOver(room.game)) return;
    const next = () => room.players.filter((p) => p.bot).map((p) => [p.id, this.engine.botMove(this.engine.view(room.game, p.id))]).find(([, m]) => m);
    if (!next()) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this.rooms.get(room.code) !== room || !room.game || this.engine.isOver(room.game)) return;
      const move = next();
      if (move) { this.engine.act(room.game, ...move, this.now()); this.changed(room); }
    }, this.botDelay);
    room.botTimer.unref?.();
  }

  drop(room) { this.rooms.delete(room.code); this.store?.remove(room.code); }

  sweep() {
    for (const room of this.rooms.values()) if (!room.sockets.size && this.now() - room.touched > IDLE_MS) this.drop(room);
  }
}
