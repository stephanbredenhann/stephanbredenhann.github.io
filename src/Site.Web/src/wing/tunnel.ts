// The wind tunnel, drawn the way the app draws it: smoke in equal steps of time, suction warm, pressure green.
import { flow, type Foil, leaves, type Library, measure, outline, type Reading, reshape, skin } from './model';

export const INK = '#26251e', PAPER = '#f7f7f4', FOREST = '#1f8a65', PLUM = '#8a5a9e', EMBER = '#f54e00', CRIMSON = '#cf2d56';
const PIVOT = .25, STEP = .02, CHORD = .2, VISCOSITY = 1.4607e-5, DENSITY = 1.225;
const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;

export function startTunnel(lib: Library, first: Foil) {
    const canvas = $<HTMLCanvasElement>('.sheet canvas'), sheet = $<HTMLElement>('.sheet'), g = canvas.getContext('2d')!;
    const slider = (name: string) => $<HTMLInputElement>(`[data-set=${name}]`);
    const angle = slider('angle'), speed = slider('speed'), thick = slider('thick'), camber = slider('camber'), pick = $<HTMLSelectElement>('[data-set=foil]');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let base = first, foil = first, air = flow(foil), read: Reading = lib.analyze(foil, 4, 1e5);
    let width = 0, height = 0, scale = 1, midX = .5, phase = 0, stale = true, newShape = true, drawn = true;
    let lines: Path2D | null = null, paths: Float64Array[] = [], cells = { nx: 0, ny: 0, x0: 0, y0: 0, w: 0, h: 0, basis: new Float32Array(0) };
    const map = document.createElement('canvas');

    const sx = (x: number) => width / 2 + (x - midX) * scale, sy = (y: number) => height * .52 - y * scale;
    /** From the section's own frame to the level tunnel, and back. */
    const turn = (x: number, y: number, a: number): [number, number] => {
        const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180), dx = x - PIVOT;
        return [PIVOT + dx * c - y * s, dx * s + y * c];
    };

    function measureSheet() {
        const dpr = Math.min(2, devicePixelRatio);
        width = sheet.clientWidth;
        height = sheet.clientHeight;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        scale = Math.min(width / 1.42, height / .8);
        midX = .54;
        newShape = stale = true;
    }

    function solve() {
        const alpha = +angle.value, re = +speed.value * CHORD / VISCOSITY, view = { w: width / scale, h: height / scale };
        if (newShape) {
            air = flow(foil);
            const r = Math.hypot(view.w, view.h) / 2 + .12, nx = width < 600 ? 70 : 110, ny = Math.round(nx * .8), y1 = Math.min(r, view.h / 2 + .45);
            cells = { nx, ny, x0: midX - r, y0: -y1, w: 2 * r, h: 2 * y1, basis: new Float32Array(nx * ny * 6) };
            for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) air.basis(cells.x0 + (i + .5) / nx * cells.w, cells.y0 + (j + .5) / ny * cells.h, cells.basis, (j * nx + i) * 6);
            newShape = false;
        }
        read = lib.analyze(foil, alpha, re);
        const wind = air.wind(alpha, read.cl), [wx, wy, wg] = wind.mix;

        const picture = new ImageData(cells.nx, cells.ny), dots = picture.data, b = cells.basis;
        for (let j = 0; j < cells.ny; j++) for (let i = 0; i < cells.nx; i++) {
            const k = (j * cells.nx + i) * 6, u = b[k] * wx + b[k + 2] * wy + b[k + 4] * wg, v = b[k + 1] * wx + b[k + 3] * wy + b[k + 5] * wg, cp = 1 - u * u - v * v;
            const to = ((cells.ny - 1 - j) * cells.nx + i) * 4;
            const warm = cp < 0;
            dots[to] = warm ? 226 : 52;
            dots[to + 1] = warm ? 120 : 138;
            dots[to + 2] = warm ? 50 : 104;
            dots[to + 3] = 255 * Math.min(.85, Math.min(1, Math.abs(cp) / 1.6) ** .8);
        }
        map.width = cells.nx;
        map.height = cells.ny;
        map.getContext('2d')!.putImageData(picture, 0, 0);

        // Smoke starts on a line square to the wind, just outside the picture.
        const left = midX - view.w / 2 - .02, count = Math.round(view.h / (width < 600 ? .062 : .042)), o = outline(foil, 60), v = new Float64Array(2);
        const inside = (x: number, y: number) => {
            let hit = false;
            for (let i = 0, j = o.length - 2; i < o.length; j = i, i += 2) if (o[i + 1] > y !== o[j + 1] > y && x < (o[j] - o[i]) * (y - o[i + 1]) / (o[j + 1] - o[i + 1]) + o[i]) hit = !hit;
            return hit;
        };
        const push = (x: number, y: number) => { wind.at(x, y, v); const l = Math.hypot(v[0], v[1]); if (l > 4) { v[0] *= 4 / l; v[1] *= 4 / l; } };
        lines = new Path2D();
        paths = Array.from({ length: count }, (_, k) => {
            const top = (height * .52) / scale;
            let [x, y] = turn(left, top - (k + .5) / count * view.h, alpha);
            const path: number[] = [];
            for (let s = 0; s < 260; s++) {
                const [px, py] = turn(x, y, -alpha);
                path.push(sx(px), sy(py));
                if (px > midX + view.w / 2 + .05) break;
                push(x, y);
                push(x + v[0] * STEP / 2, y + v[1] * STEP / 2);
                x += v[0] * STEP;
                y += v[1] * STEP;
                if (x > -.02 && x < 1.02 && Math.abs(y) < .4 && inside(x, y)) break;
            }
            for (let i = 0; i < path.length; i += 2) if (i) lines!.lineTo(path[i], path[i + 1]); else lines!.moveTo(path[0], path[1]);
            return Float64Array.from(path);
        });
        show(alpha, re);
    }

    function show(alpha: number, re: number) {
        const push = .5 * DENSITY * (+speed.value) ** 2 * CHORD, chord = (v: number | null) => v == null || v > .99 ? 'none' : `${Math.round(v * 100)}% chord`, size = measure(foil);
        const put = (name: string, text: string) => { for (const el of document.querySelectorAll(`[data-read=${name}]`)) el.textContent = text; };
        put('angle', `${alpha.toFixed(2).replace(/\.?0+$/, '')}°`.replace('-', '−'));
        put('speed', `${speed.value} m/s`);
        put('thick', `${(size.thick * 100).toFixed(1)}%`);
        put('camber', `${(size.camber * 100).toFixed(1)}%`.replace('-', '−'));
        put('re', `${Math.round(re / 1000)} k`);
        put('cl', read.cl.toFixed(3).replace('-', '−'));
        put('cd', read.cd.toFixed(5));
        put('ld', (read.cl / read.cd).toFixed(1).replace('-', '−'));
        put('lift', `${(push * read.cl).toFixed(1)} N`.replace('-', '−'));
        put('turbulent', chord(read.top));
        put('leaves', chord(leaves(read.hUp, read.top)));
        put('trust', `${Math.round(read.trust * 100)}%`);
    }

    function draw() {
        const alpha = +angle.value, T = (x: number, y: number): [number, number] => { const [a, b] = turn(x, y, -alpha); return [sx(a), sy(b)]; };
        const trace = (points: [number, number][], close = false) => { g.beginPath(); points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); if (close) g.closePath(); };
        g.clearRect(0, 0, width, height);
        g.save();
        g.globalAlpha = .75;
        g.translate(sx(PIVOT), sy(0));
        g.rotate(alpha * Math.PI / 180);
        g.drawImage(map, (cells.x0 - PIVOT) * scale, -(cells.y0 + cells.h) * scale, cells.w * scale, cells.h * scale);
        g.restore();
        g.lineCap = g.lineJoin = 'round';
        g.lineWidth = 1;
        g.strokeStyle = 'rgb(38 37 30 / .16)';
        if (lines) g.stroke(lines);
        g.beginPath();
        for (const p of paths) for (let k = phase - 8; k < p.length / 2; k += 8) {
            const a = Math.max(0, Math.floor(k)), b = Math.min(p.length / 2 - 1, Math.floor(k) + 3), rest = k - Math.floor(k);
            if (b <= a) continue;
            // Between two steps, so the smoke glides.
            for (let i = a; i < b; i++) {
                const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * rest, y = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * rest;
                if (i === a) g.moveTo(x, y); else g.lineTo(x, y);
            }
        }
        g.lineWidth = 1.7;
        g.strokeStyle = 'rgb(38 37 30 / .62)';
        g.stroke();

        g.font = '500 12px Inter, sans-serif';
        const gone = [leaves(read.hUp, read.top), leaves(read.hLow, read.bottom)] as const;
        gone.forEach((from, i) => {
            if (from == null) return;
            const up = !i, sign = up ? 1 : -1, y = skin(foil, from, up), wake = (1 - from) * .35, k = Array.from({ length: 21 }, (_, n) => n / 20);
            const edge = k.map((t): [number, number] => { const [px, py] = T(from + (1.02 - from) * t, y); return [px, py - sign * (.004 + wake * .5 * t) * scale]; });
            const tail = T(1, skin(foil, 1, up)), last = edge[20], foot = k.map((t) => T(1 - (1 - from) * t, skin(foil, 1 - (1 - from) * t, up)));
            trace([...edge, [Math.max(sx(1.5), last[0] + 10), (last[1] + tail[1]) / 2], ...foot], true);
            g.fillStyle = 'rgb(242 241 237 / .9)';
            g.fill();
            g.setLineDash([4, 3]);
            g.strokeStyle = CRIMSON;
            g.lineWidth = 1;
            g.stroke();
            g.setLineDash([]);
            g.fillStyle = INK;
            g.textAlign = 'right';
            g.fillText('separated flow (estimate)', Math.min(width - 12, sx(1.5) - 16), (last[1] + tail[1]) / 2 + (width < 600 ? 34 * sign : 4));
        });

        for (const up of [true, false]) {
            const theta = up ? read.thetaUp : read.thetaLow, h = up ? read.hUp : read.hLow, turbulent = up ? read.top : read.bottom, end = gone[up ? 0 : 1] ?? 1, sign = up ? 1 : -1;
            const wall: [number, number][] = [], rim: [number, number][] = [];
            for (let i = 0; i < 32; i++) {
                const x = (i + .5) / 32, y = skin(foil, x, up), deep = Math.min(.12, Math.max(0, theta[i] * (3.15 + 1.72 / Math.max(.2, h[i] - 1) + h[i])));
                wall.push(T(x, y));
                rim.push(T(x, y + sign * deep));
            }
            const stop = Math.min(31, Math.floor(end * 32)), change = Math.min(stop, Math.floor(turbulent * 32));
            for (const [a, b, colour] of [[0, change, 'rgb(31 138 101 / .75)'], [change, stop, 'rgb(138 90 158 / .7)']] as const) if (b > a) {
                trace([...wall.slice(a, b + 1), ...rim.slice(a, b + 1).reverse()], true);
                g.fillStyle = colour;
                g.fill();
            }
        }
        const o = outline(foil, 70), points: [number, number][] = [];
        for (let i = 0; i < o.length; i += 2) points.push(T(o[i], o[i + 1]));
        trace(points, true);
        g.fillStyle = PAPER;
        g.fill();
        g.strokeStyle = INK;
        g.lineWidth = 1.7;
        g.stroke();
        if (read.top < .99 && read.top > .03) {
            const [x, y] = T(read.top, skin(foil, read.top, true));
            g.beginPath();
            g.arc(x, y, 4, 0, 7);
            g.fillStyle = PLUM;
            g.fill();
            label('turns turbulent', x, y - 22, 'center');
        }

        const [cx, cy] = [sx(PIVOT), sy(0)];
        arrow(cx, cy, cx, cy - .22 * read.cl * scale, EMBER);
        arrow(cx, cy, cx + 2.2 * read.cd * scale, cy, INK);
        label(`lift ${read.cl.toFixed(2)}`.replace('-', '−'), cx + 10, cy - .22 * read.cl * scale - (read.cl < 0 ? -10 : 4), 'left');
        label(`drag ${read.cd.toFixed(4)}, drawn 10x`, cx + 2.2 * read.cd * scale + 10, cy + 4, 'left');
    }
    function arrow(x: number, y: number, tx: number, ty: number, colour: string) {
        const l = Math.hypot(tx - x, ty - y);
        if (l < 3) return;
        const [u, v] = [(tx - x) / l, (ty - y) / l], k = Math.min(11, l * .5);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(tx, ty);
        g.moveTo(tx - (u + v * .5) * k, ty - (v - u * .5) * k);
        g.lineTo(tx, ty);
        g.lineTo(tx - (u - v * .5) * k, ty - (v + u * .5) * k);
        g.strokeStyle = colour;
        g.lineWidth = 2.6;
        g.stroke();
    }
    function label(text: string, x: number, y: number, align: CanvasTextAlign) {
        g.textAlign = align;
        const w = g.measureText(text).width, from = align === 'center' ? x - w / 2 : x;
        g.fillStyle = 'rgb(247 247 244 / .85)';
        g.beginPath();
        g.roundRect(from - 5, y - 13, w + 10, 18, 4);
        g.fill();
        g.fillStyle = INK;
        g.fillText(text, x, y);
    }

    // ---- the controls
    const change = () => { stale = true; };
    const shapeIt = () => {
        const size = measure(base);
        // Untouched sliders leave the section exactly as it was drawn.
        const same = Math.abs(+thick.value / 100 - size.thick) < .0006 && Math.abs(+camber.value / 100 - size.camber) < .0006;
        foil = same ? base : reshape(base, +thick.value / 100, +camber.value / 100);
        newShape = stale = true;
    };
    let used = false;
    const use = (what: string) => { if (!used) { used = true; window.pulse?.('Tunnel used', what); } };
    for (const el of [angle, speed]) el.addEventListener('input', () => { intro = 0; use(el.dataset.set!); change(); });
    for (const el of [thick, camber]) el.addEventListener('input', () => { intro = 0; use(el.dataset.set!); shapeIt(); });

    function set(next: Foil) {
        base = next;
        const size = measure(next);
        thick.value = String(Math.round(size.thick * 1000) / 10);
        camber.value = String(Math.round(size.camber * 1000) / 10);
        let option = [...pick.options].find((o) => o.value === next.name);
        if (!option) { option = new Option(next.name, next.name); pick.add(option, 0); }
        option.selected = true;
        canvas.setAttribute('aria-label', `Wind tunnel with the airfoil ${next.name}`);
        foil = base;
        newShape = stale = true;
    }
    pick.addEventListener('change', () => { use('section'); const next = lib.foils.find((f) => f.name === pick.value); if (next) set(next); });
    $('[data-another]').addEventListener('click', () => {
        use('another');
        // The odd ones, such as slats, make poor surprises.
        const good = lib.foils.filter((f) => { const s = measure(f); return s.thick > .05 && s.thick < .22; });
        set(good[Math.floor(Math.random() * good.length)]);
    });

    // Take hold of the section: down for more angle with a mouse, to the right with a finger, since up and down scrolls.
    let hold: { x: number; y: number; from: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => { hold = { x: e.clientX, y: e.clientY, from: +angle.value }; intro = 0; canvas.setPointerCapture(e.pointerId); use('drag'); });
    canvas.addEventListener('pointermove', (e) => {
        if (!hold) return;
        angle.value = String(hold.from + (e.pointerType === 'mouse' ? (e.clientY - hold.y) * .06 : (e.clientX - hold.x) * .09));
        change();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, () => { hold = null; });

    // It opens with one slow pitch up, then leaves the rest to you.
    let intro = calm.matches ? 0 : 2.6, last = 0, seen = false, running = false;
    if (intro) angle.value = '-4';
    function frame(now: number) {
        if (!seen || document.hidden) { running = false; return; }
        const dt = Math.min(.05, (now - last) / 1000);
        last = now;
        if (intro > 0) {
            intro = Math.max(0, intro - dt);
            const t = 1 - intro / 2.6;
            angle.value = String(-4 + 8 * t * t * (3 - 2 * t));
            stale = true;
        }
        if (stale) { stale = false; solve(); drawn = false; }
        if (!calm.matches) { phase = (phase + dt * .62 * +speed.value) % 8; drawn = false; }
        if (!drawn) { draw(); drawn = true; }
        requestAnimationFrame(frame);
    }
    const wake = () => { if (running || !seen || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); };
    new ResizeObserver(measureSheet).observe(sheet);
    measureSheet();
    set(first);
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(sheet);
    document.addEventListener('visibilitychange', wake);
    document.fonts.ready.then(() => { drawn = false; });
    return { set };
}
