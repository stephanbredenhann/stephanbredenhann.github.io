// `npm run demo`: the whole site with invented visitors and sample posts, in its own throwaway database.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.env.PORT || '8090';
const dir = join(fileURLToPath(new URL('..', import.meta.url)), 'data/demo');
rmSync(dir, { recursive: true, force: true });
Object.assign(process.env, { DEMO: '1', DATA_DIR: dir, PORT: port, HOST: '127.0.0.1', SITE_URL: `http://localhost:${port}`, ADMIN_PASSWORD: 'demo-demo-demo', ADMIN_TOTP_SECRET: '', TRUST_PROXY: '' });

const { run } = await import('./db.mjs');
const { createPost, savePost } = await import('./blog.mjs');
const { pulse, hit } = await import('./analytics.mjs');
const { listen } = await import('./index.mjs');

const DAY = 86400000, now = Date.now();
let seed = 20261222;
const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (weights) => {
    let r = random() * Object.values(weights).reduce((a, b) => a + b, 0);
    for (const [k, w] of Object.entries(weights)) if ((r -= w) < 0) return k;
    return Object.keys(weights)[0];
};

const POSTS = [
    [3, 'How this site draws the real sky over Pretoria', 'Sixteen hundred stars, a bit of spherical trigonometry and one canvas. How the homepage knows what is above Hatfield right now.', 'javascript, astronomy', `Sample post for the demo. The sky on the homepage is not a video or a texture. It is worked out in your browser, from a star catalogue and the clock.

## Where is a star right now?

A star's place in the catalogue never changes in any way you would notice. What changes is which way Pretoria is facing. That is one number, the *local sidereal time*:

\`\`\`js
export function siderealTime(ms, lon = 28.2293) {
    const days = ms / 86400000 - 10957.5;
    const degrees = 280.46061837 + 360.98564736629 * days + lon;
    return ((degrees % 360) + 360) % 360;
}
\`\`\`

Turn the catalogue by that angle, tilt it by the latitude, and every star lands where it should be.

## Why everything circles my name

In the southern hemisphere the sky turns around a point with no bright star in it. From Pretoria it sits 25.7 degrees above the southern horizon.

> The name is placed exactly on that point, so the page has a centre and the sky has an axis.

## Checking it

| Object | This site | NASA Horizons |
| --- | --- | --- |
| Saturn, altitude | 56.4° | 56.4° |
| Venus, altitude | −49.1° | −48.9° |

Close enough to go outside and check. The [flight radar](/radar/) works on the same sky.`],
    [17, 'What building a timetable tool taught me about messy data', 'The official export has merged cells, blank days and three spellings of the same venue. Notes from turning it into something you can search.', 'javascript, data', 'Sample post for the demo.\n\n## The export\n\nEvery class is spread over several lines.\n\n## The parser\n\nIt refuses to guess: a row that does not add up stops the build.\n\n## The result\n\nTry the [timetable builder](/timetable/).'],
    [41, 'Removing backgrounds without uploading the photo', 'A segmentation model runs well inside a browser tab now. What it costs, and when it is worth it.', 'javascript, privacy', 'Sample post for the demo.\n\n## Forty megabytes\n\nThat is the model, downloaded once.\n\n## Nothing leaves\n\nThe [background remover](/bg-remover/) has no server part.'],
    [66, 'Tutoring first years: what they get stuck on', 'It is rarely the syntax. Notes from a year of INL 110 and INL 120.', 'teaching', 'Sample post for the demo.\n\nMost questions are about reading the question.'],
];
const paths = {};
POSTS.forEach(([ago, title, description, tags, body]) => {
    const p = createPost(now - ago * DAY);
    const at = Math.floor((now - ago * DAY) / DAY) * DAY + (15 + ago % 5) * 3600000 + 14 * 60000;
    const saved = savePost(p.id, { title, description, tags, body, status: 'published', published_at: at }, at);
    paths[`/blog/${saved.slug}`] = at;
});
savePost(createPost().id, { title: 'Draft: what I would do differently in third year', body: 'Sample draft for the demo.' });

