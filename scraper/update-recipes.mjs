// Refreshes public/recipes.json, actions.json, transmute.json and gathering.json from the game's client data: run
// `node scraper/update-recipes.mjs` after a game update. The data comes from the public copy the community Milkonomy
// calculator keeps on GitHub, so nothing logs into the game (that got the old scraper's account banned).
//   recipes.json:   { outputHrid: [outputCount, upgradeHrid or '', inputHrid, count, inputHrid, count, ...] }
//   actions.json:   { outputHrid: [xpPerCraft, baseSeconds] } for the same recipes
//   transmute.json: { itemHrid: [successRate, outputHrid, dropRate, outputHrid, dropRate, ...] }
//   gathering.json: { skill: { tiers: [[name, level, xp, baseSeconds]], gear: { slot: [[name, level, speed, speedBonus,
//                     efficiency, efficiencyBonus, skillXp, skillXpBonus, xp, xpBonus]] } } }, weakest first; each Bonus is
//                     what an enhancement adds, times the game's multiplier for its level
import { writeFileSync } from 'node:fs';
import { slug } from '../public/gathering.js';

const SOURCE = 'https://raw.githubusercontent.com/Polokikiki/Milkonomy/main/public/data/data.json';
const res = await fetch(SOURCE);
if (!res.ok) throw new Error(`${SOURCE}: HTTP ${res.status}`);
const data = await res.json();
if (!data.actionDetailMap || !data.itemDetailMap) throw new Error('Not game client data: its format may have changed');

// Only skills Artisan Tea works in: their recipes have fixed inputs and one output.
const types = ['cheesesmithing', 'crafting', 'tailoring', 'cooking', 'brewing'].map(t => `/action_types/${t}`);
const recipes = {}, actions = {};
for (const a of Object.values(data.actionDetailMap)) {
  if (!types.includes(a.type) || a.outputItems?.length !== 1) continue;
  const out = a.outputItems[0];
  recipes[out.itemHrid] = [out.count, a.upgradeItemHrid || '', ...(a.inputItems ?? []).flatMap(i => [i.itemHrid, i.count])];
  actions[out.itemHrid] = [a.experienceGain?.value ?? 0, a.baseTimeCost / 1e9]; // baseTimeCost is in nanoseconds
}

const transmute = {};
for (const [hrid, item] of Object.entries(data.itemDetailMap)) {
  const a = item.alchemyDetail;
  if (a?.transmuteDropTable?.length) transmute[hrid] = [a.transmuteSuccessRate, ...a.transmuteDropTable.flatMap(d => [d.itemHrid, d.dropRate])];
}

const gathering = {};
for (const skill of ['milking', 'foraging', 'woodcutting']) {
  const tiers = new Map(); // level -> tier; every action of a level gives the same XP
  for (const a of Object.values(data.actionDetailMap)) {
    if (a.type !== `/action_types/${skill}`) continue;
    const { level } = a.levelRequirement;
    const name = skill === 'foraging' ? data.actionCategoryDetailMap[a.category].name : a.name; // foraging has several per level
    tiers.set(level, [name, level, a.experienceGain.value, a.baseTimeCost / 1e9]);
  }
  const gear = {};
  for (const item of Object.values(data.itemDetailMap)) {
    const e = item.equipmentDetail;
    if (!e) continue;
    const stat = key => [e.noncombatStats?.[key] ?? 0, e.noncombatEnhancementBonuses?.[key] ?? 0];
    const both = kind => stat(skill + kind).map((n, i) => n + stat(`skilling${kind}`)[i]);
    const stats = [...both('Speed'), ...both('Efficiency'), ...stat(`${skill}Experience`), ...stat('skillingExperience')];
    if (!stats.some(Boolean)) continue;
    if (`/items/${slug(item.name)}` !== item.hrid) throw new Error(`${item.hrid}: slug() can't work this out from its name, so imports would miss it`);
    const slot = e.type.replace('/equipment_types/', '').replace(`${skill}_`, '');
    const level = Math.max(0, ...(e.levelRequirements ?? []).filter(r => r.skillHrid === `/skills/${skill}`).map(r => r.level));
    (gear[slot] ??= []).push([item.name, level, ...stats]);
  }
  for (const rows of Object.values(gear)) rows.sort((a, b) => a[1] - b[1]);
  gathering[skill] = { tiers: [...tiers.values()].sort((a, b) => a[1] - b[1]), gear };
}

const out = name => new URL(`../public/${name}`, import.meta.url);
writeFileSync(out('recipes.json'), JSON.stringify(recipes));
writeFileSync(out('actions.json'), JSON.stringify(actions));
writeFileSync(out('transmute.json'), JSON.stringify(transmute));
writeFileSync(out('gathering.json'), JSON.stringify(gathering));
console.log(`Saved ${Object.keys(recipes).length} recipes and ${Object.keys(transmute).length} transmutes (game ${data.gameVersion})`);
