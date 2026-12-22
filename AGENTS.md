# For coding agents

Kill map shows where a Valorant player gets kills and dies on every map. The person you are working with may not be a
programmer: explain in plain words, run the commands for them, and show them the result.

## Run and check

- `npm start` runs the site at http://localhost:4330 with made-up matches. It keeps running, so start it in the background.
  Look up any name, such as `Player#NA1`; a name containing "nobody" is not found. `PORT` changes the port.
- `npm test` runs every test. Run it before calling anything done, and add a test when you change how a number is worked out.
- There is nothing to install. Node 22 or newer is enough; `npm start` fetches Wrangler by itself.
- For a visible change, open the page and look: a wide and a phone-sized window, the map flat and in 3D.

## Whose copy is this?

Check `git remote -v`.

- **A fork:** the person can change anything they like, design included. Work on a branch and push to their fork.
- **A change meant for `tuhusr/kill-map`:** follow `DESIGN.md` and `PRODUCT.md`, keep it to one subject, and open a pull
  request that says what changed and how it was checked. Ask the person before opening it.

## Always

- **Never commit a key.** Keys go only in `.dev.vars`, which Git ignores. Have the person type their key in themselves;
  never print it or put it in code, a test, a log or a pull request.
- **Never commit real players' matches.** Tests and samples use made-up ones (`tools/sample-server.mjs`).
- `npm run deploy` publishes to the internet. Run it only when the person asks, and never from a fork that still has the
  original `database_id`.
- Do not add game files, models or artwork taken from Valorant. The minimaps are the only exception.

## How the code works

Plain HTML, CSS and JavaScript with no packages and no build step. The file list is in `README.md`. What is easy to break:

- **Every number follows the filters.** They all come from `select()` in `public/select.js`. Never count from the
  unfiltered matches.
- **Positions swap axes.** The game's `y` gives the picture's `x`. Use `toMap` in `public/geometry.js`; do not redo the sum.
- **Saved matches have a version.** After changing a rule in `src/extract.js`, raise `EXTRACT_VERSION`, or old matches keep
  the old numbers. A minus means the copy has no shot data, so the match is fetched again.
- **One queue makes every HenrikDev request** (`src/puller.js`), because all visitors share 30 requests a minute. Never
  call HenrikDev from anywhere else.
- **Database changes are new files** in `migrations/`. Never edit one that exists.
- **`public/areas.json` is generated.** `npm run maps` makes it again; do not edit it by hand.
- **Colors are written twice:** in `public/style.css`, and in `public/board.js`, `public/model.js` and `public/heat.js`. Change them together.
- **Motion is never cut back for speed.** Only the Reduce Motion setting turns it off.

## Putting your own version online

This needs the person's own Cloudflare account and HenrikDev key. They sign in and type the key themselves.

1. In `wrangler.jsonc`, change `name` to a new one.
2. `npx wrangler@4.85.0 login`
3. `npx wrangler@4.85.0 d1 create kill-map-db`, then put the `database_id` it prints in `wrangler.jsonc`.
4. `npx wrangler@4.85.0 d1 migrations apply kill-map-db --remote`
5. `npm run deploy`
6. `npx wrangler@4.85.0 secret put HENRIK_API_KEY`

Leave the changes to `wrangler.jsonc` out of pull requests to `tuhusr/kill-map`. They would point the live site at the
wrong database.
