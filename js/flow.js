// Navigation and branching. Pure functions only (no DOM), so they can be unit-tested in Node.

import { AREA_MIN, AREA_MAX } from './format.js';

export const SKIPPED = '__skipped';
export const RESULT = 'result';

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// Evaluates a 'showIf' condition from questions.json against the current answers.
export function evalCond(cond, answers) {
  if (!cond) return true;
  if (cond.all) return cond.all.every((c) => evalCond(c, answers));
  if (cond.any) return cond.any.some((c) => evalCond(c, answers));
  if (cond.not) return !evalCond(cond.not, answers);
  const v = getPath(answers, cond.path);
  if ('eq' in cond) return v === cond.eq;
  if ('ne' in cond) return v !== cond.ne;
  if ('in' in cond) return cond.in.includes(v);
  if ('notIn' in cond) return !cond.notIn.includes(v);
  throw new Error('Unknown condition: ' + JSON.stringify(cond));
}

// Where an answer is stored. Type-dependent screens (9, 10, 11) keep a separate answer per
// building type, so switching the type on screen 1 never mixes up room lists.
// Screens with 'variants' keep one answer per variant ('id@key'): an interior question whose options
// (or title, or kind) depend on the type of space.
export function answerKey(screen, answers) {
  if (screen.variants) return `${screen.id}@${pickVariant(screen, answers).key}`;
  return screen.byType ? `${screen.id}@${answers.type}` : screen.id;
}

// The first variant whose 'showIf' holds; the last one is the default.
export function pickVariant(screen, answers) {
  return screen.variants.find((v) => evalCond(v.showIf, answers)) || screen.variants[screen.variants.length - 1];
}

// Returns the screen definition with type-specific content merged in (screens 9–11).
export function resolveScreen(content, screen, answers) {
  if (screen.variants) {
    const { key, showIf, ...variant } = pickVariant(screen, answers);
    return { ...screen, ...variant };
  }
  if (!screen.byType) return screen;
  const typeDef = content.types[answers.type];
  if (!typeDef || !typeDef[screen.id]) return null;
  return { ...typeDef[screen.id], ...screen, kind: screen.kind || typeDef[screen.id].kind, title: screen.title || typeDef[screen.id].title };
}

export function findScreen(content, id) {
  return content.screens.find((s) => s.id === id) || null;
}

// A screen is shown when it belongs to the chosen service ('branch', screen 0), its 'showIf' holds
// and, for type-dependent screens, when the chosen building type has that screen in 'types'
// (leave it out there to drop the question for that type).
export function visibleScreens(content, answers) {
  return content.screens.filter((s) => (!s.branch || s.branch === answers.service)
    && evalCond(s.showIf, answers)
    && (!s.byType || !answers.type || !!resolveScreen(content, s, answers)));
}

// The answers that count: those of screens on the current path. Answers left over from another
// building type (chosen earlier, then changed on screen 1) are dropped, so they cannot change the fee.
// The other service's answers, and its result-page fields ('branchFields'), are dropped the same way,
// so nothing (answers, package, price, gift) carries over between the two services.
export function activeAnswers(content, answers) {
  const out = { ...answers };
  for (const s of content.screens) {
    if (isVisible(content, s.id, answers)) {
      cleanVisible(content, s, answers, out);
      continue;
    }
    if (s.variants) {
      for (const k of Object.keys(out)) if (k.startsWith(s.id + '@')) delete out[k];
      delete out[s.id + ':extra'];
      for (const k of Object.keys(out)) if (k.startsWith(s.id + ':')) delete out[k];
    } else if (s.byType) {
      if (s.branch && s.branch !== answers.service) {
        for (const k of Object.keys(out)) if (k.startsWith(s.id + '@')) delete out[k];
      }
    } else {
      delete out[s.id];
      delete out[s.id + ':text'];
      delete out[s.id + ':extra'];
    }
  }
  for (const [branch, fields] of Object.entries(content.branchFields || {})) {
    if (branch !== answers.service) for (const f of fields) delete out[f];
  }
  return out;
}

// On a screen that is shown: drops the answers of the other variants, the "Այլ" text of an option
// no longer chosen, and the note field ('extra') when its condition no longer holds.
function cleanVisible(content, s, answers, out) {
  if (s.byType) return;
  const key = answerKey(s, answers);
  if (s.variants) {
    for (const k of Object.keys(out)) {
      if (k.startsWith(s.id + '@') && k !== key && !k.startsWith(key + ':')) delete out[k];
    }
    s = resolveScreen(content, s, answers);
  }
  const v = answers[key];
  const chosen = Array.isArray(v) ? v : [v];
  const textOpt = (s.options || []).some((o) => o.text && chosen.includes(o.value));
  if (s.options && !textOpt) delete out[key + ':text'];
  if (s.extra && !evalCond(s.extra.showIf, answers)) delete out[key + ':extra'];
}

