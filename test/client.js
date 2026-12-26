// A real websocket player for tests and simulations.
import WebSocket from 'ws';

export class Client {
  static async open(port) {
    const c = new Client();
    c.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    c.raw = []; c.refs = new Map(); c.waiters = new Set(); c.n = 0; c.state = null;
    c.closed = new Promise((r) => c.ws.on('close', r));
    c.ws.on('message', (d) => {
      c.raw.push(String(d));
      const m = JSON.parse(d);
      if (m.type === 'state') { c.state = m; for (const w of [...c.waiters]) if (w.test(m)) { c.waiters.delete(w); w.ok(m); } }
      if (m.type === 'seated') c.seat = m;
      const p = c.refs.get(m.ref);
      if (p) { c.refs.delete(m.ref); m.type === 'error' ? p.no(Object.assign(new Error(m.message), { code: m.code })) : p.ok(); }
    });
    await new Promise((ok, no) => { c.ws.on('open', ok); c.ws.on('error', no); });
    return c;
  }
  send(msg) {
    const ref = ++this.n;
    return new Promise((ok, no) => { this.refs.set(ref, { ok, no }); this.ws.send(JSON.stringify({ ...msg, ref })); });
  }
  until(test, ms = 5000) {
    if (this.state && test(this.state)) return Promise.resolve(this.state);
    return new Promise((ok, no) => {
      const w = { test, ok: (m) => { clearTimeout(timer); ok(m); } };
      const timer = setTimeout(() => { this.waiters.delete(w); no(new Error('Timed out waiting for state')); }, ms);
      this.waiters.add(w);
    });
  }
  drop() { this.ws.terminate(); }
}
