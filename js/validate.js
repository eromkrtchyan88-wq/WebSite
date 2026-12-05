// Contact field validation. Pure functions.

// Returns "+374 77123456"-style normalized phone, or null when invalid.
export function normalizePhone(code, number) {
  const c = String(code || '').replace(/[\s()-]/g, '');
  const cm = /^\+?(\d{1,4})$/.exec(c);
  if (!cm) return null;
  const cc = cm[1];
  let digits = String(number || '').replace(/[\s().-]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  if (cc === '374') {
    if (digits.length === 9 && digits.startsWith('0')) digits = digits.slice(1); // 077 123456
    if (digits.length !== 8) return null;
  } else if (digits.length < 5 || digits.length > 14 || cc.length + digits.length > 15) {
    return null;
  }
  return `+${cc} ${digits}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value) {
  const v = String(value || '').trim();
  if (v.length > 254 || !EMAIL_RE.test(v)) return null;
  return v;
}

export const PHONE_METHODS = ['call', 'whatsapp', 'viber', 'telegram'];
export const METHODS = [...PHONE_METHODS, 'email'];

// Returns { ok, value, error } for the chosen method and the entered values.
export function validateContact({ method, code, phone, email }) {
  if (!METHODS.includes(method)) return { ok: false, error: 'method' };
  if (method === 'email') {
    const v = normalizeEmail(email);
    return v ? { ok: true, value: v } : { ok: false, error: 'email' };
  }
  const v = normalizePhone(code, phone);
  return v ? { ok: true, value: v } : { ok: false, error: 'phone' };
}
