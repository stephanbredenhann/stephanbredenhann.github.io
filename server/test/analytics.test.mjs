import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
const { pulse, hit, activeNow, housekeeping } = await import('../analytics.mjs');
const { all, get } = await import('../db.mjs');
const { report, clickMap } = await import('../reports.mjs');
const { bot, channel, isProbe, person } = await import('../agents.mjs');
const { CHROME } = await import('./setup.mjs');

const HOUR = 3600000, NOON = Date.UTC(2026, 5, 10, 10);
let n = 0;
const send = (p, o = {}) => pulse({ v: `view-${String(++n).padStart(16, '0')}`, p: '/', d: 20000, s: 50, ...p }, { ip: '1.2.3.4', ua: CHROME, isPage: () => true, now: NOON, ...o });

test('two pages within half an hour are one visit, later ones are not', () => {
    send({}); send({ p: '/blog' }, { now: NOON + 10 * 60000 }); send({}, { now: NOON + 2 * HOUR });
    assert.equal(get('SELECT count(*) AS n FROM sessions').n, 2);
    assert.equal(get('SELECT count(DISTINCT visitor) AS n FROM sessions').n, 1);
});

test('a visit across midnight UTC stays one visit even though the salt changes', () => {
    const late = Date.UTC(2026, 5, 11, 23, 55);
    send({}, { ip: '9.9.9.9', now: late }); send({ p: '/blog' }, { ip: '9.9.9.9', now: late + 10 * 60000 });
    assert.equal(get('SELECT count(*) AS n FROM sessions WHERE started >= ?', late).n, 1);
});

test('no address or user agent is stored anywhere, and old salts are deleted', () => {
    const dump = ['sessions', 'views', 'events', 'hits', 'clicks', 'salts'].map((t) => JSON.stringify(all(`SELECT * FROM ${t}`))).join();
    assert.ok(!dump.includes('1.2.3.4') && !dump.includes('9.9.9.9') && !dump.includes('AppleWebKit'));
    send({}, { now: Date.UTC(2026, 5, 20, 12) });
    assert.equal(get('SELECT count(*) AS n FROM salts').n, 1);
    housekeeping(Date.UTC(2026, 5, 22, 12));
    assert.equal(get('SELECT count(*) AS n FROM salts').n, 0);
});

test('repeat reports raise a view, never lower it', () => {
    const v = 'same-view-000000000001', at = { ip: '5.5.5.5', now: NOON };
    send({ v, d: 5000, s: 30, x: { projects: 1000 } }, at); send({ v, d: 60000, s: 90, x: { projects: 7000 } }, at); send({ v, d: 100, s: 1, x: { projects: 5 } }, at);
    assert.deepEqual({ ...get('SELECT engaged, scroll FROM views WHERE id = ?', v) }, { engaged: 60000, scroll: 90 });
    assert.equal(get('SELECT ms FROM reading WHERE view = ?', v).ms, 7000);
});

test('junk is refused without throwing', () => {
    const before = get('SELECT count(*) AS n FROM views').n;
    for (const p of [null, 1, 'x', {}, { v: 'short', p: '/' }, { v: 'x'.repeat(30), p: 'no-slash' }, { v: "'; DROP TABLE views; --", p: '/' }]) assert.equal(pulse(p, { ip: 'x', ua: CHROME, isPage: () => true }), false);
    assert.equal(send({}, { isPage: () => false }), false);
    assert.equal(send({}, { ua: 'Googlebot/2.1' }), false);
    assert.equal(get('SELECT count(*) AS n FROM views').n, before);
    assert.equal(send({ e: 'nope', c: { a: 1 }, x: { a: 'NaN' }, m: { lcp: 'fast', cls: -1 }, d: Infinity, s: 1e9 }, { ip: 'odd' }), true);
});

