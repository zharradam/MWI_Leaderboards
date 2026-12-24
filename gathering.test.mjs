import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bonuses, tierRates, best, topTierFrom } from './public/gathering.js';
import data from './public/gathering.json' with { type: 'json' };

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const { tiers, gear } = data.milking;
const rate = (setup, name) => tierRates(tiers, bonuses(setup)).find(r => r.name === name).xpPerHour;

test('with nothing equipped, Unicow beats the new tier at level 100 until level 175', () => {
  near(rate({ level: 100 }, 'Unicow'), 40 * 180 * 1.35);
  near(rate({ level: 100 }, 'Eternal Holy Cow'), 108 * 80);
  assert.equal(rate({ level: 99 }, 'Eternal Holy Cow'), null);
  assert.equal(best(tierRates(tiers, bonuses({ level: 100 }))).name, 'Unicow');
  assert.equal(topTierFrom(tiers, { level: 100 }), 176);
});

test('gear, teas, house and buffs combine like the game: same kinds add, skill XP multiplies general XP', () => {
  const pick = (slot, name) => gear[slot].find(r => r[0] === name);
  const b = bonuses({ level: 110, levelTea: 'super', efficiencyTea: true, wisdomTea: true, drink: 1.1, house: 8, communityXp: 1,
    gear: [[pick('tool', 'Holy Brush'), 10], [pick('charm', 'Expert Milking Charm'), 0], [pick('neck', 'Necklace Of Wisdom'), 0]] });
  near(b.level, 116.6);
  near(b.speed, 0.9 + 0.018 * 14.5);
  near(b.efficiency, 0.14 * 1.1 + 0.12);
  near(b.skillXp, 0.05);
  near(b.xp, 0.12 * 1.1 + 0.004 + 0.2 + 0.03);
});

test('actions never run faster than 3 seconds', () => {
  assert.equal(tierRates([['Cow', 1, 5, 6]], bonuses({ level: 1, gear: [[['x', 1, 2, 0, 0, 0, 0, 0, 0, 0], 0]] }))[0].seconds, 3);
});
