// Draws a piece of character art on a canvas. Pieces with depth turn towards the pointer. No WebGL: a post can hold
// several, and browsers only allow a few of those.
import { unpack, type Grid } from './grid';

const CHARACTERS = '.,:;-=+*/<>(){}[]!?%&#$@01aesm';
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
const EYE = 2.35; // how far away the viewer is, in heights of the piece

const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

let order = '';
/** Light to heavy, as the font on this device draws them. */
function byInk() {
    if (order) return order;
    const c = new OffscreenCanvas(48, 48).getContext('2d', { willReadFrequently: true })!;
    c.font = `700 40px ${FONT}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    return (order = [...CHARACTERS].map((char) => {
        c.clearRect(0, 0, 48, 48);
        c.fillText(char, 24, 25);
        return { char, ink: c.getImageData(0, 0, 48, 48).data.reduce((sum, v, i) => (i % 4 === 3 ? sum + v : sum), 0) };
    }).sort((a, b) => a.ink - b.ink).map((x) => x.char).join(''));
}

/** How much ink every character puts where: `size` by `size` numbers for each. */
function sheet(size: number) {
    const chars = byInk(), c = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!, out = new Uint8Array(size * size * chars.length);
    c.font = `700 ${size * 1.08}px ${FONT}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    [...chars].forEach((char, i) => {
        const ink = (i + .5) / chars.length;
        c.clearRect(0, 0, size, size);
        c.globalAlpha = smooth(.015, .09, ink) * (.42 + .58 * smooth(0, .6, ink));
        c.fillText(char, size / 2, size * .53);
        const { data } = c.getImageData(0, 0, size, size);
        for (let k = 0; k < size * size; k++) out[i * size * size + k] = data[k * 4 + 3];
    });
    return out;
}

