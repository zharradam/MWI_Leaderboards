// The Transmute tab's maths: what to transmute for a wanted item, how many, and what making them all takes.
// transmute.json: { itemHrid: [successRate, outputHrid, dropRate, ...] }; recipes.json: see scraper/update-recipes.mjs.
import { ARTISAN } from './market.js';

// Every item whose transmute can give target, with its success rate times boost (1 + 0.05 for Catalytic Tea + 0.15 for a
// Catalyst of Transmutation, as the community calculators add them) and its chance per transmute (success x drop rate). Cheapest first: by effort, the value(hrid) of the gathered materials that go into
// one target (market prices stand in for gathering time), then by fewest transmutes. Only craftable items count: the
// rest (like butter, branch and thread, which transmute into each other) can't be made to order.
export function sources(transmute, recipes, target, value, boost = 1) {
  const list = [];
  for (const [item, [rate, ...drops]] of Object.entries(transmute)) {
    if (!recipes[item]) continue;
    for (let i = 0; i < drops.length; i += 2) {
      const success = Math.min(1, rate * boost);
      if (drops[i] === target) list.push({ item, success, chance: success * drops[i + 1] });
    }
  }
  const effort = s => [...materials(recipes, s.item, 1 / s.chance)].reduce((n, [h, q]) => n + (recipes[h] ? 0 : q * (value(h) ?? 0)), 0);
  return list.map(s => ({ ...s, effort: effort(s) }))
    .sort((a, b) => Math.round(a.effort / 1e5) - Math.round(b.effort / 1e5) || b.chance - a.chance); // ties within 100k
}

// How many items to transmute for wanted successes at chance each: the average, and enough to be sure (0.9 = 90%)
// of getting them, from the negative binomial distribution.
export function itemsNeeded(wanted, chance, sure = 0.9) {
  if (wanted <= 0) return { mean: 0, sure: 0 };
  const mean = wanted / chance;
  // Past ~50 the exact sum underflows, and the distribution is close to normal anyway (1.2816 = the 90% z-score).
  if (wanted > 50) return { mean, sure: Math.ceil(mean + 1.2816 * Math.sqrt(wanted * (1 - chance)) / chance) };
  let logPmf = wanted * Math.log(chance), cdf = 0; // chance the last success comes on transmute k, starting at k = wanted
  for (let k = wanted; ; k++) {
    cdf += Math.exp(logPmf);
    if (cdf >= sure) return { mean, sure: k };
    logPmf += Math.log(k / (k - wanted + 1)) + Math.log(1 - chance);
  }
}

// Everything that goes into qty of item when every step is crafted, with Artisan Tea and a Guzzling Pouch on every
// craft (the upgrade item isn't reduced). Adds to out: Map hrid -> quantity, the item itself included; items without
// a recipe are the ones to gather or loot.
export function materials(recipes, item, qty, out = new Map()) {
  out.set(item, (out.get(item) ?? 0) + qty);
  const recipe = recipes[item];
  if (!recipe) return out;
  const [outputs, upgrade, ...inputs] = recipe;
  if (upgrade) materials(recipes, upgrade, qty / outputs, out);
  for (let i = 0; i < inputs.length; i += 2) materials(recipes, inputs[i], qty * ARTISAN * inputs[i + 1] / outputs, out);
  return out;
}
