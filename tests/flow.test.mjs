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
  assert.deepEqual(num({ service: 'architecture', type: 'house' }), HOUSE);
  for (const id of ['typeB', 'prefs', 'cladding', 'style', 'colors', 'furniture', 'parking']) {
    assert.ok(!ids({ service: 'architecture', type: 'house' }).includes(id), id);
  }
  assert.ok(ids({ service: 'architecture', type: 'house' }).includes('garage'));
});

test('no land plot skips 5 and 6: 1 → 2 → 3 → 4 → 7', () => {
  const a = { service: 'architecture', type: 'house', land: { value: null, flag: 'none' } };
  assert.deepEqual(num(a).slice(0, 5), [1, 2, 3, 4, 7]);
  assert.ok(!ids(a).includes('landStage'));
  assert.ok(!ids(a).includes('location'));
});

test('stale land stage answer does not bring 6 back when there is no land', () => {
  const a = { service: 'architecture', type: 'house', land: { value: null, flag: 'none' }, landStage: 'own' };
  assert.ok(!ids(a).includes('location'));
});

test('"I don\'t know" land area keeps the normal path', () => {
  const a = { service: 'architecture', type: 'house', land: { value: null, flag: 'unknown' } };
  assert.deepEqual(num(a), HOUSE);
});

test('still searching for land skips 6', () => {
  const a = { service: 'architecture', type: 'house', land: { value: 600, flag: null }, landStage: 'searching' };
  assert.deepEqual(num(a).slice(0, 6), [1, 2, 3, 4, 5, 7]);
});

test('own / chosen land shows 6', () => {
  for (const s of ['own', 'chosen']) {
    assert.ok(ids({ service: 'architecture', type: 'house', landStage: s }).includes('location'));
  }
});

test('payment follows the last question; back from the result goes to payment', () => {
  const a = { service: 'architecture', type: 'house' };
  assert.equal(flow.nextScreenId(content, 'terrace', a), 'payment');
  assert.equal(flow.prevScreenId(content, 'payment', a), 'terrace');
  assert.equal(flow.nextScreenId(content, 'payment', a), flow.RESULT);
});

test('priorities come right after 6, or after 4 when there is no land; not for Այլ', () => {
  assert.equal(flow.nextScreenId(content, 'location', { service: 'architecture', type: 'house' }), 'priorities');
  assert.equal(flow.nextScreenId(content, 'priorities', { service: 'architecture', type: 'house' }), 'area');
  const noLand = { service: 'architecture', type: 'shop', land: { flag: 'none' } };
  assert.equal(flow.nextScreenId(content, 'budget', noLand), 'priorities');
  assert.equal(flow.prevScreenId(content, 'area', noLand), 'priorities');
  assert.equal(flow.prevScreenId(content, 'priorities', noLand), 'budget');
  const searching = { service: 'architecture', type: 'hotel', landStage: 'searching' };
  assert.equal(flow.nextScreenId(content, 'landStage', searching), 'priorities');
  for (const type of ['house', 'shop', 'office', 'bizcenter', 'hotel', 'restaurant']) assert.ok(ids({ service: 'architecture', type }).includes('priorities'), type);
  assert.ok(!ids({ service: 'architecture', type: 'other' }).includes('priorities'));
  assert.equal(flow.nextScreenId(content, 'location', { service: 'architecture', type: 'other' }), 'area');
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
    const got = ids({ service: 'architecture', type }).filter((id) => ['garage', 'pool', 'terrace', 'parking'].includes(id));
    assert.deepEqual(got, want, type);
  }
});

test('Այլ: only type, land, start, budget, land stage, location, area, floors, people, parking, payment', () => {
  assert.deepEqual(ids({ service: 'architecture', type: 'other' }),
    ['service', 'type', 'land', 'start', 'budget', 'landStage', 'location', 'area', 'floors', 'typeB', 'parking', 'payment']);
});

