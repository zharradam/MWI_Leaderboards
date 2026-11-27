// Copies socko's Leaderboard Tracker (a community site) into D1, so the XP chart needs no connection to the game.
// Its xp-gains.json is republished about once a day with every top-1000 player's total XP per skill; each new copy
// becomes one snapshot per board. Run by .github/workflows/import-xp.yml with CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID; does nothing when that copy is already stored.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://sockosnewcombattracker.pages.dev/data/xp-gains.json';
const TYPES = ['standard', 'ironcow'];
const RETENTION_DAYS = 30;

// file: { timestamp, data: { standard: [player], ironcow: [...], skilling: { standard: [...], ironcow: [...] } } }, where
// player = { name, skills: { attack: { totalXP }, ... } }: combat skills in data[type], the others in data.skilling[type].
// Resolves { at, boards: [{ type, category, rows: JSON [[name, totalXp], ...] highest first }] }; entries that don't
// look right are skipped, as the file comes from someone else's site.
export function boardsFrom(file) {
  const at = new Date(file?.timestamp).toISOString(); // throws on a missing or bad timestamp
  const boards = [];
  for (const type of TYPES) {
    const skills = new Map(); // category -> [[name, totalXp], ...]
    for (const player of [...(file.data?.[type] ?? []), ...(file.data?.skilling?.[type] ?? [])]) {
      if (typeof player?.name !== 'string') continue;
      for (const [category, s] of Object.entries(player.skills ?? {})) {
        if (!/^[a-z_]+$/.test(category) || !Number.isFinite(s?.totalXP)) continue;
        if (!skills.has(category)) skills.set(category, []);
        skills.get(category).push([player.name, s.totalXP]);
      }
    }
    for (const [category, rows] of skills) {
      boards.push({ type, category, rows: JSON.stringify(rows.sort((a, b) => b[1] - a[1])) });
    }
  }
  return { at, boards };
}

const d1 = args => execFileSync('npx', ['wrangler', 'd1', 'execute', 'mwi-leaderboards', '--remote', ...args],
  { encoding: 'utf8', maxBuffer: 64 << 20 });
const sql = s => `'${s.replaceAll("'", "''")}'`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`${SOURCE}: HTTP ${res.status}`);
  const { at, boards } = boardsFrom(await res.json());
  const stored = JSON.parse(d1(['--json', '--command', `SELECT COUNT(*) AS n FROM snapshots WHERE fetched_at = ${sql(at)}`]));
  if (stored[0].results[0].n > 0) { console.log(`Already have ${at}`); process.exit(0); }
  if (!boards.length) throw new Error('No boards in the file: its format may have changed');

  const retention = new Date(Date.now() - RETENTION_DAYS * 86400_000).toISOString();
  const file = join(tmpdir(), 'import-xp.sql');
  writeFileSync(file, [
    ...boards.map(b => `INSERT OR REPLACE INTO snapshots (type, category, fetched_at, rows) VALUES (${sql(b.type)}, ${sql(b.category)}, ${sql(at)}, ${sql(b.rows)});`),
    `DELETE FROM snapshots WHERE fetched_at < ${sql(retention)};`,
  ].join('\n'));
  d1([`--file=${file}`]);
  console.log(`Saved ${boards.length} boards for ${at}`);
}
