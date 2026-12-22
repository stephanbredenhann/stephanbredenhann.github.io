// The actual sky over Pretoria at this moment. The top of the page looks south, where everything turns around the
// celestial pole; the bottom looks north, a few hours later. Scrolling moves time forward, dragging turns your head.
import { altAz, constellationVectors, equatorial, PRETORIA, projector, siderealTime, solarSystem, starVectors, type Spot, type Vec } from './astro';
import data from './data.json';

const HOUR = 3600000;
const INTRO_HOURS = 8;
const INTRO_MS = 3400;
/** The page says "three hours later" at the bottom. */
const LATER = 3 * HOUR;
/** How far above the horizon the pole ends up on the picture plane, looking level. */
const POLE = 2 * Math.tan((-PRETORIA.lat / 2) * (Math.PI / 180));
/** Hours of trail behind every star at rest, like a photo with the shutter left open for a while. */
const REST = 0.45;
const FONT = '500 13px "IBM Plex Sans", system-ui, sans-serif';

const THEMES = {
    dark: {
        stars: ['#CFE0F5', '#F4EEE0', '#E9C27C'], line: '143,180,220', label: '#A9B8CC', body: '#E9C27C', moon: '#F4EEE0', moonDark: '#26354A',
        far: '#121E2E', milky: 'rgba(150,180,225,A)', milkyAlpha: 0.1, base: 1,
    },
    light: {
        stars: ['#1D4F8C', '#22364C', '#8A6620'], line: '23,69,127', label: '#495969', body: '#8A6620', moon: '#FFFFFF', moonDark: '#5B6E84',
        far: '#C9D6E6', milky: 'rgba(116,158,214,A)', milkyAlpha: 0.08, base: 0.9,
    },
};

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
type Place = (v: Vec) => Spot | null;
interface Box { left: number; right: number; top: number; bottom: number }

/** One stretch of open sky on the page, with its own hills. */
interface Scene {
    el: HTMLElement; ridge: HTMLCanvasElement; az: number; home: number; spin: number; later: number;
    /** Page position and size of the section, its horizon inside it, and the text that labels must not cross. */
    top: number; height: number; horizon: number; cx: number; scale: number; quiet: Box[]; drawnAz: number;
}

