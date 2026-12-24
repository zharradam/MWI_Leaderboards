import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bonuses, tierRates, best, topTierFrom, setupsFrom } from './public/gathering.js';
import data from './public/gathering.json' with { type: 'json' };
import character from './public/character.json' with { type: 'json' };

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

test('a Toolasha export fills in the form, and anything unknown is left out', () => {
  const { pouch, skills } = setupsFrom(JSON.stringify({
    seals: ['/items/seal_of_action_speed', '/items/seal_of_efficiency'],
    actionConfigMap: {
      milking: { playerLevel: 128, tool: { hrid: '/items/celestial_brush', enhanceLevel: 10 }, legs: { hrid: '/items/dairyhands_bottoms', enhanceLevel: 99 },
        body: { type: 'body' }, back: { hrid: '/items/gatherer_cape_refined', enhanceLevel: 5 }, charm: { hrid: '/items/new_charm', enhanceLevel: null },
        houseLevel: 8, tea: ['/items/wisdom_tea', '/items/ultra_milking_tea'] },
      alchemy: { houseLevel: 6 },
    },
    specialEquimentMap: { feet: { hrid: '/items/collectors_boots', enhanceLevel: null }, pouch: { enhanceLevel: 5 } },
    communityBuffMap: { experience: { level: 20 } },
    achievementBuffMap: { novice: { enabled: true }, adept: { enabled: false } },
  }), data);
  assert.equal(pouch, 5);
  assert.deepEqual(skills, { milking: {
    level: 128, house: 8, communityXp: 20, levelTea: 'ultra', efficiencyTea: false, wisdomTea: true, otherXp: 2.3, otherEfficiency: 14, otherSpeed: 15,
    tool: 'Celestial Brush', toolPlus: 10, legs: "Dairyhand's Bottoms", legsPlus: 20, body: '', bodyPlus: 0, back: 'Gatherer Cape ★', backPlus: 5,
    charm: '', charmPlus: 0, feet: "Collector's Boots", feetPlus: 0, neck: '', neckPlus: 0,
  } });
  assert.throws(() => setupsFrom('{"a":', data), /complete export/);
  assert.throws(() => setupsFrom('{"a":1}', data), /can read/);
});

test('the starting character fills every slot for all three skills', () => {
  const { skills } = setupsFrom(JSON.stringify(character), data);
  for (const skill of Object.keys(data)) for (const slot of Object.keys(data[skill].gear)) assert.ok(skills[skill][slot], `${skill} ${slot}`);
});
