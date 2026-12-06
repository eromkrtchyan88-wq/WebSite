// Fee rules: the package chosen on the result page gives a range; points place the fee inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateFee, countPoints, PRICING } from '../js/pricing.js';

const fee = (answers) => calculateFee(answers);
const all = { pool: 'outdoor', terrace: 'roof', garage: 'two', windows: 'yes' };

test('no package chosen → no fee yet', () => {
  assert.equal(calculateFee({ pool: 'outdoor' }), null);
  assert.equal(calculateFee({ package: 'nonsense' }), null);
});

test('points: pool 2, terrace 1, garage 1, windows 1; each counts once', () => {
  assert.equal(countPoints(all).points, 5);
  assert.equal(countPoints(all).maxPoints, 5);
  assert.equal(countPoints({ pool: 'indoor' }).points, 2);
  assert.equal(countPoints({}).points, 0);
});

test('architectural design and full package: 5 000 + 1 000 per point (the earlier rule)', () => {
  for (const pkg of ['architecture', 'full']) {
    assert.equal(fee({ package: pkg }).fee, 5000);
    assert.equal(fee({ package: pkg, pool: 'outdoor' }).fee, 7000);
    assert.equal(fee({ package: pkg, garage: 'one', terrace: 'yard' }).fee, 7000);
    assert.equal(fee({ package: pkg, ...all }).fee, 10000);
  }
});

test('concept only: 3 000–5 000, 400 per point', () => {
  assert.equal(fee({ package: 'concept' }).fee, 3000);
  assert.equal(fee({ package: 'concept', pool: 'outdoor' }).fee, 3800);
  assert.equal(fee({ package: 'concept', ...all }).fee, 5000);
});

test('full package with supervision: 10 000–15 000', () => {
  assert.equal(fee({ package: 'supervision' }).fee, 10000);
  assert.equal(fee({ package: 'supervision', windows: 'yes', pool: 'indoor' }).fee, 13000);
  assert.equal(fee({ package: 'supervision', ...all }).fee, 15000);
});

test('"I don\'t know" package: the whole range 3 000–15 000, points ignored', () => {
  const r = fee({ package: 'unknown', ...all });
  assert.deepEqual([r.fee, r.feeMax, r.startingFrom], [3000, 15000, false]);
});

test('an "I don\'t know yet" pricing answer → "starting from", only "yes" answers counted', () => {
  const r = fee({ package: 'architecture', pool: 'unknown', windows: 'yes' });
  assert.deepEqual([r.fee, r.startingFrom, r.uncertain], [6000, true, ['pool']]);
  assert.equal(r.feeMax, null);
});

test('other answers never affect the fee', () => {
  const a = { package: 'architecture', pool: 'outdoor', type: 'hotel', budget: { value: 999999999, currency: 'USD' },
    floors: 12, roof: 'flat', area: { value: 5000 }, parking: 'underground', parkingSpaces: 40 };
  assert.equal(fee(a).fee, 7000);
});

test('every package fee is a whole hundred inside its range', () => {
  for (const [id, p] of Object.entries(PRICING.packages)) {
    for (const pts of [{}, { windows: 'yes' }, { pool: 'outdoor' }, { pool: 'outdoor', terrace: 'yard' }, all]) {
      const r = fee({ package: id, ...pts });
      assert.ok(r.fee >= p.min && r.fee <= p.max && r.fee % 100 === 0, id);
    }
  }
});