test('source, country and device are worked out', () => {
    send({ r: 'https://www.linkedin.com/feed', z: 'Africa/Johannesburg', w: 390 }, { ip: 'li', now: NOON + 1 });
    const s = get("SELECT * FROM sessions WHERE referrer = 'linkedin.com'");
    assert.deepEqual([s.channel, s.country, s.browser, s.os], ['Social', 'ZA', 'Chrome', 'Windows']);
    assert.equal(channel('google.co.za'), 'Search'); assert.equal(channel('chatgpt.com'), 'AI assistant');
    assert.equal(channel('notgoogle.com.evil.net'), 'Other sites'); assert.equal(channel(null), 'Direct');
    assert.equal(person('Mozilla/5.0 (iPhone) Mobile Safari', 390).device, 'Phone');
    assert.equal(bot('Mozilla/5.0 (compatible; GPTBot/1.3)').kind, 'ai'); assert.equal(bot(CHROME), null);
    assert.ok(isProbe('/wp-login.php') && isProbe('/.env') && !isProbe('/blog/environment') && !isProbe('/resume'));
});

test('totals, filters and the period before add up', () => {
    const from = Date.UTC(2025, 0, 10), day = 24 * HOUR;
    const at = (ip, ms, p = {}) => send(p, { ip, now: from + ms });
    at('a', 1 * HOUR, { z: 'Africa/Johannesburg', e: [['CV opened', null]] }); at('b', 2 * HOUR, { z: 'Europe/London', d: 1000 }); at('b', 2.2 * HOUR, { p: '/blog' });
    at('c', 3 * HOUR, { z: 'Europe/London', d: 1000 }); at('z', -5 * HOUR);
    const r = report({ from, to: from + day });
    assert.deepEqual([r.now.visitors, r.now.visits, r.now.views, r.now.cv, r.now.bounced], [3, 3, 4, 1, 1]);
    assert.equal(r.series.reduce((a, p) => a + p.visitors, 0), 3);
    assert.deepEqual(r.countries.map((c) => [c.name, c.n]), [['GB', 2], ['ZA', 1]]);
    assert.deepEqual(r.flows.map((f) => [f.from, f.to, f.n]), [['/', '/blog', 1]]);
    const gb = report({ from, to: from + day, filters: { country: 'GB', path: '/blog' } });
    assert.deepEqual([gb.now.visitors, gb.now.views], [1, 1]);
    assert.equal(report({ from, to: from + day, filters: { country: "' OR 1=1 --", nonsense: 'x' } }).now.visitors, 0);
});

test('the server log splits people, bots, broken links and break-in attempts', () => {
    const from = Date.UTC(2025, 2, 1), put = (path, status, ua, o) => hit({ path, status, ms: 3, ua, now: from + 5, ...o });
    put('/Stephan-Bredenhann-CV.pdf', 200, CHROME); put('/Stephan-Bredenhann-CV.pdf', 200, 'Googlebot'); put('/old', 404, CHROME, { referrer: 'https://a.example/x?q=secret' }); put('/wp-login.php', 404, 'curl/8');
    const s = report({ from, to: from + HOUR }).server;
    assert.deepEqual({ ...s.pdf }, { people: 1, bots: 1 });
    assert.deepEqual(s.missing.map((m) => [m.name, m.referrer]), [['/old', 'a.example/x']]);
    assert.equal(s.probes, 1);
});

test('click map, live list and clean-up', () => {
    const now = Date.now();
    send({ c: [['projects', 500, 250, 'Open the app'], ['landing', 5000, -3, null]] }, { ip: 'click', now });
    const m = clickMap({ path: '/', from: now - HOUR, to: now + HOUR });
    assert.deepEqual(m.points.map((p) => [p.section, p.x, p.y]).sort(), [['landing', 1000, 0], ['projects', 500, 250]]);
    assert.equal(m.idle, 1); assert.equal(activeNow(now).length, 1); assert.equal(activeNow(now + 2 * 60000).length, 0);
    hit({ path: '/x', status: 200, ms: 1, ua: CHROME, now: now - 100 * 24 * HOUR }); housekeeping(now);
    assert.equal(get('SELECT count(*) AS n FROM hits WHERE ts < ?', now - 90 * 24 * HOUR).n, 0);
});
