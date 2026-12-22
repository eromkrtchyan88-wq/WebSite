import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEPS, NAMES, createSteps, sender } from '../js/steps.js';
import * as flow from '../js/flow.js';

const content = JSON.parse(readFileSync(new URL('../content/questions.json', import.meta.url), 'utf8'));
const TYPES = ['house', 'shop', 'office', 'bizcenter', 'hotel', 'restaurant', 'other'];
const SPACES = content.screens.find((s) => s.id === 'spaceType').options.map((o) => o.value);
const paths = [];
for (const type of TYPES) for (const flag of ['none', undefined]) for (const landStage of ['searching', 'owned']) for (const parking of ['none', 'surface'])
  paths.push({ service: 'architecture', type, land: { flag, value: 777 }, landStage, parking });
for (const spaceType of SPACES) paths.push({ service: 'interior', spaceType });
const walk = (answers) => [...flow.visibleScreens(content, answers).map((s) => s.id), 'result'];

test('every screen belongs to exactly one step, and every path passes every step of its service in order', () => {
  for (const answers of paths) {
    const list = STEPS[answers.service][1];
    const seen = walk(answers).slice(1).map((id) => { const at = list.findIndex(([, s]) => s.includes(id)); assert.ok(at >= 0, id); return at; });
    assert.deepEqual([...new Set(seen)], list.map((_, n) => n), JSON.stringify(answers));
    assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  }
});

test('one opening sends each name once, only names of the closed list, whatever the answers are', () => {
  for (const answers of paths) {
    const sent = [], c = createSteps({ send: (n) => sent.push(...n) });
    c.visit({ screen: 'service', answers: {} }, false);
    const ids = walk(answers).slice(1);
    for (const id of [...ids, ...ids.slice().reverse(), ...ids]) c.visit({ screen: id, answers: { ...answers, area: { value: 123456 }, 'priorities:text': 'secret' } }, id === 'result');
    c.contact(); c.contact();
    const [p, list] = STEPS[answers.service];
    assert.deepEqual([...sent].sort(), ['open', 'start', 'price', 'contact', `${p}.price`, ...list.map(([id]) => `${p}.${id}`)].sort());
    assert.ok(sent.every((n) => NAMES.includes(n)));
  }
});

test('names that depend on the building or space type are not in the list', () => {
  for (const id of ['garage', 'pool', 'parking', 'visitors', 'landStage', 'location', 'terrace', 'functions', 'house', 'cafe']) assert.ok(!NAMES.some((n) => n.includes(id)), id);
});

test('a reopened draft continues its opening; a reload is not a new opening; a second service is counted once', () => {
  const run = (opts, ...visits) => { const sent = [], c = createSteps({ send: (n) => sent.push(...n), ...opts }); visits.forEach((v) => c.visit(...v)); return sent; };
  const A = { service: 'architecture', type: 'house', land: { value: 1 }, start: 'x' };
  assert.deepEqual(run({ resumed: true, reloaded: true }, [{ screen: 'budget', answers: A }, false], [{ screen: 'area', answers: A }, false]), ['a.area']);
  // went back to an earlier question, then reloaded
  assert.deepEqual(run({ resumed: true }, [{ screen: 'type', answers: A }, false], [{ screen: 'start', answers: A }, false], [{ screen: 'budget', answers: A }, false]), ['a.budget']);
  assert.deepEqual(run({ reloaded: true }, [{ screen: 'service', answers: {} }, false]), []);
  assert.deepEqual(run({}, [{ screen: 'service', answers: {} }, false], [{ screen: 'type', answers: { service: 'architecture' } }, false], [{ screen: 'service', answers: { service: 'architecture' } }, false], [{ screen: 'spaceType', answers: { service: 'interior' } }, false]),
    ['open', 'start', 'a.type', 'i.space']);
});

test('the request has only names: no cookies, referrer or other fields; a failure is silent', async () => {
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (...a) => { calls.push(a); throw new Error('blocked'); };
  sender('https://c.test/c')(['open', 'start']);
  globalThis.fetch = () => { throw new Error('sync'); };
  sender('https://c.test/c')(['open']);
  globalThis.fetch = real; await new Promise((r) => setTimeout(r, 20));
  const [url, o] = calls[0]; assert.equal(url, 'https://c.test/c'); assert.equal(o.body, 'open,start');
  assert.equal(o.credentials, 'omit'); assert.equal(o.referrerPolicy, 'no-referrer'); assert.equal(o.headers, undefined);
});
