// Each test file gets its own empty database and its own port, so files can run side by side.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
export const PASSWORD = 'correct horse battery';
const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => done(p)); }); });
Object.assign(process.env, { DATA_DIR: mkdtempSync(join(tmpdir(), 'site-test-')), PORT: String(port), SITE_URL: `http://localhost:${port}`, ADMIN_PASSWORD: PASSWORD, TRUST_PROXY: '1', HOST: '127.0.0.1', DEMO: '', ...globalThis.TEST_ENV });
export const BASE = `http://localhost:${port}`;
export const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
export async function serve(t) {
    const { server } = await import('../index.mjs');
    await new Promise((done) => server.listen(port, '127.0.0.1', done));
    t.after(() => { server.closeAllConnections(); server.close(); });
}
export const visit = (path, o = {}) => fetch(BASE + path, { redirect: 'manual', ...o, headers: { 'user-agent': CHROME, ...o.headers } });
