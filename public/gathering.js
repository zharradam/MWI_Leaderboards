// The Gathering tab's numbers, from gathering.json (see scraper/update-recipes.mjs). Shared with gathering.test.mjs.
import { ENHANCE_MULTIPLIER } from './market.js';

const MIN_SECONDS = 3; // the game never runs an action faster than this
export const LEVEL_TEAS = { none: [0, 0], normal: [3, 0.02], super: [6, 0.04], ultra: [8, 0.06] }; // [levels, efficiency]

// Adds up everything that changes XP. gear: [[row, enhancement level]], where row is a gathering.json gear row. The game
// adds bonuses of one kind together, but multiplies the skill's own XP bonus (charms, tools...) by the general one.
// drink: 1 + the Guzzling Pouch's drink concentration, which boosts every tea.
export function bonuses({ level, gear = [], levelTea = 'none', efficiencyTea, wisdomTea, drink = 1, house = 0, communityXp = 0, otherXp = 0, otherEfficiency = 0, otherSpeed = 0 }) {
  const [teaLevels, teaEfficiency] = LEVEL_TEAS[levelTea];
  const b = {
    level: level + teaLevels * drink,
    speed: otherSpeed / 100,
    efficiency: (teaEfficiency + (efficiencyTea ? 0.1 : 0)) * drink + 0.015 * house + otherEfficiency / 100,
    skillXp: 0,
    xp: (wisdomTea ? 0.12 * drink : 0) + 0.0005 * house + (communityXp ? 0.195 + 0.005 * communityXp : 0) + otherXp / 100,
  };
  for (const [[, , ...stats], enhance] of gear) {
    ['speed', 'efficiency', 'skillXp', 'xp'].forEach((k, i) => { b[k] += stats[i * 2] + stats[i * 2 + 1] * ENHANCE_MULTIPLIER[enhance]; });
  }
  return b;
}

// tiers: [[name, level, xp, seconds]]. Resolves [{ name, level, xpPerHour, seconds, efficiency }], with xpPerHour null for
// tiers above the player's level (teas count towards it). Every level above a tier's own adds 1% efficiency.
export function tierRates(tiers, b) {
  return tiers.map(([name, level, xp, base]) => {
    const seconds = Math.max(MIN_SECONDS, base / (1 + b.speed));
    const efficiency = Math.max(0, b.level - level) / 100 + b.efficiency;
    const xpPerHour = b.level < level ? null : xp * (1 + b.xp) * (1 + b.skillXp) * (1 + efficiency) * 3600 / seconds;
    return { name, level, xpPerHour, seconds, efficiency };
  });
}

export const best = rates => rates.reduce((a, r) => ((r.xpPerHour ?? 0) > (a?.xpPerHour ?? 0) ? r : a), null);

// The lowest level (up to 200) at which the last tier gives the most XP with everything else the same, or null.
export function topTierFrom(tiers, setup) {
  const top = tiers.at(-1)[0];
  for (let level = 1; level <= 200; level++) {
    if (best(tierRates(tiers, bonuses({ ...setup, level })))?.name === top) return level;
  }
  return null;
}

export const slug = name => name.toLowerCase().replace(' ★', '_refined').replaceAll("'", '').replaceAll(' ', '_'); // an item's hrid, less /items/

// Reads the character that the Toolasha userscript exports for the Milkonomy calculator, as text. Resolves { pouch, skills:
// { skill: the Gathering form's field values } }. The text comes from the clipboard, so everything is checked: gear that
// isn't in data (gathering.json) counts as none and numbers are kept in range.
export function setupsFrom(text, data) {
  let c;
  try { c = JSON.parse(text); } catch { throw new Error("That isn't a complete export. Copy it again and paste all of it."); }
  const configs = c?.actionConfigMap;
  if (!configs || !Object.keys(data).some(skill => configs[skill])) throw new Error("That isn't a character export this page can read.");
  const int = (n, min, max) => Math.min(max, Math.max(min, Math.trunc(Number(n)) || 0));
  const special = c.specialEquimentMap ?? c.specialEquipmentMap ?? {}; // the export misspells it
  const seal = name => [c.seals].flat().includes(`/items/seal_of_${name}`);
  const achieved = tier => c.achievementBuffMap?.[tier]?.enabled === true;
  const houses = Object.values(configs).reduce((n, a) => n + int(a?.houseLevel, 0, 8), 0);
  const skills = {};
  for (const [skill, { gear }] of Object.entries(data)) {
    const a = configs[skill];
    if (!a) continue;
    const house = int(a.houseLevel, 0, 8), teas = [a.tea].flat();
    const fields = {
      level: int(a.playerLevel, 1, 200), house, communityXp: int(c.communityBuffMap?.experience?.level, 0, 20),
      levelTea: ['ultra', 'super'].find(t => teas.includes(`/items/${t}_${skill}_tea`)) ?? (teas.includes(`/items/${skill}_tea`) ? 'normal' : 'none'),
      efficiencyTea: teas.includes('/items/efficiency_tea'), wisdomTea: teas.includes('/items/wisdom_tea'),
      // Every other house room adds 0.05% XP a level too.
      otherXp: Number(((seal('wisdom') ? 20 : 0) + (achieved('novice') ? 2 : 0) + 0.05 * (houses - house)).toFixed(2)),
      otherEfficiency: (seal('efficiency') ? 14 : 0) + (achieved('adept') ? 2 : 0),
      otherSpeed: seal('action_speed') ? 15 : 0,
    };
    for (const slot of Object.keys(gear)) {
      const worn = a[slot] ?? special[slot];
      const row = gear[slot].find(([name]) => `/items/${slug(name)}` === worn?.hrid);
      fields[slot] = row?.[0] ?? '';
      fields[`${slot}Plus`] = row ? int(worn.enhanceLevel, 0, 20) : 0;
    }
    skills[skill] = fields;
  }
  return { pouch: int(special.pouch?.enhanceLevel, 0, 20), skills };
}
