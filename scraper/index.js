// Cloudflare cron Worker (see wrangler.toml here): every minute it reads the total level board from
// Milky Way Idle and, only when that has changed, every other leaderboard too, storing a snapshot in D1,
// the database the site's /api reads. Polling each minute stamps snapshots within a minute of the game's
// own refresh (its messages carry no time), so XP/hour isn't skewed by the two schedules drifting apart.
// Secrets: MWI_ACCESS_TOKEN, MWI_HASH, MWI_CHARACTER_ID.
// The live-server Worker is stopped (its account was banned). `--env test` (mwi-scraper-test) reads the test server's
// standard boards every 10 minutes and saves them as type 'test_server'. It asks for leaderboards only, never the market.

// types: the game's leaderboard type -> the type its snapshots are saved as.
const SERVERS = {
  live: { host: 'api.milkywayidle.com', origin: 'https://www.milkywayidle.com', types: { standard: 'standard', ironcow: 'ironcow' } },
  test: { host: 'api-test.milkywayidle.com', origin: 'https://test.milkywayidle.com', types: { standard: 'test_server' } },
};
const server = env => SERVERS[env.MWI_SERVER ?? 'live'];
// Also available: task_points, labyrinth_depth, collection_points,
// bestiary_points, fame_points, guild (and types legacy_ironcow, steam_standard, steam_ironcow, guild).
const CATEGORIES = [
  'total_level', 'milking', 'foraging', 'woodcutting', 'cheesesmithing', 'crafting',
  'tailoring', 'cooking', 'brewing', 'alchemy', 'enhancing', 'stamina', 'intelligence',
  'attack', 'defense', 'melee', 'ranged', 'magic', 'labyrinth_points',
];
const RETENTION_DAYS = 30;
// The game's spam protection allows a burst of about 50 requests, then about one a second.
const PACE_MS = 500; // leaderboards fit in the burst
const FULL_DETAIL_DAYS = 3; // older snapshots are thinned to one per hour to fit D1's free 500 MB

export default {
  async scheduled(event, env) {
    const at = new Date().toISOString(); // one timestamp for the whole run
    // One connection at a time: the game disconnects the account's other sessions, so runs must not overlap.
    const last = await env.DB
      .prepare(`SELECT rows FROM snapshots WHERE type = ? AND category = 'total_level' ORDER BY fetched_at DESC LIMIT 1`)
      .bind(Object.values(server(env).types)[0]).first('rows');
    const boards = await fetchBoards(env, last);
    console.log(boards ? await save(env.DB, boards, at) : 'Unchanged, skipped');
  },
};

// Resolves [{ type, category, rows: JSON string of [[name, totalXp], ...] in rank order }] (points, on a points board),
// or null when the first board (total_level) still matches lastRows: the game hasn't refreshed.
async function fetchBoards(env, lastRows) {
  const { types } = server(env);
  const requests = Object.keys(types).flatMap(type => CATEGORIES.map(category =>
    ({ type: 'get_leaderboard', getLeaderboardData: { leaderboardType: type, leaderboardCategory: category } })));
  let unchanged = false;
  const replies = await askGame(env, requests, ['leaderboard_updated', 'get_leaderboard'], (msg, i) => {
    const rows = JSON.stringify((msg.leaderboard?.rows ?? []).map(r => [r.name, (msg.leaderboardCategory.endsWith('_points') ? r.value1 : r.value2) ?? 0]));
    if (i === 0 && rows === lastRows) unchanged = true;
    return unchanged ? false : { type: types[msg.leaderboardType], category: msg.leaderboardCategory, rows };
  }, 55_000, PACE_MS);
  return unchanged ? null : replies;
}

// The game refuses clients on an old version, so read the current one from its web client: the page names its main
// script, which holds the version near the start. Reading stops there, as the script is 2 MB (free plan CPU limit).
export async function gameVersion(origin) {
  const get = async url => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res;
  };
  const script = /\/static\/js\/main\.\w+\.chunk\.js/.exec(await (await get(origin)).text())?.[0];
  if (!script) throw new Error('No main script on the game page: its layout may have changed');
  let text = '';
  for await (const chunk of (await get(origin + script)).body.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    const version = /"(v\d+\.\d{8}\.\d+)"/.exec(text)?.[1];
    if (version) return version;
    text = text.slice(-50); // enough to hold a version split across two chunks
  }
  throw new Error('No game version in the main script: its format may have changed');
}

