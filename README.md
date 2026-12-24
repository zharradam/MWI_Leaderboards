# MWI Leaderboards

Tracks XP gained per player on Milky Way Idle leaderboards and charts it. Everything runs on Cloudflare's free plan.
XP comes from the community [socko's Leaderboard Tracker](https://sockosnewcombattracker.pages.dev/): its
`xp-gains.json` (every top-1000 player's total XP per skill) is republished about once a day, and the "Import XP"
GitHub Actions workflow copies each new one into D1 (`scraper/import-xp.mjs`), so the chart is daily. The old
game-connected scraper (`scraper/index.js`) is stopped, with no cron in `scraper/wrangler.toml`: the game banned its
account for automated market requests. Its per-minute data up to 26 Nov 2026 stays until it ages out.

The same scraper does run against the game's **test server**, as a second Worker, `mwi-scraper-test` (`[env.test]` in
`scraper/wrangler.toml`). Every 10 minutes it reads the test server's standard leaderboards (never the market) and
saves them as the "Test Server" board, which gets 24h and 3d ranges on the chart.

A Market tab lists +0 prices of items trading at 50M or more, with each item's break-even price to craft. It needs no
backend: the browser loads `trends.json` from the community [MWI Market Observatory](https://star-in-a-galaxy.github.io/mwi-market-observatory/),
an archive of the game's public price file, and works the numbers out in `public/market.js`. The same prices drive a
Crafting tab (profit from catalysts, level 100 materials and Constellation keys made of bought inputs). A Transmute tab (`public/transmute.js`) works out what
to craft and transmute for Butter of Proficiency, Branch of Insight and Thread of Expertise, and every material that
takes, for Iron Cow players. A Gathering tab (`public/gathering.js`) compares XP per hour across the Milking, Foraging and
Woodcutting tiers for the gear, teas and buffs you pick. It starts from `public/character.json`, a Toolasha "Milkonomy" export without
the name; pasting a newer export on the page overrides it in that browser.

Recipes and transmute tables are in `public/recipes.json`, `public/transmute.json` and `public/gathering.json`. After a game update, refresh them
with `node scraper/update-recipes.mjs`, which reads the public copy of the game data kept by the community
[Milkonomy](https://github.com/Polokikiki/Milkonomy) calculator (nothing logs into the game).

```
Cloudflare Worker (cron, 10 min)          Cloudflare Pages (pages.dev)
scraper/index.js  ----writes---->  D1  <----reads----  functions/api/[[route]].js
 test server WebSocket        (schema.sql)             /api/types, /categories, /xp
                                                       public/index.html
```

## One-time setup

`npx wrangler login`, then:

1. `npx wrangler d1 create mwi-leaderboards` → paste the `database_id` into `wrangler.toml` and `scraper/wrangler.toml`
2. `npm run db:init`
3. `npx wrangler pages project create mwi-leaderboards --production-branch main`, then `npm run deploy`
4. `npm run deploy:scraper-test`, then give the scraper its three secrets (see below)

Pushing to `main` redeploys the site through GitHub Actions (secrets `CLOUDFLARE_API_TOKEN` with Pages + D1 edit, and
`CLOUDFLARE_ACCOUNT_ID`). The scraper is deployed by hand with `npm run deploy:scraper-test`. Don't run
`npm run deploy:scraper`: that is the stopped live-server Worker.

## Scraper secrets, and when scraping breaks

The scraper logs in as a test-server account (the game disconnects an account's other sessions on each poll, so that
character gets kicked every 10 minutes if you play on it). Its secrets are `MWI_ACCESS_TOKEN`, `MWI_HASH` and `MWI_CHARACTER_ID`. The game
version is read from the game's web client on every run, so game updates need no change here.

If the login expires, the status pill on the site turns red. In a browser logged
in to that account on test.milkywayidle.com: DevTools → Network → Socket → the `wss://api-test.milkywayidle.com/ws?...` request has the hash and
character ID in its URL. The `accessToken` cookie belongs to
`api-test.milkywayidle.com`; open that address in a tab to see it under Application → Cookies. `MWI_HASH` can be any random
20 characters.

Update a value in the Cloudflare dashboard (Workers → `mwi-scraper-test` → Settings → Variables and Secrets), or with
`npx wrangler secret put MWI_ACCESS_TOKEN --config scraper/wrangler.toml --env test`. Run logs are under the Worker's Logs tab.

## Local dev

`npm install`, `npx wrangler d1 execute mwi-leaderboards --local --file=schema.sql`, `npm run dev`. Tests: `npm test`.

To run the scraper locally, put the three secrets in `scraper/.dev.vars`, then in `scraper/` run
`npx wrangler dev --env test --test-scheduled --persist-to ../.wrangler/state` and open `http://localhost:8787/__scheduled`.
