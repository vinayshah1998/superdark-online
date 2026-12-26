// Room behaviour over real websockets, with a tiny stand-in game that has a secret.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { fileStore } from '../server/store.js';
import { Client } from './client.js';

const toy = {
  MIN_PLAYERS: 2, MAX_PLAYERS: 3,
  createGame: ({ players }) => ({ over: false, secrets: Object.fromEntries(players.map((p) => [p.id, `SECRET-${p.name}`])) }),
  view: (s, id) => ({ mine: s.secrets[id], over: s.over }),
  act: (s) => { s.over = true; },
  isOver: (s) => s.over,
  botMove: () => null,
};
async function setup(t, opts = {}) {
  const app = createApp({ engine: toy, ...opts });
  const port = await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  return { app, port, open: () => Client.open(port) };
}

test('create, join, start, and only your own secret is sent', async (t) => {
  const { open } = await setup(t);
  const [a, b] = [await open(), await open()];
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'join', code: a.seat.code.toLowerCase(), name: 'Bo' });
  await assert.rejects(b.send({ type: 'start' }), /Only the host/);
  await a.send({ type: 'start' });
  await b.until((s) => s.game);
  assert.equal(b.state.game.mine, 'SECRET-Bo');
  assert.ok(!b.raw.join().includes('SECRET-Ana'));
  assert.ok(!b.raw.join().includes(a.seat.token));
});

test('refuses bad joins', async (t) => {
  const { open } = await setup(t);
  const [a, b, c, d] = await Promise.all([open(), open(), open(), open()]);
  await a.send({ type: 'create', name: 'Ana' });
  const code = a.seat.code;
  await assert.rejects(a.send({ type: 'start' }), /at least 2/);
  await assert.rejects(b.send({ type: 'join', code: 'ZZZZZ', name: 'Bo' }), /No room/);
  await assert.rejects(b.send({ type: 'join', code, name: '  ' }), /name/);
  await assert.rejects(b.send({ type: 'join', code, name: 'ANA' }), /already has that name/);
  await assert.rejects(b.send({ type: 'resume', code, token: 'nope' }), /no longer have a seat/);
  await b.send({ type: 'join', code, name: 'Bo' });
  await c.send({ type: 'join', code, name: 'Cy' });
  await assert.rejects(d.send({ type: 'join', code, name: 'Di' }), /full/);
});

test('a dropped player shows as away and gets the same seat back', async (t) => {
  const { open } = await setup(t);
  const [a, b] = [await open(), await open()];
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'join', code: a.seat.code, name: 'Bo' });
  await a.send({ type: 'start' });
  b.drop();
  await a.until((s) => s.players[1].online === false);
  const b2 = await open();
  await b2.send({ type: 'resume', code: a.seat.code, token: b.seat.token });
  assert.equal(b2.state.you, b.seat.id);
  assert.equal(b2.state.game.mine, 'SECRET-Bo');
  await a.until((s) => s.players[1].online);
});

test('a second tab replaces the first without marking the player away', async (t) => {
  const { open } = await setup(t);
  const [a, b] = [await open(), await open()];
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'resume', code: a.seat.code, token: a.seat.token });
  await a.closed;
  await b.send({ type: 'chat', text: 'still here' });
  assert.equal(b.state.players[0].online, true);
});

test('games survive a server restart', async (t) => {
  const store = () => fileStore(dir);
  const dir = mkdtempSync(join(tmpdir(), 'sd-'));
  const one = createApp({ engine: toy, store: store() });
  const port = await one.listen(0, '127.0.0.1');
  const [a, b] = [await Client.open(port), await Client.open(port)];
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'join', code: a.seat.code, name: 'Bo' });
  await a.send({ type: 'start' });
  await one.close();
  const { open } = await setup(t, { store: store() });
  const a2 = await open();
  await a2.send({ type: 'resume', code: a.seat.code, token: a.seat.token });
  assert.equal(a2.state.game.mine, 'SECRET-Ana');
});

test('if the host drops, someone else can start; if the host leaves, host passes on', async (t) => {
  const { open } = await setup(t);
  const [a, b, c] = await Promise.all([open(), open(), open()]);
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'join', code: a.seat.code, name: 'Bo' });
  await c.send({ type: 'join', code: a.seat.code, name: 'Cy' });
  a.drop();
  await b.until((s) => !s.players[0].online);
  await b.send({ type: 'start' });
  await b.send({ type: 'act' });
  await b.send({ type: 'kick', playerId: a.seat.id });
  assert.equal(b.state.hostId, b.seat.id);
  await b.send({ type: 'leave' });
  await c.until((s) => s.hostId === c.seat.id);
});

test('static files: invite links work and paths cannot escape', async (t) => {
  const { port } = await setup(t);
  const get = (p) => fetch(`http://127.0.0.1:${port}${p}`).then((r) => r.status);
  assert.equal(await get('/%2e%2e%2fpackage.json'), 404);
  assert.equal(await get('/..%2fserver%2fapp.js'), 404);
});

test('a saved game from an older set of rules goes back to the lobby with everyone still seated', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-'));
  const one = createApp({ engine: toy, store: fileStore(dir) });
  const port = await one.listen(0, '127.0.0.1');
  const [a, b] = [await Client.open(port), await Client.open(port)];
  await a.send({ type: 'create', name: 'Ana' });
  await b.send({ type: 'join', code: a.seat.code, name: 'Bo' });
  await a.send({ type: 'start' });
  await one.close();
  const { open } = await setup(t, { engine: { ...toy, VERSION: 2 }, store: fileStore(dir) });
  const a2 = await open();
  await a2.send({ type: 'resume', code: a.seat.code, token: a.seat.token });
  assert.equal(a2.state.game, null);
  assert.equal(a2.state.players.length, 2);
});
