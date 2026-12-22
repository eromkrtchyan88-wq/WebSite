// Result page, bottom: "Copy answers" and the contact links (call, WhatsApp, Viber, email).
// Nothing is sent from the site: copying happens only when the visitor taps the button, and the
// links only open the visitor's own phone, messenger or mail app.
import { h } from './ui.js';
import { buildCopyText } from './copy-text.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Monochrome line icons (24 × 24, currentColor).
const ICONS = {
  call: ['M6.6 3.5h2.6l1.4 4.1-2 1.4a12 12 0 0 0 6.4 6.4l1.4-2 4.1 1.4v2.6a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z'],
  whatsapp: [
    'M12 3.2a8.8 8.8 0 0 0-7.6 13.2L3.3 20.7l4.4-1.1A8.8 8.8 0 1 0 12 3.2z',
    'M9.3 7.9h1.2l.9 2.1-.9.9a5.6 5.6 0 0 0 2.5 2.5l.9-.9 2.1.9v1.2a1 1 0 0 1-1.1 1A6.8 6.8 0 0 1 8.3 9a1 1 0 0 1 1-1.1z'
  ],
  viber: [
    'M12 3c-4.9 0-8 1.6-8 7.2 0 3.5 1.2 5.4 3.4 6.4v3.9l3-2.9h1.6c4.9 0 8-1.6 8-7.4S16.9 3 12 3z',
    'M9.2 7.4h1.1l.8 1.9-.8.8a5 5 0 0 0 2.2 2.2l.8-.8 1.9.8v1.1a.9.9 0 0 1-1 .9 6 6 0 0 1-5.9-5.9.9.9 0 0 1 .9-1z',
    'M13.3 6.6a3.6 3.6 0 0 1 3.1 3.1', 'M13.1 8.3a1.8 1.8 0 0 1 1.6 1.6'
  ],
  email: ['M3.5 5.5h17v13h-17z', 'M3.8 6l8.2 6.6L20.2 6']
};

function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'contact-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

const digits = (s) => String(s || '').replace(/\D/g, '');
const intl = (s) => '+' + digits(s);

// The four links, in this order; a link without its contact detail in config.js is left out.
export function contactLinks(contacts = {}) {
  return [
    contacts.phone && { id: 'call', label: 'reach.call', href: 'tel:' + intl(contacts.phone) },
    contacts.whatsapp && { id: 'whatsapp', label: 'reach.whatsapp', href: 'https://wa.me/' + digits(contacts.whatsapp) },
    contacts.viber && { id: 'viber', label: 'reach.viber', href: 'viber://chat?number=' + encodeURIComponent(intl(contacts.viber)) },
    contacts.email && { id: 'email', label: 'reach.email', href: 'mailto:' + String(contacts.email).trim() }
  ].filter(Boolean);
}

// Copies text to the clipboard. Falls back to a hidden text field for in-app browsers.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    /* fall back below */
  }
  const area = h('textarea', { readonly: true, class: 'copy-buffer', 'aria-hidden': 'true', tabindex: '-1' });
  area.value = text;
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  area.remove();
  return ok;
}

// enabled: false before a package (and so a price) is chosen.
// After a successful copy the button says "Պատճենված է" for 2.5 s, and the note under it (also read
// out by screen readers) says for 10 s that the answers can be sent with a contact option below.
export const COPIED_LABEL_MS = 2500;
export const COPIED_NOTE_MS = 10000;
export function renderReach(ctx, { enabled }) {
  const { t } = ctx;
  const label = h('span', null, t('reach.copy'));
  // always in the page (empty until a copy), so screen readers announce the note when it is filled
  const status = h('p', { class: 'copy-note', role: 'status', id: 'copy-status' });
  let labelTimer = null;
  let noteTimer = null;
  const clearNote = () => { clearTimeout(noteTimer); status.textContent = ''; };
  const copyBtn = h('button', {
    type: 'button', class: 'btn btn-primary btn-block', id: 'copy', disabled: !enabled,
    onclick: async () => {
      const text = buildCopyText(ctx.content, ctx.answers, t, ctx.lang);
      const ok = await copyText(text);
      clearTimeout(labelTimer);
      if (ok) {
        // a repeated copy starts both times again
        label.textContent = t('reach.copied');
        labelTimer = setTimeout(() => { label.textContent = t('reach.copy'); }, COPIED_LABEL_MS);
        clearNote();
        status.textContent = t('reach.copiedNote');
        noteTimer = setTimeout(clearNote, COPIED_NOTE_MS);
        return;
      }
      // copying is blocked: no success state; show the text selected, so it can be copied by hand
      label.textContent = t('reach.copy');
      clearNote();
      let area = document.getElementById('copy-fallback');
      if (!area) {
        area = h('textarea', { id: 'copy-fallback', class: 'input copy-fallback', readonly: true, rows: '8', 'aria-label': t('reach.copy') });
        status.after(area);
      }
      area.value = text;
      area.focus();
      area.select();
    }
  }, label);

  const links = h('div', { class: 'contact-links', id: 'contact-links' },
    contactLinks(ctx.config.contacts).map((l) => h('a', { class: 'option contact-link', href: l.href, 'data-contact': l.id },
      icon(l.id), h('span', { class: 'option-label' }, t(l.label)))));

  return h('div', { class: 'reach' }, copyBtn, status, links);
}
