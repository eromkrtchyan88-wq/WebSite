// Pricing tests. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateFee } from '../js/pricing.js';

const none = { windows: 'no', garage: 'no', pool: 'no', terrace: 'no' };

test('pool only → 7000', () => {
  const r = calculateFee({ ...none, pool: 'outdoor' });
  assert.equal(r.fee, 7000);
  assert.equal(r.points, 2);
  assert.equal(r.startingFrom, false);
});

test('indoor pool counts the same as outdoor', () => {
  assert.equal(calculateFee({ ...none, pool: 'indoor' }).fee, 7000);
});

test('garage + terrace → 7000', () => {
  assert.equal(calculateFee({ ...none, garage: 'one', terrace: 'yard' }).fee, 7000);
});

test('two-car garage and roof terrace count once each → 7000', () => {
  assert.equal(calculateFee({ ...none, garage: 'two', terrace: 'roof' }).fee, 7000);
});

test('all four → 10000 (maximum, 5 points)', () => {
  const r = calculateFee({ windows: 'yes', garage: 'two', pool: 'indoor', terrace: 'roof' });
  assert.equal(r.fee, 10000);
  assert.equal(r.points, 5);
  assert.equal(r.startingFrom, false);
});

test('pool + windows → 8000', () => {
  assert.equal(calculateFee({ ...none, pool: 'outdoor', windows: 'yes' }).fee, 8000);
});

test('nothing → 5000', () => {
  const r = calculateFee(none);
  assert.equal(r.fee, 5000);
  assert.equal(r.points, 0);
  assert.equal(r.startingFrom, false);
});

test('one "I don\'t know yet" → "starting from", only "yes" answers counted', () => {
  const r = calculateFee({ ...none, pool: 'unknown', windows: 'yes' });
  assert.equal(r.startingFrom, true);
  assert.equal(r.fee, 6000);
  assert.deepEqual(r.uncertain, ['pool']);
  assert.deepEqual(r.counted, ['windows']);
});

test('all "I don\'t know yet" → starting from 5000', () => {
  const r = calculateFee({ windows: 'unknown', garage: 'unknown', pool: 'unknown', terrace: 'unknown' });
  assert.equal(r.fee, 5000);
  assert.equal(r.startingFrom, true);
  assert.equal(r.uncertain.length, 4);
});

test('other answers never affect the fee', () => {
  const a = {
    ...none, pool: 'outdoor', type: 'hotel', budget: { value: 999999999, currency: 'USD' },
    floors: 12, roof: 'flat', area: { value: 5000 }, land: { value: 10000 }
  };
  assert.equal(calculateFee(a).fee, 7000);
});

test('unanswered pricing questions count as no', () => {
  assert.equal(calculateFee({}).fee, 5000);
  assert.equal(calculateFee({}).startingFrom, false);
});

test('Այլ: fixed range 5000–10000, whatever the answers', () => {
  const r = calculateFee({ type: 'other', pool: 'outdoor', windows: 'yes' });
  assert.deepEqual([r.fee, r.feeMax, r.startingFrom, r.points], [5000, 10000, true, 0]);
  assert.equal(calculateFee({ type: 'house' }).feeMax, null);
});
