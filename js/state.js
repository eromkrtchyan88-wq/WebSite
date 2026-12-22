// Unfinished answers, kept only in the visitor's browser (localStorage) and never sent anywhere.
// They are cleared once they are older than maxAgeMs (counted from the last change).

// Old fields from earlier versions (contact details, ad labels, request ids): never kept.
const DROPPED = ['utm', 'estimateIds', 'confirmGift', 'requestId', 'showRequestId'];

// A time later than now (beyond a small clock correction) cannot come from a real change: treated as broken.
const FUTURE_SLACK_MS = 60 * 1000;

export function isExpired(data, maxAgeMs, now = Date.now()) {
  const at = data && typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
  return !Number.isFinite(at) || now - at > maxAgeMs || at - now > FUTURE_SLACK_MS;
}

// Stores one answer. The time of the last change moves only when the value really changes,
// so choosing the same answer again does not extend the limit. Returns true when it changed.
export function setAnswer(state, key, value, now = Date.now()) {
  const changed = JSON.stringify(state.answers[key]) !== JSON.stringify(value);
  state.answers[key] = value;
  if (changed) state.updatedAt = new Date(now).toISOString();
  return changed;
}

export function loadState(storageKey, maxAgeMs, now = Date.now()) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !data.answers || typeof data.answers !== 'object' || isExpired(data, maxAgeMs, now)) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    for (const k of DROPPED) delete data[k];
    delete data.answers.contact;
    return data;
  } catch (e) {
    clearState(storageKey);
    return null;
  }
}

export function saveState(storageKey, state) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (e) {
    /* private mode or storage full: the questionnaire still works, only without restore */
  }
}

export function clearState(storageKey) {
  try {
    window.localStorage.removeItem(storageKey);
  } catch (e) {
    /* ignore */
  }
}

// Removes progress saved by earlier versions under other keys (e.g. private test copies).
export function clearOldKeys(storageKey) {
  try {
    const ls = window.localStorage;
    const old = [];
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (k && k !== storageKey && k.startsWith('design-questionnaire.')) old.push(k);
    }
    old.forEach((k) => ls.removeItem(k));
  } catch (e) {
    /* ignore */
  }
}
