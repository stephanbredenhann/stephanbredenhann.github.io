// Everything the dashboard shows, computed from the raw tables on request.
import { all, get } from './db.mjs';
import { TZ_OFFSET } from './config.mjs';
import { livePosts, rendered } from './blog.mjs';

const HOUR = 3600000, DAY = 24 * HOUR;
/** Left almost at once: one page, under ten seconds of attention, nothing clicked. */
const BOUNCED = `(SELECT count(*) FROM views v WHERE v.session = s.id) = 1
  AND (SELECT sum(engaged) FROM views v WHERE v.session = s.id) < 10000
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.session = s.id)`;
const CONTACT = "('Email clicked', 'Phone clicked')";

const COLUMNS = {
    channel: 's.channel = ?', referrer: 's.referrer = ?', country: 's.country = ?', lang: 's.lang = ?', device: 's.device = ?',
    browser: 's.browser = ?', os: 's.os = ?', theme: 's.theme = ?', campaign: 's.campaign = ?',
    path: 'EXISTS (SELECT 1 FROM views f WHERE f.session = s.id AND f.path = ?)',
    event: 'EXISTS (SELECT 1 FROM events f WHERE f.session = s.id AND f.name = ?)',
};
export const FILTERS = Object.keys(COLUMNS);

/** `WHERE` for sessions, and its arguments. Only known filter names reach the SQL; values are always bound. */
function scope(from, to, filters) {
    const parts = ['s.started >= ?', 's.started < ?'], args = [from, to];
    for (const [k, v] of Object.entries(filters)) {
        if (!COLUMNS[k]) continue;
        parts.push(COLUMNS[k]);
        args.push(v);
    }
    // A page filter narrows page-level numbers to that page, not to every page those visitors saw.
    const page = filters.path ? ' AND v.path = ?' : '';
    return { where: parts.join(' AND '), args, page, pageArgs: filters.path ? [filters.path] : [] };
}

const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null);

function totals(from, to, filters) {
    const { where, args, page, pageArgs } = scope(from, to, filters);
    const s = get(`SELECT count(*) AS visits, count(DISTINCT s.visitor) AS visitors, coalesce(sum(${BOUNCED}), 0) AS bounced FROM sessions s WHERE ${where}`, ...args);
    const v = get(`SELECT count(*) AS views, coalesce(sum(v.engaged), 0) AS engaged FROM views v JOIN sessions s ON s.id = v.session WHERE ${where}${page}`, ...args, ...pageArgs);
    const e = get(`SELECT count(DISTINCT CASE WHEN e.name = 'CV opened' THEN s.id END) AS cv, count(DISTINCT CASE WHEN e.name IN ${CONTACT} THEN s.id END) AS contact
      FROM events e JOIN sessions s ON s.id = e.session WHERE ${where}`, ...args);
    return { ...s, ...v, ...e, perVisit: s.visits ? v.engaged / s.visits : 0, bounce: s.visits ? s.bounced / s.visits : 0 };
}

function series(from, to, filters, bucket) {
    const { where, args, page, pageArgs } = scope(from, to, filters);
    const size = bucket === 'hour' ? HOUR : bucket === 'day' ? DAY : 7 * DAY;
    // Weeks start on Monday; day 0 of the epoch was a Thursday.
    const shift = TZ_OFFSET + (bucket === 'week' ? 3 * DAY : 0);
    const key = (t) => Math.floor((t + shift) / size);
    const visits = new Map(all(`SELECT (s.started + ${shift}) / ${size} AS k, count(DISTINCT s.visitor) AS n FROM sessions s WHERE ${where} GROUP BY k`, ...args).map((r) => [r.k, r.n]));
    const views = new Map(all(`SELECT (v.ts + ${shift}) / ${size} AS k, count(*) AS n FROM views v JOIN sessions s ON s.id = v.session WHERE ${where}${page} GROUP BY k`, ...args, ...pageArgs).map((r) => [r.k, r.n]));
    const out = [];
    for (let k = key(from); k <= key(to - 1); k++) out.push({ t: k * size - shift, visitors: visits.get(k) ?? 0, views: views.get(k) ?? 0 });
    return out;
}

