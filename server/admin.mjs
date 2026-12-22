// The private side: login, the JSON the dashboard and editor use, and the page shell they run in.
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { all, db, get, run } from './db.mjs';
import { adminEnabled, isAdmin, login, logout, needsCode } from './auth.mjs';
import { activeNow, live } from './analytics.mjs';
import { createPost, deletePost, livePosts, postById, render, savePost, summary, tagsOf } from './blog.mjs';
import { DATA, DEMO, MEDIA_DIR, ROOT, SITE } from './config.mjs';
import { FILTERS, clickMap, report } from './reports.mjs';
import { esc } from './html.mjs';
import { shareImage } from './og.mjs';
import { THEME_INIT, article } from './views.mjs';
import { fileAt, ipOf, readBody, redirect, sameOrigin, send, sendFile } from './http.mjs';

const UI = join(ROOT, 'server/admin-ui');
const DAY = 86400000;
const PRIVATE = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
const reply = (res, data, status = 200) => send(res, status, JSON.stringify(data), { ...PRIVATE, 'content-type': 'application/json' });
const refuse = (status, message) => Object.assign(new Error(message), { status });

const shell = (title, body) => `<!DOCTYPE html>
<html lang="en-ZA" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="robots" content="noindex">${THEME_INIT}
<link rel="icon" href="/icon.png"><link rel="stylesheet" href="/assets/blog.css"><link rel="stylesheet" href="/admin/assets/admin.css"></head>${body}</html>`;

const loginPage = (error) => shell('Sign in', `<body class="login"><form method="post" action="/admin/login">
<h1>Sign in</h1>
${adminEnabled ? '' : '<p class="note">The admin is switched off. Set ADMIN_PASSWORD on the server and restart it.</p>'}
${error ? `<p class="problem" role="alert">${esc(error)}</p>` : ''}
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${needsCode ? '<label>Code from your authenticator app<input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="7"></label>' : ''}
<button class="primary">Sign in</button></form></body>`);

const NAV = [
    ['Visitors', [['Overview', '/admin'], ['Live', '/admin/live'], ['Audience', '/admin/audience'], ['Pages', '/admin/pages'], ['Behaviour', '/admin/behaviour'], ['Click map', '/admin/clicks']]],
    ['Site', [['Speed and errors', '/admin/speed'], ['Crawlers', '/admin/crawlers'], ['Links', '/admin/links']]],
    ['Writing', [['Posts', '/admin/posts']]],
];
const app = () => shell('Admin', `<body><aside class="side"><a class="side__home" href="/">Stephan Bredenhann</a>
<nav aria-label="Admin">${NAV.map(([group, items]) => `<h2>${group}</h2><ul>${items.map(([name, href]) => `<li><a href="${href}" data-nav>${name}</a></li>`).join('')}</ul>`).join('')}</nav>
<div class="side__foot"><button type="button" data-theme>Switch theme</button><a href="/admin/api/backup" download>Download backup</a>
<form method="post" action="/admin/logout"><button>Sign out</button></form></div></aside>
<main id="app" tabindex="-1">${DEMO ? '<p class="demo">Demo data. Every visit here is made up.</p>' : ''}<div id="view"></div></main>
<div id="tip" role="status" hidden></div><script type="module" src="/admin/assets/admin.js"></script></body>`);

export async function admin(req, res, path) {
    const get_ = req.method === 'GET' || req.method === 'HEAD';
    if (path.startsWith('/admin/assets/') && get_) {
        const found = fileAt(UI, path.slice(14));
        if (found) return sendFile(res, found, 'no-cache');
        throw refuse(404, 'Not found');
    }
    // Everything that changes something must come from our own pages.
    if (!get_ && !sameOrigin(req)) throw refuse(403, 'Wrong origin');

    if (path === '/admin/login') {
        if (get_) return isAdmin(req) ? redirect(res, '/admin', 302) : send(res, 200, loginPage(), PRIVATE);
        const form = new URLSearchParams((await readBody(req, 4096)).toString());
        const out = login({ password: form.get('password'), code: form.get('code'), ip: ipOf(req) });
        if (out.error) return send(res, 401, loginPage(out.error), PRIVATE);
        res.setHeader('set-cookie', out.cookie);
        return redirect(res, '/admin', 303);
    }
    const api = path.startsWith('/admin/api/') ? path.slice(11) : null;
    if (!isAdmin(req)) {
        if (api) throw refuse(401, 'Signed out');
        return redirect(res, '/admin/login', 302);
    }
    if (path === '/admin/logout' && !get_) {
        res.setHeader('set-cookie', logout(req));
        return redirect(res, '/admin/login', 303);
    }
    if (api) return handle(req, res, api, new URL(req.url, 'http://x').searchParams);
    if (!get_) throw refuse(405, 'Method not allowed');

    const [, id] = path.match(/^\/admin\/preview\/(\d+)$/) ?? [];
    if (id) {
        const post = postById(Number(id));
        if (!post) throw refuse(404, 'Not found');
        return send(res, 200, article(post, livePosts(), { preview: true }), PRIVATE);
    }
    return send(res, 200, app(), PRIVATE);
}

