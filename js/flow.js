// Navigation and branching. Pure functions only (no DOM), so they can be unit-tested in Node.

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
export function answerKey(screen, answers) {
  return screen.byType ? `${screen.id}@${answers.type}` : screen.id;
}

// Returns the screen definition with type-specific content merged in (screens 9–11).
export function resolveScreen(content, screen, answers) {
  if (!screen.byType) return screen;
  const typeDef = content.types[answers.type];
  if (!typeDef || !typeDef[screen.id]) return null;
  return { ...typeDef[screen.id], ...screen, kind: screen.kind || typeDef[screen.id].kind, title: screen.title || typeDef[screen.id].title };
}

export function findScreen(content, id) {
  return content.screens.find((s) => s.id === id) || null;
}

// A screen is shown when its 'showIf' holds and, for type-dependent screens, when the chosen
// building type has that screen in 'types' (leave it out there to drop the question for that type).
export function visibleScreens(content, answers) {
  return content.screens.filter((s) => evalCond(s.showIf, answers)
    && (!s.byType || !answers.type || !!resolveScreen(content, s, answers)));
}

// The answers that count: those of screens on the current path. Answers left over from another
// building type (chosen earlier, then changed on screen 1) are dropped, so they cannot change the fee.
export function activeAnswers(content, answers) {
  const hidden = content.screens.filter((s) => !s.byType && !isVisible(content, s.id, answers)).map((s) => s.id);
  const out = { ...answers };
  for (const id of hidden) delete out[id];
  return out;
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
      if (spec.max && value.length > spec.max) return false;
      const allowed = optionsFor(content, spec, answers).map((o) => o.value);
      return value.every((v) => allowed.includes(v));
    }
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
    case 'rooms':
      return true; // an empty programme is a valid answer
    default:
      return false;
  }
}
