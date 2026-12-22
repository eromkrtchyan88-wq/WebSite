// Counts how many openings reach each step. Sends only names from the closed list below (never an
// answer, price, text, page address or identifier), without cookies and referrer. Nothing waits for
// it: app.js loads this file separately, so the site works the same when it is blocked or fails.
// Questions that only some building or space types have are merged with a question everyone has, so
// a name shows the chosen service at most.
export const STEPS = {
  architecture: ['a', [
    ['type', ['type']], ['land', ['land']], ['start', ['start']], ['budget', ['budget']],
    ['area', ['landStage', 'location', 'priorities', 'area']], ['floors', ['floors']],
    ['rooms', ['rooms', 'typeA', 'typeB']],
    ['details', ['bathrooms', 'roof', 'windows', 'garage', 'pool', 'terrace', 'parking', 'parkingSpaces']],
    ['payment', ['payment']], ['result', ['result']]
  ]],
  interior: ['i', [
    ['space', ['spaceType', 'purpose']], ['area', ['areaM2']], ['condition', ['condition']],
    ['people', ['occupants', 'visitors']], ['layout', ['layout']], ['limits', ['constraints']],
    ['keep', ['retained']], ['systems', ['functions', 'systems']], ['style', ['style']],
    ['priorities', ['interiorPriorities']], ['budget', ['fitoutBudget']], ['deadline', ['deadline']],
    ['payment', ['interiorPayment']], ['result', ['result']]
  ]]
};
export const NAMES = ['open', 'start', 'price', 'contact',
  ...Object.values(STEPS).flatMap(([p, list]) => [...list.map(([id]) => `${p}.${id}`), `${p}.price`])];

const answeredId = (key) => key.split(/[@:]/)[0];

// Each name is sent at most once per opening. resumed: a saved draft was reopened, reloaded: the page
// was reloaded; what that opening has already reached is not counted again. Nothing is stored for this.
export function createSteps({ send, resumed = false, reloaded = false }) {
  const seen = new Set();
  const reach = (state, hasPrice, withAnswers) => {
    const out = ['open'];
    const [p, list] = STEPS[state.answers.service] || [];
    if (!p) return out;
    let at = list.findIndex(([, screens]) => screens.includes(state.screen));
    if (withAnswers) {
      const ids = new Set(Object.keys(state.answers).map(answeredId));
      list.forEach(([, screens], n) => { if (screens.some((s) => ids.has(s))) at = Math.max(at, n); });
    }
    if (at < 0) return out;
    out.push('start', ...list.slice(0, at + 1).map(([id]) => `${p}.${id}`));
    if (hasPrice) out.push('price', `${p}.price`);
    return out;
  };
  const count = (names) => {
    const fresh = names.filter((n) => !seen.has(n));
    fresh.forEach((n) => seen.add(n));
    if (fresh.length) send(fresh);
  };
  let first = true;
  return {
    visit(state, hasPrice) {
      const names = reach(state, hasPrice, first && resumed);
      if (first && resumed) names.forEach((n) => seen.add(n));
      if (first && reloaded) seen.add('open');
      first = false;
      count(names);
    },
    contact() { count(['contact']); }
  };
}

export function sender(url) {
  return (names) => {
    try {
      fetch(url, {
        method: 'POST', body: names.join(','), mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', keepalive: true, signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    } catch (e) { /* counting is optional */ }
  };
}
