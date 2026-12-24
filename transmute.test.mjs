import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sources, itemsNeeded, materials } from './public/transmute.js';
import { ARTISAN, craftRows } from './public/market.js';

test('items needed: the average and enough to be 90% sure', () => {
  assert.deepEqual(itemsNeeded(9, 0.018), { mean: 9 / 0.018, sure: 720 }); // 9 butter from Holy Bulwarks
  assert.deepEqual(itemsNeeded(1, 0.5), { mean: 2, sure: 4 }); // 1 - 0.5^4 = 94% (3 would be 87.5%)
  assert.deepEqual(itemsNeeded(0, 0.1), { mean: 0, sure: 0 });
  const many = itemsNeeded(100, 0.01); // normal approximation past 50
  assert.equal(many.mean, 10000);
  assert.ok(many.sure > 11000 && many.sure < 11500);
});

const recipes = {
  '/items/bulwark': [1, '/items/old_bulwark', '/items/cheese', 10],
  '/items/old_bulwark': [1, '', '/items/cheese', 5],
  '/items/cheese': [1, '', '/items/milk', 2],
  '/items/sword': [1, '', '/items/cheese', 1],
};

test('materials crafts every step with Artisan Tea, but the upgrade item is not reduced', () => {
  const m = materials(recipes, '/items/bulwark', 2);
  assert.equal(m.get('/items/bulwark'), 2);
  assert.equal(m.get('/items/old_bulwark'), 2);
  assert.ok(Math.abs(m.get('/items/cheese') - ARTISAN * 15 * 2) < 1e-9);
  assert.ok(Math.abs(m.get('/items/milk') - ARTISAN * 2 * ARTISAN * 15 * 2) < 1e-9);
});

test('sources: cheapest gathered materials per target first, then fewest transmutes; uncraftable items left out', () => {
  const transmute = {
    '/items/sword': [0.5, '/items/butter', 0.1],
    '/items/bulwark': [0.5, '/items/butter', 0.02, '/items/junk', 0.5],
    '/items/butter': [0.6, '/items/butter', 0.25], // no recipe: left out
  };
  const list = sources(transmute, recipes, '/items/butter', () => 1000, 1.05);
  assert.deepEqual(list.map(s => s.item), ['/items/sword', '/items/bulwark']); // a sword's chance needs far less milk
  assert.equal(list[0].success, 0.5 * 1.05);
  assert.equal(list[0].chance, 0.5 * 1.05 * 0.1);
});

test('catalyst rows: costs from bought inputs with Artisan Tea, profits less the 4% fee', () => {
  const level = (ask, bid) => ({ '0': { '24h': { ask: { price: ask }, bid: { price: bid }, vol: 5 } } });
  const trends = { items: [
    { slug: 'cat', name: 'Cat', levels: level(1000, 900) },
    { slug: 'ess_a', levels: level(50, 40) },
    { slug: 'ess_b', levels: level(60, null) },
  ] };
  const [row] = craftRows(trends, { '/items/cat': [1, '', '/items/ess_a', 5, '/items/ess_b', 5] }, { '/items/cat': [200, 10] }, ['/items/cat']);
  const [key] = craftRows(trends, { '/items/cat': [1, '', '/items/coin', 100] }, { '/items/cat': [200, 10] }, ['/items/cat']);
  assert.ok(Math.abs(key.costAsk - ARTISAN * 100) < 1e-9); // a coin costs a coin
  assert.ok(Math.abs(row.costAsk - ARTISAN * 5 * (50 + 60)) < 1e-9);
  assert.equal(row.costBid, null); // ess_b has no buy orders
  assert.ok(Math.abs(row.instant - (900 * 0.96 - row.costAsk)) < 1e-9);
  assert.equal(row.patient, null);
  assert.equal(row.traded, 5);
  assert.equal(row.xpPerHour, 72000); // 200 XP a craft, 360 crafts an hour
});
