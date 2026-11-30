const test = require('node:test');
const assert = require('node:assert');
const { rateFor, estimateLabourCost, formatINR } = require('../enhance.js');

test('rateFor matches English and Devanagari trade names', () => {
  assert.strictEqual(rateFor('Mason'), 1000);
  assert.strictEqual(rateFor('मिस्त्री'), 1000);
  assert.strictEqual(rateFor('Helper'), 650);
  assert.strictEqual(rateFor('Electrician'), 950);
  assert.strictEqual(rateFor('Bar-bender'), 900);
  assert.strictEqual(rateFor('Carpenter'), 700);
});

test('estimateLabourCost totals counts × rates and ignores empty rows', () => {
  const est = estimateLabourCost([
    { label: 'Mason', count: '15' },
    { label: 'Helper', count: '08' },
    { label: 'Plumber', count: '0' },
    { label: '', count: '4' }
  ]);
  assert.strictEqual(est.total, 15 * 1000 + 8 * 650);
  assert.strictEqual(est.lines.length, 2);
});

test('formatINR uses Indian digit grouping', () => {
  assert.strictEqual(formatINR(1234567), '12,34,567');
  assert.strictEqual(formatINR(41350), '41,350');
  assert.strictEqual(formatINR(0), '0');
});
