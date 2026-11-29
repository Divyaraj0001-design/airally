import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcCPCBSubIndex, calcCPCBNAQI, usAqiCategory, WHO_GUIDELINES } from '../src/lib/aqi.js';

test('CPCB sub-index hits the published breakpoint boundaries (PM2.5)', () => {
  assert.equal(calcCPCBSubIndex(0, 'pm2_5'), 0);
  assert.equal(calcCPCBSubIndex(30, 'pm2_5'), 50);
  assert.equal(calcCPCBSubIndex(60, 'pm2_5'), 100);
  assert.equal(calcCPCBSubIndex(90, 'pm2_5'), 200);
  assert.equal(calcCPCBSubIndex(250, 'pm2_5'), 400);
});

test('CPCB sub-index interpolates linearly inside a band', () => {
  // 45 ug/m3 sits halfway through the 30-60 band (51-100) -> ~75
  const v = calcCPCBSubIndex(45, 'pm2_5');
  assert.ok(v >= 74 && v <= 76, `got ${v}`);
});

test('CPCB sub-index is monotonic non-decreasing for every pollutant', () => {
  for (const p of ['pm2_5', 'pm10', 'no2', 'o3', 'co', 'so2'] as const) {
    let prev = -1;
    for (let c = 0; c <= 800; c += 5) {
      const v = calcCPCBSubIndex(c, p);
      assert.ok(v >= prev, `${p} dropped at ${c}: ${v} < ${prev}`);
      prev = v;
    }
  }
});

test('CPCB sub-index caps at 500 above the top breakpoint', () => {
  assert.equal(calcCPCBSubIndex(10_000, 'pm2_5'), 500);
  assert.equal(calcCPCBSubIndex(10_000, 'pm10'), 500);
});

test('NAQI picks the dominant pollutant and the matching category', () => {
  const r = calcCPCBNAQI(150, 120);
  assert.equal(r.dominantPollutant, 'PM2.5');
  assert.equal(r.category, 'Very Poor');
  assert.equal(r.naqi, calcCPCBSubIndex(150, 'pm2_5'));

  const clean = calcCPCBNAQI(10, 20);
  assert.equal(clean.category, 'Good');
});

test('NAQI category thresholds', () => {
  assert.equal(calcCPCBNAQI(30, 0).category, 'Good');
  assert.equal(calcCPCBNAQI(60, 0).category, 'Satisfactory');
  assert.equal(calcCPCBNAQI(90, 0).category, 'Moderate');
  assert.equal(calcCPCBNAQI(120, 0).category, 'Poor');
  assert.equal(calcCPCBNAQI(250, 0).category, 'Very Poor');
  assert.equal(calcCPCBNAQI(380, 0).category, 'Severe');
});

test('US AQI category boundaries', () => {
  assert.equal(usAqiCategory(50).label, 'Good');
  assert.equal(usAqiCategory(51).label, 'Moderate');
  assert.equal(usAqiCategory(150).label, 'Unhealthy for Sensitive Groups');
  assert.equal(usAqiCategory(160).label, 'Unhealthy');
  assert.equal(usAqiCategory(250).label, 'Very Unhealthy');
  assert.equal(usAqiCategory(301).label, 'Hazardous');
});

test('WHO 2021 PM2.5 guideline values', () => {
  assert.equal(WHO_GUIDELINES.pm2_5.annual, 5);
  assert.equal(WHO_GUIDELINES.pm2_5.daily, 15);
});
