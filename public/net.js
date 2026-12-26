// Connection to the server: requests with replies, automatic reconnect, saved seat.
export const solo = false;
const KEY = 'superdark-seat';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (s) => { try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* private mode */ } };

export function connect({ onState, onStatus, onSeatLost }) {
  let ws, seat = read(), ref = 0, tries = 0, timer, stopped = false, lastHeard = 0;
  const pending = new Map();

  function open() {
    clearTimeout(timer);
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    const mine = ws;
    ws.onopen = async () => {
      lastHeard = Date.now();
      if (seat) {
        try { await request({ type: 'resume', code: seat.code, token: seat.token }); }
        catch (e) {
          if (e.code === 'offline') return;
          forget(); onSeatLost(e.message);
        }
      }
      tries = 0; onStatus('online');
    };
    ws.onmessage = (ev) => {
      lastHeard = Date.now();
      const m = JSON.parse(ev.data);
      if (m.type === 'seated') { seat = { code: m.code, token: m.token }; write(seat); }
      else if (m.type === 'state') onState(m);
      else if (m.type === 'removed') { forget(); onSeatLost('You are no longer in that room.'); }
      else if (m.type === 'replaced') { stopped = true; onStatus('replaced'); }
      const p = pending.get(m.ref);
      if (p) { pending.delete(m.ref); m.type === 'error' ? p.no(Object.assign(new Error(m.message), { code: m.code })) : p.ok(); }
    };
    ws.onclose = () => {
      if (mine !== ws) return;
      for (const p of pending.values()) p.no(Object.assign(new Error('Connection lost. Reconnecting now.'), { code: 'offline' }));
      pending.clear();
      if (stopped) return;
      onStatus('offline');
      timer = setTimeout(open, Math.min(8000, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    };
  }
  function request(msg) {
    return new Promise((ok, no) => {
      if (ws?.readyState !== WebSocket.OPEN) return no(Object.assign(new Error('You are offline. Reconnecting now.'), { code: 'offline' }));
      pending.set(++ref, { ok, no });
      ws.send(JSON.stringify({ ...msg, ref }));
    });
  }
  function forget() { seat = null; write(null); }

  // Phones suspend sockets in the background: check as soon as the page is visible again.
  const wake = () => {
    if (document.hidden || stopped) return;
    if (ws.readyState > 1) { tries = 0; open(); return; }
    if (ws.readyState === 1) {
      const asked = Date.now();
      ws.send('{"type":"ping"}');
      setTimeout(() => { if (lastHeard < asked && ws.readyState === 1) ws.close(); }, 2500);
    }
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  setInterval(wake, 20000);
  open();
  return { request, forget, takeBack: () => { stopped = false; open(); }, get seat() { return seat; } };
}