function range(q) {
    const to = Number(q.get('to')) || Date.now();
    const from = Number(q.get('from')) || to - 30 * DAY;
    if (!(from < to) || to - from > 3 * 366 * DAY) throw refuse(400, 'Bad range');
    return { from, to };
}

const listed = (p) => ({ ...p, body: undefined, words: render(p.body).words, live: p.status === 'published' && p.published_at <= Date.now() });

/** Everything worth fixing before a post goes out, phrased as what to do. */
function checks(p, r) {
    const description = p.description.length;
    const out = [];
    const add = (ok, good, fix) => out.push({ ok, text: ok ? good : fix });
    add(p.title.length >= 20 && p.title.length <= 65, 'Title fits in search results', p.title.length < 20 ? 'Make the title say more: 20 to 65 characters works best' : `Shorten the title: Google cuts it off around 65 characters, this is ${p.title.length}`);
    add(description >= 70 && description <= 160, 'Description is a good length', description ? `Aim for 70 to 160 characters in the description, this is ${description}` : 'Write a description; without one, search results show the first lines');
    add(r.words >= 300, `${r.words} words`, `${r.words} words so far. Under 300 rarely ranks for anything`);
    add(r.words < 400 || r.toc.length > 1, 'Has subheadings', 'Break it up with ## subheadings');
    add(r.missingAlt === 0, r.images ? 'Every image has a description' : 'No images to describe', `Describe ${r.missingAlt === 1 ? 'one image' : `${r.missingAlt} images`}: ![what it shows](…)`);
    add(r.internalLinks > 0, 'Links to another page on this site', 'Link to one of your other pages or tools');
    add(tagsOf(p).length > 0, 'Tagged', 'Add a tag or two so related posts find each other');
    return out;
}

const MAGIC = [['.png', /^89504e47/], ['.jpg', /^ffd8ff/], ['.gif', /^47494638/], ['.webp', /^52494646.{8}57454250/], ['.avif', /^.{8}6674797061766966/]];

