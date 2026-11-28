// Refreshes public/recipes.json and public/transmute.json from the game's client data: run
// `node scraper/update-recipes.mjs` after a game update. The data comes from the public copy the community Milkonomy
// calculator keeps on GitHub, so nothing logs into the game (that got the old scraper's account banned).
//   recipes.json:   { outputHrid: [outputCount, upgradeHrid or '', inputHrid, count, inputHrid, count, ...] }
//   transmute.json: { itemHrid: [successRate, outputHrid, dropRate, outputHrid, dropRate, ...] }
import { writeFileSync } from 'node:fs';

const SOURCE = 'https://raw.githubusercontent.com/Polokikiki/Milkonomy/main/public/data/data.json';
const res = await fetch(SOURCE);
if (!res.ok) throw new Error(`${SOURCE}: HTTP ${res.status}`);
const data = await res.json();
if (!data.actionDetailMap || !data.itemDetailMap) throw new Error('Not game client data: its format may have changed');

// Only skills Artisan Tea works in: their recipes have fixed inputs and one output.
const types = ['cheesesmithing', 'crafting', 'tailoring', 'cooking', 'brewing'].map(t => `/action_types/${t}`);
const recipes = {};
for (const a of Object.values(data.actionDetailMap)) {
  if (!types.includes(a.type) || a.outputItems?.length !== 1) continue;
  const out = a.outputItems[0];
  recipes[out.itemHrid] = [out.count, a.upgradeItemHrid || '', ...(a.inputItems ?? []).flatMap(i => [i.itemHrid, i.count])];
}

const transmute = {};
for (const [hrid, item] of Object.entries(data.itemDetailMap)) {
  const a = item.alchemyDetail;
  if (a?.transmuteDropTable?.length) transmute[hrid] = [a.transmuteSuccessRate, ...a.transmuteDropTable.flatMap(d => [d.itemHrid, d.dropRate])];
}

const out = name => new URL(`../public/${name}`, import.meta.url);
writeFileSync(out('recipes.json'), JSON.stringify(recipes));
writeFileSync(out('transmute.json'), JSON.stringify(transmute));
console.log(`Saved ${Object.keys(recipes).length} recipes and ${Object.keys(transmute).length} transmutes (game ${data.gameVersion})`);