/** Draws until the returned function is called. The canvas decides how large, by its size on the page. */
export function play(canvas: HTMLCanvasElement, { cols, rows, dx, dy, deep, tone, depth }: Grid, intro = true) {
    const c = canvas.getContext('2d', { willReadFrequently: true })!, high = rows * dy, aspect = cols * dx / high, depths = deep * 100 / high, solid = deep > 0, fit = solid ? .92 : 1;
    const cells: number[] = [];
    for (let i = 0; i < tone.length; i++) if (tone[i]) cells.push(i);
    // Far ones first, so near ones land on top.
    if (solid) cells.sort((a, b) => depth[a] - depth[b]);
    const n = cells.length, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), T = new Float32Array(n), R = new Float32Array(n);
    let seed = 7;
    cells.forEach((i, k) => {
        X[k] = ((i % cols + .5) / cols - .5) * aspect; Y[k] = (Math.floor(i / cols) + .5) / rows - .5; Z[k] = solid ? (depth[i] / 255 - .5) * depths : 0; T[k] = (tone[i] - 1) / 254;
        R[k] = (seed = seed * 16807 % 2147483647) / 2147483647;
    });

    const calm = matchMedia('(prefers-reduced-motion: reduce)'), root = document.documentElement, glyphs = CHARACTERS.length;
    let glyph: Uint8Array | undefined, picture: ImageData, dots: Uint32Array, colour = 0, box = 1, unit = 1, paper = false, began = 0, last = 0, frame = 0, seen = false, turn = 0, nod = 0, wantTurn = 0, wantNod = 0;
    function measure() {
        // A little finer than an ordinary screen, so characters glide instead of hopping from dot to dot.
        const k = Math.max(1.5, Math.min(devicePixelRatio, 2)), w = Math.round(canvas.clientWidth * k), h = Math.round(canvas.clientHeight * k);
        if (!w || !h) return;
        canvas.width = w; canvas.height = h;
        unit = Math.min(h, w / aspect) * fit;
        box = Math.max(3, Math.round(unit / rows * 1.3));
        paper = root.dataset.theme === 'light';
        glyph = sheet(box);
        picture = c.createImageData(w, h);
        dots = new Uint32Array(picture.data.buffer);
        // Blue, green, red; how solid it is goes in front.
        colour = paper ? 0x131111 : 0xF7F5F5;
        draw(last);
    }
    function draw(ms: number) {
        if (!glyph) return;
        const t = calm.matches || !intro ? 99 : (ms - began) / 1000, still = calm.matches;
        const rise = 1 - (1 - Math.max(0, Math.min(1, (t - .5) / 1.6))) ** 3, sway = still || !solid ? 0 : Math.sin(ms / 2200) * .1 * rise;
        const [sy, cy, sx, cx] = [Math.sin(turn + sway), Math.cos(turn + sway), Math.sin(nod), Math.cos(nod)], w = canvas.width / 2, h = canvas.height / 2, beat = Math.floor(ms / 330);
        const wide = canvas.width, tall = canvas.height, edge = Math.round(box * .19), roof = Math.round(box * .08);
        dots.fill(0);
        for (let k = 0; k < n; k++) {
            // It is printed from the top down, every character about as heavy as the next; then the light comes in.
            if (t < 1 && Y[k] + .5 > t * 1.15 - R[k] * .1) continue;
            const lit = paper ? (1 - T[k]) ** .8 : T[k], early = .25 + .4 * (R[k] * 91.7 % 1), ink = early + (lit - early) * rise;
            if (ink < .02) continue;
            let g = Math.floor(ink * (glyphs - .01));
            // Now and then a character changes into another of about the same weight.
            if (!still && (R[k] * 17 + beat * .37 + R[k] * 9) % 1 > .95) g = Math.max(0, Math.min(glyphs - 1, g + Math.round((R[k] * 53 % 1 - .5) * 4)));
            const z = Z[k] * rise, x1 = X[k] * cy + z * sy, z1 = z * cy - X[k] * sy, y1 = Y[k] * cx + z1 * sx, s = EYE / (EYE - z1 * cx) * unit;
            const left = Math.round(w + x1 * s - box / 2), top = Math.round(h + y1 * s - box / 2);
            for (let v = Math.max(0, -top), from = g * box * box; v < box && top + v < tall; v++) for (let u = Math.max(0, -left); u < box && left + u < wide; u++) {
                const a = glyph[from + v * box + u], at = (top + v) * wide + left + u;
                // The middle of a character hides whatever is behind it.
                if (a > dots[at] >>> 24 || (solid && u >= edge && u < box - edge && v >= roof && v < box - roof)) dots[at] = a << 24 | colour;
            }
        }
        c.putImageData(picture, 0, 0);
    }
    function loop(ms: number) {
        frame = 0;
        if (!seen) return;
        began ||= ms;
        // Thirty times a second is smooth enough and half the work. A flat piece is done once it is printed.
        if (ms - last > 30) {
            turn += (wantTurn - turn) * .12; nod += (wantNod - nod) * .12;
            last = ms;
            draw(ms);
        }
        if (!calm.matches && (solid || (intro && ms - began < 2400))) frame = requestAnimationFrame(loop);
    }
    const go = () => { frame ||= requestAnimationFrame(loop); };
    const point = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        const r = canvas.getBoundingClientRect(), near = (v: number) => Math.max(-1, Math.min(1, v));
        wantTurn = near((e.clientX - r.left - r.width / 2) / innerWidth * 1.6) * .32; wantNod = near((e.clientY - r.top - r.height / 2) / innerHeight * 1.6) * .16;
    };
    const watchers = [new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(); }, { threshold: .05 }), new ResizeObserver(measure)];
    watchers.forEach((o) => o.observe(canvas));
    const theme = new MutationObserver(measure);
    theme.observe(root, { attributeFilter: ['data-theme'] });
    if (solid) addEventListener('pointermove', point, { passive: true });
    measure();
    return () => { cancelAnimationFrame(frame); seen = false; watchers.forEach((o) => o.disconnect()); theme.disconnect(); removeEventListener('pointermove', point); };
}

/** The server sends a plain picture of the piece. This puts the living one in its place. */
export async function bring(img: HTMLImageElement) {
    try {
        const answer = await fetch(img.dataset.art!);
        if (!answer.ok) throw new Error(String(answer.status));
        const grid = unpack(await answer.arrayBuffer()), canvas = document.createElement('canvas');
        canvas.className = img.className;
        canvas.style.aspectRatio = `${img.getAttribute('width')} / ${img.getAttribute('height')}`;
        if (img.alt) { canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', img.alt); } else canvas.setAttribute('aria-hidden', 'true');
        img.replaceWith(canvas);
        play(canvas, grid);
    } catch { img.classList.add('is-plain'); }
}
