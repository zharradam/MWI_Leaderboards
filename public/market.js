// The Market tab's numbers, from the MWI Market Observatory's trends.json (a community archive of the game's public
// marketplace.json price file) and recipes.json (see scraper/update-recipes.mjs). Shared with market.test.mjs.

export const TRENDS_URL = 'https://star-in-a-galaxy.github.io/mwi-market-observatory/data/public/trends.json';
const MIN_PRICE = 50_000_000; // only +0 items whose best ask or bid is at least this

const ARTISAN = 1 - 0.1 * 1.1; // Artisan Tea's 10% fewer inputs, 10% better with a Guzzling Pouch; not the upgrade item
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