export function report({ from, to, filters = {} }) {
    const span = to - from;
    const bucket = span <= 2 * DAY ? 'hour' : span <= 120 * DAY ? 'day' : 'week';
    const { where, args, page, pageArgs } = scope(from, to, filters);
    const S = `FROM sessions s WHERE ${where}`;
    const V = `FROM views v JOIN sessions s ON s.id = v.session WHERE ${where}${page}`;
    const E = `FROM events e JOIN sessions s ON s.id = e.session WHERE ${where}`;
    const vargs = [...args, ...pageArgs];
    const by = (col, limit = 50) => all(`SELECT ${col} AS name, count(DISTINCT s.visitor) AS n ${S} AND ${col} IS NOT NULL GROUP BY 1 ORDER BY n DESC, 1 LIMIT ${limit}`, ...args);

    const pages = all(
        `SELECT v.path AS name, count(*) AS views, count(DISTINCT s.visitor) AS n, avg(v.engaged) AS engaged, avg(v.scroll) AS scroll,
           sum(v.ts = (SELECT min(ts) FROM views x WHERE x.session = s.id)) AS entries,
           sum(v.ts = (SELECT max(ts) FROM views x WHERE x.session = s.id)) AS exits
         ${V} GROUP BY 1 ORDER BY n DESC, views DESC LIMIT 100`, ...vargs);

    const hours = all(`SELECT ((v.ts + ${TZ_OFFSET}) / ${DAY} + 3) % 7 AS day, ((v.ts + ${TZ_OFFSET}) / ${HOUR}) % 24 AS hour, count(*) AS n ${V} GROUP BY 1, 2`, ...vargs);
    const scroll = all(`SELECT min(9, v.scroll / 10) AS k, count(*) AS n ${V} GROUP BY 1`, ...vargs);
    const reading = all(
        `SELECT v.path, r.section, count(*) AS views, avg(r.ms) AS ms FROM reading r JOIN views v ON v.id = r.view JOIN sessions s ON s.id = v.session
         WHERE ${where}${page} AND r.ms >= 1000 GROUP BY 1, 2`, ...vargs);
    const pageViews = new Map(pages.map((p) => [p.name, p.views]));

    const vitals = {};
    for (const m of ['lcp', 'inp', 'cls', 'fcp', 'ttfb']) {
        const values = all(`SELECT v.${m} AS x ${V} AND v.${m} IS NOT NULL ORDER BY x`, ...vargs).map((r) => r.x);
        vitals[m] = { n: values.length, p75: quantile(values, 0.75), values: histogram(values, m) };
    }

    const events = all(`SELECT e.name, count(*) AS total, count(DISTINCT s.visitor) AS n ${E} AND e.name <> 'Script error' GROUP BY 1 ORDER BY n DESC`, ...args);
    const details = all(`SELECT e.name AS event, e.detail AS name, v.path, count(*) AS n FROM events e JOIN views v ON v.id = e.view JOIN sessions s ON s.id = e.session
        WHERE ${where} AND e.detail IS NOT NULL GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 200`, ...args);

    const flows = all(
        `SELECT "from", "to", count(*) AS n FROM (
           SELECT v.path AS "from", lead(v.path) OVER (PARTITION BY v.session ORDER BY v.ts) AS "to" FROM views v JOIN sessions s ON s.id = v.session WHERE ${where}
         ) WHERE "to" IS NOT NULL AND "from" <> "to" GROUP BY 1, 2 ORDER BY n DESC LIMIT 25`, ...args);

    const visits = all(`SELECT s.id, s.started, s.last, s.channel, s.referrer, s.campaign, s.country, s.device, s.browser, s.os ${S} ORDER BY s.started DESC LIMIT 60`, ...args);
    for (const s of visits) {
        s.trail = [
            ...all('SELECT ts, path, engaged, scroll FROM views WHERE session = ? ORDER BY ts LIMIT 40', s.id),
            ...all('SELECT ts, name, detail FROM events WHERE session = ? ORDER BY ts LIMIT 40', s.id),
        ].sort((a, b) => a.ts - b.ts);
    }

    return {
        from, to, bucket, filters,
        now: totals(from, to, filters),
        // Today is not over yet, so compare with the same amount of the period before, not all of it.
        before: totals(from - span, Math.min(to, Date.now()) - span, filters),
        series: series(from, to, filters, bucket),
        previous: series(from - span, from, filters, bucket),
        pages, hours, scroll, vitals, events, details, flows, visits,
        reading: reading.map((r) => ({ ...r, share: r.views / (pageViews.get(r.path) || r.views) })),
        channels: by('s.channel'), referrers: by('s.referrer'), campaigns: by("s.campaign"), countries: by('s.country', 250), languages: by('s.lang'),
        devices: by('s.device'), browsers: by('s.browser'), systems: by('s.os'), themes: by('s.theme'),
        screens: by("CASE WHEN s.screen < 600 THEN 'Under 600 px' WHEN s.screen < 1024 THEN '600 to 1023 px' WHEN s.screen < 1440 THEN '1024 to 1439 px' WHEN s.screen < 1920 THEN '1440 to 1919 px' ELSE '1920 px and up' END"),
        errors: all(`SELECT e.detail AS name, v.path, count(*) AS n, max(e.ts) AS last, group_concat(DISTINCT s.browser) AS browsers FROM events e JOIN views v ON v.id = e.view
            JOIN sessions s ON s.id = e.session WHERE ${where} AND e.name = 'Script error' GROUP BY 1, 2 ORDER BY last DESC LIMIT 50`, ...args),
        posts: postStats(from, to),
        server: server(from, to, bucket),
    };
}

const LIMITS = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], fcp: [1800, 3000], ttfb: [800, 1800] };
const histogram = (values, m) => {
    const [good, poor] = LIMITS[m];
    return [values.filter((v) => v <= good).length, values.filter((v) => v > good && v <= poor).length, values.filter((v) => v > poor).length];
};