// Sends each request in turn over one game connection and resolves onReply's results, one per reply.
// onReply returning false ends the run early. timeoutMs keeps a run from overlapping the next one's connection.
async function askGame(env, requests, replyTypes, onReply, timeoutMs, paceMs) {
  const { host, origin } = server(env);
  const url = `https://${host}/ws?` + new URLSearchParams({
    hash: env.MWI_HASH, characterId: env.MWI_CHARACTER_ID, gameVersion: await gameVersion(origin),
    versionTimestamp: '0', // what a browser with no saved game data sends
    lang: 'en', isSteam: '0',
  });
  // The game checks the login cookie and the page origin, both of which a Worker can send without a browser.
  const res = await fetch(url, { headers: { Upgrade: 'websocket', Cookie: `accessToken=${env.MWI_ACCESS_TOKEN}`, Origin: origin } });
  const ws = res.webSocket;
  if (!ws) throw new Error(`Game refused the connection (HTTP ${res.status})`);
  ws.accept();

  return new Promise((resolve, reject) => {
    const results = [];
    let next = 0, stopped = false;
    const send = msg => ws.send(JSON.stringify({ ...msg, ts: Date.now() }));
    const ask = () => send(requests[next]);
    const finish = problem => {
      clearTimeout(timer);
      try { ws.close(); } catch { }
      // A partial run is still worth saving; nothing at all usually means a stale token.
      results.length || stopped ? resolve(results) : reject(new Error(`Nothing fetched: ${problem}. The access token is probably stale.`));
    };
    const timer = setTimeout(() => finish('timed out'), timeoutMs);

    ws.addEventListener('message', event => {
      // The type is read from the start of the text so the 200 KB character data is never parsed (free plan CPU limit).
      const type = /"type":"(\w+)"/.exec(event.data.slice(0, 100))?.[1];
      if (type === 'init_character_data') ask();
      else if (type === 'ping') send({ type: 'pong', pongData: { hash: JSON.parse(event.data).pingData.hash } });
      else if (replyTypes.includes(type)) {
        const result = onReply(JSON.parse(event.data), next);
        if (result === false) { stopped = true; return finish(); }
        results.push(result);
        ++next < requests.length ? setTimeout(ask, paceMs) : finish();
      }
      else if (type === 'error') setTimeout(ask, 5000); // the game's spam protection: wait, then ask again
    });
    ws.addEventListener('close', event => finish(`connection closed (${event.code}) after ${results.length} replies`));
    ws.addEventListener('error', () => finish('WebSocket error'));
  });
}

async function save(db, boards, at) {
  const ago = ms => new Date(Date.now() - ms).toISOString();
  const thinTo = ago(FULL_DETAIL_DAYS * 86400_000), thinFrom = ago(FULL_DETAIL_DAYS * 86400_000 + 6 * 3600_000);
  await db.batch([
    ...boards.map(b => db
      .prepare(`INSERT OR REPLACE INTO snapshots (type, category, fetched_at, rows) VALUES (?, ?, ?, ?)`)
      .bind(b.type, b.category, at, b.rows)),
    db.prepare(`DELETE FROM snapshots WHERE fetched_at < ?`).bind(ago(RETENTION_DAYS * 86400_000)),
    // Thin the slice that just aged past full detail: keep the first run of each hour (substr = "YYYY-MM-DDTHH").
    db.prepare(`DELETE FROM snapshots WHERE fetched_at >= ?1 AND fetched_at < ?2 AND fetched_at NOT IN
                (SELECT MIN(fetched_at) FROM snapshots WHERE fetched_at >= ?1 AND fetched_at < ?2 GROUP BY substr(fetched_at, 1, 13))`)
      .bind(thinFrom, thinTo),
  ]);
  return `Saved ${boards.length} boards`;
}
