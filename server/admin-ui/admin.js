import { bars, columns, day, h, heat, hideTip, hover, lineChart, num, pct, span, table, time, when } from './charts.js';
import { editor, posts } from './posts.js';

const view = document.getElementById('view');
const DAY = 86400000;

export async function api(path, options = {}) {
    const res = await fetch(`/admin/api/${path}`, options);
    if (res.status === 401) { location.href = '/admin/login'; return new Promise(() => {}); }
    if (!res.ok) throw new Error((await res.text()) || `The server answered ${res.status}`);
    return res.json();
}
export const sendJson = (path, method, data) => api(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

const places = new Intl.DisplayNames('en', { type: 'region' });
const tongues = new Intl.DisplayNames('en', { type: 'language' });
const country = (c) => { try { return places.of(c); } catch { return c; } };
const language = (c) => { try { return tongues.of(c); } catch { return c; } };
const LABELS = { path: 'Page', channel: 'Source', referrer: 'From', country: 'Country', lang: 'Language', device: 'Device', browser: 'Browser', os: 'System', theme: 'Theme', campaign: 'Campaign', event: 'Did' };
const pretty = (k, v) => (k === 'country' ? country(v) : k === 'lang' ? language(v) : v);

// ---- state: range and filters live in the address, so any view can be bookmarked

const RANGES = [['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']];
const params = () => new URLSearchParams(location.search);
function bounds() {
    const p = params(), now = Date.now();
    const midnight = Math.floor((now + 2 * 3600000) / DAY) * DAY - 2 * 3600000;
    const r = p.get('range') ?? '30';
    if (r === 'today') return { from: midnight, to: midnight + DAY };
    return { from: midnight - (Number(r) - 1) * DAY, to: midnight + DAY };
}
function query() {
    const { from, to } = bounds(), q = new URLSearchParams({ from, to });
    for (const k of Object.keys(LABELS)) if (params().get(k)) q.set(k, params().get(k));
    return q;
}
function setParam(k, v) {
    const p = params();
    if (v == null) p.delete(k); else p.set(k, v);
    history.pushState(null, '', `${location.pathname}${p.size ? `?${p}` : ''}`);
    show();
}
const pick = (k, get = (r) => r.name) => (r) => setParam(k, get(r));

function head(title, { filters = true, extra } = {}) {
    const chips = [...params()].filter(([k]) => LABELS[k]).map(([k, v]) =>
        h('button', { class: 'chip', type: 'button', 'aria-label': `Remove filter ${LABELS[k]} ${pretty(k, v)}`, onclick: () => setParam(k, null) }, `${LABELS[k]}: ${pretty(k, v)}  ×`));
    return h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'filters' }, filters && chips,
        filters && h('select', { 'aria-label': 'Period', onchange: (e) => setParam('range', e.target.value) }, RANGES.map(([v, name]) => h('option', { value: v, selected: v === (params().get('range') ?? '30') }, name))), extra));
}
const block = (title, body, { note, wide, extra } = {}) => h('section', { class: `block${wide ? ' wide' : ''}` }, h('header', {}, h('h2', {}, title), note && h('span', { class: 'muted' }, note), extra), body);
const link = (path) => h('button', { class: 'plain', type: 'button', onclick: () => setParam('path', path) }, path);
const share = (total) => (r) => [r.name && String(r.name), `${pct(r.n / Math.max(1, total))} of visitors`].filter(Boolean);

// ---- overview

function change(now, before, { downIsGood = false } = {}) {
    if (!before) return h('span', { class: 'kpi__delta' }, now ? 'Nothing to compare with yet' : ' ');
    const d = (now - before) / before;
    if (Math.abs(d) < 0.005) return h('span', { class: 'kpi__delta' }, 'Same as before');
    const good = d > 0 !== downIsGood;
    return h('span', { class: 'kpi__delta' }, h('span', { class: good ? 'up' : 'down' }, `${d > 0 ? '▲' : '▼'} ${Math.abs(d) >= 10 ? `${num(Math.abs(d) + 1)}×` : pct(Math.abs(d))}`), ' vs period before');
}

