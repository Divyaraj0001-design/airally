import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAiText, cleanDeep, label, altLabel, blhNote } from '../src/lib/humanize.js';

test('leaked identifiers become words, numbers are untouched', () => {
  assert.equal(cleanAiText('Switch to two_ev for your commute.'), 'Switch to electric two-wheeler for your commute.');
  assert.match(cleanAiText('PM2.5 is 72.9 at outdoorUsAqi 160'), /72\.9/);
  assert.ok(!/outdoorUsAqi/.test(cleanAiText('outdoorUsAqi is high')));
});

test('parenthesised identifier+number noise is removed', () => {
  const out = cleanAiText('Your exposure drops (doseBefore_ug 48.38 µg) a lot.');
  assert.ok(!out.includes('doseBefore_ug'));
  assert.ok(!out.includes('('));
});

test('single-asterisk emphasis is stripped but **bold** is kept', () => {
  assert.equal(cleanAiText('This is *important* today'), 'This is important today');
  assert.equal(cleanAiText('This is **very important**'), 'This is **very important**');
});

test('cleanAiText handles empty input and normalises spacing', () => {
  assert.equal(cleanAiText(''), '');
  assert.equal(cleanAiText('too   many   spaces .'), 'too many spaces.');
});

test('cleanDeep cleans nested text but leaves enum keys and numbers alone', () => {
  const input = { overallRisk: 'high', summary: 'Use two_wheeler less', n: 42, items: [{ text: 'pm2_5 is bad', impact: 'high' }] };
  const out = cleanDeep(input);
  assert.equal(out.overallRisk, 'high');
  assert.equal(out.n, 42);
  assert.equal(out.items[0].impact, 'high');
  assert.equal(out.summary, 'Use two-wheeler less');
  assert.equal(out.items[0].text, 'PM2.5 is bad');
});

test('profile labels are human readable and fall back to the raw value', () => {
  assert.equal(label.commute('wfh'), 'working from home');
  assert.equal(label.mask('n95'), 'N95/FFP2 mask');
  assert.equal(label.fuel('lpg'), 'LPG');
  assert.equal(label.commute('hoverboard'), 'hoverboard');
  assert.equal(label.commute(undefined), undefined);
});

test('altLabel maps known keys and capitalises unknown text', () => {
  assert.equal(altLabel('two_ev'), 'Electric two-wheeler');
  assert.equal(altLabel(' METRO '), 'Metro');
  assert.equal(altLabel('carpool'), 'Carpool');
});

test('boundary-layer note thresholds', () => {
  assert.equal(blhNote(null), null);
  assert.match(blhNote(300)!, /shallow/);
  assert.match(blhNote(700)!, /moderate/);
  assert.match(blhNote(1500)!, /deep/);
});
