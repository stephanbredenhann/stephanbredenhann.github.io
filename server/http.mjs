// Small HTTP helpers shared by the public site and the admin.
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { TRUST_PROXY } from './config.mjs';

export const TYPES = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
    '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.wasm': 'application/wasm',
};
export const FOREVER = 'public, max-age=31536000, immutable';

const sha = (b, form = 'base64') => createHash('sha256').update(b).digest(form);

/** Inline scripts are allowed by the hash of their exact text, so an injected one never runs. */
function policy(html) {
    const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ` 'sha256-${sha(m[1])}'`).join('');
    return `default-src 'self'; script-src 'self'${hashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; `
        + "connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";
}

export function send(res, status, body, headers = {}) {
    const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body ?? '');
    const h = { 'content-type': TYPES['.html'], 'cache-control': 'no-cache', ...headers };
    if (h['content-type'] === TYPES['.html'] && h['content-security-policy'] === undefined) h['content-security-policy'] = policy(buffer.toString());
    if (h['content-security-policy'] === null) delete h['content-security-policy'];
    if (status === 200 && h['cache-control'] !== 'no-store') {
        h.etag = `"${sha(buffer, 'hex').slice(0, 20)}"`;
        if (res.req.headers['if-none-match']?.replace(/^W\//, '').replace(/-(gzip|zstd|br)"$/, '"') === h.etag) {
            delete h['content-type'];
            res.writeHead(304, h);
            return res.end();
        }
    }
    h['content-length'] = buffer.length;
    res.writeHead(status, h);
    res.end(res.req.method === 'HEAD' ? undefined : buffer);
}
export const redirect = (res, to, status = 301) => {
    res.writeHead(status, { location: to, 'cache-control': status === 301 ? 'public, max-age=3600' : 'no-store', 'content-length': 0 });
    res.end();
};

/** A real file under `root`, or null. Never a dotfile, never anything outside. */
export function fileAt(root, path) {
    if (path.includes('\0') || path.split('/').some((p) => p.startsWith('.'))) return null;
    const file = join(root, path);
    if (!file.startsWith(root + sep)) return null;
    try {
        const s = statSync(file);
        return s.isFile() ? { file, size: s.size, mtime: s.mtimeMs } : null;
    } catch {
        return null;
    }
}
export function sendFile(res, found, cache) {
    const etag = `"${found.size.toString(36)}-${Math.round(found.mtime).toString(36)}"`;
    const headers = { 'content-type': TYPES[extname(found.file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': cache, etag };
    if (res.req.headers['if-none-match']?.replace(/^W\//, '').replace(/-(gzip|zstd|br)"$/, '"') === etag) {
        res.writeHead(304, headers);
        return res.end();
    }
    res.writeHead(200, { ...headers, 'content-length': found.size });
    if (res.req.method === 'HEAD') return res.end();
    createReadStream(found.file).on('error', () => res.destroy()).pipe(res);
}

/** The address the nearest trusted proxy saw. The last entry is the one Caddy wrote itself. */
export const ipOf = (req) => (TRUST_PROXY && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress || '';

export function readBody(req, limit) {
    return new Promise((resolve, reject) => {
        const parts = [];
        let size = 0;
        req.on('data', (c) => {
            size += c.length;
            if (size > limit) {
                reject(Object.assign(new Error('Too large'), { status: 413 }));
                req.destroy();
            } else parts.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(parts)));
        req.on('error', reject);
    });
}

export const sameOrigin = (req) => {
    try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
};
