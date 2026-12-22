// The hero: the actual sky over Pretoria at this moment, looking south. The south celestial pole sits behind the
// name, so when time moves, everything turns around it. Scrolling moves time forward; dragging turns your head.
import {
    PRETORIA, projector, siderealTime, starVectors, constellationVectors, solarSystem, altAz, equatorial,
} from './astro.js';
import { NAMED } from './sky-data.js';

const canvas = document.querySelector('[data-sky]');
const hero = document.querySelector('.hero');
const caption = document.querySelector('[data-sky-caption]');
const still = matchMedia('(prefers-reduced-motion: reduce)');

const HOUR = 3600000;
const POLE_ALT = -PRETORIA.lat;
const INTRO_HOURS = 8;
const INTRO_MS = 3400;

const THEMES = {
    dark: {
        stars: ['#CFE0F5', '#F4EEE0', '#E9C27C'],
        line: '143,180,220',
        label: '#A9B8CC',
        body: '#E9C27C',
        moon: '#F4EEE0',
        moonDark: '#26354A',
        ground: '#0A111A',
        milky: 'rgba(150,180,225,A)',
        milkyAlpha: 0.085,
        base: 1,
    },
    light: {
        stars: ['#1D4F8C', '#22364C', '#8A6620'],
        line: '23,69,127',
        label: '#495969',
        body: '#8A6620',
        moon: '#FFFFFF',
        moonDark: '#5B6E84',
        ground: '#E6EBF2',
        milky: 'rgba(116,158,214,A)',
        milkyAlpha: 0.07,
        base: 0.9,
    },
};

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function start() {
    const ctx = canvas.getContext('2d');
    const stars = starVectors().map((s, i) => ({
        ...s,
        tint: s.bv < 0.3 ? 0 : s.bv < 0.95 ? 1 : 2,
        r: Math.max(0.7, 2.9 - 0.47 * s.mag),
        weight: s.mag < 2 ? 0 : s.mag < 3.6 ? 1 : 2,
        glow: Math.min(1, Math.max(0.42, 1.15 - 0.14 * s.mag)),
        phase: (i * 2.399) % 6.283,
        speed: 1.6 + (i % 7) * 0.35,
    }));
    for (const [i, name] of NAMED) stars[i].name = name;
    const constellations = constellationVectors().map((c) => ({ ...c, lit: 0 }));
    const galaxy = milkyWay();

    let w = 0, h = 0, scale = 1, cx = 0, cy = 0;
    let theme, sprite, glowSprites;
    let az = 180, spin = 0;
    let pointer = null, drag = null, quiet = null;
    let last = 0, shownAt = null, introStart = null, frame = 0;
    let bodies = null, bodiesAt = 0;
    let slow = 0, lite = false;

    function readTheme() {
        theme = THEMES[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];
        sprite = softDot(128, theme.milky);
        glowSprites = theme.stars.map((c) => softDot(48, `rgba(${hexRgb(c)},A)`));
    }

    function measure() {
        const dpr = lite ? 1 : Math.min(2, devicePixelRatio || 1);
        w = innerWidth;
        h = innerHeight;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        scale = Math.max(h * 0.92, w * 0.5);
        const title = hero.querySelector('.hero__title').getBoundingClientRect();
        cx = w / 2;
        cy = title.top + scrollY + title.height / 2;
        const copy = hero.querySelector('.hero__copy').getBoundingClientRect();
        quiet = { left: copy.left, right: copy.right, top: copy.top + scrollY, bottom: copy.bottom + scrollY };
    }

    /** Which moment to draw: now, plus the intro's run-up, plus however far down the page you are. */
    function moment(now) {
        let ms = Date.now();
        if (still.matches) return ms;
        if (introStart !== null) {
            const p = Math.min(1, (now - introStart) / INTRO_MS);
            ms -= INTRO_HOURS * HOUR * (1 - p) ** 3;
            if (p === 1) introStart = null;
        }
        return ms + (scrollY / h) * 1.4 * HOUR;
    }

    function draw(now) {
        const t = moment(now);
        const depth = still.matches ? 0 : scrollY / h;
        const alt = POLE_ALT + Math.min(42, depth * 22);
        const dim = theme.base * (1 - Math.min(0.62, scrollY / h * 0.7));
        const view = { az, alt };
        const project = projector({ lst: siderealTime(t), ...view });

        // How fast time is moving decides how long the trails are.
        const step = shownAt === null ? 0 : t - shownAt;
        shownAt = t;
        const trail = Math.max(-2.6, Math.min(2.6, (step / HOUR) * 15));

        ctx.clearRect(0, 0, w, h);
        if (t - bodiesAt > 60000 || t < bodiesAt) {
            bodies = solarSystem(t);
            bodiesAt = t;
        }

        const place = (v) => {
            const p = project(v);
            return p && [cx + p[0] * scale, cy + p[1] * scale, p[2]];
        };

        ctx.globalCompositeOperation = theme === THEMES.dark ? 'lighter' : 'source-over';
        for (let i = 0; i < galaxy.length; i += lite ? 3 : 1) {
            const g = galaxy[i], p = place(g.v);
            if (!p || p[2] < -0.12) continue;
            const r = g.size * scale * (lite ? 1.6 : 1);
            if (p[0] < -r || p[0] > w + r || p[1] < -r || p[1] > h + r) continue;
            ctx.globalAlpha = g.light * theme.milkyAlpha * dim * (lite ? 1.3 : 1);
            ctx.drawImage(sprite, p[0] - r, p[1] - r, r * 2, r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';

        const settled = drawConstellations(place, dim);
        if (Math.abs(trail) > 0.03) drawTrails(t, trail, view, dim);
        drawStars(place, now, dim, Math.abs(trail) > 0.03);
        drawBodies(place, dim);
        drawHorizon(project, dim);
        ctx.globalAlpha = 1;
        return settled;
    }

    function drawTrails(t, hours, view, dim) {
        const steps = 14;
        const at = Array.from({ length: steps + 1 }, (_, i) =>
            projector({ lst: siderealTime(t - (hours * HOUR * i) / steps), ...view }));
        const paths = new Map();
        for (const s of stars) {
            let from = at[0](s.v);
            if (!from) continue;
            for (let i = 1; i <= steps; i++) {
                const to = at[i](s.v);
                if (!to) break;
                const x = cx + to[0] * scale, y = cy + to[1] * scale;
                if (to[2] > -0.05 && x > -80 && x < w + 80 && y > -80 && y < h + 80) {
                    const key = s.tint * 1000 + s.weight * 100 + i;
                    let path = paths.get(key);
                    if (!path) paths.set(key, (path = new Path2D()));
                    path.moveTo(cx + from[0] * scale, cy + from[1] * scale);
                    path.lineTo(x, y);
                }
                from = to;
            }
        }
        const strength = Math.min(1, Math.abs(hours) / 0.5);
        ctx.lineCap = 'round';
        for (const [key, path] of paths) {
            const tint = Math.floor(key / 1000), weight = Math.floor(key / 100) % 10, i = key % 100;
            ctx.strokeStyle = theme.stars[tint];
            ctx.lineWidth = [1.7, 1.1, 0.7][weight];
            ctx.globalAlpha = [0.75, 0.5, 0.3][weight] * (1 - (i - 1) / steps) * strength * dim;
            ctx.stroke(path);
        }
    }

    function drawStars(place, now, dim, moving) {
        const near = { star: null, distance: 34 };
        for (const s of stars) {
            const p = place(s.v);
            if (!p || p[2] < 0 || p[0] < -4 || p[0] > w + 4 || p[1] < -4 || p[1] > h + 4) continue;
            // Real stars twinkle more near the horizon, where you look through more air.
            const air = still.matches || moving ? 0 : 0.42 * (1 - p[2]) ** 2;
            const alpha = s.glow * (1 - air * (0.5 + 0.5 * Math.sin((now / 1000) * s.speed + s.phase))) * dim;
            if (s.mag < 2.1) {
                ctx.globalAlpha = alpha * 0.4;
                const g = s.r * 7;
                ctx.drawImage(glowSprites[s.tint], p[0] - g, p[1] - g, g * 2, g * 2);
            }
            ctx.globalAlpha = alpha;
            ctx.fillStyle = theme.stars[s.tint];
            ctx.beginPath();
            ctx.arc(p[0], p[1], s.r, 0, 6.2832);
            ctx.fill();
            if (s.name && pointer) {
                const d = Math.hypot(p[0] - pointer.x, p[1] - pointer.y);
                if (d < near.distance) Object.assign(near, { star: s, distance: d, x: p[0], y: p[1] });
            }
        }
        if (near.star) label(near.star.name, near.x + near.star.r + 7, near.y + 4, dim, 'left');
    }

    /** Every figure is drawn faintly; the one nearest the pointer lights up. Returns false while one is fading. */
    function drawConstellations(place, dim) {
        let best = null, bestDistance = 120;
        for (const c of constellations) {
            c.path = new Path2D();
            c.near = Infinity;
            c.sum = [0, 0, 0];
            for (const line of c.lines) {
                let from = null;
                for (const v of line) {
                    const p = place(v);
                    const ok = p && p[2] > 0;
                    if (ok && from) {
                        c.path.moveTo(from[0], from[1]);
                        c.path.lineTo(p[0], p[1]);
                        if (pointer) c.near = Math.min(c.near, toSegment(pointer, from, p));
                    }
                    if (ok) c.sum = [c.sum[0] + p[0], c.sum[1] + p[1], c.sum[2] + 1];
                    from = ok ? p : null;
                }
            }
            if (c.near < bestDistance) [best, bestDistance] = [c, c.near];
        }
        let settled = true;
        for (const c of constellations) {
            const goal = c === best ? 1 : 0;
            if (Math.abs(goal - c.lit) > 0.01) settled = false;
            c.lit += (goal - c.lit) * (still.matches ? 1 : 0.14);
            ctx.strokeStyle = `rgb(${theme.line})`;
            ctx.lineWidth = 1;
            ctx.globalAlpha = (0.17 + 0.63 * c.lit) * dim;
            ctx.stroke(c.path);
            if (c.lit > 0.05 && c.sum[2]) {
                const text = c.english && c.english !== c.name ? `${c.name}, the ${c.english}` : c.name;
                label(text, c.sum[0] / c.sum[2], c.sum[1] / c.sum[2] - 16, dim * c.lit, 'center');
            }
        }
        return settled;
    }

    function drawBodies(place, dim) {
        for (const { name, v } of bodies.planets) {
            const p = place(v);
            if (!p || p[2] < 0) continue;
            ctx.globalAlpha = dim;
            ctx.fillStyle = theme.body;
            ctx.beginPath();
            ctx.arc(p[0], p[1], 3, 0, 6.2832);
            ctx.fill();
            label(name, p[0] + 9, p[1] + 4, dim * 0.9, 'left');
        }
        const m = place(bodies.moon);
        if (m && m[2] > 0) {
            const towards = bodies.moon.map((c, i) => c + 0.05 * (bodies.sun[i] - c));
            const len = Math.hypot(...towards);
            const s = place(towards.map((c) => c / len));
            const angle = s ? Math.atan2(s[1] - m[1], s[0] - m[0]) : 0;
            const r = 9, k = 1 - 2 * bodies.moonLit;
            ctx.save();
            ctx.translate(m[0], m[1]);
            ctx.rotate(angle);
            ctx.globalAlpha = dim;
            ctx.fillStyle = theme.moonDark;
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, 6.2832);
            ctx.fill();
            ctx.fillStyle = theme.moon;
            ctx.beginPath();
            ctx.arc(0, 0, r - 0.4, -Math.PI / 2, Math.PI / 2);
            ctx.ellipse(0, 0, (r - 0.4) * Math.abs(k), r - 0.4, 0, Math.PI / 2, -Math.PI / 2, k > 0);
            ctx.fill();
            ctx.restore();
            label('Moon', m[0] + 15, m[1] + 4, dim * 0.9, 'left');
        }
        const s = place(bodies.sun);
        if (s && s[2] > 0) {
            ctx.globalAlpha = dim;
            ctx.strokeStyle = theme.body;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(s[0], s[1], 11, 0, 6.2832);
            ctx.stroke();
            label('Sun', s[0] + 18, s[1] + 4, dim * 0.9, 'left');
        }
    }

    function drawHorizon(project, dim) {
        const pts = [];
        for (let a = -115; a <= 115; a += 2.5) {
            const real = az + a;
            const ridge = 1.1 + 0.7 * Math.sin(real * 0.11) + 0.45 * Math.sin(real * 0.29 + 1) + 0.2 * Math.sin(real * 0.71);
            const p = project.horizontal(real, ridge);
            if (p) pts.push([cx + p[0] * scale, cy + p[1] * scale]);
        }
        if (!pts.length || Math.min(...pts.map((p) => p[1])) > h) return;
        ctx.globalAlpha = 1;
        ctx.fillStyle = theme.ground;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], h + 400);
        for (const p of pts) ctx.lineTo(p[0], p[1]);
        ctx.lineTo(pts.at(-1)[0], h + 400);
        ctx.fill();
        for (let i = 0; i < 8; i++) {
            const p = project.horizontal(i * 45, -1.6);
            if (!p) continue;
            const x = cx + p[0] * scale, y = cy + p[1] * scale;
            if (x < 20 || x > w - 20) continue;
            const name = COMPASS[i];
            label(name[0].toUpperCase() + name.slice(1), x, y + 10, dim * 0.75, 'center', true);
        }
    }

    function label(text, x, y, alpha, align, always = false) {
        const top = y - scrollY;
        if (!always && scrollY < h && x > quiet.left - 60 && x < quiet.right && top > quiet.top - 10 && top < quiet.bottom) return;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.font = '500 13px "IBM Plex Sans", system-ui, sans-serif';
        ctx.textAlign = align;
        ctx.fillStyle = theme.label;
        ctx.fillText(text, x, y);
    }

    function writeCaption() {
        if (!caption) return;
        const now = Date.now();
        const time = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
        const facing = COMPASS[Math.round((((az % 360) + 360) % 360) / 45) % 8];
        const sun = altAz(solarSystem(now).sun, now).alt;
        const text = sun > -6
            ? `The sky over Pretoria at ${time}, facing ${facing}, if the sun would get out of the way.`
            : `The sky over Pretoria at ${time}, facing ${facing}.`;
        if (caption.textContent !== text) caption.textContent = text;
    }

    function tick(now) {
        frame = 0;
        if (document.hidden) return;
        const onHero = scrollY < h;
        const busy = introStart !== null || drag || Math.abs(spin) > 0.01 || (shownAt !== null && Math.abs(moment(now) - shownAt) > 4000);
        // Twinkling alone does not need 60 frames a second.
        if (!busy && now - last < 40) return request();
        // A device that cannot keep up gets a coarser sky instead of a stuttering one.
        if (busy && !lite && last && now - last < 250) {
            slow = now - last > 34 ? slow + 1 : Math.max(0, slow - 0.5);
            if (slow > 10) {
                lite = true;
                measure();
            }
        }
        last = now;
        if (!drag && Math.abs(spin) > 0.01) {
            az += spin;
            spin *= 0.93;
            writeCaption();
        }
        const settled = draw(now);
        if (busy || !settled || (onHero && !still.matches)) request();
    }
    const request = () => { frame ||= requestAnimationFrame(tick); };
    const redraw = () => { last = 0; request(); };

    readTheme();
    measure();
    writeCaption();
    if (!still.matches && scrollY < h / 2) introStart = performance.now();
    request();
    document.fonts?.ready.then(() => { measure(); redraw(); });

    addEventListener('resize', () => { measure(); redraw(); });
    addEventListener('scroll', redraw, { passive: true });
    document.addEventListener('visibilitychange', redraw);
    still.addEventListener('change', redraw);
    new MutationObserver(() => { readTheme(); redraw(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    setInterval(() => { writeCaption(); redraw(); }, 20000);

    hero.addEventListener('pointermove', (e) => {
        pointer = { x: e.clientX, y: e.clientY };
        if (drag && e.pointerId === drag.id) {
            const turn = -((e.clientX - drag.x) / scale) * 57.3;
            drag.x = e.clientX;
            az += turn;
            spin = still.matches ? 0 : turn;
            writeCaption();
        }
        redraw();
    });
    hero.addEventListener('pointerdown', (e) => {
        pointer = { x: e.clientX, y: e.clientY };
        if (e.button || e.target.closest('a, button')) return;
        drag = { id: e.pointerId, x: e.clientX, from: e.clientX };
        spin = 0;
        hero.setPointerCapture(e.pointerId);
        hero.classList.add('is-turning');
        redraw();
    });
    let turned = false;
    const release = (e) => {
        if (!turned && drag && Math.abs(e.clientX - drag.from) > 40) {
            turned = true;
            window.pulse?.('Turned the sky');
        }
        drag = null;
        hero.classList.remove('is-turning');
        redraw();
    };
    hero.addEventListener('pointerup', release);
    hero.addEventListener('pointercancel', release);
    hero.addEventListener('pointerleave', () => { pointer = null; redraw(); });
}

/** A few hundred soft blobs along the galactic plane, brightest towards the centre in Sagittarius. */
function milkyWay() {
    const D = Math.PI / 180, out = [];
    const poleDec = 27.128 * D, poleRa = 192.859, node = 122.932 * D;
    for (let i = 0; i < 260; i++) {
        const l = i * 137.508 % 360;
        const wobble = Math.sin(i * 12.9898) * 43758.5453;
        const b = ((wobble - Math.floor(wobble)) - 0.5) * 13 * D;
        const sd = Math.sin(b) * Math.sin(poleDec) + Math.cos(b) * Math.cos(poleDec) * Math.cos(node - l * D);
        const y = Math.cos(b) * Math.sin(node - l * D);
        const x = Math.sin(b) * Math.cos(poleDec) - Math.cos(b) * Math.sin(poleDec) * Math.cos(node - l * D);
        const towardsCentre = ((1 + Math.cos(l * D)) / 2) ** 2;
        out.push({
            v: equatorial(poleRa + Math.atan2(y, x) / D, Math.asin(sd) / D),
            size: 0.1 + 0.1 * towardsCentre,
            light: 0.45 + 0.75 * towardsCentre,
        });
    }
    return out;
}

function softDot(size, rgba) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const fill = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, a] of [[0, 1], [0.25, 0.62], [0.55, 0.2], [1, 0]]) fill.addColorStop(at, rgba.replace('A', a));
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
    return c;
}

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

function toSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a[0] - t * dx, p.y - a[1] - t * dy);
}

// Inside the admin's click map the page is one very tall frame; a sky that size helps nobody.
if (canvas && hero && window.top === window.self) start();