function postStats(from, to) {
    return livePosts().map((p) => {
        const path = `/blog/${p.slug}`;
        const v = get('SELECT count(*) AS views, count(DISTINCT s.visitor) AS n, avg(v.engaged) AS engaged, avg(v.scroll) AS scroll FROM views v JOIN sessions s ON s.id = v.session WHERE v.path = ? AND v.ts >= ? AND v.ts < ?', path, from, to);
        const read = get("SELECT count(DISTINCT e.view) AS n FROM events e JOIN views v ON v.id = e.view WHERE v.path = ? AND e.name = 'Finished reading' AND v.ts >= ? AND v.ts < ?", path, from, to).n;
        const top = get('SELECT s.channel AS name FROM views v JOIN sessions s ON s.id = v.session WHERE v.path = ? AND v.ts >= ? AND v.ts < ? GROUP BY 1 ORDER BY count(*) DESC LIMIT 1', path, from, to);
        return { id: p.id, title: p.title, path, published: p.published_at, minutes: rendered(p).minutes, ...v, read, source: top?.name ?? null };
    }).sort((a, b) => b.views - a.views);
}

/** From the server's own log, so it includes everything that never runs a script. Filters do not apply here. */
function server(from, to, bucket) {
    const size = bucket === 'hour' ? HOUR : bucket === 'day' ? DAY : 7 * DAY;
    const shift = TZ_OFFSET + (bucket === 'week' ? 3 * DAY : 0);
    const times = all("SELECT ms FROM hits WHERE ts >= ? AND ts < ? AND kind IS NOT 'probe' ORDER BY ms", from, to).map((r) => r.ms);
    const crawl = new Map(all(`SELECT (ts + ${shift}) / ${size} AS k, count(*) AS n FROM hits WHERE ts >= ? AND ts < ? AND bot IS NOT NULL AND kind <> 'probe' GROUP BY 1`, from, to).map((r) => [r.k, r.n]));
    const crawls = [];
    for (let k = Math.floor((from + shift) / size); k <= Math.floor((to - 1 + shift) / size); k++) crawls.push({ t: k * size - shift, n: crawl.get(k) ?? 0 });
    return {
        requests: times.length, p50: quantile(times, 0.5), p95: quantile(times, 0.95), crawls,
        statuses: all("SELECT status / 100 AS name, count(*) AS n FROM hits WHERE ts >= ? AND ts < ? AND kind IS NOT 'probe' GROUP BY 1 ORDER BY 1", from, to),
        bots: all("SELECT bot AS name, kind, count(*) AS n, count(DISTINCT path) AS pages, max(ts) AS last FROM hits WHERE ts >= ? AND ts < ? AND bot IS NOT NULL AND kind <> 'probe' GROUP BY 1 ORDER BY n DESC LIMIT 50", from, to),
        crawled: all("SELECT path AS name, count(*) AS n, max(ts) AS last FROM hits WHERE ts >= ? AND ts < ? AND kind IN ('search', 'ai') GROUP BY 1 ORDER BY n DESC LIMIT 30", from, to),
        missing: all("SELECT path AS name, count(*) AS n, max(ts) AS last, max(referrer) AS referrer FROM hits WHERE ts >= ? AND ts < ? AND status = 404 AND kind IS NOT 'probe' AND path NOT IN (SELECT path FROM redirects) GROUP BY 1 ORDER BY n DESC LIMIT 50", from, to),
        probes: get("SELECT count(*) AS n FROM hits WHERE ts >= ? AND ts < ? AND kind = 'probe'", from, to).n,
        pdf: get("SELECT coalesce(sum(bot IS NULL), 0) AS people, coalesce(sum(bot IS NOT NULL), 0) AS bots FROM hits WHERE ts >= ? AND ts < ? AND path LIKE '%.pdf' AND status IN (200, 304)", from, to),
        feed: get("SELECT count(*) AS n FROM hits WHERE ts >= ? AND ts < ? AND path = '/blog/feed.xml'", from, to).n,
    };
}

export function clickMap({ path, from, to, device }) {
    const extra = device ? ' AND s.device = ?' : '';
    const args = [path, from, to, ...(device ? [device] : [])];
    const base = `FROM clicks c JOIN views v ON v.id = c.view JOIN sessions s ON s.id = v.session WHERE v.path = ? AND v.ts >= ? AND v.ts < ?${extra}`;
    return {
        points: all(`SELECT c.section, c.x, c.y ${base} ORDER BY c.id DESC LIMIT 5000`, ...args),
        labels: all(`SELECT c.label AS name, c.section, count(*) AS n ${base} AND c.label IS NOT NULL AND c.label <> '' GROUP BY 1, 2 ORDER BY n DESC LIMIT 40`, ...args),
        idle: get(`SELECT count(*) AS n ${base} AND c.label IS NULL`, ...args).n,
        pages: all('SELECT v.path AS name, count(*) AS n FROM clicks c JOIN views v ON v.id = c.view WHERE v.ts >= ? AND v.ts < ? GROUP BY 1 ORDER BY n DESC LIMIT 60', from, to),
    };
}
