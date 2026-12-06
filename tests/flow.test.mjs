// Branching tests. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as flow from '../js/flow.js';

const content = JSON.parse(readFileSync(new URL('../content/questions.json', import.meta.url), 'utf8'));
const ids = (answers) => flow.path(content, answers).filter((id) => id !== flow.RESULT);
const num = (answers) => ids(answers).map((id) => flow.findScreen(content, id).n).filter(Boolean);

// Screen numbers (n) are those of spec section 2; 15 is the garage, or the parking question for
// office, business centre, hotel, restaurant and other. Preferences 18–21 were removed.
const HOUSE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 22];

test('Առանձնատուն path: no first-floor bedroom question (11), no preferences', () => {
  assert.deepEqual(num({ type: 'house' }), HOUSE);
  for (const id of ['typeB', 'prefs', 'cladding', 'style', 'colors', 'furniture', 'parking']) {
    assert.ok(!ids({ type: 'house' }).includes(id), id);
  }
  assert.ok(ids({ type: 'house' }).includes('garage'));
});

test('no land plot skips 5 and 6: 1 → 2 → 3 → 4 → 7', () => {
  const a = { type: 'house', land: { value: null, flag: 'none' } };
  assert.deepEqual(num(a).slice(0, 5), [1, 2, 3, 4, 7]);
  assert.ok(!ids(a).includes('landStage'));
  assert.ok(!ids(a).includes('location'));
});

test('stale land stage answer does not bring 6 back when there is no land', () => {
  const a = { type: 'house', land: { value: null, flag: 'none' }, landStage: 'own' };
  assert.ok(!ids(a).includes('location'));
});

test('"I don\'t know" land area keeps the normal path', () => {
  const a = { type: 'house', land: { value: null, flag: 'unknown' } };
  assert.deepEqual(num(a), HOUSE);
});

test('still searching for land skips 6', () => {
  const a = { type: 'house', land: { value: 600, flag: null }, landStage: 'searching' };
  assert.deepEqual(num(a).slice(0, 6), [1, 2, 3, 4, 5, 7]);
});

test('own / chosen land shows 6', () => {
  for (const s of ['own', 'chosen']) {
    assert.ok(ids({ type: 'house', landStage: s }).includes('location'));
  }
});

test('payment follows the last question; back from the result goes to payment', () => {
  const a = { type: 'house' };
  assert.equal(flow.nextScreenId(content, 'terrace', a), 'payment');
  assert.equal(flow.prevScreenId(content, 'payment', a), 'terrace');
  assert.equal(flow.nextScreenId(content, 'payment', a), flow.RESULT);
});

test('priorities come right after 6, or after 4 when there is no land; not for Այլ', () => {
  assert.equal(flow.nextScreenId(content, 'location', { type: 'house' }), 'priorities');
  assert.equal(flow.nextScreenId(content, 'priorities', { type: 'house' }), 'area');
  const noLand = { type: 'shop', land: { flag: 'none' } };
  assert.equal(flow.nextScreenId(content, 'budget', noLand), 'priorities');
  assert.equal(flow.prevScreenId(content, 'area', noLand), 'priorities');
  assert.equal(flow.prevScreenId(content, 'priorities', noLand), 'budget');
  const searching = { type: 'hotel', landStage: 'searching' };
  assert.equal(flow.nextScreenId(content, 'landStage', searching), 'priorities');
  for (const type of ['house', 'shop', 'office', 'bizcenter', 'hotel', 'restaurant']) assert.ok(ids({ type }).includes('priorities'), type);
  assert.ok(!ids({ type: 'other' }).includes('priorities'));
  assert.equal(flow.nextScreenId(content, 'location', { type: 'other' }), 'area');
});

test('priorities: one or more answers, no upper limit', () => {
  const s = flow.findScreen(content, 'priorities');
  assert.equal(s.max, undefined);
  const all = ['light', 'warmth', 'layout', 'modern', 'garden', 'budget'];
  assert.deepEqual(s.options.map((o) => o.value), all);
  assert.ok(!flow.isComplete(content, s, {}));
  assert.ok(!flow.isComplete(content, s, { priorities: [] }));
  assert.ok(flow.isComplete(content, s, { priorities: ['light'] }));
  assert.ok(flow.isComplete(content, s, { priorities: all }));
});

test('every package except "Դեռ չգիտեմ" lists what it includes', () => {
  const opts = content.result.packages.options;
  const count = Object.fromEntries(opts.map((o) => [o.value, (o.includes || []).length]));
  assert.deepEqual(count, { concept: 5, architecture: 7, full: 10, supervision: 13, unknown: 0 });
  const bold = (v) => opts.find((o) => o.value === v).includes.map((i) => (i.bold ? 1 : 0)).join('');
  assert.equal(bold('concept'), '00000');
  assert.equal(bold('architecture'), '0011111');
  assert.equal(bold('full'), '0011111110');
  assert.equal(bold('supervision'), '0011101111110');
});

test('summer house is no longer offered', () => {
  const values = flow.findScreen(content, 'type').options.map((o) => o.value);
  assert.deepEqual(values, ['house', 'shop', 'office', 'bizcenter', 'hotel', 'restaurant', 'other']);
  assert.equal(flow.findScreen(content, 'type').options[0].accent, true);
});

