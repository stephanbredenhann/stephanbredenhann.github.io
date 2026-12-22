import { TZ } from './config.mjs';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
/** JSON for a <script> block: a literal "</script>" in the data must not close it. */
export const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

const format = (options) => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...options });
    return (ms) => f.format(ms);
};
export const longDate = format({ day: 'numeric', month: 'long', year: 'numeric' });
export const clock = format({ hour: '2-digit', minute: '2-digit' });

export const slugify = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
