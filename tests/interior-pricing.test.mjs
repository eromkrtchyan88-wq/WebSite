// Interior estimate, calculated in the browser: the approved check values, rounding, monotonicity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interiorEstimate, interiorRaw } from '../js/interior-pricing.js';
import { parseArea, AREA_MAX } from '../js/format.js';

const CHECK = [
  [10, 196000, 248000], [15, 280000, 363000], [30, 420000, 608000], [50, 507000, 721000],
  [65, 590000, 782000], [70, 621000, 806000], [100, 832000, 996000], [150, 1214000, 1395000],
  [200, 1608000, 1825000], [300, 2404000, 2711000]
];

test('i1 and i2 match the approved check table', () => {
  for (const [S, i1, i2] of CHECK) {
    assert.deepEqual(interiorEstimate(S, 'i1'), { total: i1, totalMax: null }, `i1 ${S} m²`);
    assert.deepEqual(interiorEstimate(S, 'i2'), { total: i2, totalMax: null }, `i2 ${S} m²`);
  }
});

test('i3 and i4 are ranges: S × 20 000–35 000 and S × 30 000–50 000', () => {
  assert.deepEqual(interiorEstimate(70, 'i3'), { total: 1400000, totalMax: 2450000 });
  assert.deepEqual(interiorEstimate(70, 'i4'), { total: 2100000, totalMax: 3500000 });
  assert.deepEqual(interiorEstimate(70.55, 'i3'), { total: 1411000, totalMax: 2469000 });
  assert.deepEqual(interiorEstimate(12.34, 'i4'), { total: 370000, totalMax: 617000 });
});

test('only the final total is rounded, to the nearest 1000', () => {
  const S = 70.5;
  const raw = interiorRaw(S, 'i1')[0];
  assert.equal(raw, S * (8000 + 12000 / (1 + Math.pow(S / 30, 3))));
  assert.notEqual(raw % 1000, 0);
  assert.equal(interiorEstimate(S, 'i1').total, Math.round(raw / 1000) * 1000);
  for (const pkg of ['i1', 'i2', 'i3', 'i4']) {
    for (const S2 of [0.01, 1, 7.77, 33.33, 99.99, 1234.56]) {
      const e = interiorEstimate(S2, pkg);
      assert.equal(e.total % 1000, 0);
      if (e.totalMax != null) assert.equal(e.totalMax % 1000, 0);
    }
  }
});

test('a larger area never gives a lower total (0.01–5000 m², every hundredth)', () => {
  const prev = { i1: 0, i2: 0 };
  const prevRounded = { i1: 0, i2: 0 };
  for (let h = 1; h <= 500000; h += 1) {
    const S = h / 100;
    for (const pkg of ['i1', 'i2']) {
      const raw = interiorRaw(S, pkg)[0];
      assert.ok(raw >= prev[pkg], `${pkg} raw at ${S}`);
      prev[pkg] = raw;
      const r = interiorEstimate(S, pkg).total;
      assert.ok(r >= prevRounded[pkg], `${pkg} rounded at ${S}`);
      prevRounded[pkg] = r;
    }
  }
});

test('the unrounded i2 total is always above i1 (0.01–5000 m²)', () => {
  for (let h = 1; h <= 500000; h += 1) {
    const S = h / 100;
    assert.ok(interiorRaw(S, 'i2')[0] > interiorRaw(S, 'i1')[0], `at ${S}`);
  }
});

test('invalid area or package gives no estimate', () => {
  for (const S of [0, -5, NaN, Infinity, null, undefined, 'abc']) assert.equal(interiorEstimate(S, 'i1'), null, String(S));
  for (const pkg of [undefined, '', 'i5', 'toString', '__proto__']) assert.equal(interiorEstimate(50, pkg), null, String(pkg));
});

test('area input: comma or dot, at most two decimals, no negative or invalid values', () => {
  assert.equal(parseArea('70,5'), 70.5);
  assert.equal(parseArea('70.55'), 70.55);
  assert.equal(parseArea('1 200,25'), 1200.25);
  for (const bad of ['70,555', '-5', '0', '0,00', 'abc', '7e2', '', '70,', '1,2,3']) assert.equal(parseArea(bad), null, bad);
});

// ---- exact rounding of the linear packages (fix plan A5) ----
// Independent check with BigInt: S in hundredths h, total = h × rate / 100, half-up to 1000 AMD.
const exact = (h, rate) => {
  const amount = BigInt(h) * BigInt(rate);              // 100 × AMD
  return Number(((amount + 50000n) / 100000n) * 1000n);  // (amount/100 + 500) div 1000, × 1000
};

test('i3 and i4 totals equal the exact BigInt result for every hundredth of 0.01–10 000 m²', () => {
  const RATES = { i3: [20000, 35000], i4: [30000, 50000] };
  let diffs = 0;
  for (let h = 1; h <= 1000000; h += 1) {
    const S = parseArea(String(h / 100), AREA_MAX, 0.01); // the formula below the 1 m² input minimum too
    for (const pkg of ['i3', 'i4']) {
      const e = interiorEstimate(S, pkg);
      if (e.total !== exact(h, RATES[pkg][0]) || e.totalMax !== exact(h, RATES[pkg][1])) diffs += 1;
    }
  }
  assert.equal(diffs, 0);
});

test('P4 upper bound check values: 0.29 → 15 000, 2.01 → 101 000, 64.07 → 3 204 000', () => {
  assert.equal(interiorEstimate(0.29, 'i4').totalMax, 15000);
  assert.equal(interiorEstimate(2.01, 'i4').totalMax, 101000);
  assert.equal(interiorEstimate(64.07, 'i4').totalMax, 3204000);
});
