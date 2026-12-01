import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARTISAN, artisanFor, setPouchLevel, makeCost, marketRows } from './public/market.js';
import recipes from './public/recipes.json' with { type: 'json' };

test('make cost buys inputs at the ask, or crafts one from bought inputs when cheaper', () => {
  // Bishop's Codex: upgrade Watchful Relic + 10 scrolls, 5 tomes, 10 tomes, 100 moonstone, 100 amethyst (inputs x ARTISAN).
  const asks = { '/items/watchful_relic': 9e6, '/items/bishops_scroll': 5e6, '/items/tome_of_the_elements': 3e6,
    '/items/tome_of_healing': 40e3, '/items/moonstone': 40e3, '/items/amethyst': 30e3,
    '/items/eye_of_the_watcher': 0.5e6, '/items/rainbow_cheese': 3e3, '/items/redwood_lumber': 3e3,
    '/items/crimson_cheese': 3e3, '/items/ginkgo_lumber': 3e3 };
  const ask = h => asks[h] ?? Infinity;
  const relic = ARTISAN * (10 * 0.5e6 + 400 * 3e3); // about 5.5M, cheaper than its 9M ask
  const { cost, made } = makeCost(recipes, '/items/bishops_codex', ask);
  assert.equal(Math.round(cost), Math.round(relic + ARTISAN * (10 * 5e6 + 5 * 3e6 + 10 * 40e3 + 100 * 40e3 + 100 * 30e3)));
  assert.deepEqual(made, ['/items/watchful_relic']);
  assert.equal(makeCost(recipes, '/items/no_recipe', ask).cost, Infinity);
  // Marksman Bracers: 10 Sighted Bracers (1 glass each) may be crafted, but 30 Umbral Bracers (72 leather each) are
  // always bought, however cheap to craft.
  const bracers = { '/items/marksman_brooch': 5e6, '/items/umbral_bracers': 0.5e6, '/items/sighted_bracers': 2.2e6,
    '/items/beast_bracers': 1, '/items/umbral_leather': 1, '/items/magnifying_glass': 1 };
  assert.deepEqual(makeCost(recipes, '/items/marksman_bracers', h => bracers[h] ?? Infinity).made, ['/items/sighted_bracers']);
});

test('market rows keep +0 items at 50M or more, with prices, changes and a make cost from the trends file', () => {
  const level = (ask, bid, extra = {}) => ({ '0': { '24h': { ask: ask && { pct: -2, price: ask }, bid: bid && { pct: 0, price: bid }, vol: 0, ...extra } } });
  const trends = {
    generatedAt: '2026-11-27T21:06:00.000Z',
    items: [
      { slug: 'sighted_bracers', name: 'Sighted Bracers', levels: level(2e6, 1.9e6) },
      { slug: 'marksman_brooch', name: 'Marksman Brooch', levels: level(5e6, 4.9e6) },
      { slug: 'umbral_bracers', name: 'Umbral Bracers', levels: level(0.5e6, 0.4e6) },
      { slug: 'marksman_bracers', name: 'Marksman Bracers',
        levels: { '0': { ...level(80e6, 78e6, { vol: 12, vwap: { pct: 1, price: 79e6 } })['0'], '7d': { ask: { pct: 5, price: 80e6 } } } } },
      { slug: 'no_bids', name: 'No Bids', levels: level(60e6, null) },
      { slug: 'enhanced_only', name: 'Enhanced Only', levels: { '5': { '24h': { ask: { pct: 0, price: 90e6 } } } } },
    ],
  };
  const out = marketRows(trends, recipes);
  assert.equal(out.at, '2026-11-27T21:06:00.000Z');
  assert.deepEqual(out.items.map(i => i.item), ['/items/marksman_bracers', '/items/no_bids']);
  const [bracers, noBids] = out.items;
  assert.equal(bracers.ask, 80e6);
  assert.equal(bracers.bid, 78e6);
  assert.equal(bracers.day, -0.02);
  assert.equal(bracers.week, 0.05);
  assert.equal(bracers.traded, 12);
  assert.equal(bracers.avgPrice, 79e6);
  assert.equal(Math.round(bracers.makeCost), Math.round(ARTISAN * (10 * 5e6 + 30 * 0.5e6 + 10 * 2e6)));
  assert.equal(noBids.bid, null);
  assert.equal(noBids.week, null);
  assert.equal(noBids.avgPrice, null);
  assert.equal(noBids.makeCost, null);
});

test('the Guzzling Pouch level sets how much Artisan Tea saves', () => {
  assert.equal(artisanFor(0), 1 - 0.1 * 1.1); // 10% drink concentration
  assert.ok(Math.abs(artisanFor(5) - (1 - 0.1 * 1.112)) < 1e-12); // +0.2% x 6
  assert.ok(Math.abs(artisanFor(20) - 0.88) < 1e-12); // 20% concentration
  assert.equal(ARTISAN, artisanFor(5)); // the default
  setPouchLevel(20);
  assert.equal(ARTISAN, artisanFor(20)); // live binding: importers see the new level
  setPouchLevel(5);
});
