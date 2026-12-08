# Cémultix

Multiplayer French word-proximity game, live at https://cemultix.games.

- `frontend/index.html`: the whole site (HTML, CSS, JS). Cloudflare Pages project `cemultix`.
- `worker/src/index.js`: API routes. `worker/src/room.js`: multiplayer rooms (Durable Object). Worker `cemantix-api`.
- Data: KV `CEMANTIX_KV` (word lists, neighbors, daily word), D1 `cemantix-db` (solo scores).
- `pipeline/`: builds the word data. Only needed to change words.

## Deploying

Push to `main`. `.github/workflows/deploy.yml` deploys both the Worker and the site.
Do not edit in the Cloudflare dashboard or run manual deploys, or GitHub and prod drift apart.

## Local

`npm --prefix worker run seed` once (fake data, secret word `maison`), then the `api` and `site`
servers from `.claude/launch.json`. Details in `GUIDE.txt`. Open bugs in `BUGS.md`.