const pageName = (p) => (p === '/' ? 'The homepage' : p);
/** The dashboard, read aloud: a few plain sentences about what changed and what stands out. */
function stories(r) {
    const out = [], n = r.now, b = r.before, B = (t) => h('b', {}, t);
    if (!n.visitors) return h('p', { class: 'note' }, 'No visits in this period. Try a longer one, or remove a filter.');
    if (b.visitors >= 5) {
        const d = (n.visitors - b.visitors) / b.visitors;
        out.push(Math.abs(d) < 0.05 ? ['About as busy as the period before: ', B(`${num(n.visitors)} visitors`), '.'] : [d > 0 ? 'Up ' : 'Down ', B(pct(Math.abs(d))), ` on the period before, to ${num(n.visitors)} visitors.`]);
    }
    const source = r.channels[0], site = r.referrers[0];
    if (source) out.push([source.name === 'Direct' ? ['Most people ', B('come directly'), `, by typing the address or from an app (${pct(source.n / n.visitors)})`] : [B(source.name), ` brings the most people (${pct(source.n / n.visitors)})`], site && site.name !== source.name ? [', and ', B(site.name), ' is the site that links to you most'] : '', '.']);
    const top = r.pages[0], landing = [...r.pages].sort((x, y) => y.entries - x.entries)[0];
    if (top && !r.filters.path) out.push([B(pageName(top.name)), ` is the busiest page, seen by ${pct(top.n / n.visitors)} of visitors`, landing && landing.name !== top.name ? [', but most visits start at ', B(pageName(landing.name))] : '', '.']);
    if (n.cv) out.push([B(`${num(n.cv)} ${n.cv === 1 ? 'visit' : 'visits'}`), ' opened your CV', n.contact ? `, and ${num(n.contact)} clicked your email or phone number` : '', '.']);
    const peak = r.series.reduce((a, p) => (p.visitors > a.visitors ? p : a), r.series[0]);
    const average = n.visitors / r.series.length;
    if (r.bucket === 'day' && peak.visitors > average * 1.8 && peak.visitors > 5) out.push(['The busiest day was ', B(day(peak.t)), `, with ${num(peak.visitors)} visitors against ${num(average)} on a normal day.`]);
    const slow = r.vitals.lcp;
    if (slow.n > 20 && slow.p75 > 2500) out.push(['A quarter of page loads take longer than ', B(`${(slow.p75 / 1000).toFixed(1)} s`), ' to show their main content. Google wants 2.5 s.']);
    if (r.errors.length) out.push([B(`${num(r.errors.reduce((a, e) => a + e.n, 0))} script errors`), ' reached visitors. They are listed under Speed and errors.']);
    return h('ul', { class: 'stories' }, out.slice(0, 5).map((p) => h('li', {}, p)));
}

let measure = 'visitors';
function trend(r) {
    const holder = h('div', {});
    const paint = () => holder.replaceChildren(lineChart({ points: r.series, before: r.previous, key: measure, bucket: r.bucket, label: measure === 'visitors' ? 'Visitors' : 'Page views' }));
    const button = (k, name) => h('button', { type: 'button', 'aria-pressed': String(measure === k), onclick: (e) => {
        measure = k;
        for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target));
        paint();
    } }, name);
    paint();
    return block('Over time', [holder, h('div', { class: 'legend' }, h('span', {}, h('i'), 'This period'), h('span', {}, h('i', { class: 'is-before' }), 'Period before'))],
        { wide: true, extra: h('span', { class: 'switch' }, button('visitors', 'Visitors'), button('views', 'Page views')) });
}

const kpi = (name, value, delta) => h('div', { class: 'kpi' }, h('dt', {}, name), h('dd', {}, h('div', { class: 'kpi__value' }, value), delta));

