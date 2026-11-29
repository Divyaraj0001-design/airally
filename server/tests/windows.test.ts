import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestWindows, hourlyFor, addDays } from '../src/lib/windows.js';
import { roundCoord, aqCacheKey, weatherCacheKey } from '../src/lib/cache.js';

const date = '2026-11-29';
const times = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
// PM2.5 is lowest 13:00-15:00, high otherwise
const pm = times.map((_, h) => (h >= 13 && h <= 15 ? 20 : 120));

test('bestWindows finds the cleanest contiguous window', () => {
  const w = bestWindows(times, pm, date, { fromHour: 6, toHour: 22, len: 2, top: 1 });
  assert.equal(w.length, 1);
  assert.ok(w[0].startHour >= 13 && w[0].endHour <= 16);
  assert.equal(w[0].pm2_5, 20);
});

test('bestWindows returns non-overlapping windows sorted by time', () => {
  const w = bestWindows(times, pm, date, { fromHour: 6, toHour: 22, len: 2, top: 3 });
  for (let i = 1; i < w.length; i++) {
    assert.ok(w[i].startHour >= w[i - 1].endHour, 'windows overlap');
  }
});

test('bestWindows ignores missing data and respects minHour', () => {
  const holes = pm.map((v, h) => (h === 14 ? null : v));
  const w = bestWindows(times, holes, date, { fromHour: 6, toHour: 22, len: 3, top: 1, minHour: 16 });
  assert.ok(w.every((x) => x.startHour >= 16));
});

test('bestWindows returns [] when the date has no data', () => {
  assert.deepEqual(bestWindows(times, pm, '2030-01-01', { fromHour: 0, toHour: 23, len: 2, top: 2 }), []);
});

test('hourlyFor maps hours to values for one date only', () => {
  const h = hourlyFor([...times, '2026-11-30T00:00'], [...pm, 5], date);
  assert.equal(h[14], 20);
  assert.equal(Object.keys(h).length, 24);
});

test('addDays crosses month and year boundaries', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('cache keys round coordinates so nearby requests share a cache entry', () => {
  assert.equal(roundCoord(28.61389, 2), 28.61);
  assert.equal(aqCacheKey(28.6139, 77.209), aqCacheKey(28.6141, 77.2091));
  assert.notEqual(aqCacheKey(28.61, 77.2), weatherCacheKey(28.61, 77.2));
});
