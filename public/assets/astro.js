// Where things are in the sky over Pretoria. Pure functions, shared by the browser (hero) and the server
// (the star chart on every post and its share image).
import { STARS, CONSTELLATIONS } from './sky-data.js';

export const PRETORIA = { lat: -25.7479, lon: 28.2293 };

const D = Math.PI / 180;
const { sin, cos, atan2, sqrt, asin } = Math;

export const daysSinceJ2000 = (ms) => ms / 86400000 - 10957.5;

/** Local sidereal time in radians. */
export function siderealTime(ms, lon = PRETORIA.lon) {
    const deg = 280.46061837 + 360.98564736629 * daysSinceJ2000(ms) + lon;
    return (((deg % 360) + 360) % 360) * D;
}

export const equatorial = (raDeg, decDeg) => {
    const c = cos(decDeg * D);
    return [c * cos(raDeg * D), c * sin(raDeg * D), sin(decDeg * D)];
};

/**
 * Maps an equatorial unit vector to the screen: stereographic, looking towards `az` (from north, through east)
 * at `alt`, both in degrees. `project` returns [x, y, sine of altitude], in units where the sphere's radius is 1,
 * y down. Points behind the viewer return null.
 */
export function projector({ lst, az, alt, lat = PRETORIA.lat }) {
    const cl = cos(lst), sl = sin(lst);
    const cp = cos(lat * D), sp = sin(lat * D);
    const ca = cos(az * D), sa = sin(az * D);
    const ch = cos(alt * D), sh = sin(alt * D);
    const place = (e, n, u) => {
        const f = e * ch * sa + n * ch * ca + u * sh;
        if (f < -0.35) return null;
        const k = 2 / (1 + f);
        return [k * (e * ca - n * sa), -k * (u * ch - e * sh * sa - n * sh * ca), u];
    };
    const project = (v) => {
        const hx = v[0] * cl + v[1] * sl;
        const hy = v[0] * sl - v[1] * cl;
        return place(-hy, cp * v[2] - sp * hx, sp * v[2] + cp * hx);
    };
    project.horizontal = (azDeg, altDeg) => {
        const c = cos(altDeg * D);
        return place(c * sin(azDeg * D), c * cos(azDeg * D), sin(altDeg * D));
    };
    return project;
}

/** Altitude and azimuth in degrees, for anything that needs numbers rather than pixels. */
export function altAz(v, ms, { lat, lon } = PRETORIA) {
    const t = siderealTime(ms, lon);
    const hx = v[0] * cos(t) + v[1] * sin(t), hy = v[0] * sin(t) - v[1] * cos(t);
    const u = sin(lat * D) * v[2] + cos(lat * D) * hx;
    const n = cos(lat * D) * v[2] - sin(lat * D) * hx;
    return { alt: asin(u) / D, az: ((atan2(-hy, n) / D) + 360) % 360 };
}

// Approximate Keplerian elements, valid 1800 to 2050 (Standish, JPL). a, e, I, L, long. of perihelion, node; then rates
// per century.
const PLANETS = {
    Mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    Venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    Earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
    Mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    Jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    Saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
};

const OBLIQUITY = 23.43928 * D;
const toEquatorial = ([x, y, z]) => {
    const r = sqrt(x * x + y * y + z * z);
    return [x / r, (y * cos(OBLIQUITY) - z * sin(OBLIQUITY)) / r, (y * sin(OBLIQUITY) + z * cos(OBLIQUITY)) / r];
};

function heliocentric(name, T) {
    const p = PLANETS[name];
    const [a, e, I, L, peri, node] = [0, 1, 2, 3, 4, 5].map((i) => p[i] + p[i + 6] * T);
    const M = ((L - peri) % 360) * D;
    let E = M + e * sin(M);
    for (let i = 0; i < 6; i++) E -= (E - e * sin(E) - M) / (1 - e * cos(E));
    const x = a * (cos(E) - e), y = a * sqrt(1 - e * e) * sin(E);
    const w = (peri - node) * D, o = node * D, i = I * D;
    return [
        (cos(w) * cos(o) - sin(w) * sin(o) * cos(i)) * x + (-sin(w) * cos(o) - cos(w) * sin(o) * cos(i)) * y,
        (cos(w) * sin(o) + sin(w) * cos(o) * cos(i)) * x + (-sin(w) * sin(o) + cos(w) * cos(o) * cos(i)) * y,
        sin(w) * sin(i) * x + cos(w) * sin(i) * y,
    ];
}

