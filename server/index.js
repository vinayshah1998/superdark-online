import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { fileStore } from './store.js';
import * as engine from './engine.js';

const dir = process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url));
const app = createApp({ engine, store: fileStore(dir) });
const port = await app.listen(Number(process.env.PORT ?? 3000));
console.log(`\nSuperdark is running.\n  This computer:  http://localhost:${port}`);
for (const list of Object.values(networkInterfaces())) for (const a of list)
  if (a.family === 'IPv4' && !a.internal) console.log(`  Same Wi-Fi:     http://${a.address}:${port}`);
console.log('\nPress Ctrl+C to stop. Games are saved and resume when you start it again.\n');
