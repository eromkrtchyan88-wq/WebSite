// Number helpers shared by the UI, pricing display and the request.

export const NBSP = ' ';

// 60000000 -> "60 000 000" (with a normal space for inputs, NBSP for display)
export function groupDigits(n, sep = ' ') {
  const digits = String(n).replace(/\D/g, '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

// Parses user input with spaces or other separators into a whole number, or null.
export function parseWhole(text, maxDigits = 12) {
  const digits = String(text || '').replace(/\D/g, '').slice(0, maxDigits);
  return digits ? Number(digits) : null;
}

// Area with up to two decimals (interior screen 3): "70,5", "70.5" and "1 200,25" are accepted.
// Returns the number, or null when the text is empty, not a number with at most two decimals,
// below min (1 m²) or above max. Uses whole hundredths so 70,10 + rounding never drifts.
export const AREA_MIN = 1;
export const AREA_MAX = 100000;
export function parseArea(text, max = AREA_MAX, min = AREA_MIN) {
  const s = String(text == null ? '' : text).replace(/[\s\u00A0]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const hundredths = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!(hundredths > 0) || hundredths < min * 100 || hundredths > max * 100) return null;
  return hundredths / 100;
}

// 70.5 -> "70,5" in Armenian and Russian, "70.5" in English
export function formatArea(n, lang) {
  if (n == null) return '';
  const s = String(n);
  return lang === 'en' ? s : s.replace('.', ',');
}

// 1200000 -> "1 200 000" with non-breaking spaces, for prices on screen and in the copied text
export function formatFee(n) {
  return groupDigits(n, NBSP);
}

// The architecture fee line for a price from calculateFee (pricing.js).
export function feeTitle(t, price) {
  const fee = formatFee(price.fee);
  if (price.feeMax) return t('result.feeBetween', { fee, max: formatFee(price.feeMax) });
  return t(price.startingFrom ? 'result.feeFrom' : 'result.fee', { fee });
}

// The architecture total line for archTotal (result-state.js), with the interior total wording.
export function totalTitle(t, total) {
  const n = formatFee(total.total);
  if (total.totalMax) return t('i.result.range', { total: n, totalMax: formatFee(total.totalMax) });
  return t(total.startingFrom ? 'result.totalFrom' : 'i.result.total', { total: n });
}