const AGENTS = {
    phone: ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Mobile/15E148 Safari/604.1', 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36', 'Mozilla/5.0 (Linux; Android 15; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36'],
    computer: ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Safari/605.1.15', 'Mozilla/5.0 (X11; Linux x86_64; rv:148.0) Gecko/20100101 Firefox/148.0'],
};
const SECTIONS = { landing: 0.98, experience: 0.8, education: 0.62, projects: 0.7, tools: 0.55, skills: 0.35, writing: 0.33, contact: 0.3 };
const TOOLS = { '/timetable/': ['Add module', 'Save as PDF', 'Clear'], '/bg-remover/': ['Download PNG'], '/qr-maker/': ['Contact', 'Download PNG'], '/radar/': ['Centre map'], '/benchmark/': ['Copy prompt'] };

function visit(at, i) {
    const phone = random() < 0.46;
    const ua = AGENTS[phone ? 'phone' : 'computer'][Math.floor(random() ** 1.4 * (phone ? 3 : 4))];
    const from = pick({ '': 34, 'https://www.google.com/': 27, 'https://www.linkedin.com/': 15, 'https://github.com/': 8, 'https://chatgpt.com/': 5, 'https://www.reddit.com/': 4, 'https://duckduckgo.com/': 2, 'https://ayoba.example.co.za/': 1 });
    const zone = pick({ 'Africa/Johannesburg': 71, 'Europe/London': 6, 'America/New_York': 6, 'Europe/Amsterdam': 4, 'Africa/Windhoek': 3, 'Europe/Berlin': 3, 'Asia/Kolkata': 3, 'Australia/Perth': 2 });
    const post = Object.keys(paths).filter((p) => paths[p] < at);
    let path = from.includes('reddit') && post.length ? post.at(0)
        : pick({ '/': 44, '/timetable/': 30, '/radar/': 9, '/bg-remover/': 6, '/qr-maker/': 6, ...(post.length ? { '/blog': 4, [post[0]]: 11, [post.at(-1)]: 3 } : {}) });
    const q = random() < 0.05 ? { s: 'linkedin', m: 'social', c: 'cv-2026' } : {};
    let t = at;
    for (let n = 0; n < 5; n++) {
        const quick = random() < 0.24;
        const d = Math.round(quick ? 1500 + random() * 6000 : 12000 + random() ** 2 * 200000);
        const s = quick ? 20 + Math.round(random() * 25) : 40 + Math.round(random() * 60);
        const e = [], c = [], x = {};
        const width = phone ? 390 : pick({ 1366: 3, 1536: 4, 1920: 5, 2560: 1 }) | 0;
        if (path === '/') {
            for (const [k, p] of Object.entries(SECTIONS)) if (random() < (quick ? p * 0.3 : p)) x[k] = 1500 + Math.round(random() * d * 0.4);
            if (!quick && random() < 0.17) { e.push(['CV opened', null]); c.push(['landing', 420 + random() * 30, 560 + random() * 20, 'CV']); }
            if (!quick && random() < 0.1) { e.push(['Left for another site', 'github.com/stephanbredenhann']); c.push(['landing', 480 + random() * 40, 560 + random() * 20, 'GitHub']); }
            if (!quick && random() < 0.05) e.push([random() < 0.8 ? 'Email clicked' : 'Phone clicked', null]);
            if (random() < 0.12) e.push(['Turned the sky', null]);
            for (let k = 0; k < random() * 3; k++) c.push([pick({ projects: 5, tools: 4, landing: 3, experience: 1 }), 150 + random() * 700, 100 + random() * 800, random() < 0.4 ? 'Open the app' : null]);
        } else if (path.startsWith('/blog/')) {
            x.article = Math.round(d * 0.85);
            if (!quick && s > 70) e.push(['Finished reading', null]);
        } else if (TOOLS[path] && !quick) {
            e.push(['Tool used', TOOLS[path][Math.floor(random() * TOOLS[path].length)]]);
        }
        if (random() < 0.006) e.push(['Script error', "Cannot read properties of null (reading 'getContext') /bg-remover/app.js:88"]);
        if (random() < 0.05) e.push(['Theme switched', 'light']);
        const slow = phone ? 1.5 : 1;
        pulse({
            v: `demo-${i}-${n}-000000000000`.slice(0, 32), p: path, r: n ? '' : from, q, l: random() < 0.75 ? 'en-ZA' : pick({ 'en-GB': 3, 'en-US': 4, 'af-ZA': 5 }), z: zone, w: width,
            t: random() < 0.86 ? 'dark' : 'light', d, s, x, e, c,
            m: { lcp: Math.round((600 + random() ** 3 * 4200) * slow), cls: +(random() ** 5 * 0.3).toFixed(3), inp: Math.round((30 + random() ** 4 * 500) * slow), fcp: Math.round((350 + random() ** 3 * 2300) * slow), ttfb: Math.round(60 + random() ** 3 * 900) },
        }, { ip: `10.${i % 250}.${(i * 7) % 250}.${(i >> 4) % 200}`, ua, isPage: () => true, now: Math.min(now, t) });
        hit({ path, status: 200, ms: 2 + random() ** 4 * 60, ua, referrer: from, now: Math.min(now, t) });
        t += d + 1500;
        if (quick || random() < 0.52 || t > now) break;
        path = pick({ '/': 4, '/timetable/': 3, '/radar/': 2, ...(post.length ? { '/blog': 3, [post[0]]: 4, [post.at(-1)]: 2 } : {}) });
    }
}

