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
