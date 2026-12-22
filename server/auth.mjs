// One admin, one password, optionally a second factor. Sessions live in the database so they survive a deploy.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { get, run } from './db.mjs';
import { ADMIN_PASSWORD, SITE, TOTP_SECRET } from './config.mjs';

const WEEKS_4 = 28 * 86400000;
const COOKIE = 'sb_admin';
const sha = (s) => createHash('sha256').update(s).digest('hex');

if (ADMIN_PASSWORD && ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
export const adminEnabled = ADMIN_PASSWORD !== '';

const salt = randomBytes(16);
const derive = (s) => scryptSync(s, salt, 32);
const expected = derive(ADMIN_PASSWORD);

export function base32(s) {
    let bits = '';
    for (const c of s.replace(/=+$/, '')) {
        const i = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
        if (i < 0) throw new Error('ADMIN_TOTP_SECRET is not valid base32.');
        bits += i.toString(2).padStart(5, '0');
    }
    return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}
const totpKey = TOTP_SECRET ? base32(TOTP_SECRET) : null;
export const needsCode = totpKey !== null;

export function totp(key, step) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac('sha1', key).update(counter).digest();
    const at = mac[19] & 15;
    return String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, '0');
}

let lastStep = 0;
function codeOk(code, now) {
    if (!totpKey) return true;
    const step = Math.floor(now / 30000);
    const hit = [step, step - 1, step + 1].find((s) => totp(totpKey, s) === String(code).replace(/\s/g, ''));
    // A code works once, even inside its 30 seconds.
    if (!hit || hit <= lastStep) return false;
    lastStep = hit;
    return true;
}

const failures = new Map();
/** Five wrong attempts from one address, or 40 from everywhere, and the door stays shut for 15 minutes. */
function locked(ip, now) {
    for (const [k, list] of failures) {
        const recent = list.filter((t) => now - t < 900000);
        if (recent.length) failures.set(k, recent);
        else failures.delete(k);
    }
    return (failures.get(ip)?.length ?? 0) >= 5 || (failures.get('*')?.length ?? 0) >= 40;
}

/** Returns a Set-Cookie value, or a message saying why not. */
export function login({ password, code, ip, now = Date.now() }) {
    if (!adminEnabled) return { error: 'Set ADMIN_PASSWORD on the server first.' };
    if (locked(ip, now)) return { error: 'Too many wrong attempts. Try again in 15 minutes.' };
    const ok = timingSafeEqual(derive(String(password ?? '').slice(0, 200)), expected);
    if (!ok || !codeOk(code ?? '', now)) {
        for (const k of [ip, '*']) failures.set(k, [...(failures.get(k) ?? []), now]);
        return { error: needsCode ? 'Wrong password or code.' : 'Wrong password.' };
    }
    failures.delete(ip);
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO logins VALUES (?, ?, ?)', sha(token), now, now + WEEKS_4);
    return { cookie: cookie(token, WEEKS_4 / 1000) };
}

const cookie = (value, seconds) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${SITE.startsWith('https:') ? '; Secure' : ''}`;

const tokenOf = (req) => req.headers.cookie?.match(/(?:^|;\s*)sb_admin=([\w-]{43})/)?.[1];

export function isAdmin(req, now = Date.now()) {
    const token = tokenOf(req);
    return !!token && !!get('SELECT 1 FROM logins WHERE token = ? AND expires_at > ?', sha(token), now);
}

export function logout(req) {
    const token = tokenOf(req);
    if (token) run('DELETE FROM logins WHERE token = ?', sha(token));
    return cookie('', 0);
}
