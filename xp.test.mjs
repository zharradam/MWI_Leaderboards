import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeXp } from './functions/api/[[route]].js';
import { boardsFrom } from './scraper/import-xp.mjs';

const snap = (iso, rows) => ({ fetched_at: iso, rows: JSON.stringify(rows) });

test('computes per-snapshot XP gains and drops long gaps / flat snapshots', () => {
  const out = computeXp([
    snap('2026-11-01T02:00:00Z', [['A', 100], ['B', 50]]),
    snap('2026-11-02T02:00:00Z', [['A', 160], ['B', 50]]), // a day apart: kept
    snap('2026-11-02T12:00:00Z', [['A', 160], ['B', 50]]), // nobody gained: dropped
    snap('2026-11-05T02:00:00Z', [['A', 999]]), // 62h gap: dropped
  ]);
  assert.deepEqual(out, {
    timestamps: ['2026-11-02T02:00:00.000Z'],
    hours: [24],
    players: [
      { name: 'A', total: 60, data: [60] },
      { name: 'B', total: 0, data: [0] },
    ],
  });
});

test('snapshots before the range are only a starting point', () => {
  const out = computeXp([
    snap('2026-11-01T02:00:00Z', [['A', 100]]),
    snap('2026-11-02T02:00:00Z', [['A', 130]]), // before from: its gain isn't shown, but the next counts from it
    snap('2026-11-03T02:00:00Z', [['A', 200]]),
  ], undefined, Date.parse('2026-11-02T12:00:00Z'));
  assert.deepEqual(out.timestamps, ['2026-11-03T02:00:00.000Z']);
  assert.deepEqual(out.players, [{ name: 'A', total: 70, data: [70] }]);
});

test("socko's file becomes one board per type and skill, highest total first, skipping bad entries", () => {
  const { at, boards } = boardsFrom({
    timestamp: '2026-11-27T02:10:03.000Z',
    data: {
      standard: [
        { name: 'A', skills: { attack: { totalXP: 10 }, stamina: { totalXP: 5 } } },
        { name: 'B', skills: { attack: { totalXP: 30 }, 'bad key': { totalXP: 1 } } },
        { name: 7, skills: { attack: { totalXP: 99 } } },
      ],
      ironcow: [{ name: 'C', skills: { attack: { totalXP: 'lots' } } }],
      skilling: { standard: [{ name: 'A', skills: { crafting: { totalXP: 70 } } }] },
    },
  });
  assert.equal(at, '2026-11-27T02:10:03.000Z');
  assert.deepEqual(boards, [
    { type: 'standard', category: 'attack', rows: '[["B",30],["A",10]]' },
    { type: 'standard', category: 'stamina', rows: '[["A",5]]' },
    { type: 'standard', category: 'crafting', rows: '[["A",70]]' },
  ]);
  assert.throws(() => boardsFrom({ data: {} }));
});
