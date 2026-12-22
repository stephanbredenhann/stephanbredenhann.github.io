import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC = join(ROOT, 'public');
export const DATA = resolve(ROOT, env.DATA_DIR || 'data');
export const PORT = Number(env.PORT || 8080);
export const HOST = env.HOST || '127.0.0.1';
export const SITE = (env.SITE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
export const SITE_HOST = new URL(SITE).host;
export const ADMIN_PASSWORD = env.ADMIN_PASSWORD || '';
export const TOTP_SECRET = (env.ADMIN_TOTP_SECRET || '').replace(/\s/g, '').toUpperCase();
/** Only set this when a reverse proxy sits in front: it makes the server believe X-Forwarded-For. */
export const TRUST_PROXY = env.TRUST_PROXY === '1';
export const DEMO = env.DEMO === '1';
export const HITS_DAYS = Number(env.HITS_RETENTION_DAYS || 90);

export const AUTHOR = 'Stephan Bredenhann';
export const TZ = 'Africa/Johannesburg';
/** South Africa has no daylight saving, so day boundaries are a fixed offset. */
export const TZ_OFFSET = 2 * 3600000;

export const OG_DIR = join(DATA, 'og');
export const MEDIA_DIR = join(DATA, 'media');
for (const dir of [DATA, OG_DIR, MEDIA_DIR]) mkdirSync(dir, { recursive: true });
