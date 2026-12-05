// Saved progress (localStorage), UTM parameters and device type.

export function loadState(storageKey) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || typeof data.answers !== 'object') return null;
    return data;
  } catch (e) {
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

const UTM_KEYS = ['utm_source', 'utm_campaign', 'utm_content'];

// Returns the UTM values from a query string, or null if none is present.
export function readUtm(search) {
  const params = new URLSearchParams(search || '');
  const utm = {};
  let found = false;
  for (const k of UTM_KEYS) {
    const v = params.get(k);
    if (v) {
      utm[k] = v.slice(0, 200);
      found = true;
    }
  }
  return found ? utm : null;
}

export function detectDevice(nav) {
  const ua = (nav && nav.userAgent) || '';
  const mobile = /Android|iPhone|iPod|Mobile|Instagram|FBAN|FBAV/i.test(ua) ||
    (/iPad|Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  return mobile ? 'mobile' : 'desktop';
}