function visits(list) {
    if (!list.length) return h('p', { class: 'empty' }, 'Nothing yet in this period.');
    return h('div', {}, list.map((v) => {
        const pages = v.trail.filter((t) => t.path);
        return h('details', { class: 'visit' }, h('summary', {}, h('span', { class: 'muted' }, when(v.started)),
            h('span', {}, `${v.country ? country(v.country) : 'Unknown country'}, ${v.device?.toLowerCase()}`), h('span', { class: 'muted' }, v.referrer ?? v.campaign ?? v.channel),
            h('span', { class: 'num' }, `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}, ${span(pages.reduce((a, p) => a + p.engaged, 0))}`)),
        h('ol', {}, v.trail.map((t) => h('li', {}, t.path ? [t.path, h('span', { class: 'muted' }, `  ${span(t.engaged)}, ${t.scroll}% down`)] : [h('span', { class: 'muted' }, t.name), t.detail ? `: ${t.detail}` : '']))));
    }));
}

const reports = {
    overview: (r) => [head('Overview', { extra: h('a', { class: 'button', href: `/admin/api/export.csv?${query()}`, download: true }, 'Export CSV') }), stories(r),
        h('dl', { class: 'kpis' },
            kpi('Visitors', num(r.now.visitors), change(r.now.visitors, r.before.visitors)),
            kpi('Page views', num(r.now.views), change(r.now.views, r.before.views)),
            kpi('Time per visit', span(r.now.perVisit), change(r.now.perVisit, r.before.perVisit)),
            kpi('Left at once', pct(r.now.bounce), change(r.now.bounce, r.before.bounce, { downIsGood: true })),
            kpi('Opened the CV', num(r.now.cv), change(r.now.cv, r.before.cv)),
            kpi('Emailed or phoned', num(r.now.contact), change(r.now.contact, r.before.contact))),
        trend(r),
        h('div', { class: 'grid' },
            block('Where they come from', bars(r.channels, { onpick: pick('channel'), detail: share(r.now.visitors) })),
            block('Sites that link here', bars(r.referrers, { onpick: pick('referrer'), detail: share(r.now.visitors) })),
            block('Pages', bars(r.pages, { onpick: pick('path'), detail: (p) => [`${num(p.views)} views`, `${span(p.engaged)} on average`] }), { note: 'by visitors' }),
            block('Countries', bars(r.countries, { name: (c) => country(c.name), onpick: pick('country'), detail: (c) => [`${pct(c.n / r.now.visitors)} of visitors`] })),
            block('Latest visits', visits(r.visits.slice(0, 12)), { wide: true, note: 'open one to follow it page by page' }))],

    audience: (r) => {
        const simple = (title, rows, key, name) => block(title, bars(rows, { name, onpick: key && pick(key), detail: (x) => [`${pct(x.n / Math.max(1, r.now.visitors))} of visitors`] }));
        return [head('Audience'), block('When they visit', heat(r.hours), { note: 'page views, Pretoria time' }), h('div', { class: 'grid' },
            simple('Countries', r.countries, 'country', (c) => country(c.name)), simple('Languages', r.languages, 'lang', (c) => language(c.name)),
            simple('Devices', r.devices, 'device'), simple('Browsers', r.browsers, 'browser'), simple('Systems', r.systems, 'os'),
            simple('Screen width', r.screens), simple('Theme', r.themes, 'theme', (t) => (t.name === 'dark' ? 'Dark' : 'Light')), simple('Campaigns', r.campaigns, 'campaign'))];
    },

    pages: (r) => [head('Pages'),
        block('All pages', table([
            ['Page', (p) => link(p.name)], ['Visitors', (p) => num(p.n), 'num'], ['Views', (p) => num(p.views), 'num'], ['Average time', (p) => span(p.engaged), 'num'],
            ['Scrolled', (p) => `${Math.round(p.scroll)}%`, 'num'], ['Started here', (p) => num(p.entries), 'num'], ['Left from here', (p) => num(p.exits), 'num']], r.pages)),
        h('div', { class: 'grid' },
            block('Blog posts', table([
                ['Post', (p) => h('a', { href: `/admin/posts/${p.id}`, 'data-nav': true }, p.title)], ['Views', (p) => num(p.views), 'num'],
                ['Read to the end', (p) => (p.views ? `${pct(p.read / p.views)} (${num(p.read)})` : '0'), 'num'], ['Average time', (p) => `${span(p.engaged)} of ${p.minutes}m`, 'num'], ['Mostly from', (p) => p.source ?? '']],
            r.posts, 'Publish a post and its readers show up here.'), { wide: true, note: 'not affected by filters' }),
            block('Where people go next', table([['From', (f) => f.from], ['To', (f) => f.to], ['Times', (f) => num(f.n), 'num']], r.flows), { wide: true }))],

    behaviour: (r) => {
        const page = r.filters.path ?? '/';
        const read = r.reading.filter((x) => x.path === page).sort((a, b) => b.share - a.share);
        const depth = Array.from({ length: 10 }, (_, i) => ({ name: `${i * 10}%`, title: `stopped ${i * 10} to ${i * 10 + 10}% of the way down`, n: r.scroll.find((x) => x.k === i)?.n ?? 0 }));
        return [head('Behaviour'), h('div', { class: 'grid' },
            block(`What gets looked at on ${page === '/' ? 'the homepage' : page}`, bars(read, { name: (x) => x.section, value: (x) => x.share, show: pct, limit: 12, detail: (x) => [`${span(x.ms)} on average`] }), { note: 'share of views with the section on screen' }),
            block('How far people scroll', columns(depth, { label: 'Page views by how far down they got' }), { note: 'page views' }),
            block('What people do', bars(r.events, { onpick: pick('event'), detail: (e) => [`${num(e.total)} times in total`] }), { note: 'by visitors' }),
            block('In detail', table([['Action', (d) => d.event], ['What', (d) => d.name], ['On', (d) => d.path], ['Times', (d) => num(d.n), 'num']], r.details.filter((d) => d.event !== 'Script error').slice(0, 12))),
            block('Visits, one by one', visits(r.visits), { wide: true, note: 'latest 60' }))];
    },

    speed: (r) => {
        const V = [['lcp', 'Main content shown', 2500, 4000], ['inp', 'Reaction to a tap', 200, 500], ['cls', 'Layout jumping', 0.1, 0.25], ['fcp', 'First thing drawn', 1800, 3000], ['ttfb', 'Server answers', 800, 1800]];
        const show = (k, v) => (v == null ? 'No data' : k === 'cls' ? v.toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
        return [head('Speed and errors'),
            block('Measured on real visits', h('div', { class: 'vitals' }, V.map(([k, name, good, poor]) => {
                const v = r.vitals[k], state = v.p75 == null ? null : v.p75 <= good ? ['Good', '--good'] : v.p75 <= poor ? ['Could be better', '--warn'] : ['Poor', '--bad'];
                return h('div', {}, h('div', {}, name, h('span', { class: 'muted' }, ` ${k.toUpperCase()}`)), h('div', { class: 'vital__value' }, show(k, v.p75)),
                    state && h('span', { class: 'state', style: `--c:var(${state[1]})` }, state[0]),
                    h('div', { class: 'vital__split' }, v.values.map((n, i) => n > 0 && hover(h('i', { style: `flex:${n};background:var(${['--good', '--warn', '--bad'][i]})` }), pct(n / v.n), ['Good', 'Could be better', 'Poor'][i]))),
                    h('span', { class: 'muted' }, v.n ? `${pct(v.values[0] / v.n)} of ${num(v.n)} loads are good` : ''));
            })), { note: 'three out of four loads are at least this fast' }),
            h('div', { class: 'grid' },
                block('Script errors', table([['Error', (e) => e.name], ['Page', (e) => e.path], ['Browsers', (e) => e.browsers], ['Times', (e) => num(e.n), 'num'], ['Last', (e) => when(e.last), 'num']], r.errors, 'No script errors. Good.'), { wide: true }),
                block('The server itself', h('dl', { class: 'kpis' }, kpi('Page requests', num(r.server.requests)), kpi('Typical answer', `${(r.server.p50 ?? 0).toFixed(1)} ms`), kpi('Slowest 5%', `over ${(r.server.p95 ?? 0).toFixed(0)} ms`),
                    r.server.statuses.map((x) => kpi(({ 2: 'Worked', 3: 'Redirected or unchanged', 4: 'Not found or refused', 5: 'Server errors' })[x.name] ?? x.name, num(x.n)))), { wide: true, note: 'includes bots' }))];
    },

    crawlers: (r) => {
        const KIND = { search: 'Search engine', ai: 'AI', social: 'Link preview', seo: 'SEO tool', feed: 'Feed reader', monitor: 'Monitor', script: 'Script', other: 'Other' };
        return [head('Crawlers'), h('dl', { class: 'kpis' }, kpi('CV fetched by people', num(r.server.pdf.people)), kpi('CV fetched by bots', num(r.server.pdf.bots)), kpi('Feed checked', num(r.server.feed)), kpi('Break-in attempts', num(r.server.probes), h('span', { class: 'kpi__delta' }, 'All got a 404'))),
            block('Bot visits over time', columns(r.server.crawls.map((c) => ({ n: c.n, name: r.bucket === 'hour' ? time(c.t) : day(c.t) })), { label: 'Bot requests over time' }), { note: 'from the server log, so nothing is missed. Filters do not apply here' }),
            h('div', { class: 'grid' },
                block('Who', table([['Bot', (b) => b.name], ['Kind', (b) => KIND[b.kind] ?? b.kind], ['Pages', (b) => num(b.pages), 'num'], ['Requests', (b) => num(b.n), 'num'], ['Last seen', (b) => when(b.last), 'num']], r.server.bots)),
                block('What search engines and AI read', table([['Page', (b) => b.name], ['Requests', (b) => num(b.n), 'num'], ['Last', (b) => when(b.last), 'num']], r.server.crawled)))];
    },
};

// ---- live

function liveView() {
    const count = h('div', { class: 'live-count' }, '0'), who = h('div', {}), feed = h('ul', { class: 'feed' });
    const quiet = h('p', { class: 'empty' }, 'Waiting for something to happen. Open your site in a private window to see yourself appear; signed-in visits are not counted.');
    const source = new EventSource('/admin/api/live');
    source.addEventListener('active', (e) => {
        const list = JSON.parse(e.data);
        count.textContent = num(list.length);
        document.title = `${list.length} here now`;
        who.replaceChildren(table([['Reading', (v) => v.path], ['Where', (v) => (v.country ? country(v.country) : 'Unknown')], ['On', (v) => `${v.browser}, ${v.device.toLowerCase()}`], ['Came from', (v) => v.referrer ?? v.channel], ['Here for', (v) => span(Date.now() - v.started), 'num']], list, 'Nobody at the moment.'));
    });
    source.addEventListener('happened', (e) => {
        const x = JSON.parse(e.data);
        quiet.remove();
        feed.prepend(h('li', { class: 'is-new' }, h('span', { class: 'muted' }, time(x.ts)), h('span', {}, x.type === 'view' ? ['Opened ', h('b', {}, x.path)] : [h('b', {}, x.name), x.detail ? ` (${x.detail})` : '', ` on ${x.path}`], h('span', { class: 'muted' }, `  ${x.country ? country(x.country) : 'Unknown country'}, ${x.device.toLowerCase()}`))));
        while (feed.children.length > 100) feed.lastChild.remove();
    });
    leaving = () => source.close();
    return [head('Live', { filters: false }), h('div', { class: 'row' }, count, h('span', { class: 'muted' }, 'on the site right now')), h('div', { class: 'grid' }, block('Who is here', who, { wide: true }), block('As it happens', [quiet, feed], { wide: true }))];
}

// ---- click map: the real page, with every click drawn where it landed

async function clicks() {
    const path = params().get('path') ?? '/', device = params().get('device') ?? 'Computer';
    const { from, to } = bounds();
    const data = await api(`clicks?${new URLSearchParams({ from, to, path, device })}`);
    const wide = device === 'Phone' ? 390 : 1280, screen = device === 'Phone' ? 800 : 820;
    const frame = h('iframe', { src: path, title: `Preview of ${path}`, tabindex: -1, width: wide, height: screen });
    const canvas = h('canvas', {}), box = h('div', { class: 'map', style: device === 'Phone' ? 'max-width:390px' : '' }, frame, canvas);
    frame.addEventListener('load', async () => {
        const doc = frame.contentDocument;
        if (!doc) return;
        // Freeze anything sized to the window before stretching the frame to the full page.
        doc.head.append(Object.assign(doc.createElement('style'), { textContent: `.hero{min-height:${screen}px!important}[data-reveal]{opacity:1!important;transform:none!important;transition:none!important}.site-header{position:absolute!important;left:0;right:0}html{scroll-behavior:auto!important;overflow:hidden}` }));
        await doc.fonts?.ready;
        const full = Math.min(16000, doc.documentElement.scrollHeight);
        frame.height = full;
        const paint = () => {
            const k = Math.min(1, box.clientWidth / wide);
            frame.style.transform = `scale(${k})`;
            box.style.height = `${full * k}px`;
            const W = Math.round(wide * k), H = Math.round(full * k);
            canvas.width = W; canvas.height = H;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            const rects = new Map();
            const r = 24;
            const dot = g.createRadialGradient(0, 0, 0, 0, 0, r);
            dot.addColorStop(0, 'rgba(0,0,0,.42)'); dot.addColorStop(.5, 'rgba(0,0,0,.18)'); dot.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = dot;
            for (const p of data.points) {
                if (!rects.has(p.section)) {
                    const el = p.section === 'body' ? doc.body : [...doc.querySelectorAll('section[id], [data-section]')].find((x) => (x.dataset.section || x.id) === p.section);
                    rects.set(p.section, el?.getBoundingClientRect());
                }
                const b = rects.get(p.section);
                if (!b) continue;
                g.setTransform(1, 0, 0, 1, (b.left + (p.x / 1000) * b.width) * k, (b.top + (p.y / 1000) * b.height) * k);
                g.fillRect(-r, -r, 2 * r, 2 * r);
            }
            g.setTransform(1, 0, 0, 1, 0, 0);
            // Density becomes colour: pale gold where a few clicks land, bright where many do.
            const img = g.getImageData(0, 0, W, H), d = img.data;
            for (let i = 0; i < d.length; i += 4) {
                const a = d[i + 3];
                if (!a) continue;
                const t = Math.min(1, a / 220);
                d[i] = 255; d[i + 1] = Math.round(214 - 130 * t); d[i + 2] = Math.round(120 - 80 * t); d[i + 3] = Math.min(215, a * 1.25);
            }
            g.putImageData(img, 0, 0);
        };
        paint();
        const watch = new ResizeObserver(paint);
        watch.observe(box.parentElement);
        leaving = () => watch.disconnect();
    });
    const paths = [...new Set([path, ...data.pages.map((p) => p.name)])];
    return [head('Click map', { extra: null }), h('div', { class: 'row', style: 'margin-bottom:1.25rem' },
        h('select', { 'aria-label': 'Page', style: 'width:auto;max-width:100%', onchange: (e) => setParam('path', e.target.value) }, paths.map((p) => h('option', { value: p, selected: p === path }, p))),
        h('span', { class: 'switch' }, ['Computer', 'Phone', 'Tablet'].map((d) => h('button', { type: 'button', 'aria-pressed': String(d === device), onclick: () => setParam('device', d) }, d))),
        h('span', { class: 'muted' }, `${num(data.points.length)} clicks, ${num(data.idle)} on nothing clickable`)),
    h('div', { class: 'split' }, h('div', {}, box), block('Most clicked', bars(data.labels, { limit: 20, name: (l) => `${l.name}, in ${l.section}` })))];
}

// ---- links: broken addresses and redirects

async function links() {
    const { from, to } = bounds();
    const [r, redirects] = await Promise.all([api(`report?from=${from}&to=${to}`), api('redirects')]);
    const problem = h('p', { class: 'problem', role: 'alert', hidden: true });
    const path = h('input', { name: 'path', placeholder: '/old-page', required: true }), target = h('input', { name: 'target', placeholder: '/new-page', required: true });
    const form = h('form', { class: 'inline-form', onsubmit: async (e) => {
        e.preventDefault();
        try { await sendJson('redirects', 'POST', { path: path.value, target: target.value }); show(); } catch (err) { problem.textContent = err.message; problem.hidden = false; }
    } }, h('label', {}, 'When someone opens', path), h('label', {}, 'send them to', target), h('button', { class: 'primary' }, 'Add redirect'));
    return [head('Links'), block('Redirects', [form, problem, table([['Old address', (x) => x.path], ['Goes to', (x) => x.target], ['Used', (x) => num(x.hits), 'num'],
        ['', (x) => h('button', { class: 'plain', type: 'button', onclick: async () => { await api(`redirects?path=${encodeURIComponent(x.path)}`, { method: 'DELETE' }); show(); } }, 'Remove'), 'num']], redirects, 'None yet. Renaming a published post adds one by itself.')]),
    h('div', { class: 'grid' }, block('Addresses that lead nowhere', table([['Asked for', (x) => x.name], ['Linked from', (x) => x.referrer ?? 'Unknown'], ['Times', (x) => num(x.n), 'num'], ['Last', (x) => when(x.last), 'num'],
        ['', (x) => h('button', { type: 'button', onclick: () => { path.value = x.name; target.focus(); target.scrollIntoView({ block: 'center' }); } }, 'Redirect'), 'num']], r.server.missing, 'No broken links in this period.'), { wide: true, note: 'break-in attempts are left out' }))];
}

// ---- router

let leaving = null, turn = 0;
const ROUTES = [
    [/^\/admin$/, () => report('overview')], [/^\/admin\/(audience|pages|behaviour|speed|crawlers)$/, (m) => report(m[1])],
    [/^\/admin\/live$/, liveView], [/^\/admin\/clicks$/, clicks], [/^\/admin\/links$/, links],
    [/^\/admin\/posts$/, () => posts(go)], [/^\/admin\/posts\/(\d+)$/, (m) => editor(Number(m[1]), { go, onLeave: (fn) => { leaving = fn; } })],
];
const report = async (name) => reports[name](await api(`report?${query()}`));

export async function show() {
    const mine = ++turn, path = location.pathname.replace(/\/$/, '') || '/admin';
    for (const a of document.querySelectorAll('.side a[data-nav]')) {
        const here = a.pathname === '/admin' ? path === '/admin' : path.startsWith(a.pathname);
        if (here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    await leaving?.();
    leaving = null;
    hideTip();
    view.classList.add('is-loading');
    let content;
    try {
        const [re, make] = ROUTES.find(([r]) => r.test(path)) ?? ROUTES[0];
        content = await make(path.match(re) ?? []);
    } catch (e) {
        content = [h('p', { class: 'problem', role: 'alert' }, `That did not load: ${e.message}`), h('p', {}, h('button', { type: 'button', onclick: show }, 'Try again'))];
    }
    if (mine !== turn) return;
    view.replaceChildren(...[content].flat());
    view.classList.remove('is-loading');
    document.title = view.querySelector('h1')?.textContent || 'Admin';
}
export function go(href) {
    const url = new URL(href, location.href);
    history.pushState(null, '', url);
    scrollTo(0, 0);
    return show();
}
document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-nav]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    // Keep the chosen period when moving between reports.
    const range = params().get('range');
    go(a.pathname + (range && !a.pathname.startsWith('/admin/posts') ? `?range=${range}` : ''));
});
document.querySelector('[data-theme]:not(html)').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('sb-theme', next);
    document.documentElement.dataset.theme = next;
});
addEventListener('popstate', show);
show();
