// Unfinished answers: kept only in the browser, cleared after 24 hours, old personal fields dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, isExpired, clearOldKeys } from '../js/state.js';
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