test('which optional questions each building type gets', () => {
  const expect = {
    house:      ['garage', 'pool', 'terrace'],
    shop:       [],
    office:     ['terrace', 'parking'],
    bizcenter:  ['terrace', 'parking'],
    hotel:      ['pool', 'terrace', 'parking'],
    restaurant: ['terrace', 'parking'],
    other:      ['parking']
  };
  for (const [type, want] of Object.entries(expect)) {
    const got = ids({ type }).filter((id) => ['garage', 'pool', 'terrace', 'parking'].includes(id));
    assert.deepEqual(got, want, type);
  }
});

test('Այլ: only type, land, start, budget, land stage, location, area, floors, people, parking, payment', () => {
  assert.deepEqual(ids({ type: 'other' }),
    ['type', 'land', 'start', 'budget', 'landStage', 'location', 'area', 'floors', 'typeB', 'parking', 'payment']);
});

test('parking spaces are asked only after a yes', () => {
  for (const [v, shown] of [['underground', true], ['surface', true], ['no', false], ['unknown', false]]) {
    assert.equal(ids({ type: 'office', parking: v }).includes('parkingSpaces'), shown, v);
  }
  assert.ok(!flow.isComplete(content, flow.findScreen(content, 'parkingSpaces'), {}));
  assert.ok(flow.isComplete(content, flow.findScreen(content, 'parkingSpaces'), { parkingSpaces: 20 }));
});

test('type-dependent screens 9, 10, 11', () => {
  const expected = {
    house: ['counter', null],
    shop: ['text', 'choice'],
    office: ['number', 'choice'],
    bizcenter: ['number', 'multi'],
    hotel: ['number', 'multi'],
    restaurant: ['number', 'choice']
  };
  for (const [type, [a, b]] of Object.entries(expected)) {
    const answers = { type };
    const rooms = flow.resolveScreen(content, flow.findScreen(content, 'rooms'), answers);
    const ta = flow.resolveScreen(content, flow.findScreen(content, 'typeA'), answers);
    const tb = flow.resolveScreen(content, flow.findScreen(content, 'typeB'), answers);
    assert.equal(rooms.kind, 'rooms', type);
    assert.equal(ta.kind, a, type);
    assert.equal(flow.answerKey(ta, answers), 'typeA@' + type);
    if (b) { assert.equal(tb.kind, b, type); assert.equal(tb.optional, true, type + ' B is optional'); }
    else assert.equal(tb, null, type + ' has no B');
  }
});

test('screens 11 and 12 can be skipped', () => {
  const a = { type: 'shop', 'typeB@shop': flow.SKIPPED, bathrooms: flow.SKIPPED };
  const tb = flow.resolveScreen(content, flow.findScreen(content, 'typeB'), a);
  assert.ok(flow.isComplete(content, tb, a));
  assert.ok(flow.isComplete(content, flow.findScreen(content, 'bathrooms'), a));
  // screen 10 is not optional
  const ta = flow.resolveScreen(content, flow.findScreen(content, 'typeA'), { type: 'shop' });
  assert.ok(!ta.optional);
});

test('answers of questions not on the path are dropped', () => {
  const a = flow.activeAnswers(content, { type: 'shop', pool: 'indoor', garage: 'one', terrace: 'yard', windows: 'yes' });
  assert.deepEqual([a.pool, a.garage, a.terrace, a.windows], [undefined, undefined, undefined, 'yes']);
});

test('"Այլ" on screen 1 needs the typed building type', () => {
  const s = flow.findScreen(content, 'type');
  assert.ok(!flow.isComplete(content, s, { type: 'other' }));
  assert.ok(!flow.isComplete(content, s, { type: 'other', 'type:text': '  ' }));
  assert.ok(flow.isComplete(content, s, { type: 'other', 'type:text': 'Ավտոլվացում' }));
});

test('business centre B lists only the spaces chosen on screen 9', () => {
  const answers = { type: 'bizcenter', 'rooms@bizcenter': { counts: { officeBlock: 2, storage: 0 }, custom: [{ name: 'Ֆիթնես', qty: 1 }] } };
  const opts = flow.roomOptions(content, answers).map((o) => o.value);
  assert.deepEqual(opts, ['officeBlock', 'custom:Ֆիթնես']);
  const empty = flow.roomOptions(content, { type: 'bizcenter' }).map((o) => o.value);
  assert.deepEqual(empty, ['officeBlock', 'retailSpace', 'eventHall', 'reception', 'storage']);
});

test('number screens accept a number or a flag', () => {
  const land = flow.findScreen(content, 'land');
  assert.ok(!flow.isComplete(content, land, {}));
  assert.ok(!flow.isComplete(content, land, { land: { value: 0 } }));
  assert.ok(flow.isComplete(content, land, { land: { value: 600 } }));
  assert.ok(flow.isComplete(content, land, { land: { flag: 'none' } }));
  const budget = flow.findScreen(content, 'budget');
  assert.ok(flow.isComplete(content, budget, { budget: { value: 150000, currency: 'USD' } }));
  assert.ok(flow.isComplete(content, budget, { budget: { flag: 'undecided' } }));
});

test('progress grows along the path and is 1 at the result', () => {
  const a = { type: 'house' };
  assert.equal(flow.progress(content, 'type', a), 0);
  assert.ok(flow.progress(content, 'area', a) > flow.progress(content, 'land', a));
  assert.equal(flow.progress(content, flow.RESULT, a), 1);
});

test('payment (22) is required before the result', () => {
  const s = flow.findScreen(content, 'payment');
  assert.ok(!flow.isComplete(content, s, {}));
  assert.ok(flow.isComplete(content, s, { payment: 'three' }));
  assert.equal(flow.prevScreenId(content, flow.RESULT, { type: 'house' }), 'payment');
});