function moon(d) {
    // Meeus, largest terms only: good to about a fifth of a degree. Ecliptic of date, close enough to J2000 here.
    const L = 218.316 + 13.176396 * d, M = (134.963 + 13.064993 * d) * D, F = (93.272 + 13.22935 * d) * D;
    const Dm = (297.85 + 12.190749 * d) * D, Ms = (357.529 + 0.98560028 * d) * D;
    const lon = (L + 6.289 * sin(M) + 1.274 * sin(2 * Dm - M) + 0.658 * sin(2 * Dm) + 0.214 * sin(2 * M)
        - 0.186 * sin(Ms) - 0.114 * sin(2 * F)) * D;
    const lat = (5.128 * sin(F) + 0.281 * sin(M + F) + 0.278 * sin(M - F) + 0.173 * sin(2 * Dm - F)) * D;
    return toEquatorial([cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)]);
}

/** Sun, Moon and the naked-eye planets as equatorial unit vectors. */
export function solarSystem(ms) {
    const d = daysSinceJ2000(ms), T = d / 36525;
    const earth = heliocentric('Earth', T);
    const sun = toEquatorial(earth.map((c) => -c));
    const m = moon(d);
    const planets = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].map((name) => {
        const p = heliocentric(name, T);
        return { name, v: toEquatorial(p.map((c, i) => c - earth[i])) };
    });
    const dot = sun[0] * m[0] + sun[1] * m[1] + sun[2] * m[2];
    return { sun, moon: m, moonLit: (1 - dot) / 2, planets };
}

export const starVectors = () => {
    const out = [];
    for (let i = 0; i < STARS.length; i += 4) {
        out.push({ v: equatorial(STARS[i] / 100, STARS[i + 1] / 100), mag: STARS[i + 2] / 100, bv: STARS[i + 3] / 100 });
    }
    return out;
};

export const constellationVectors = () => CONSTELLATIONS.map(([name, english, lines]) => ({
    name,
    english,
    lines: lines.map((flat) => {
        const pts = [];
        for (let i = 0; i < flat.length; i += 2) pts.push(equatorial(flat[i] / 100, flat[i + 1] / 100));
        return pts;
    }),
}));

let catalogue;

/**
 * The whole visible sky as a round chart: north up, east left, horizon on the rim, like a printed planisphere.
 * Returns the inside of an <svg viewBox="-100 -100 200 200">. Classes are styled by CSS; `ink` inlines colours
 * instead, for the share image.
 */
export function chartSVG(ms, { maxMag = 4.2, ink = null } = {}) {
    catalogue ??= { stars: starVectors(), cons: constellationVectors() };
    const project = projector({ lst: siderealTime(ms), az: 180, alt: 90 });
    const at = (v) => {
        const p = project(v);
        return p && p[2] > 0 ? [p[0] * 48, p[1] * 48] : null;
    };
    const n = (x) => +x.toFixed(2);
    const paint = (cls, attrs) => (ink ? attrs : `class="${cls}"`);
    let lines = '', dots = ['', '', ''];
    for (const c of catalogue.cons) {
        for (const line of c.lines) {
            let pen = false;
            for (const v of line) {
                const p = at(v);
                if (p) lines += `${pen ? 'L' : 'M'}${n(p[0])} ${n(p[1])}`;
                pen = !!p;
            }
        }
    }
    for (const s of catalogue.stars) {
        if (s.mag > maxMag) break;
        const p = at(s.v);
        if (!p) continue;
        const r = Math.max(0.24, 1.6 - 0.33 * s.mag);
        const tint = s.bv < 0.3 ? 0 : s.bv < 0.95 ? 1 : 2;
        dots[tint] += `M${n(p[0] - r)} ${n(p[1])}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
    }
    const sys = solarSystem(ms);
    let bodies = '';
    for (const p of sys.planets) {
        const q = at(p.v);
        if (q) bodies += `<circle cx="${n(q[0])}" cy="${n(q[1])}" r="1.9" ${paint('sky-planet', `fill="${ink?.planet}"`)}/>`;
    }
    const mq = at(sys.moon);
    if (mq) bodies += `<circle cx="${n(mq[0])}" cy="${n(mq[1])}" r="3.6" ${paint('sky-moon', `fill="${ink?.moon}"`)}/>`;
    const sq = at(sys.sun);
    if (sq) bodies += `<circle cx="${n(sq[0])}" cy="${n(sq[1])}" r="4.4" ${paint('sky-sun', `fill="none" stroke="${ink?.planet}" stroke-width="1.2"`)}/>`;
    return `<circle r="98" ${paint('sky-rim', `fill="${ink?.ground}" stroke="${ink?.rim}" stroke-width=".8"`)}/>`
        + `<path d="${lines}" ${paint('sky-lines', `fill="none" stroke="${ink?.line}" stroke-width=".45"`)}/>`
        + dots.map((d, i) => (d ? `<path d="${d}" ${paint(`sky-star sky-star--${i}`, `fill="${ink?.stars[i]}"`)}/>` : '')).join('')
        + bodies;
}
