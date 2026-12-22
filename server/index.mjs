import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADMIN_PASSWORD, HOST, MEDIA_DIR, PORT, PUBLIC, SITE, TRUST_PROXY, TZ_OFFSET } from './config.mjs';
import { get, run, db } from './db.mjs';
import { hit, housekeeping, pulse } from './analytics.mjs';
import { livePost, livePosts, tagsOf } from './blog.mjs';
import { slugify } from './html.mjs';
import { shareImage } from './og.mjs';
import { TOOLS, toolSlug } from './tools.mjs';
import { isAdmin } from './auth.mjs';
import { admin } from './admin.mjs';
import { FOREVER, TYPES, fileAt, ipOf, readBody, redirect, sameOrigin, send, sendFile } from './http.mjs';
import * as views from './views.mjs';

const modified = (path) => fileAt(PUBLIC, path)?.mtime ?? Date.now();

function cacheFor(path) {
    if (path.startsWith('/assets/fonts/') || /^\/radar\/.+-[A-Z0-9]{8}\.(js|css|png)$/.test(path)) return FOREVER;
    if (/\.(png|ico|svg|webp)$/.test(path)) return 'public, max-age=86400';
    return 'no-cache';
}

function home(res) {
    const posts = livePosts();
    const html = readFileSync(join(PUBLIC, 'index.html'), 'utf8')
        .replace('<!--nav:blog-->', posts.length ? '<li><a href="/blog">Blog</a></li>' : '')
        .replace('<!--writing-->', () => views.homeWriting(posts))
        .replaceAll('https://stephanbredenhann.dev/preview.png', `${SITE}/og/home.png`)
        .replace('</head>', `    ${posts.length ? '<link rel="alternate" type="application/rss+xml" title="Stephan Bredenhann" href="/blog/feed.xml">\n    <link rel="stylesheet" href="/assets/blog.css">\n' : ''}</head>`)
        .replace('</body>', `    ${views.PULSE}\n</body>`);
    send(res, 200, html);
}

function tool(res, t) {
    const html = readFileSync(join(PUBLIC, t.path, 'index.html'), 'utf8')
        .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
        .replace(/<meta (charset|name="viewport"|name="description")[^>]*>\s*/gi, '')
        .replace(/<html lang="en"/, '<html lang="en-ZA"')
        .replace(/<head>/i, () => `<head>\n${views.toolHead(t)}\n${t.path === '/radar/' ? '' : '<link rel="icon" href="/icon.png" type="image/png">'}`)
        .replace('</body>', `${views.PULSE}\n</body>`);
    // The tools load models and map tiles from elsewhere, so the site's strict policy would break them.
    send(res, 200, html, { 'content-security-policy': null });
}

/** Tonight at eight: a sky with something in it, stable for the whole day. */
const evening = () => Math.floor((Date.now() + TZ_OFFSET) / 86400000) * 86400000 + 18 * 3600000;