async function handle(req, res, api, q) {
    const body = async () => {
        try { return JSON.parse(await readBody(req, 2_000_000)) ?? {}; } catch (e) { throw e.status ? e : refuse(400, 'Bad JSON'); }
    };
    const on = `${req.method} ${api}`;
    const [, id, sub] = api.match(/^posts\/(\d+)(?:\/(\w+))?$/) ?? [];

    if (on === 'GET report') return reply(res, report({ ...range(q), filters: Object.fromEntries(FILTERS.filter((f) => q.get(f)).map((f) => [f, q.get(f)])) }));
    if (on === 'GET clicks') return reply(res, clickMap({ ...range(q), path: q.get('path') || '/', device: q.get('device') }));
    if (on === 'GET active') return reply(res, activeNow());
    if (on === 'GET live') return stream(req, res);

    if (on === 'GET posts') return reply(res, all('SELECT * FROM posts ORDER BY coalesce(published_at, 9e15) DESC, updated_at DESC').map(listed));
    if (on === 'POST posts') return reply(res, createPost(), 201);
    if (id) {
        const post = postById(Number(id));
        if (!post) throw refuse(404, 'That post no longer exists');
        if (req.method === 'GET' && !sub) return reply(res, { ...post, site: SITE });
        if (req.method === 'PUT' && !sub) return reply(res, savePost(post.id, await body()));
        if (req.method === 'DELETE' && !sub) return reply(res, { deleted: deletePost(post.id) });
        if (req.method === 'GET' && sub === 'revisions') return reply(res, all('SELECT id, ts, title, body FROM revisions WHERE post_id = ? ORDER BY ts DESC', post.id));
        if (req.method === 'GET' && sub === 'share') return send(res, 200, shareImage({ title: post.title || 'Untitled', ms: post.published_at ?? Date.now() }), { ...PRIVATE, 'content-type': 'image/png' });
    }
    if (on === 'POST render') {
        const b = await body();
        const p = { title: String(b.title ?? ''), description: String(b.description ?? ''), body: String(b.body ?? ''), tags: String(b.tags ?? '') };
        const r = render(p.body);
        return reply(res, { html: r.html, words: r.words, minutes: r.minutes, checks: checks(p, r), summary: summary({ ...p, id: -1, updated_at: -1 }) });
    }

    if (on === 'POST media') {
        const bytes = await readBody(req, 12_000_000);
        const ext = MAGIC.find(([, re]) => re.test(bytes.subarray(0, 16).toString('hex')))?.[0];
        if (!ext) throw refuse(415, 'Only PNG, JPEG, WebP, GIF and AVIF images can be uploaded');
        const file = `${new Date().getFullYear()}/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}${ext}`;
        mkdirSync(dirname(join(MEDIA_DIR, file)), { recursive: true });
        writeFileSync(join(MEDIA_DIR, file), bytes);
        const side = (k) => Math.min(20000, Math.max(0, Math.round(Number(q.get(k))))) || null;
        run('INSERT INTO media VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', file, (q.get('name') ?? '').slice(0, 120), side('w'), side('h'), bytes.length, Date.now());
        return reply(res, { url: `/media/${file}` }, 201);
    }

    if (on === 'GET redirects') return reply(res, all('SELECT * FROM redirects ORDER BY created_at DESC'));
    if (on === 'POST redirects') {
        const b = await body();
        const path = String(b.path ?? '').trim(), target = String(b.target ?? '').trim();
        if (!/^\/(?!\/)\S*$/.test(path) || path === '/') throw refuse(400, 'The old address must start with a single / and contain no spaces');
        if (!/^(\/(?!\/)|https:\/\/)\S*$/.test(target)) throw refuse(400, 'The new address must start with / or https://');
        if (path === target || get('SELECT 1 FROM redirects WHERE path = ? AND target = ?', target, path)) throw refuse(400, 'That would send visitors in a circle');
        run('INSERT INTO redirects (path, target, created_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET target = excluded.target', path, target, Date.now());
        return reply(res, { path, target }, 201);
    }
    if (on === 'DELETE redirects') return reply(res, { deleted: run('DELETE FROM redirects WHERE path = ?', q.get('path') ?? '').changes });

    if (on === 'GET export.csv') return exportCsv(res, range(q));
    if (on === 'GET backup') return backup(res);
    throw refuse(404, 'Not found');
}

function stream(req, res) {
    res.writeHead(200, { ...PRIVATE, 'content-type': 'text/event-stream', 'x-accel-buffering': 'no' });
    const write = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    const onEvent = (e) => write('happened', e);
    write('active', activeNow());
    live.on('event', onEvent);
    const timer = setInterval(() => write('active', activeNow()), 5000);
    req.on('close', () => {
        clearInterval(timer);
        live.off('event', onEvent);
    });
}

function exportCsv(res, { from, to }) {
    const rows = all(`SELECT v.ts, v.session AS visit, v.path, v.engaged AS engaged_ms, v.scroll AS scroll_percent, s.channel, s.referrer, s.source, s.medium,
        s.campaign, s.country, s.lang, s.device, s.browser, s.os, s.screen, v.lcp, v.inp, v.cls, v.fcp, v.ttfb
        FROM views v JOIN sessions s ON s.id = v.session WHERE v.ts >= ? AND v.ts < ? ORDER BY v.ts`, from, to);
    const cell = (v) => {
        // A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
        const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
        return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    const keys = ['ts', 'visit', 'path', 'engaged_ms', 'scroll_percent', 'channel', 'referrer', 'source', 'medium', 'campaign', 'country', 'lang', 'device', 'browser', 'os', 'screen', 'lcp', 'inp', 'cls', 'fcp', 'ttfb'];
    const lines = rows.map((r) => keys.map((k) => cell(k === 'ts' ? new Date(r.ts).toISOString() : r[k])).join(','));
    send(res, 200, [keys.join(','), ...lines].join('\r\n'), { ...PRIVATE, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="visits.csv"' });
}

/** A consistent copy of the whole database, taken while the site keeps running. */
function backup(res) {
    const file = join(DATA, `backup-${Date.now()}.db`);
    db.prepare('VACUUM INTO ?').run(file);
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { ...PRIVATE, 'content-type': 'application/vnd.sqlite3', 'content-length': statSync(file).size, 'content-disposition': `attachment; filename="site-${day}.db"` });
    createReadStream(file).on('close', () => rmSync(file, { force: true })).pipe(res);
}
