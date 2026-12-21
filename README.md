# Kill map

See where a Valorant player gets kills and where they die on every map: flat or in 3D, with recaps and progress.

Live: https://kill-map.koomgaming.workers.dev

## Run it on your computer

You need [Node](https://nodejs.org) 22 or newer. No accounts and no keys.

```
npm start
```

Open http://localhost:4330 and look up any name, such as `Player#NA1`. The matches are made up.

For real matches, get your own free key from the [HenrikDev dashboard](https://api.henrikdev.xyz/dashboard/) and follow
the note in `.dev.vars`, a file that appears the first time you run it. It is never uploaded. Do not put a key anywhere else.

## Change something

1. Make a branch: `git checkout -b my-change`
2. Change it, and run `npm test`.
3. Push the branch and open a pull request.

Read [DESIGN.md](DESIGN.md) before changing how anything looks, and [PRODUCT.md](PRODUCT.md) for what the site is for.

| Where | What |
|---|---|
| `public/app.js` | the page: filters, lists, links |
| `public/select.js` | which fights the filters leave; every number on the map page comes from here |
| `public/recap.js`, `public/progress.js` | the stats |
| `public/board.js`, `camera.js`, `model.js` | the map, zooming and 3D |
| `public/relief.js` | builds the 3D level out of the minimap |
| `src/extract.js` | turns a match into kills, deaths and rounds |
| `src/puller.js`, `src/pull.js` | the queue that looks players up |
| `src/worker.js`, `src/store.js` | the server and its database |

## How it works

Every lookup goes through one queue, because all visitors share one rate limit. Each turn is one request, newest
visitors first. Matches are saved and not fetched again. A daily job refreshes the map and act lists and deletes players
nobody has looked up for 30 days.

If you change a rule in `src/extract.js`, raise `EXTRACT_VERSION`: saved matches are then worked out again from their
compact copies.

The 3D maps are built from the minimap. Outlines, objects and ramps are the map's own; heights are estimates, because no
source gives them. `npm run maps` fetches new maps and works out their named areas.

## Publishing

Only the owner can publish to the live site, with `npm run deploy`. It runs on its own Cloudflare Worker (`kill-map`) and
its own database (`kill-map-db`). It shares nothing with any other project, and must stay that way.

---

Kill map is not endorsed by Riot Games. Match data comes from HenrikDev, and map images from valorant-api.com.
