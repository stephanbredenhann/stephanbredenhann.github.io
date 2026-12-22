import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { BASE, PASSWORD, serve, visit } from './setup.mjs';
const { get } = await import('../db.mjs');
const { base32, totp } = await import('../auth.mjs');

const raw = (path) => new Promise((done, fail) => request(BASE, { path }, (r) => { r.resume(); done(r.statusCode); }).on('error', fail).end());
const login = (password, ip = '7.7.7.7', origin = BASE) => visit('/admin/login', { method: 'POST', headers: { origin, 'x-forwarded-for': ip }, body: new URLSearchParams({ password }) });

test('the site', async (t) => {
    await serve(t);
    await t.test('nothing outside public/ can be read', async () => {
        for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2f..%2fetc/passwd', '/assets/..%2f..%2fserver/auth.mjs', '/.env', '/assets/%00', '/media/..%2fsite.db', '/media/../site.db', '/Module(s)%20Lookup.html', '/server/db.mjs', '/%']) assert.ok([400, 404].includes(await raw(p)), p);
    });
    await t.test('one address per page', async () => {
        for (const [from, to] of [['/index.html', '/'], ['/timetable', '/timetable/'], ['/timetable/index.html', '/timetable/'], ['/blog/', '/blog'], ['/privacy/', '/privacy']]) {
            const r = await visit(from); assert.deepEqual([r.status, r.headers.get('location')], [301, to], from);
        }
    });
    await t.test('every public page answers, with its script allowed and nothing left unfilled', async () => {
        for (const p of ['/', '/blog', '/privacy', '/timetable/', '/radar/', '/radar/some/plane', '/bg-remover/', '/qr-maker/', '/benchmark/', '/google42817b8db08f3587.html', '/Stephan-Bredenhann-CV.pdf', '/og/home.png', '/og/radar.png', '/robots.txt', '/style.css', '/assets/sky.js']) assert.equal((await visit(p)).status, 200, p);
        const home = await visit('/'), html = await home.text();
        assert.match(home.headers.get('content-security-policy'), /script-src 'self' 'sha256-[^']+';/); assert.ok(!/<!--(nav|writing)/.test(html)); assert.ok(!html.includes('href="/blog"'));
        for (const p of ['/timetable/', '/radar/', '/qr-maker/', '/bg-remover/']) {
            const x = await (await visit(p)).text();
            for (const [what, count] of [['<title>', 1], ['rel="canonical"', 1], ['name="description"', 1], ['WebApplication', 1], ['/assets/pulse.js', 1], ['name="viewport"', 1]]) assert.equal(x.split(what).length - 1, count, `${p} ${what}`);
        }
    });
    await t.test('unchanged files answer 304', async () => {
        for (const p of ['/', '/style.css']) { const e = (await visit(p)).headers.get('etag'); assert.equal((await visit(p, { headers: { 'if-none-match': e } })).status, 304); }
    });
    await t.test('statistics only come from our own pages', async () => {
        const body = JSON.stringify({ v: 'a-view-id-0000000001', p: '/', d: 1 }), views = () => get('SELECT count(*) AS n FROM views').n;
        await visit('/api/pulse', { method: 'POST', body, headers: { origin: 'https://evil.example' } }); assert.equal(views(), 0);
        await visit('/api/pulse', { method: 'POST', body, headers: { origin: BASE } }); assert.equal(views(), 1);
        await visit('/api/pulse', { method: 'POST', body: JSON.stringify({ v: 'a-view-id-0000000002', p: '/made-up' }), headers: { origin: BASE } }); assert.equal(views(), 1);
    });
    await t.test('the admin is closed to strangers', async () => {
        for (const p of ['/admin/api/report', '/admin/api/backup', '/admin/api/posts', '/admin/api/live', '/admin/api/export.csv']) assert.equal((await visit(p)).status, 401, p);
        assert.equal((await visit('/admin/preview/1')).headers.get('location'), '/admin/login');
        assert.equal((await visit('/admin/api/posts', { method: 'POST', headers: { origin: BASE } })).status, 401);
        assert.equal((await login(PASSWORD, '7.7.7.7', 'https://evil.example')).status, 403);
    });
    await t.test('five wrong passwords lock that address, and only that one', async () => {
        for (let i = 0; i < 5; i++) assert.equal((await login('wrong')).status, 401);
        assert.match(await (await login(PASSWORD)).text(), /Too many wrong attempts/); assert.equal((await login(PASSWORD, '8.8.8.8')).status, 303);
    });
    await t.test('signed in: posts, uploads, redirects, export, backup, sign out', async () => {
        const set = (await login(PASSWORD, '8.8.8.8')).headers.get('set-cookie'); assert.match(set, /HttpOnly; SameSite=Strict/);
        const cookie = set.split(';')[0], go = (p, o = {}) => visit(`/admin/api/${p}`, { ...o, headers: { cookie, origin: BASE, ...o.headers } });
        assert.equal((await go('posts', { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403);
        const { id } = await (await go('posts', { method: 'POST' })).json();
        const saved = await (await go(`posts/${id}`, { method: 'PUT', body: JSON.stringify({ title: 'From the API', body: 'Hello', status: 'published' }) })).json(); assert.equal(saved.slug, 'from-the-api');
        const home = await (await visit('/')).text(); assert.ok(home.includes('From the API') && home.includes('href="/blog"'));
        assert.equal((await go('media', { method: 'POST', body: '<svg onload=alert(1)>' })).status, 415);
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
        const { url } = await (await go('media?name=x.png&w=1&h=1', { method: 'POST', body: png })).json(); assert.equal((await visit(url)).headers.get('content-type'), 'image/png');
        const add = (path, target) => go('redirects', { method: 'POST', body: JSON.stringify({ path, target }) });
        assert.equal((await add('/cv', '/Stephan-Bredenhann-CV.pdf')).status, 201); assert.equal((await visit('/cv')).headers.get('location'), '/Stephan-Bredenhann-CV.pdf');
        for (const [a, b] of [['//evil', '/'], ['/a', 'javascript:alert(1)'], ['/a', '//evil.example'], ['/a', '/a'], ['/a b', '/']]) assert.equal((await add(a, b)).status, 400, `${a} ${b}`);
        assert.equal((await go('report?from=5&to=1')).status, 400); assert.equal((await go('report')).status, 200);
        assert.match(await (await go('export.csv')).text(), /^ts,visit,path/);
        assert.equal(Buffer.from(await (await go('backup')).arrayBuffer()).subarray(0, 15).toString(), 'SQLite format 3');
        const mine = get('SELECT count(*) AS n FROM views').n;
        await visit('/api/pulse', { method: 'POST', body: JSON.stringify({ v: 'my-own-visit-0000001', p: '/' }), headers: { origin: BASE, cookie } }); assert.equal(get('SELECT count(*) AS n FROM views').n, mine);
        await visit('/admin/logout', { method: 'POST', headers: { cookie, origin: BASE } }); assert.equal((await go('posts')).status, 401);
    });
});

test('authenticator codes match RFC 6238', () => {
    const key = base32('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    assert.equal(totp(key, Math.floor(59 / 30)), '287082'); assert.equal(totp(key, Math.floor(1111111109 / 30)), '081804'); assert.equal(totp(key, Math.floor(20000000000 / 30)), '353130');
});
