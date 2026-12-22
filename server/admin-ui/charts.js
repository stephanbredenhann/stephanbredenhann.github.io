// Small SVG and HTML charts. All text goes in as text nodes: paths, referrers and labels come from strangers.
const NS = 'http://www.w3.org/2000/svg';
export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'style') el.style.cssText = v;
        else if (k === 'value') el.value = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat(3).filter((c) => c != null && c !== false));
    return el;
}
const s = (tag, props = {}, text) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
};

export const num = (n) => new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 0 }).format(n ?? 0).replace(/\u00a0/g, ' ');
export const pct = (x) => `${Math.round((x || 0) * 100)}%`;
export const span = (ms) => {
    const sec = Math.round((ms || 0) / 1000);
    return sec < 60 ? `${sec}s` : sec < 3600 ? `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s` : `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
};
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', ...o }); return (t) => f.format(t); };
export const day = fmt({ day: 'numeric', month: 'short' });
const weekday = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
export const time = fmt({ hour: '2-digit', minute: '2-digit' });
export const when = (t) => `${day(t)}, ${time(t)}`;
const pointName = (t, bucket) => (bucket === 'hour' ? when(t) : bucket === 'week' ? `Week of ${day(t)}` : weekday(t));

const tip = document.getElementById('tip');
function showTip(x, y, ...lines) {
    tip.replaceChildren(...lines);
    tip.hidden = false;
    const w = tip.offsetWidth, hh = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px`;
    tip.style.top = `${y - hh - 14 < 8 ? y + 18 : y - hh - 14}px`;
}
export const hideTip = () => { tip.hidden = true; };
export const hover = (el, ...lines) => {
    const make = () => lines.map((l, i) => (i ? h('div', {}, l) : h('b', {}, l)));
    el.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, ...make()));
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, ...make()); });
    el.addEventListener('blur', hideTip);
    return el;
};

function niceMax(v) {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 4, 5, 8, 10].map((m) => m * p).find((m) => m >= v);
}

