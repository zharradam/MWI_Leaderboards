// The Market tab's numbers, from the MWI Market Observatory's trends.json (a community archive of the game's public
// marketplace.json price file) and recipes.json (see scraper/update-recipes.mjs). Shared with market.test.mjs.

export const TRENDS_URL = 'https://star-in-a-galaxy.github.io/mwi-market-observatory/data/public/trends.json';
const MIN_PRICE = 50_000_000; // only +0 items whose best ask or bid is at least this

// Artisan Tea cuts every input but the upgrade item by 10%, times 1 + the Guzzling Pouch's drink concentration: 10% plus
// 0.2% x the game's enhancement bonus multiplier for its level (enhancementLevelTotalBonusMultiplierTable).
export const ENHANCE_MULTIPLIER = [0, 1, 2.1, 3.3, 4.6, 6, 7.5, 9.1, 10.8, 12.6, 14.5, 16.7, 19.2, 22, 25.1, 28.5, 32.2, 36.2, 40.5, 45.1, 50];
export const POUCH_LEVELS = ENHANCE_MULTIPLIER.length; // +0 to +20
export const drinkFor = pouchLevel => 1 + 0.1 + 0.002 * ENHANCE_MULTIPLIER[pouchLevel]; // what every tea's effect is multiplied by
export const artisanFor = pouchLevel => 1 - 0.1 * drinkFor(pouchLevel);
export let ARTISAN = artisanFor(5); // what every input count is multiplied by; importers see setPouchLevel's changes
export function setPouchLevel(level) { ARTISAN = artisanFor(level); }
// An input is only crafted when that takes at most this many of any one material (count needed x its recipe's count):
// 10 Sighted Bracers (1 Magnifying Glass each) or a Watchful Relic (100s) yes, 30 Umbral Bracers (72 leather each) no.
const MAKE_MAX_MATERIAL = 500;

// recipes: { itemHrid: [outputCount, upgradeHrid or '', inputHrid, count, ...] }. ask(hrid): best ask, or Infinity.
// Each input (and the upgrade item) is bought at the ask, or crafted from bought inputs when that's cheaper and quick
// (one level only, as deeper or bulk crafting trades hours of work for coins). made lists the inputs crafted.
// Resolves { cost: Infinity, made: [] } for items with no recipe.
export function makeCost(recipes, item, ask, depth = 1) {
  const recipe = recipes[item];
  if (!recipe) return { cost: Infinity, made: [] };
  const [outputs, upgrade, ...inputs] = recipe;
  const made = [];
  const cheapest = (hrid, count) => {
    const counts = recipes[hrid]?.filter((_, k) => k > 2 && k % 2 === 1) ?? [];
    const quick = count * Math.max(0, ...counts) <= MAKE_MAX_MATERIAL;
    const craft = depth > 0 && quick ? makeCost(recipes, hrid, ask, depth - 1).cost : Infinity;
    if (craft < ask(hrid)) made.push(hrid);
    return Math.min(ask(hrid), craft);
  };
  let cost = upgrade ? cheapest(upgrade, 1) : 0;
  for (let i = 0; i < inputs.length; i += 2) cost += ARTISAN * inputs[i + 1] * cheapest(inputs[i], inputs[i + 1]);
  return { cost: cost / outputs, made };
}

// trends: { generatedAt, items: [{ slug, name, levels: { '0': { '24h': { ask: { pct, price }, bid, vwap, vol }, '7d': ... } } }] },
// where a missing ask, bid or vwap means no orders or trades. Resolves { at, items: [{ item, name, ask, bid, day, week,
// traded, avgPrice, makeCost, made }] } for +0 items at MIN_PRICE or more; prices, changes (fractions) and costs are null
// when unknown.
export function marketRows(trends, recipes) {
  const asks = new Map(trends.items.map(i => [`/items/${i.slug}`, i.levels?.['0']?.['24h']?.ask?.price ?? null]));
  const ask = hrid => asks.get(hrid) ?? Infinity;
  const items = [];
  for (const i of trends.items) {
    const day = i.levels?.['0']?.['24h'], week = i.levels?.['0']?.['7d'];
    if (!day || Math.max(day.ask?.price ?? 0, day.bid?.price ?? 0) < MIN_PRICE) continue;
    const item = `/items/${i.slug}`, make = makeCost(recipes, item, ask);
    items.push({
      item, name: i.name, ask: day.ask?.price ?? null, bid: day.bid?.price ?? null,
      day: day.ask?.pct != null ? day.ask.pct / 100 : null, week: week?.ask?.pct != null ? week.ask.pct / 100 : null,
      traded: day.vol ?? 0, avgPrice: day.vwap?.price ?? null,
      makeCost: make.cost < Infinity ? make.cost : null, made: make.made,
    });
  }
  return { at: trends.generatedAt, items };
}

export const SELL_FEE = 0.04; // the market's cut of each sale
// Profit from crafting each item in items (hrids, whose recipes take no upgrade item) out of bought inputs, at +0. Inputs are bought instantly at the ask or
// with buy orders at the bid; the item sells instantly to the bid or is listed at the ask, less SELL_FEE. actions
// (actions.json) gives each craft's XP and base seconds, so perHour (profit with orders) and xpPerHour are at base
// speed, before equipment, tea and level bonuses: good for comparing crafts, not your own rates. Resolves
// [{ item, name, inputs: [[hrid, count]], costAsk, costBid, ask, bid, instant, patient, perHour, xpPerHour, traded }],
// with null for anything that has no price.
export function craftRows(trends, recipes, actions, items) {
  const levels = new Map(trends.items.map(i => [`/items/${i.slug}`, i]));
  const day = hrid => levels.get(hrid)?.levels?.['0']?.['24h'];
  const price = (hrid, side) => hrid === '/items/coin' ? 1 : day(hrid)?.[side]?.price ?? null; // some keys take coins
  return items.map(item => {
    const [outputs, , ...ins] = recipes[item];
    const [xp, seconds] = actions[item];
    const inputs = [];
    for (let i = 0; i < ins.length; i += 2) inputs.push([ins[i], ARTISAN * ins[i + 1] / outputs]);
    const cost = side => inputs.some(([h]) => price(h, side) === null) ? null : inputs.reduce((n, [h, c]) => n + c * price(h, side), 0);
    const costAsk = cost('ask'), costBid = cost('bid'), ask = price(item, 'ask'), bid = price(item, 'bid');
    const instant = costAsk === null || bid === null ? null : bid * (1 - SELL_FEE) - costAsk;
    const patient = costBid === null || ask === null ? null : ask * (1 - SELL_FEE) - costBid;
    return {
      item, name: levels.get(item)?.name ?? item, inputs, costAsk, costBid, ask, bid, instant, patient,
      perHour: patient === null ? null : patient * 3600 / seconds, xpPerHour: xp * 3600 / seconds, traded: day(item)?.vol ?? 0,
    };
  });
}
