// Saves each room to a small JSON file so a server restart does not end a game.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function fileStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (code) => join(dir, `${code}.json`);
  return {
    loadAll() {
      const out = [];
      for (const f of readdirSync(dir)) {
        if (!/^[A-Z]{4}\.json$/.test(f)) continue;
        try { out.push(JSON.parse(readFileSync(join(dir, f), 'utf8'))); }
        catch (e) { console.error(`Skipping unreadable room file ${f}: ${e.message}`); }
      }
      return out;
    },
    save({ sockets, botTimer, ...room }) {
      const tmp = `${file(room.code)}.tmp`;
      writeFileSync(tmp, JSON.stringify(room), { mode: 0o600 });
      renameSync(tmp, file(room.code));
    },
    remove(code) { rmSync(file(code), { force: true }); },
  };
}