/** One measure over time, with the period before it in grey behind. */
export function lineChart({ points, before, key, bucket, label }) {
    const box = h('div', {});
    const draw = () => {
        const W = box.clientWidth, H = 250, L = 42, R = 8, T = 10, B = 26;
        if (!W) return;
        const max = niceMax(Math.max(1, ...points.map((p) => p[key]), ...(before ?? []).map((p) => p[key])));
        const x = (i) => L + (points.length < 2 ? 0 : (i / (points.length - 1)) * (W - L - R));
        const y = (v) => T + (1 - v / max) * (H - T - B);
        const svg = s('svg', { class: 'chart', height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${label} over time, highest ${num(Math.max(0, ...points.map((p) => p[key])))}`, tabindex: 0 });
        for (let i = 0; i <= 4; i++) {
            const v = (max / 4) * i;
            svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--grid)' }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
        }
        const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(W / 95))));
        points.forEach((p, i) => { if (i % every === 0) svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': i ? 'middle' : 'start' }, bucket === 'hour' ? time(p.t) : day(p.t))); });
        const path = (list) => list.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('');
        if (before) svg.append(s('path', { d: path(before.slice(0, points.length)), fill: 'none', stroke: 'var(--before)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
        svg.append(s('path', { d: `${path(points)}L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`, fill: 'var(--series)', opacity: 0.1 }));
        svg.append(s('path', { d: path(points), fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        const rule = s('line', { y1: T, y2: H - B, stroke: 'var(--muted)', visibility: 'hidden' });
        const dot = s('circle', { r: 5, fill: 'var(--series)', stroke: 'var(--bg)', 'stroke-width': 2, visibility: 'hidden' });
        svg.append(rule, dot);
        let at = points.length - 1;
        const point = (i, cy) => {
            at = Math.max(0, Math.min(points.length - 1, i));
            const p = points[at], r = svg.getBoundingClientRect();
            for (const el of [rule, dot]) el.setAttribute('visibility', 'visible');
            rule.setAttribute('x1', x(at)); rule.setAttribute('x2', x(at));
            dot.setAttribute('cx', x(at)); dot.setAttribute('cy', y(p[key]));
            showTip(r.left + x(at), cy ?? r.top + y(p[key]), h('b', {}, `${num(p[key])} ${label.toLowerCase()}`), h('div', {}, pointName(p.t, bucket)), before?.[at] ? h('div', {}, `${num(before[at][key])} in the period before`) : '');
        };
        const leave = () => { for (const el of [rule, dot]) el.setAttribute('visibility', 'hidden'); hideTip(); };
        svg.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); point(Math.round(((e.clientX - r.left - L) / (W - L - R)) * (points.length - 1)), e.clientY); });
        svg.addEventListener('pointerleave', leave);
        svg.addEventListener('focus', () => point(at));
        svg.addEventListener('blur', leave);
        svg.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); point(at + d); } });
        box.replaceChildren(svg);
    };
    new ResizeObserver(draw).observe(box);
    return box;
}

/** Ranked bars. With `onpick`, each row filters the whole page. */
export function bars(rows, { name = (r) => r.name, value = (r) => r.n, show = num, onpick, limit = 8, detail } = {}) {
    if (!rows.length) return h('p', { class: 'empty' }, 'Nothing yet in this period.');
    const max = Math.max(...rows.map(value));
    const list = h('ul', { class: 'bars' });
    const fill = (all) => list.replaceChildren(...rows.slice(0, all ? undefined : limit).map((r) => {
        const inside = [h('span', { class: 'bar__name', title: name(r) }, name(r)), h('span', { class: 'bar__n' }, show(value(r))), h('span', { class: 'bar__track', style: `width:${(value(r) / max) * 100}%` })];
        const row = onpick ? h('button', { class: 'bar', type: 'button', onclick: () => onpick(r) }, inside) : h('div', { class: 'bar' }, inside);
        return h('li', {}, detail ? hover(row, show(value(r)), ...detail(r)) : row);
    }), rows.length > limit && !all ? h('li', {}, h('button', { class: 'plain', type: 'button', onclick: () => fill(true) }, `Show all ${rows.length}`)) : '');
    fill(false);
    return list;
}

export function columns(rows, { label, height = 150 }) {
    const box = h('div', {});
    const draw = () => {
        const W = box.clientWidth, B = 24, T = 6, L = 36;
        if (!W) return;
        const max = niceMax(Math.max(1, ...rows.map((r) => r.n))), slot = (W - L) / rows.length, w = Math.max(1, Math.min(24, slot - 2));
        const svg = s('svg', { class: 'chart', height, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': label });
        for (const v of [0, max / 2, max]) {
            const y = T + (1 - v / max) * (height - T - B);
            svg.append(s('line', { x1: L, x2: W, y1: y, y2: y, stroke: 'var(--grid)' }), s('text', { x: L - 8, y: y + 4, 'text-anchor': 'end' }, num(v)));
        }
        const every = Math.ceil(rows.length / Math.max(2, Math.floor(W / 80)));
        rows.forEach((r, i) => {
            const x = L + i * slot, hh = (r.n / max) * (height - T - B), top = height - B - hh, rad = Math.min(4, hh, w / 2);
            if (r.n) svg.append(s('path', { d: `M${x + (slot - w) / 2} ${height - B}v${-(hh - rad)}q0 ${-rad} ${rad} ${-rad}h${w - 2 * rad}q${rad} 0 ${rad} ${rad}v${hh - rad}z`, fill: 'var(--series)' }));
            if (i % every === 0) svg.append(s('text', { x: x + slot / 2, y: height - 6, 'text-anchor': 'middle' }, r.name));
            svg.append(hover(s('rect', { x, y: T, width: slot, height: height - T - B, fill: 'transparent' }), num(r.n), r.title ?? r.name));
        });
        box.replaceChildren(svg);
    };
    new ResizeObserver(draw).observe(box);
    return box;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function heat(cells) {
    const at = new Map(cells.map((c) => [`${c.day}-${c.hour}`, c.n]));
    const max = Math.max(1, ...cells.map((c) => c.n));
    const grid = h('div', { class: 'heat', role: 'img', 'aria-label': 'Page views by weekday and hour' });
    DAYS.forEach((d, i) => {
        grid.append(h('span', {}, d));
        for (let hour = 0; hour < 24; hour++) {
            const n = at.get(`${i}-${hour}`) ?? 0;
            grid.append(hover(h('span', { class: 'heat__cell', style: `background:color-mix(in srgb, var(--series) ${n ? 14 + Math.round((n / max) * 86) : 0}%, var(--surface))` }), `${num(n)} views`, `${d}, ${String(hour).padStart(2, '0')}:00 to ${String((hour + 1) % 24).padStart(2, '0')}:00`));
        }
    });
    grid.append(h('span', {}));
    for (let hour = 0; hour < 24; hour++) grid.append(h('span', { class: 'heat__hour' }, hour % 6 === 0 ? String(hour).padStart(2, '0') : ''));
    return grid;
}

export const table = (cols, rows, empty = 'Nothing yet in this period.') => (rows.length
    ? h('div', { class: 'table' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map(([name, , c]) => h('th', { class: c, scope: 'col' }, name)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, cols.map(([, get, c]) => h('td', { class: c }, get(r))))))))
    : h('p', { class: 'empty' }, empty));