function ogImage(res, name) {
    const post = livePost(name);
    const t = TOOLS.find((x) => toolSlug(x) === name);
    const fixed = { home: 'Stephan Bredenhann', blog: 'Stephan Bredenhann writes things down' }[name];
    if (!post && !t && !fixed) return false;
    const png = shareImage(post ? { title: post.title, ms: post.published_at } : { title: t?.name ?? fixed, ms: evening() });
    send(res, 200, png, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
    return true;
}

/** Is this a page visitors can be on? Keeps invented addresses out of the statistics. */
function isPage(path) {
    if (path === '/' || path === '/blog' || path === '/privacy') return true;
    if (TOOLS.some((t) => path === t.path) || path.startsWith('/radar/')) return true;
    const [, slug] = path.match(/^\/blog\/([a-z0-9-]+)$/) ?? [];
    if (slug) return !!livePost(slug);
    const [, tag] = path.match(/^\/blog\/tag\/([a-z0-9-]+)$/) ?? [];
    if (tag) return livePosts().some((p) => tagsOf(p).some((t) => slugify(t) === tag));
    return path.endsWith('.html') && !!fileAt(PUBLIC, path);
}

function route(req, res, path) {
    if (path === '/healthz') {
        db.prepare('SELECT 1').get();
        return send(res, 200, 'ok', { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    }
    if (path === '/') return home(res);

    if (path === '/blog') return send(res, 200, views.blogIndex(livePosts()));
    if (path === '/blog/feed.xml') return send(res, 200, views.feed(livePosts()), { 'content-type': 'application/rss+xml; charset=utf-8' });
    if (path === '/sitemap.xml') return send(res, 200, views.sitemap(livePosts(), modified), { 'content-type': TYPES['.xml'] });
    if (path === '/robots.txt') return send(res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`, { 'content-type': TYPES['.txt'] });
    if (path === '/privacy') return send(res, 200, views.privacy(livePosts().length > 0));

    let m = path.match(/^\/og\/([a-z0-9-]+)\.png$/);
    if (m && ogImage(res, m[1])) return;
    m = path.match(/^\/blog\/tag\/([a-z0-9-]+)$/);
    if (m) {
        const posts = livePosts().filter((p) => tagsOf(p).some((t) => slugify(t) === m[1]));
        if (posts.length) return send(res, 200, views.tagPage(tagsOf(posts[0]).find((t) => slugify(t) === m[1]), posts));
    }
    m = path.match(/^\/blog\/([a-z0-9-]+)$/);
    if (m) {
        const post = livePost(m[1]);
        if (post) return send(res, 200, views.article(post, livePosts()));
    }
    if (path.startsWith('/media/')) {
        const found = fileAt(MEDIA_DIR, path.slice(7));
        if (found) return sendFile(res, found, FOREVER);
    }

    const t = TOOLS.find((x) => x.path === path);
    if (t) return tool(res, t);

    // One address per page: /x/index.html and /x become /x/, /blog/ becomes /blog.
    if (path.endsWith('/index.html') && fileAt(PUBLIC, path)) return redirect(res, path.slice(0, -10));
    if (!path.endsWith('/') && fileAt(PUBLIC, `${path}/index.html`)) return redirect(res, `${path}/`);
    if (/^\/(blog|privacy)(\/.*)?\/$/.test(path)) return redirect(res, path.slice(0, -1));

    const found = fileAt(PUBLIC, path);
    if (found) return sendFile(res, found, cacheFor(path));

    const moved = get('SELECT target FROM redirects WHERE path = ?', path);
    if (moved) {
        run('UPDATE redirects SET hits = hits + 1 WHERE path = ?', path);
        return redirect(res, moved.target);
    }
    // The radar app does its own routing.
    if (path.startsWith('/radar/') && !extname(path)) return tool(res, TOOLS.find((x) => x.path === '/radar/'));
    send(res, 404, views.notFound(livePosts().length > 0));
}

const budget = new Map();
setInterval(() => budget.clear(), 60000).unref();
function allowed(ip) {
    const n = (budget.get(ip) ?? 0) + 1;
    budget.set(ip, n);
    return n <= 120;
}

async function takePulse(req, res) {
    const ip = ipOf(req);
    const body = await readBody(req, 32768);
    // Your own visits are not visits.
    if (sameOrigin(req) && allowed(ip) && !isAdmin(req)) {
        let p = null;
        try { p = JSON.parse(body); } catch {}
        pulse(p, { ip, ua: req.headers['user-agent'] ?? '', isPage });
    }
    res.writeHead(204, { 'cache-control': 'no-store' });
    res.end();
}

/** Requests worth remembering: pages, documents, feeds, and anything that went wrong. Not stylesheets. */
const worthLogging = (path, status) => !/^\/(admin|api|healthz)/.test(path)
    && (status >= 400 || !/\.(css|js|mjs|json|png|jpe?g|webp|avif|gif|svg|ico|woff2|wasm)$/.test(path));

export const server = createServer((req, res) => {
    const began = performance.now();
    let path;
    try {
        path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
        res.writeHead(400).end();
        return;
    }
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    res.setHeader('x-frame-options', 'SAMEORIGIN');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');

    res.on('finish', () => {
        if (!worthLogging(path, res.statusCode) || isAdmin(req)) return;
        try {
            hit({ path, status: res.statusCode, ms: performance.now() - began, ua: req.headers['user-agent'] ?? '', referrer: req.headers.referer });
        } catch (e) {
            console.error('hit', e);
        }
    });

    const answer = async () => {
        if (path === '/admin' || path.startsWith('/admin/')) return admin(req, res, path);
        if (path === '/api/pulse' && req.method === 'POST') return takePulse(req, res);
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD', 'content-type': 'text/plain' });
        return route(req, res, path);
    };
    answer().catch((e) => {
        if (!e.status) console.error(req.method, path, e);
        if (res.headersSent) res.destroy();
        else send(res, e.status ?? 500, e.status ? e.message : 'Something broke on the server.', { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    });
});

export function listen() {
    housekeeping();
    setInterval(housekeeping, 6 * 3600000).unref();
    server.listen(PORT, HOST, () => {
        console.log(`${SITE} on ${HOST}:${PORT}${ADMIN_PASSWORD ? '' : ' (admin disabled: ADMIN_PASSWORD is not set)'}`);
        if (HOST !== '127.0.0.1' && !TRUST_PROXY) console.warn('TRUST_PROXY is not 1: behind Caddy, every visitor would look like the same person.');
    });
    for (const signal of ['SIGTERM', 'SIGINT']) {
        process.once(signal, () => {
            server.close(() => { db.close(); process.exit(0); });
            // Live streams never end by themselves.
            server.closeAllConnections();
        });
    }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) listen();
