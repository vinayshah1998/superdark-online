// Builds dist-solo/: a static page with the real rules and interface, for one person and bots.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url), out = new URL('dist-solo/', root);
cpSync(new URL('public/', root), out, { recursive: true });
cpSync(new URL('solo/net.js', root), new URL('net.js', out));
mkdirSync(new URL('server/', out), { recursive: true });
for (const f of ['rooms.js', 'engine.js', 'rules.js']) cpSync(new URL(`server/${f}`, root), new URL(`server/${f}`, out));
const page = new URL('index.html', out);
writeFileSync(page, readFileSync(page, 'utf8').replace('<title>Superdark</title>', `<title>Superdark solo test</title>
<meta name="claude:search" content="A hidden-team bluffing and deduction game for one person against computer players. Each round you give a money card to a candidate and work out who is secretly giving dark money. Dark poster look with round candidate portraits.">`));