test('parking spaces are asked only after a yes', () => {
  for (const [v, shown] of [['underground', true], ['surface', true], ['no', false], ['unknown', false]]) {
    assert.equal(ids({ service: 'architecture', type: 'office', parking: v }).includes('parkingSpaces'), shown, v);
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
    const answers = { service: 'architecture', type };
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
  const a = { service: 'architecture', type: 'shop', 'typeB@shop': flow.SKIPPED, bathrooms: flow.SKIPPED };
  const tb = flow.resolveScreen(content, flow.findScreen(content, 'typeB'), a);
  assert.ok(flow.isComplete(content, tb, a));
  assert.ok(flow.isComplete(content, flow.findScreen(content, 'bathrooms'), a));
  // screen 10 is not optional
  const ta = flow.resolveScreen(content, flow.findScreen(content, 'typeA'), { service: 'architecture', type: 'shop' });
  assert.ok(!ta.optional);
});

test('answers of questions not on the path are dropped', () => {
  const a = flow.activeAnswers(content, { service: 'architecture', type: 'shop', pool: 'indoor', garage: 'one', terrace: 'yard', windows: 'yes' });
  assert.deepEqual([a.pool, a.garage, a.terrace, a.windows], [undefined, undefined, undefined, 'yes']);
});

test('"Այլ" on screen 1 needs the typed building type', () => {
  const s = flow.findScreen(content, 'type');
  assert.ok(!flow.isComplete(content, s, { service: 'architecture', type: 'other' }));
  assert.ok(!flow.isComplete(content, s, { service: 'architecture', type: 'other', 'type:text': '  ' }));
  assert.ok(flow.isComplete(content, s, { service: 'architecture', type: 'other', 'type:text': 'Ավտոլվացում' }));
});

test('business centre B lists only the spaces chosen on screen 9', () => {
  const answers = { service: 'architecture', type: 'bizcenter', 'rooms@bizcenter': { counts: { officeBlock: 2, storage: 0 }, custom: [{ name: 'Ֆիթնես', qty: 1 }] } };
  const opts = flow.roomOptions(content, answers).map((o) => o.value);
  assert.deepEqual(opts, ['officeBlock', 'custom:Ֆիթնես']);
  const empty = flow.roomOptions(content, { service: 'architecture', type: 'bizcenter' }).map((o) => o.value);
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
  const a = { service: 'architecture', type: 'house' };
  assert.equal(flow.progress(content, 'service', a), 0);
  assert.ok(flow.progress(content, 'type', a) > 0);
  assert.ok(flow.progress(content, 'area', a) > flow.progress(content, 'land', a));
  assert.equal(flow.progress(content, flow.RESULT, a), 1);
});

test('payment (22) is required before the result', () => {
  const s = flow.findScreen(content, 'payment');
  assert.ok(!flow.isComplete(content, s, {}));
  assert.ok(flow.isComplete(content, s, { payment: 'three' }));
  assert.equal(flow.prevScreenId(content, flow.RESULT, { service: 'architecture', type: 'house' }), 'payment');
});

// ---------- service choice (screen 0) and isolation of the two services ----------

test('screen 0: the service question with exactly two options, architecture in the brand colour, interior black', () => {
  const s = content.screens[0];
  assert.equal(s.id, 'service');
  assert.deepEqual(s.options.map((o) => o.value), ['architecture', 'interior']);
  assert.deepEqual(s.options.map((o) => [!!o.accent, !!o.dark]), [[true, false], [false, true]]);
  assert.ok(s.options.every((o) => !o.note), 'no extra text');
  assert.equal(s.branch, undefined);
});

test('before a service is chosen only screen 0 is on the path', () => {
  assert.deepEqual(ids({}), ['service']);
  assert.deepEqual(ids({ type: 'house' }), ['service'], 'old answers alone do not open the architecture branch');
});

test('architecture: screen 0, then the unchanged questionnaire; Back from "type" goes to screen 0', () => {
  const a = { service: 'architecture', type: 'house' };
  assert.equal(flow.nextScreenId(content, 'service', a), 'type');
  assert.equal(flow.prevScreenId(content, 'type', a), 'service');
  assert.deepEqual(ids(a).slice(0, 3), ['service', 'type', 'land']);
});

// every interior question; which of them are asked depends on the type of space (see the path test)
const I15 = ['spaceType', 'purpose', 'areaM2', 'condition', 'occupants', 'visitors', 'layout', 'constraints', 'retained',
  'functions', 'systems', 'style', 'interiorPriorities', 'fitoutBudget', 'deadline'];
const screen = (id) => flow.findScreen(content, id);
const done = (id, answers) => flow.isComplete(content, flow.resolveScreen(content, screen(id), answers), answers);

test('interior: the questions of each type of space in order, then payment and the result; no architecture screen', () => {
  const all = I15;
  const without = (...drop) => all.filter((id) => !drop.includes(id));
  const expected = {
    apartment: without('visitors'), house: without('visitors'), office: without('visitors'),
    shop: without('visitors', 'functions'), cafe: all, other: without('purpose', 'visitors', 'functions')
  };
  for (const [spaceType, list] of Object.entries(expected)) {
    const a = { service: 'interior', spaceType, type: 'house', land: { value: 600 }, payment: 'half' };
    assert.deepEqual(ids(a), ['service', ...list, 'interiorPayment'], spaceType);
  }
  assert.equal(screen('zones'), null, 'no rooms question');
  const a = { service: 'interior', spaceType: 'apartment' };
  assert.equal(flow.prevScreenId(content, 'spaceType', a), 'service');
  assert.equal(flow.nextScreenId(content, 'deadline', a), 'interiorPayment');
  assert.equal(flow.nextScreenId(content, 'interiorPayment', a), flow.RESULT);
  assert.equal(flow.prevScreenId(content, flow.RESULT, a), 'interiorPayment');
  for (const s of content.screens.filter((x) => x.branch === 'architecture')) {
    assert.ok(!flow.isVisible(content, s.id, a), s.id);
  }
});
test('interior payment reuses the payment screen and option ids, stored separately', () => {
  const p = screen('payment'); const ip = screen('interiorPayment');
  assert.deepEqual(ip.options, p.options);
  assert.equal(ip.title, p.title); assert.equal(ip.nextLabel, p.nextLabel);
  const arch = flow.activeAnswers(content, { service: 'architecture', type: 'house', interiorPayment: 'three', payment: 'half' });
  assert.equal(arch.interiorPayment, undefined);
  const int = flow.activeAnswers(content, { service: 'interior', interiorPayment: 'three', payment: 'half' });
  assert.equal(int.payment, undefined);
  assert.equal(int.interiorPayment, 'three');
});

test('interior answer keys do not collide with architecture keys', () => {
  const arch = new Set(content.screens.filter((s) => s.branch === 'architecture').map((s) => s.id));
  for (const id of I15) assert.ok(!arch.has(id), id);
});

test('area (03): decimals with comma or point, invalid input blocks "Առաջ"', async () => {
  const { parseArea } = await import('../js/format.js');
  assert.equal(parseArea('70,5'), 70.5);
  assert.equal(parseArea('70.5'), 70.5);
  assert.equal(parseArea('70,25'), 70.25);
  assert.equal(parseArea(' 1 200,5 '), 1200.5);
  for (const bad of ['', '0', '0,00', '-5', '70,555', 'abc', '70,', ',5', '7e2', '1,2,3']) assert.equal(parseArea(bad), null, bad);
  const a = { service: 'interior' };
  assert.ok(done('areaM2', { ...a, areaM2: 70.5 }));
  assert.ok(done('areaM2', { ...a, areaM2: 70.1 }));
  assert.ok(!done('areaM2', { ...a, areaM2: null }));
  assert.ok(!done('areaM2', { ...a, areaM2: 70.555 }));
  assert.ok(!done('areaM2', { ...a, areaM2: 0 }));
});

test('area (A6): at least 1 m², two decimals at most, the upper bound unchanged', async () => {
  const { parseArea } = await import('../js/format.js');
  for (const [text, value] of [['1', 1], ['1,00', 1], ['1.01', 1.01], ['1,01', 1.01], ['1,5', 1.5], ['100000', 100000], ['100 000,00', 100000]]) {
    assert.equal(parseArea(text), value, text);
  }
  for (const bad of ['0', '0,5', '0.99', '0,99', '0,999', '1,001', '100000,01', '100001', '1;5', '1e0', '—']) assert.equal(parseArea(bad), null, bad);
  const a = { service: 'interior' };
  for (const ok of [1, 1.01, 99.99, 100000]) assert.ok(done('areaM2', { ...a, areaM2: ok }), String(ok));
  // a draft saved before the minimum (e.g. 0.5 m²) is not complete, so the screen is asked again
  for (const old of [0.01, 0.5, 0.99, 100000.01]) assert.ok(!done('areaM2', { ...a, areaM2: old }), String(old));
  const answers = { service: 'interior', spaceType: 'apartment', 'purpose@home': 'residence', areaM2: 0.5 };
  assert.equal(flow.firstIncomplete(content, answers), 'areaM2');
});

test('"Այլ" needs the text; stale text of a deselected option is dropped', () => {
  const a = { service: 'interior', spaceType: 'other' };
  assert.ok(!done('spaceType', a));
  assert.ok(done('spaceType', { ...a, 'spaceType:text': 'Ստուդիա' }));
  const active = flow.activeAnswers(content, { service: 'interior', spaceType: 'apartment', 'spaceType:text': 'Ստուդիա' });
  assert.equal(active['spaceType:text'], undefined);
  const m = { service: 'interior', constraints: ['walls', 'other'] };
  assert.ok(!done('constraints', m));
  assert.ok(done('constraints', { ...m, 'constraints:text': 'Սյուն' }));
  const m2 = flow.activeAnswers(content, { service: 'interior', constraints: ['walls'], 'constraints:text': 'Սյուն' });
  assert.equal(m2['constraints:text'], undefined);
});

test('multi-select: exclusive options and the limit of two', () => {
  const ex = (id, spaceType) => flow.resolveScreen(content, screen(id), { spaceType }).options.filter((o) => o.exclusive).map((o) => o.value);
  assert.deepEqual(ex('constraints', 'apartment'), ['none', 'unknown']);
  assert.deepEqual(ex('functions', 'apartment'), ['none']);
  assert.deepEqual(ex('functions', 'office'), ['none', 'undecided']);
  assert.deepEqual(ex('functions', 'cafe'), ['none', 'undecided']);
  assert.deepEqual(ex('systems', 'house'), ['none', 'unknown']);
  assert.deepEqual(ex('systems', 'shop'), ['none', 'unknown']);
  assert.deepEqual(ex('style', 'apartment'), ['designer']);
  assert.equal(screen('style').max, 2);
  assert.equal(screen('interiorPriorities').max, 2);
  const a = { service: 'interior' };
  assert.ok(done('style', { ...a, style: ['loft', 'minimalist'] }));
  assert.ok(!done('style', { ...a, style: ['loft', 'minimalist', 'classical'] }));
  assert.ok(!done('interiorPriorities', { ...a, interiorPriorities: ['comfort', 'looks', 'tech'] }));
  assert.ok(!done('constraints', { ...a, constraints: [] }));
});
test('options by type of space: purpose (02), dedicated areas (10), technical requirements (11), restrictions (08)', () => {
  const opts = (id, spaceType) => {
    const spec = flow.resolveScreen(content, screen(id), { service: 'interior', spaceType });
    return spec.kind === 'text' ? 'text' : spec.options.map((o) => o.value);
  };
  for (const home of ['apartment', 'house']) {
    assert.deepEqual(opts('purpose', home), ['residence', 'longRent', 'shortRent', 'bothRent', 'other'], home);
    assert.deepEqual(opts('functions', home), ['work', 'storage', 'dressing', 'hobby', 'other', 'none'], home);
    assert.deepEqual(opts('systems', home), ['lighting', 'outlets', 'smart', 'soundproof', 'other', 'none', 'unknown'], home);
  }
  assert.deepEqual(opts('purpose', 'office'), ['ownCompany', 'privateOffice', 'coworking', 'forRent', 'other']);
  assert.deepEqual(opts('purpose', 'shop'), 'text');
  assert.deepEqual(opts('purpose', 'cafe'), ['fastFood', 'bar', 'lounge', 'bistro', 'foodCourt', 'banquet', 'other']);
  assert.deepEqual(opts('functions', 'office'), ['reception', 'waiting', 'meeting', 'executive', 'other', 'none', 'undecided']);
  assert.deepEqual(opts('functions', 'cafe'), ['bar', 'outdoor', 'pickup', 'other', 'none', 'undecided']);
  for (const t of ['office', 'shop', 'cafe', 'other']) {
    assert.deepEqual(opts('systems', t), ['lighting', 'outlets', 'climate', 'soundproof', 'other', 'none', 'unknown'], t);
  }
  for (const t of ['apartment', 'house', 'office', 'shop', 'cafe', 'other']) {
    assert.deepEqual(opts('constraints', t), ['walls', 'finishes', 'other', 'none', 'unknown'], t);
  }
  // titles of 05 for a shop and a café; a café also gets the number of visitors
  const title = (id, spaceType) => flow.resolveScreen(content, screen(id), { spaceType }).title;
  assert.equal(title('occupants', 'apartment'), 'i.occupants.title');
  assert.equal(title('occupants', 'shop'), 'i.occupants.shopStaff');
  assert.equal(title('occupants', 'cafe'), 'i.occupants.cafeStaff');
  assert.ok(flow.isVisible(content, 'visitors', { service: 'interior', spaceType: 'cafe' }));
  assert.ok(done('visitors', { service: 'interior', spaceType: 'cafe', visitors: { value: 40, flag: null } }));
  assert.ok(!done('visitors', { service: 'interior', spaceType: 'cafe' }));
});

test('a shop writes its kind; answers of another type of space are not used', () => {
  const shop = { service: 'interior', spaceType: 'shop' };
  assert.equal(flow.answerKey(screen('purpose'), shop), 'purpose@shop');
  assert.ok(!done('purpose', shop));
  assert.ok(!done('purpose', { ...shop, 'purpose@shop': '  ' }));
  assert.ok(done('purpose', { ...shop, 'purpose@shop': 'Հագուստի' }));
  // apartment and house share their lists, so switching between them keeps the answers
  assert.equal(flow.answerKey(screen('functions'), { spaceType: 'house' }), flow.answerKey(screen('functions'), { spaceType: 'apartment' }));
  const answers = { service: 'interior', spaceType: 'office', 'purpose@home': 'residence', 'purpose@home:text': 'x', 'purpose@office': 'other',
    'purpose@office:text': 'Ստուդիա', 'functions@home': ['work'], 'functions@office': ['meeting'], 'systems@home': ['smart'], 'systems@business': ['climate'] };
  const a = flow.activeAnswers(content, answers);
  assert.equal(a['purpose@home'], undefined); assert.equal(a['purpose@home:text'], undefined);
  assert.equal(a['purpose@office'], 'other'); assert.equal(a['purpose@office:text'], 'Ստուդիա');
  assert.equal(a['functions@home'], undefined); assert.deepEqual(a['functions@office'], ['meeting']);
  assert.equal(a['systems@home'], undefined); assert.deepEqual(a['systems@business'], ['climate']);
  // the text of "Այլ" goes when another option is chosen
  const b = flow.activeAnswers(content, { ...answers, 'purpose@office': 'coworking' });
  assert.equal(b['purpose@office:text'], undefined);
  // "Այլ" (other) has no purpose and no dedicated areas; a shop has no dedicated areas
  const other = flow.activeAnswers(content, { ...answers, spaceType: 'other' });
  assert.equal(other['purpose@office'], undefined); assert.equal(other['functions@office'], undefined);
  assert.equal(flow.firstIncomplete(content, { service: 'interior', spaceType: 'shop' }), 'purpose');
});
test('optional notes: children only for homes, kept items only when something is kept', () => {
  const occ = screen('occupants');
  assert.ok(flow.evalCond(occ.extra.showIf, { spaceType: 'apartment' }));
  assert.ok(!flow.evalCond(occ.extra.showIf, { spaceType: 'shop' }));
  assert.ok(!flow.evalCond(occ.extra.showIf, { spaceType: 'other' }));
  const home = { service: 'interior', spaceType: 'house' };
  assert.ok(done('occupants', { ...home, 'occupants@people': { value: 3, flag: null } }));
  assert.ok(done('occupants', { ...home, 'occupants@people': { value: null, flag: 'unknown' } }));
  assert.ok(!done('occupants', { ...home, 'occupants@people': { value: 0, flag: null } }));
  const shop = flow.activeAnswers(content, { service: 'interior', spaceType: 'shop', 'occupants@shopStaff': { value: 3 }, 'occupants@shopStaff:extra': '5 տարեկան' });
  assert.equal(shop['occupants@shopStaff:extra'], undefined);
  const kept = flow.activeAnswers(content, { ...home, 'occupants@people': { value: 3 }, 'occupants@people:extra': '5 տարեկան' });
  assert.equal(kept['occupants@people:extra'], '5 տարեկան');
  assert.equal(screen('retained').auto, false);
  const none = flow.activeAnswers(content, { service: 'interior', retained: 'nothing', 'retained:extra': 'բազմոց' });
  assert.equal(none['retained:extra'], undefined);
  const keep = flow.activeAnswers(content, { service: 'interior', retained: 'both', 'retained:extra': 'բազմոց' });
  assert.equal(keep['retained:extra'], 'բազմոց');
});
test('fit-out budget (14): amount and currency, or undecided', () => {
  const a = { service: 'interior' };
  assert.ok(done('fitoutBudget', { ...a, fitoutBudget: { value: 5000000, currency: 'AMD', flag: null } }));
  assert.ok(done('fitoutBudget', { ...a, fitoutBudget: { value: null, currency: 'USD', flag: 'undecided' } }));
  assert.ok(!done('fitoutBudget', { ...a, fitoutBudget: { value: null, currency: 'AMD', flag: null } }));
});

test('switching to architecture drops every interior answer', () => {
  const answers = {
    service: 'architecture', type: 'house', spaceType: 'cafe', areaM2: 70.5, 'purpose@cafe': 'bar', 'purpose@cafe:text': 'x',
    'occupants@cafeStaff': { value: 3 }, visitors: { value: 40 }, 'functions@cafe': ['bar'], 'systems@business': ['climate'], interiorPriorities: ['comfort'], fitoutBudget: { value: 1, currency: 'AMD' }, interiorPayment: 'half',
    interiorPackage: 'i2'
  };
  const a = flow.activeAnswers(content, answers);
  assert.deepEqual(Object.keys(a).sort(), ['service', 'type']);
});

test('every screen except screen 0 belongs to a service', () => {
  for (const s of content.screens.slice(1)) assert.ok(['architecture', 'interior'].includes(s.branch), s.id);
});

test('switching to interior drops architecture answers, package and gift data', () => {
  const answers = {
    service: 'interior', type: 'house', land: { value: 600 }, 'rooms@house': { counts: { bedroom: 2 } },
    'type:text': 'x', pool: 'outdoor', priorities: ['light'], payment: 'half', package: 'architecture', contact: { method: 'call' }
  };
  const a = flow.activeAnswers(content, answers);
  assert.deepEqual(Object.keys(a).sort(), ['contact', 'service']);
  // back to architecture: the stored architecture answers are there again
  const b = flow.activeAnswers(content, { ...answers, service: 'architecture' });
  assert.equal(b.pool, 'outdoor');
  assert.equal(b.package, 'architecture');
});

test('interior packages: four, the six core services in each, no prices in the site files', () => {
  const p = content.interior.packages;
  assert.deepEqual(p.map((x) => x.value), ['i1', 'i2', 'i3', 'i4']);
  assert.equal(content.interior.core.length, 6);
  assert.deepEqual(p[0].extra, []);
  assert.deepEqual(p[3].extra, ['i.inc.drawingsI4', 'i.inc.render360', 'i.inc.supervision']);
  assert.ok(!/\d{4}/.test(JSON.stringify(content.interior)), 'no amounts');
  assert.deepEqual(content.branchFields, { architecture: ['package'], interior: ['interiorPackage'] });
  const arch = flow.activeAnswers(content, { service: 'architecture', type: 'house', interiorPackage: 'i2', package: 'concept' });
  assert.equal(arch.interiorPackage, undefined);
  const int = flow.activeAnswers(content, { service: 'interior', interiorPackage: 'i2', package: 'concept' });
  assert.equal(int.package, undefined);
  assert.equal(int.interiorPackage, 'i2');
});
