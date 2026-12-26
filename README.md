# Superdark online

Play the hidden-team donation game with 5 to 8 people, each on their own phone or computer. No accounts: one person starts a room and shares the link. Computer players can fill empty seats.

This is an unofficial fan version of the board game [Super Dark](https://www.kickstarter.com/projects/superdark/super-dark). It is not made or endorsed by the game's publisher. The people, portraits and wording here are original, and no images from the board game are included.

## Start it
You need Node 20 or newer. In this folder run:

    npm start

Open the address it prints. People on the same Wi-Fi use the "Same Wi-Fi" address, or the invite link from the lobby. To try it alone, start a room and add computer players.

`PORT` changes the port (default 3000). `DATA_DIR` changes where games in progress are saved (default `data/`).

## Put it online
The server must run somewhere everyone can reach. **Run one copy only**, because rooms live in that copy.

**Render, free plan.** [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/vinayshah1998/superdark-online)

Press the button, sign in and approve. `render.yaml` holds the settings, and Render gives you a web address to share. The free plan sleeps when nobody is using it, so the first visit after a quiet spell is slow to load. Games in progress are lost if it restarts.

**Railway.** Choose New Project, then Deploy from GitHub repo, and pick this one. `railway.json` and the `Dockerfile` do the rest. Then generate a domain under Settings, Networking. To keep games through restarts, add a volume mounted at `/data` and set `RAILWAY_RUN_UID=0`.

**Anywhere else.** Any host for Docker or Node apps with websockets works. It must pass `PORT`, and `/healthz` answers when the server is up.

## Correcting the rules
Every rulebook value is in `server/rules.js`, marked `confirmed`, `reported` (from a summary of the rules video) or `placeholder`. Change a `value`, set its status, run `npm test` and restart. A new candidate policy needs an entry in `candidates` there and, if it does something new, a case in `enact` in `server/engine.js`.

## Layout
- `server/engine.js` rules of play, and what each player may see
- `server/rooms.js` rooms, seats, reconnection
- `server/app.js` web server and websocket
- `public/` the interface
- `solo/` and `scripts/build-solo.mjs` a one-person page with no server (`node scripts/build-solo.mjs`)
- `test/` run with `npm install && npm test`

The Anton typeface is under the SIL Open Font License (`public/fonts/ANTON-LICENSE.txt`).