console.log('Making up some visitors...');
run('PRAGMA synchronous = OFF');
let i = 0;
const HOURS = { 0: 2, 6: 3, 7: 6, 8: 9, 9: 11, 10: 12, 11: 11, 12: 9, 13: 10, 14: 12, 15: 10, 16: 8, 17: 7, 18: 8, 19: 11, 20: 13, 21: 12, 22: 8, 23: 4 };
for (let day = 74; day >= 0; day--) {
    const start = Math.floor((now + 7200000) / DAY) * DAY - 7200000 - day * DAY;
    const weekend = [0, 6].includes(new Date(start + 7200000).getUTCDay());
    const launch = Object.values(paths).some((p) => p >= start && p < start + 2 * DAY) ? 1.9 : 1;
    const count = Math.round((13 + (74 - day) * 0.3) * (weekend ? 0.6 : 1) * launch * (0.8 + random() * 0.4));
    for (let n = 0; n < count; n++) {
        const at = Math.round(start + Number(pick(HOURS)) * 3600000 + random() * 3600000);
        if (at < now) visit(at, i++);
    }
    for (const [ua, n, list] of [
        ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 6, ['/', '/blog', '/sitemap.xml', ...Object.keys(paths), '/timetable/', '/radar/']],
        ['Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 3, ['/', '/blog', '/robots.txt', '/timetable/']],
        ['Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)', 4, ['/', '/blog', ...Object.keys(paths)]],
        ['Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 3, ['/', ...Object.keys(paths)]],
        ['LinkedInBot/1.0 (compatible; Mozilla/5.0)', 1, ['/']],
        ['Feedly/1.0 (+http://www.feedly.com/fetcher.html)', 4, ['/blog/feed.xml']],
        ['python-requests/2.32', 5, ['/wp-login.php', '/.env', '/xmlrpc.php', '/']],
        ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', 1.4, ['/cv.pdf', '/Stephan-Bredenhann-CV.pdf', '/resume', '/Stephan-Bredenhann-CV.pdf']],
    ]) {
        for (let k = 0; k < Math.round(n * (0.5 + random())); k++) {
            const path = list[Math.floor(random() * list.length)];
            const at = Math.round(start + random() * DAY);
            if (at < now) hit({ path, status: /wp-|env|xmlrpc|^\/cv|resume/.test(path) ? 404 : 200, ms: 1 + random() * 20, ua, referrer: path === '/resume' ? 'https://www.linkedin.com/in/' : '', now: at });
        }
    }
}
listen();
console.log(`\n  Site    http://localhost:${port}\n  Admin   http://localhost:${port}/admin   password: demo-demo-demo\n`);