// The first screen on the path without a complete answer, or null. Used on the interior branch, so
// that answers saved before a question changed are asked again instead of being sent incomplete.
export function firstIncomplete(content, answers) {
  for (const s of visibleScreens(content, answers)) {
    const spec = resolveScreen(content, s, answers);
    if (spec && !isComplete(content, spec, answers)) return s.id;
  }
  return null;
}

export function isVisible(content, id, answers) {
  if (id === RESULT) return true;
  return visibleScreens(content, answers).some((s) => s.id === id);
}

export function nextScreenId(content, currentId, answers) {
  const list = visibleScreens(content, answers);
  const i = list.findIndex((s) => s.id === currentId);
  if (i === -1) return list[0].id;
  return i + 1 < list.length ? list[i + 1].id : RESULT;
}

export function prevScreenId(content, currentId, answers) {
  const list = visibleScreens(content, answers);
  if (currentId === RESULT) return list[list.length - 1].id;
  const i = list.findIndex((s) => s.id === currentId);
  return i > 0 ? list[i - 1].id : null;
}

// Sequence of screen ids the visitor goes through with the current answers, ending with RESULT.
export function path(content, answers) {
  return [...visibleScreens(content, answers).map((s) => s.id), RESULT];
}

// 0..1 share of the way to the result, used for the thin progress bar.
export function progress(content, currentId, answers) {
  const p = path(content, answers);
  const i = p.indexOf(currentId);
  if (i < 0) return 0;
  return i / (p.length - 1);
}

// Options for a 'multi' screen whose options come from the room list (business centre, screen 11).
export function roomOptions(content, answers) {
  const typeDef = content.types[answers.type];
  const groups = (typeDef && typeDef.rooms && typeDef.rooms.groups) || [];
  const rooms = answers[`rooms@${answers.type}`] || { counts: {}, custom: [] };
  const all = groups.flatMap((g) => g.items.map((id) => ({ value: id, label: 'room.' + id })));
  const chosen = all.filter((o) => (rooms.counts || {})[o.value] > 0);
  const custom = (rooms.custom || []).filter((c) => c.qty > 0).map((c) => ({ value: 'custom:' + c.name, name: c.name }));
  const picked = [...chosen, ...custom];
  return picked.length ? picked : [...all, ...custom];
}

export function optionsFor(content, spec, answers) {
  if (spec.optionsFrom === 'rooms') return roomOptions(content, answers);
  return spec.options || [];
}

const isExclusive = (spec, v) => (spec.options || []).some((o) => o.value === v && o.exclusive);
const isPositive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const filled = (s) => typeof s === 'string' && s.trim().length > 0;

// Whether the screen has a complete answer (the "Առաջ" button is active).
export function isComplete(content, spec, answers) {
  const key = answerKey(spec, answers);
  const value = answers[key];
  if (spec.optional && value === SKIPPED) return true;
  switch (spec.kind) {
    case 'choice': {
      const opt = (spec.options || []).find((o) => o.value === value);
      if (!opt) return false;
      if (opt.text && opt.text.required) return filled(answers[key + ':text']);
      return true;
    }
    case 'gate':
      return (spec.options || []).some((o) => o.value === value);
    case 'multi': {
      if (!Array.isArray(value) || value.length === 0) return false;
      if (spec.max && value.filter((v) => !isExclusive(spec, v)).length > spec.max) return false;
      const options = optionsFor(content, spec, answers);
      if (!value.every((v) => options.some((o) => o.value === v))) return false;
      const needsText = options.some((o) => o.text && o.text.required && value.includes(o.value));
      return !needsText || filled(answers[key + ':text']);
    }
    case 'area':
      // 1 m² to 100 000 m², two decimals at most; an older draft with less than 1 m² is asked again
      return isPositive(value) && value >= AREA_MIN && value <= AREA_MAX && Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
    case 'numberFlags':
      return !!value && (!!value.flag || isPositive(value.value));
    case 'budget':
      return !!value && (!!value.flag || (isPositive(value.value) && !!value.currency));
    case 'location':
      return !!value && !!value.region;
    case 'counter':
      return true; // shows its start value; "Առաջ" stores it
    case 'number':
      return isPositive(value);
    case 'text':
      return filled(value);
    case 'rooms': {
      if (!spec.required) return true; // an empty programme is a valid answer
      const r = value || {};
      return Object.values(r.counts || {}).some((n) => n > 0) || (r.custom || []).some((c) => c.qty > 0);
    }
    default:
      return false;
  }
}
