// Branching tests. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as flow from '../js/flow.js';

const content = JSON.parse(readFileSync(new URL('../content/questions.json', import.meta.url), 'utf8'));
const ids = (answers) => flow.path(content, answers).filter((id) => id !== flow.RESULT);
const num = (answers) => ids(answers).map((id) => flow.findScreen(content, id).n).filter(Boolean);

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

test('default path shows every screen 1–22 plus the preferences gate', () => {
  assert.deepEqual(num({ type: 'house' }), ALL);
  assert.ok(ids({ type: 'house' }).includes('prefs'));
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
  assert.deepEqual(num(a), ALL);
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

test('skipping preferences removes 18–21', () => {
  const a = { type: 'house', prefs: 'skip' };
  assert.deepEqual(num(a), ALL.filter((n) => n < 18 || n === 22));
  assert.equal(flow.nextScreenId(content, 'prefs', a), 'payment');
  assert.equal(flow.prevScreenId(content, 'payment', a), 'prefs');
  assert.equal(flow.nextScreenId(content, 'payment', a), flow.RESULT);
});

test('back from 7 goes to 4 when there is no land', () => {
  const a = { type: 'house', land: { flag: 'none' } };
  assert.equal(flow.prevScreenId(content, 'area', a), 'budget');
  assert.equal(flow.nextScreenId(content, 'budget', a), 'area');
});

test('every building type has screens 9, 10, 11', () => {
  const expected = {
    house: ['counter', 'choice'],
    summer: ['multi', 'counter'],
    shop: ['text', 'choice'],
    office: ['number', 'choice'],
    bizcenter: ['number', 'multi'],
    hotel: ['number', 'multi'],
    restaurant: ['number', 'choice'],
    other: ['text', 'number']
  };
  for (const [type, [a, b]] of Object.entries(expected)) {
    const answers = { type };
    const rooms = flow.resolveScreen(content, flow.findScreen(content, 'rooms'), answers);
    const ta = flow.resolveScreen(content, flow.findScreen(content, 'typeA'), answers);
    const tb = flow.resolveScreen(content, flow.findScreen(content, 'typeB'), answers);
    assert.equal(rooms.kind, 'rooms', type);
    assert.equal(ta.kind, a, type);
    assert.equal(tb.kind, b, type);
    assert.equal(tb.optional, true, type + ' B is optional');
    assert.equal(flow.answerKey(ta, answers), 'typeA@' + type);
  }
  const other = flow.resolveScreen(content, flow.findScreen(content, 'rooms'), { type: 'other' });
  assert.deepEqual(other.groups, []);
});

test('screens 11 and 12 can be skipped', () => {
  const a = { type: 'house', 'typeB@house': flow.SKIPPED, bathrooms: flow.SKIPPED };
  const tb = flow.resolveScreen(content, flow.findScreen(content, 'typeB'), a);
  assert.ok(flow.isComplete(content, tb, a));
  assert.ok(flow.isComplete(content, flow.findScreen(content, 'bathrooms'), a));
  // screen 10 is not optional
  const ta = flow.resolveScreen(content, flow.findScreen(content, 'typeA'), { type: 'shop' });
  assert.ok(!ta.optional);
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
