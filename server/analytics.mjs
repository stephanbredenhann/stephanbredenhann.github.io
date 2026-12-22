// Takes what the browser reports (/api/pulse) and what the server sees itself (hits), and stores it without
// anything that identifies a person: no cookie, no IP address, no full user agent.
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { all, get, run, transaction } from './db.mjs';
import { bot, channel, isProbe, person } from './agents.mjs';
import { HITS_DAYS, SITE_HOST } from './config.mjs';

const DAY = 86400000;
const SESSION_GAP = 30 * 60000;

export const live = new EventEmitter().setMaxListeners(50);

const zones = JSON.parse(readFileSync(new URL('./timezones.json', import.meta.url)));
const countryOf = new Map(Object.entries(zones).flatMap(([code, list]) => list.map((z) => [z, code])));

/**
 * One salt per day, deleted two days later. A visitor is a hash of salt + address + browser, so the same person is
 * one visitor today and a stranger tomorrow, and once the salt is gone nobody can work backwards.
 */
function salt(day) {
    let row = get('SELECT salt FROM salts WHERE day = ?', day);
    if (!row) {
        row = { salt: randomBytes(24).toString('hex') };
        run('INSERT INTO salts VALUES (?, ?)', day, row.salt);
        run('DELETE FROM salts WHERE day < ?', day - 1);
    }
    return row.salt;
}
const fingerprint = (day, ip, ua) => createHash('sha256').update(`${salt(day)}|${ip}|${ua}`).digest('hex').slice(0, 20);

const text = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const int = (v, max) => (Number.isFinite(v) && v > 0 ? Math.min(max, Math.round(v)) : 0);
const metric = (v, max) => (Number.isFinite(v) && v >= 0 && v <= max ? v : null);

/** Returns false when the report is not worth keeping: malformed, a bot, or a page that does not exist. */
export function pulse(p, { ip, ua, isPage, now = Date.now() }) {
    if (!p || typeof p !== 'object' || !/^[a-z0-9-]{16,40}$/.test(p.v ?? '') || bot(ua)) return false;
    const path = text(p.p, 200);
    if (!path?.startsWith('/') || !isPage(path)) return false;

    const added = transaction(() => {
        const view = get('SELECT session, path FROM views WHERE id = ?', p.v);
        let session = view?.session;
        if (!view) {
            const day = Math.floor(now / DAY);
            const visitor = fingerprint(day, ip, ua);
            // Yesterday's hash too, so a visit across midnight stays one visit.
            const open = get(
                'SELECT id FROM sessions WHERE visitor IN (?, ?) AND last > ? ORDER BY last DESC LIMIT 1',
                visitor, now % DAY < SESSION_GAP ? fingerprint(day - 1, ip, ua) : visitor, now - SESSION_GAP,
            );
            session = open?.id ?? openSession(p, visitor, ua, now);
            run('INSERT INTO views (id, session, ts, path) VALUES (?, ?, ?, ?)', p.v, session, now, path);
        } else if (view.path !== path) {
            return null;
        }
        run('UPDATE sessions SET last = ? WHERE id = ?', now, session);
        run(
            `UPDATE views SET engaged = max(engaged, ?), scroll = max(scroll, ?), lcp = coalesce(?, lcp),
             cls = coalesce(?, cls), inp = coalesce(?, inp), fcp = coalesce(?, fcp), ttfb = coalesce(?, ttfb) WHERE id = ?`,
            int(p.d, 4 * 3600000), int(p.s, 100), metric(p.m?.lcp, 60000), metric(p.m?.cls, 10), metric(p.m?.inp, 60000),
            metric(p.m?.fcp, 60000), metric(p.m?.ttfb, 60000), p.v,
        );
        for (const [section, ms] of Object.entries(p.x ?? {}).slice(0, 40)) {
            run('INSERT INTO reading VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET ms = max(ms, excluded.ms)',
                p.v, section.slice(0, 60), int(ms, 4 * 3600000));
        }
        const events = [];
        for (const e of (Array.isArray(p.e) ? p.e : []).slice(0, 30)) {
            const name = text(e?.[0], 40);
            if (!name) continue;
            run('INSERT INTO events (view, session, ts, name, detail) VALUES (?, ?, ?, ?, ?)', p.v, session, now, name, text(e[1], 200));
            events.push({ name, detail: text(e[1], 200) });
        }
        for (const c of (Array.isArray(p.c) ? p.c : []).slice(0, 60)) {
            if (!text(c?.[0], 60)) continue;
            run('INSERT INTO clicks (view, section, x, y, label) VALUES (?, ?, ?, ?, ?)',
                p.v, text(c[0], 60), int(c[1], 1000), int(c[2], 1000), text(c[3], 60));
        }
        return { fresh: !view, session, events };
    });
    if (!added) return false;
    if (live.listenerCount('event')) {
        const s = get('SELECT id, country, device, browser, channel, referrer FROM sessions WHERE id = ?', added.session);
        if (added.fresh) live.emit('event', { ts: now, type: 'view', path, ...s });
        for (const e of added.events) live.emit('event', { ts: now, type: 'event', path, ...e, ...s });
    }
    return true;
}

function openSession(p, visitor, ua, now) {
    let referrer = null;
    try {
        const host = new URL(p.r).hostname.replace(/^www\./, '');
        if (host !== SITE_HOST.split(':')[0]) referrer = host.slice(0, 100);
    } catch {}
    const medium = text(p.q?.m, 60);
    const source = text(p.q?.s, 60);
    const who = person(ua, p.w);
    return Number(run(
        `INSERT INTO sessions (visitor, started, last, channel, referrer, source, medium, campaign, country, lang, device,
         browser, os, screen, theme) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        visitor, now, now, channel(referrer, medium || (source ? 'campaign' : null)), referrer, source, medium,
        text(p.q?.c, 60), countryOf.get(p.z) ?? null, text(p.l, 12), who.device, who.browser, who.os,
        int(p.w, 20000) || null, p.t === 'light' ? 'light' : 'dark',
    ).lastInsertRowid);
}

/** Every page-like request, script or no script. This is where crawlers, direct PDF hits and broken links show up. */
export function hit({ path, status, ms, ua, referrer, now = Date.now() }) {
    const b = bot(ua);
    let from = null;
    try {
        const u = new URL(referrer);
        from = (u.host === SITE_HOST ? u.pathname : u.hostname + u.pathname).slice(0, 200);
    } catch {}
    run('INSERT INTO hits (ts, path, status, ms, bot, kind, referrer) VALUES (?, ?, ?, ?, ?, ?, ?)',
        now, path.slice(0, 200), status, ms, b?.name ?? null, status === 404 && isProbe(path) ? 'probe' : (b?.kind ?? null), from);
}

export const activeNow = (now = Date.now()) => all(
    `SELECT s.id, s.country, s.device, s.browser, s.channel, s.referrer, s.started,
       (SELECT path FROM views WHERE session = s.id ORDER BY ts DESC LIMIT 1) AS path,
       (SELECT count(*) FROM views WHERE session = s.id) AS views
     FROM sessions s WHERE s.last > ? ORDER BY s.last DESC LIMIT 100`, now - 60000);

export function housekeeping(now = Date.now()) {
    run('DELETE FROM hits WHERE ts < ?', now - HITS_DAYS * DAY);
    run('DELETE FROM logins WHERE expires_at < ?', now);
    // Also here, so a quiet day without visitors cannot keep an old salt alive.
    run('DELETE FROM salts WHERE day < ?', Math.floor(now / DAY) - 1);
}
