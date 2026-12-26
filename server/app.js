import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms, UserError } from './rooms.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
};

export function createApp({ engine, rng, store, botDelay } = {}) {
  const rooms = new Rooms(engine, { rng, store, botDelay });

  const http = createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/healthz') { res.writeHead(200).end('ok'); return; }
      if (path === '/' || /^\/[a-z]{4}$/i.test(path)) path = '/index.html'; // /ABCD is an invite link
      const full = normalize(join(PUBLIC, path));
      if (!full.startsWith(PUBLIC + sep)) { res.writeHead(404).end('Not found'); return; }
      const body = await readFile(full);
      res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(404).end('Not found'); }
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 });
  wss.on('connection', (ws) => {
    let seat = null; // { room, playerId }
    let budget = 40, last = Date.now();
    ws.alive = true;
    const socket = {
      send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
      replaced: () => { seat = null; socket.send({ type: 'replaced' }); ws.close(4001); },
      removed: () => { seat = null; socket.send({ type: 'removed' }); },
    };
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => { if (seat) rooms.detach(seat.room, seat.playerId, socket); });
    ws.on('message', (raw) => {
      ws.alive = true;
      let msg;
      try {
        const now = Date.now();
        budget = Math.min(40, budget + (now - last) / 100); last = now;
        if (--budget < 0) throw new UserError('slow_down', 'Too many requests. Wait a moment.');
        try { msg = JSON.parse(raw); } catch { throw new UserError('bad_message', 'Unreadable request.'); }
        if (!msg || typeof msg !== 'object') throw new UserError('bad_message', 'Unreadable request.');
        if (msg.type === 'ping') return socket.send({ type: 'pong' });
        if (['create', 'join', 'resume'].includes(msg.type)) {
          if (seat) { rooms.detach(seat.room, seat.playerId, socket); seat = null; }
          const cred = msg.type === 'create' ? rooms.create(msg.name)
            : msg.type === 'join' ? rooms.join(msg.code, msg.name)
            : { code: msg.code, token: msg.token };
          if (msg.type !== 'resume') socket.send({ type: 'seated', ...cred });
          seat = rooms.attach(cred.code, cred.token, socket);
        } else {
          if (!seat) throw new UserError('no_seat', 'Join a room first.');
          rooms.handle(seat.room, seat.playerId, msg);
        }
        if (msg.ref) socket.send({ type: 'ok', ref: msg.ref });
      } catch (e) {
        const known = e instanceof UserError || e.name === 'RuleError';
        if (!known) console.error(e);
        socket.send({ type: 'error', ref: msg?.ref, code: known ? e.code : 'internal', message: known ? e.message : 'Something went wrong on the server.' });
      }
    });
  });

  // Notice phones that vanished without closing the connection.
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    rooms.sweep();
  }, 15000);
  beat.unref();

  return {
    rooms, http,
    listen: (port = 0, host) => new Promise((ok, no) => { http.once('error', no); http.listen(port, host, () => ok(http.address().port)); }),
    close: () => new Promise((ok) => { clearInterval(beat); for (const c of wss.clients) c.terminate(); wss.close(); http.close(ok); http.closeAllConnections(); }),
  };
}
