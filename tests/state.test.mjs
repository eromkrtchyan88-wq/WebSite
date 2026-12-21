// Unfinished answers: kept only in the browser, cleared after 24 hours, old personal fields dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, saveState, setAnswer, isExpired, clearOldKeys } from '../js/state.js';
import { CONFIG } from '../js/config.js';

function fakeStorage(entries = {}) {
  const m = new Map(Object.entries(entries));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, map: m
  };
}
const DAY = 24 * 60 * 60 * 1000;
const KEY = 'design-questionnaire.v2';
const now = Date.parse('2026-12-19T12:00:00Z');
const at = (ms) => new Date(now - ms).toISOString();

test('the limit is 24 hours', () => assert.equal(CONFIG.storageMaxAgeMs, DAY));

test('answers newer than 24 hours are restored, older ones are removed', () => {
  globalThis.window = { localStorage: fakeStorage({ [KEY]: JSON.stringify({ v: 1, answers: { service: 'interior' }, updatedAt: at(DAY - 60000) }) }) };
  assert.deepEqual(loadState(KEY, DAY, now).answers, { service: 'interior' });
  window.localStorage.setItem(KEY, JSON.stringify({ v: 1, answers: { service: 'interior' }, updatedAt: at(DAY + 1000) }));
  assert.equal(loadState(KEY, DAY, now), null);
  assert.equal(window.localStorage.getItem(KEY), null, 'expired answers are deleted');
});

test('saved progress without a time, or with a broken one, is removed', () => {
  globalThis.window = { localStorage: fakeStorage({ [KEY]: JSON.stringify({ v: 1, answers: {} }) }) };
  assert.equal(loadState(KEY, DAY, now), null);
  assert.equal(window.localStorage.getItem(KEY), null);
  window.localStorage.setItem(KEY, '{broken');
  assert.equal(loadState(KEY, DAY, now), null);
  assert.equal(window.localStorage.getItem(KEY), null);
  assert.ok(isExpired({ updatedAt: 'x' }, DAY, now));
  assert.ok(isExpired({ updatedAt: new Date(now + 2 * DAY).toISOString() }, DAY, now), 'a time in the future');
});

test('contact details and ad labels saved by earlier versions are dropped', () => {
  globalThis.window = { localStorage: fakeStorage({ [KEY]: JSON.stringify({
    v: 1, updatedAt: at(1000), screen: 'contact', utm: { utm_source: 'x' }, estimateIds: { interior: 'id' }, requestId: 'R1',
    answers: { service: 'architecture', contact: { method: 'call', phone: '77 123456' } }
  }) }) };
  const s = loadState(KEY, DAY, now);
  assert.deepEqual(s.answers, { service: 'architecture' });
  for (const k of ['utm', 'estimateIds', 'requestId']) assert.ok(!(k in s), k);
});

test('copies saved under other keys by earlier versions are removed', () => {
  globalThis.window = { localStorage: fakeStorage({ [KEY]: '{}', [KEY + '.test.abc']: '{}', 'other-site': '1' }) };
  clearOldKeys(KEY);
  assert.deepEqual([...window.localStorage.map.keys()].sort(), [KEY, 'other-site']);
});

// ---- the limit counts from the last real change of an answer (fix plan A1, tests T1–T4) ----
const H = 60 * 60 * 1000;
const T = now;
const iso = (ms) => new Date(ms).toISOString();
const draft = (updatedAt, answers = { service: 'interior' }) => ({ v: 1, lang: 'hy', screen: 'type', answers, updatedAt });

test('T1: an answer at T is restored at T+23h59m with its time unchanged', () => {
  globalThis.window = { localStorage: fakeStorage() };
  const s = draft(iso(T - 1), {});
  setAnswer(s, 'service', 'interior', T);
  saveState(KEY, s);
  const loaded = loadState(KEY, DAY, T + 23 * H + 59 * 60000);
  assert.deepEqual(loaded.answers, { service: 'interior' });
  assert.equal(loaded.updatedAt, iso(T));
});

test('T2: saving again without a changed answer (moving on, language, reopening) keeps the time', () => {
  globalThis.window = { localStorage: fakeStorage() };
  const s = draft(iso(T));
  saveState(KEY, s);
  for (let i = 0; i < 3; i += 1) {
    const loaded = loadState(KEY, DAY, T + 10 * H);       // reopening at T+10h
    loaded.screen = 'area'; loaded.lang = 'en';            // moving between screens, changing the language
    saveState(KEY, loaded);
  }
  assert.equal(loadState(KEY, DAY, T + 10 * H).updatedAt, iso(T));
  assert.equal(loadState(KEY, DAY, T + DAY + 1), null, 'still ends 24 hours after the answer');
});

test('T3: changing an answer at T+20h moves the end to T+44h', () => {
  globalThis.window = { localStorage: fakeStorage() };
  const s = draft(iso(T));
  assert.equal(setAnswer(s, 'type', 'house', T + 20 * H), true);
  saveState(KEY, s);
  assert.ok(loadState(KEY, DAY, T + 44 * H - 1));
  assert.ok(loadState(KEY, DAY, T + 44 * H), 'exactly 24 hours: still kept');
  assert.equal(loadState(KEY, DAY, T + 44 * H + 1), null, '24 hours + 1 ms: removed');
  assert.equal(window.localStorage.getItem(KEY), null);
});

test('choosing the same answer again does not extend the limit', () => {
  const s = draft(iso(T), { service: 'interior', rooms: { counts: { bed: 2 }, custom: [] }, goals: ['a', 'b'] });
  assert.equal(setAnswer(s, 'service', 'interior', T + 5 * H), false);
  assert.equal(setAnswer(s, 'rooms', { counts: { bed: 2 }, custom: [] }, T + 6 * H), false);
  assert.equal(setAnswer(s, 'goals', ['a', 'b'], T + 7 * H), false);
  assert.equal(s.updatedAt, iso(T));
  assert.equal(setAnswer(s, 'goals', ['a'], T + 8 * H), true);
  assert.equal(s.updatedAt, iso(T + 8 * H));
});

test('exact 24-hour boundary: kept at 24h, removed at 24h + 1 ms', () => {
  assert.equal(isExpired({ updatedAt: iso(T) }, DAY, T + DAY), false);
  assert.equal(isExpired({ updatedAt: iso(T) }, DAY, T + DAY + 1), true);
});

test('T4: a broken, missing or future time removes the draft before it is restored', () => {
  for (const updatedAt of [undefined, null, '', 'x', 12345, '2026-13-45T99:00:00Z', iso(T + 2 * 60000), iso(T + 2 * DAY)]) {
    globalThis.window = { localStorage: fakeStorage({ [KEY]: JSON.stringify(draft(updatedAt)), other: 'kept' }) };
    assert.equal(loadState(KEY, DAY, T), null, String(updatedAt));
    assert.equal(window.localStorage.getItem(KEY), null, String(updatedAt));
    assert.equal(window.localStorage.getItem('other'), 'kept', 'other stored data stays');
  }
  // a clock correction of up to a minute is not treated as a future time
  globalThis.window = { localStorage: fakeStorage({ [KEY]: JSON.stringify(draft(iso(T + 30000))) }) };
  assert.ok(loadState(KEY, DAY, T));
});