export function startSky(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')!;
    const caption = document.querySelector<HTMLElement>('[data-sky-caption]');
    const bar = document.querySelector<HTMLElement>('.bar')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const names = new Map(data.named as [number, string][]);
    const stars = starVectors().map((s, i) => ({
        ...s,
        name: names.get(i),
        tint: s.bv < 0.3 ? 0 : s.bv < 0.95 ? 1 : 2,
        r: Math.max(0.8, 3.1 - 0.47 * s.mag),
        weight: s.mag < 2 ? 0 : s.mag < 3.6 ? 1 : 2,
        glow: Math.min(1, Math.max(0.55, 1.2 - 0.13 * s.mag)),
        phase: (i * 2.399) % 6.283,
        speed: 1.6 + (i % 7) * 0.35,
    }));
    const constellations = constellationVectors().map((c) => ({ ...c, lit: 0, near: Infinity, path: new Path2D(), sum: [0, 0, 0] }));
    const galaxy = milkyWay();
    const scenes = [...document.querySelectorAll<HTMLElement>('[data-look]')].map((el): Scene => {
        const home = el.dataset.look === 'north' ? 0 : 180;
        return { el, ridge: el.querySelector('[data-ridge]')!, az: home, home, spin: 0, later: home ? 0 : LATER, top: 0, height: 0, horizon: 0, cx: 0, scale: 1, quiet: [], drawnAz: NaN };
    });

    let w = 0, h = 0, dpr = 1, size = 1, scene = scenes[0], offset = 0;
    let theme = THEMES.dark, ground = '', cloud: HTMLCanvasElement, glows: HTMLCanvasElement[];
    let pointer: { x: number; y: number } | null = null, drag: { id: number; x: number; from: number } | null = null, turned = false;
    let last = 0, shownAt: number | null = null, introStart: number | null = null, frame = 0;
    let bodies = solarSystem(Date.now()), bodiesAt = 0;
    let slow = 0, lite = false;

    function readTheme() {
        theme = document.documentElement.dataset.theme === 'light' ? THEMES.light : THEMES.dark;
        ground = getComputedStyle(document.documentElement).getPropertyValue('--ground');
        cloud = softDot(128, theme.milky);
        glows = theme.stars.map((c) => softDot(48, `rgba(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',')},A)`));
        for (const s of scenes) s.drawnAz = NaN;
    }

    function measure() {
        dpr = lite ? 1 : Math.min(2, devicePixelRatio || 1);
        w = document.documentElement.clientWidth;
        h = innerHeight;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.height = `${h}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (const s of scenes) {
            const box = s.el.getBoundingClientRect(), hills = s.ridge.getBoundingClientRect();
            s.top = box.top + scrollY;
            s.height = box.height;
            // The ridge canvas reaches this far above the horizon; see .ridge in the stylesheet.
            s.horizon = hills.top - box.top + hills.height * 0.4;
            const text = [...s.el.querySelectorAll('h1, address, [class$=__foot] > *')].map((e) => e.getBoundingClientRect());
            s.quiet = text.map((r) => ({ left: r.left - 8, right: r.right + 8, top: r.top - box.top, bottom: r.bottom - box.top }));
            // The tail of the p hangs below the horizon.
            const tail = s.el.querySelector('h1 span')?.firstChild;
            if (tail) {
                const p = document.createRange();
                p.setStart(tail, 3);
                p.setEnd(tail, 4);
                const r = p.getBoundingClientRect();
                s.quiet.push({ left: r.left, right: r.right, top: r.top - box.top, bottom: r.bottom - box.top + 20 });
            }
            const clear = s.home ? text[0].top - box.top : s.horizon * 0.62;
            // Keep the pole in the open: halfway between the bar and the name, and beside the middle when there is room.
            const pole = (bar.offsetHeight + clear) / 2;
            s.scale = Math.max((s.horizon - pole) / POLE, w * 0.24);
            s.cx = w * (w > h ? 0.64 : 0.5);
            s.drawnAz = NaN;
        }
    }

    /** Which moment to draw: now, plus the intro's run-up, plus however far you scrolled through this sky. */
    function moment(now: number) {
        let ms = Date.now() + scene.later;
        if (still.matches) return ms;
        if (introStart !== null) {
            const p = Math.min(1, (now - introStart) / INTRO_MS);
            ms -= INTRO_HOURS * HOUR * (1 - p) ** 3;
            if (p === 1) introStart = null;
        }
        return ms + ((scrollY - scene.top) / h) * 1.6 * HOUR;
    }

    /** The sky on screen, if any: most of the page is ground. */
    function visible() {
        const s = scenes.find((s) => s.top + s.horizon > scrollY && s.top < scrollY + h);
        if (s && s !== scene) [scene, shownAt] = [s, null];
        return !!s;
    }

    function draw(now: number) {
        const t = moment(now), { az, scale, cx } = scene;
        // The sky moves slower than the page, so the hills rise in front of it.
        offset = (scene.top - scrollY) * (still.matches ? 1 : 0.35);
        const cy = scene.horizon + offset;
        size = Math.max(1, Math.min(1.7, scale / 620));
        const project = projector({ lst: siderealTime(t), az, alt: 0 });
        const place: Place = (v) => {
            const p = project(v);
            return p && [cx + p[0] * scale, cy + p[1] * scale, p[2]];
        };

        // How fast time is moving decides how long the trails are.
        const step = shownAt === null ? 0 : t - shownAt;
        shownAt = t;
        const trail = Math.max(-2.6, Math.min(2.6, (step / HOUR) * 15));
        const moving = Math.abs(trail) > 0.03;
        if (Math.abs(t - bodiesAt) > 60000) [bodies, bodiesAt] = [solarSystem(t), t];

        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = theme === THEMES.dark ? 'lighter' : 'source-over';
        for (let i = 0; i < galaxy.length; i += lite ? 3 : 1) {
            const g = galaxy[i], p = place(g.v);
            if (!p || p[2] < -0.12) continue;
            const r = g.size * scale * (lite ? 1.5 : 1);
            if (p[0] < -r || p[0] > w + r || p[1] < -r || p[1] > h + r) continue;
            ctx.globalAlpha = g.light * theme.milkyAlpha * (lite ? 1.6 : 1);
            ctx.drawImage(cloud, p[0] - r, p[1] - r, r * 2, r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';

        const settled = drawConstellations(place);
        if (moving || !lite) drawTrails(t, moving ? trail + Math.sign(trail) * REST : REST, cy, moving ? 14 : 4);
        drawStars(place, now, moving);
        drawBodies(place);
        if (scene.drawnAz !== az) drawRidge(scene);
        ctx.globalAlpha = 1;
        return settled;
    }

    function drawTrails(t: number, hours: number, cy: number, steps: number) {
        const { cx, scale, az } = scene;
        const at = Array.from({ length: steps + 1 }, (_, i) => projector({ lst: siderealTime(t - (hours * HOUR * i) / steps), az, alt: 0 }));
        const paths = new Map<number, Path2D>();
        for (const s of stars) {
            let from = at[0](s.v);
            if (!from) continue;
            for (let i = 1; i <= steps; i++) {
                const to = at[i](s.v);
                if (!to) break;
                const x = cx + to[0] * scale, y = cy + to[1] * scale;
                if (to[2] > -0.02 && x > -80 && x < w + 80 && y > -80 && y < h + 80) {
                    const key = s.tint * 1000 + s.weight * 100 + i;
                    let path = paths.get(key);
                    if (!path) paths.set(key, (path = new Path2D()));
                    path.moveTo(cx + from[0] * scale, cy + from[1] * scale);
                    path.lineTo(x, y);
                }
                from = to;
            }
        }
        const strength = Math.min(1, Math.abs(hours) / 0.9);
        ctx.lineCap = 'butt';
        for (const [key, path] of paths) {
            const tint = Math.floor(key / 1000), weight = Math.floor(key / 100) % 10, i = key % 100;
            ctx.strokeStyle = theme.stars[tint];
            ctx.lineWidth = [1.8, 1.2, 0.8][weight] * size;
            ctx.globalAlpha = [0.8, 0.55, 0.36][weight] * (1 - (i - 1) / steps) * strength * theme.base;
            ctx.stroke(path);
        }
    }

    function drawStars(place: Place, now: number, moving: boolean) {
        let near: { name: string; x: number; y: number } | null = null, nearest = 34;
        for (const s of stars) {
            const p = place(s.v);
            if (!p || p[2] < 0 || p[0] < -4 || p[0] > w + 4 || p[1] < -4 || p[1] > h + 4) continue;
            // Real stars twinkle more near the horizon, where you look through more air.
            const air = still.matches || moving ? 0 : 0.42 * (1 - p[2]) ** 2;
            const alpha = s.glow * (1 - air * (0.5 + 0.5 * Math.sin((now / 1000) * s.speed + s.phase))) * theme.base;
            if (s.mag < 2.1) {
                ctx.globalAlpha = alpha * 0.4;
                const g = s.r * size * 7;
                ctx.drawImage(glows[s.tint], p[0] - g, p[1] - g, g * 2, g * 2);
            }
            ctx.globalAlpha = alpha;
            ctx.fillStyle = theme.stars[s.tint];
            ctx.beginPath();
            ctx.arc(p[0], p[1], s.r * size, 0, 6.2832);
            ctx.fill();
            if (s.name && pointer) {
                const d = Math.hypot(p[0] - pointer.x, p[1] - pointer.y);
                if (d < nearest) [near, nearest] = [{ name: s.name, x: p[0] + s.r + 7, y: p[1] + 4 }, d];
            }
        }
        if (near) label(near.name, near.x, near.y, 1, 'left');
    }

    /** Every figure is drawn faintly; the one nearest the pointer lights up. Returns false while one is fading. */
    function drawConstellations(place: Place) {
        let best: (typeof constellations)[number] | null = null, nearest = 120;
        for (const c of constellations) {
            c.path = new Path2D();
            c.near = Infinity;
            c.sum = [0, 0, 0];
            for (const line of c.lines) {
                let from: Spot | null = null;
                for (const v of line) {
                    const p = place(v), to = p && p[2] > 0 ? p : null;
                    if (to && from) {
                        c.path.moveTo(from[0], from[1]);
                        c.path.lineTo(to[0], to[1]);
                        if (pointer) c.near = Math.min(c.near, toSegment(pointer, from, to));
                    }
                    if (to) c.sum = [c.sum[0] + to[0], c.sum[1] + to[1], c.sum[2] + 1];
                    from = to;
                }
            }
            if (c.near < nearest) [best, nearest] = [c, c.near];
        }
        let settled = true;
        for (const c of constellations) {
            const goal = c === best ? 1 : 0;
            if (Math.abs(goal - c.lit) > 0.01) settled = false;
            c.lit += (goal - c.lit) * (still.matches ? 1 : 0.14);
            ctx.strokeStyle = `rgb(${theme.line})`;
            ctx.lineWidth = 1;
            ctx.globalAlpha = (0.17 + 0.63 * c.lit) * theme.base;
            ctx.stroke(c.path);
            if (c.lit > 0.05 && c.sum[2]) {
                const text = c.english && c.english !== c.name ? `${c.name}, the ${c.english}` : c.name;
                label(text, c.sum[0] / c.sum[2], c.sum[1] / c.sum[2] - 16, c.lit, 'center');
            }
        }
        return settled;
    }

    function drawBodies(place: Place) {
        const up = (v: Vec) => {
            const p = place(v);
            return p && p[2] > 0 ? p : null;
        };
        for (const { name, v } of bodies.planets) {
            const p = up(v);
            if (!p) continue;
            ctx.globalAlpha = theme.base;
            ctx.fillStyle = theme.body;
            ctx.beginPath();
            ctx.arc(p[0], p[1], 3, 0, 6.2832);
            ctx.fill();
            label(name, p[0] + 9, p[1] + 4, 0.9, 'left');
        }
        const m = up(bodies.moon);
        if (m) {
            const towards = bodies.moon.map((c, i) => c + 0.05 * (bodies.sun[i] - c));
            const s = place(towards.map((c) => c / Math.hypot(...towards)) as Vec);
            const r = 11, k = 1 - 2 * bodies.moonLit;
            ctx.save();
            ctx.translate(m[0], m[1]);
            ctx.rotate(s ? Math.atan2(s[1] - m[1], s[0] - m[0]) : 0);
            ctx.globalAlpha = theme.base;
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
            label('Moon', m[0] + 17, m[1] + 4, 0.9, 'left');
        }
        const s = up(bodies.sun);
        if (s) {
            ctx.globalAlpha = theme.base;
            ctx.strokeStyle = theme.body;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(s[0], s[1], 11, 0, 6.2832);
            ctx.stroke();
            label('Sun', s[0] + 18, s[1] + 4, 0.9, 'left');
        }
    }

    /** Hills on their own canvas inside the section, so they scroll with the page instead of a frame behind it. */
    function drawRidge(s: Scene) {
        const c = s.ridge, high = c.clientHeight, base = high * 0.4, g = c.getContext('2d')!;
        c.width = w * dpr;
        c.height = high * dpr;
        g.scale(dpr, dpr);
        const degree = Math.PI / 180;
        const hill = (x: number, a: number, b: number, d: number) => {
            const real = s.az + (2 * Math.atan((x - s.cx) / s.scale / 2)) / degree + d;
            return 0.5 + 0.28 * Math.sin(real * a) + 0.17 * Math.sin(real * b + 1) + 0.05 * Math.sin(real * 0.9);
        };
        const layer = (colour: string, height: (x: number) => number) => {
            g.fillStyle = colour;
            g.beginPath();
            g.moveTo(0, high);
            for (let x = 0; x <= w + 4; x += 4) g.lineTo(x, base - height(x));
            g.lineTo(w + 4, high);
            g.fill();
        };
        layer(theme.far, (x) => base * 0.9 * hill(x, 0.11, 0.27, 0));
        layer(ground, (x) => base * 0.34 * hill(x, 0.17, 0.41, 40));
        g.fillStyle = theme.label;
        g.font = FONT;
        g.textAlign = 'center';
        g.globalAlpha = 0.8;
        for (let i = 0; i < 8; i++) {
            const away = ((i * 45 - s.az + 540) % 360) - 180;
            if (Math.abs(away) > 120) continue;
            const x = s.cx + 2 * Math.tan((away * degree) / 2) * s.scale, name = COMPASS[i];
            if (x < 40 || x > w - 40 || s.quiet.some((q) => x > q.left - 40 && x < q.right + 40 && q.top < s.horizon + 34 && q.bottom > s.horizon + 14)) continue;
            g.fillText(name[0].toUpperCase() + name.slice(1), x, base + 26);
        }
        s.drawnAz = s.az;
    }

    function label(text: string, x: number, y: number, alpha: number, align: CanvasTextAlign) {
        if (x < -10 || x > w + 10) return;
        const page = y - (scene.top - scrollY);
        ctx.font = FONT;
        const wide = ctx.measureText(text).width, left = align === 'left' ? x : x - wide / 2;
        if (scene.quiet.some((q) => left < q.right && left + wide > q.left && page > q.top - 4 && page < q.bottom + 12)) return;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * theme.base;
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.label;
        ctx.fillText(text, Math.max(8, Math.min(w - wide - 8, left)), y);
    }

    function writeCaption() {
        if (!caption) return;
        const now = Date.now();
        const time = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
        const facing = COMPASS[Math.round((((scenes[0].az % 360) + 360) % 360) / 45) % 8];
        const text = `The sky over Pretoria at ${time}, facing ${facing}${altAz(solarSystem(now).sun, now).alt > -6 ? ', if the sun would get out of the way' : ''}.`;
        if (caption.textContent !== text) caption.textContent = text;
    }

    function tick(now: number) {
        frame = 0;
        if (document.hidden || !visible()) return;
        const busy = introStart !== null || !!drag || Math.abs(scene.spin) > 0.01 || (shownAt !== null && Math.abs(moment(now) - shownAt) > 4000);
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
        if (!drag && Math.abs(scene.spin) > 0.01) {
            scene.az += scene.spin;
            scene.spin *= 0.93;
            writeCaption();
        }
        const settled = draw(now);
        if (busy || !settled || !still.matches) request();
    }
    const request = () => { frame ||= requestAnimationFrame(tick); };
    const redraw = () => { last = 0; request(); };
    const remeasure = () => { measure(); redraw(); };

    readTheme();
    measure();
    writeCaption();
    for (const s of scenes) drawRidge(s);
    if (!still.matches && scrollY < h / 2) introStart = performance.now();
    request();
    document.fonts?.ready.then(remeasure);

    // Images loading and text wrapping move the lower sky around, not only the window's size.
    new ResizeObserver(() => { remeasure(); for (const s of scenes) drawRidge(s); }).observe(document.body);
    addEventListener('resize', remeasure);
    addEventListener('scroll', redraw, { passive: true });
    document.addEventListener('visibilitychange', redraw);
    still.addEventListener('change', redraw);
    new MutationObserver(() => { readTheme(); for (const s of scenes) drawRidge(s); redraw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    setInterval(() => { writeCaption(); redraw(); }, 20000);

    for (const s of scenes) {
        s.el.addEventListener('pointermove', (e) => {
            pointer = { x: e.clientX, y: e.clientY };
            if (drag && e.pointerId === drag.id) {
                const turn = -((e.clientX - drag.x) / s.scale) * 57.3;
                drag.x = e.clientX;
                s.az += turn;
                s.spin = still.matches ? 0 : turn;
                writeCaption();
            }
            redraw();
        });
        s.el.addEventListener('pointerdown', (e) => {
            pointer = { x: e.clientX, y: e.clientY };
            // Text stays selectable; the sky around it is what turns.
            if (e.button || (e.target as Element).closest('a, button, p, dl, h2')) return;
            drag = { id: e.pointerId, x: e.clientX, from: e.clientX };
            s.spin = 0;
            s.el.setPointerCapture(e.pointerId);
            s.el.classList.add('is-turning');
            redraw();
        });
        const release = (e: PointerEvent) => {
            if (!turned && drag && Math.abs(e.clientX - drag.from) > 40) {
                turned = true;
                window.pulse?.('Turned the sky');
            }
            drag = null;
            if (e.pointerType !== 'mouse') pointer = null;
            s.el.classList.remove('is-turning');
            redraw();
        };
        s.el.addEventListener('pointerup', release);
        s.el.addEventListener('pointercancel', release);
        s.el.addEventListener('pointerleave', () => { pointer = null; redraw(); });
    }
}

/** A few hundred soft blobs along the galactic plane, brightest towards the centre in Sagittarius. */
function milkyWay() {
    const D = Math.PI / 180, out: { v: Vec; size: number; light: number }[] = [];
    const poleDec = 27.128 * D, poleRa = 192.859, node = 122.932 * D;
    for (let i = 0; i < 620; i++) {
        const l = i * 137.508 % 360;
        const wobble = Math.sin(i * 12.9898) * 43758.5453;
        const b = ((wobble - Math.floor(wobble)) - 0.5) ** 3 * 4 * 17 * D;
        const sd = Math.sin(b) * Math.sin(poleDec) + Math.cos(b) * Math.cos(poleDec) * Math.cos(node - l * D);
        const y = Math.cos(b) * Math.sin(node - l * D);
        const x = Math.sin(b) * Math.cos(poleDec) - Math.cos(b) * Math.sin(poleDec) * Math.cos(node - l * D);
        const towardsCentre = ((1 + Math.cos(l * D)) / 2) ** 2;
        out.push({ v: equatorial(poleRa + Math.atan2(y, x) / D, Math.asin(sd) / D), size: 0.07 + 0.09 * towardsCentre, light: 0.4 + 0.6 * towardsCentre });
    }
    return out;
}

function softDot(size: number, rgba: string) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const fill = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, a] of [[0, 1], [0.25, 0.62], [0.55, 0.2], [1, 0]]) fill.addColorStop(at, rgba.replace('A', String(a)));
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
    return c;
}

function toSegment(p: { x: number; y: number }, a: Spot, b: Spot) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a[0] - t * dx, p.y - a[1] - t * dy);
}
