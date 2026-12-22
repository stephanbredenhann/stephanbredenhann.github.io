// A picture as a grid of characters: how light each one is, and how near. The portrait and the elephant on the homepage
// are stored the same way. How it works and why: tools/character-art/README.md.

export interface Grid {
    cols: number; rows: number;
    /** Size of a cell in hundredths of a pixel of the photo, and the depth of the whole thing in pixels. */
    dx: number; dy: number; deep: number;
    /** 0 is empty, 1 is black, 255 is white. */
    tone: Uint8Array;
    /** 255 is nearest. */
    depth: Uint8Array;
}

/** Five numbers of two bytes, then a byte of tone per cell, then a byte of depth per cell. */
export function unpack(bytes: ArrayBuffer): Grid {
    const [cols, rows, dx, dy, deep] = new Uint16Array(bytes, 0, 5), size = cols * rows;
    return { cols, rows, dx, dy, deep, tone: new Uint8Array(bytes, 10, size), depth: new Uint8Array(bytes, 10 + size, size) };
}
export function pack({ cols, rows, dx, dy, deep, tone, depth }: Grid): ArrayBuffer {
    const bytes = new ArrayBuffer(10 + cols * rows * 2);
    new Uint16Array(bytes, 0, 5).set([cols, rows, dx, dy, deep]);
    new Uint8Array(bytes, 10).set(tone);
    new Uint8Array(bytes, 10 + cols * rows).set(depth);
    return bytes;
}

export interface Recipe {
    /** About how many characters. */
    count: number;
    /** 1 is neutral for both. */
    contrast: number; light: number;
    /** Per pixel: how much it belongs to the subject, 0 to 1, and how near it is, on any scale. */
    mask?: Float32Array; depth?: Float32Array;
}
const NARROW = 2 / 3; // a character is narrower than its line is high
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** `rgba` is a photo of w by h pixels. A thousand pixels on the long side is plenty. */
export function convert(rgba: Uint8ClampedArray, w: number, h: number, { count, contrast, light, mask, depth }: Recipe): Grid {
    const part = (i: number) => rgba[i * 4 + 3] / 255 * (mask ? mask[i] : 1);
    // ---- the box around the subject
    let [x0, y0, x1, y1] = [w, h, 0, 0], inside = 0;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (part(i) > .5) { inside++; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    if (x1 - x0 < 8 || y1 - y0 < 8) throw new Error('There is nothing to draw in this picture');
    // Only the subject uses characters, so a slim one gets a finer grid.
    const full = Math.max(.15, inside / ((x1 - x0) * (y1 - y0))), rows = clamp(Math.round(Math.sqrt(count / full * NARROW * (y1 - y0) / (x1 - x0))), 8, 300), ch = (y1 - y0) / rows, cw = ch * NARROW;
    const cols = clamp(Math.ceil((x1 - x0) / cw - .01), 8, 600), size = cols * rows;

    // ---- averages per cell, over the subject only, so the background never leaks in at the edges
    const lum = new Float32Array(size), near = new Float32Array(size), cover = new Float32Array(size), sure = new Float32Array(size), area = new Float32Array(size);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const c = Math.min(rows - 1, Math.floor((y + .5 - y0) / ch)) * cols + Math.min(cols - 1, Math.floor((x + .5 - x0) / cw)), i = y * w + x, p = part(i), p2 = p * p;
        area[c]++;
        cover[c] += p;
        lum[c] += (rgba[i * 4] * .45 + rgba[i * 4 + 1] * .45 + rgba[i * 4 + 2] * .1) * p2;
        sure[c] += p2;
        if (depth) near[c] += depth[i] * p2;
    }
    const on = new Uint8Array(size), cells: number[] = [];
    for (let c = 0; c < size; c++) {
        if (area[c] === 0 || cover[c] / area[c] <= .5) continue;
        on[c] = 1;
        cells.push(c);
    }
    const at = (v: Float32Array, q: number) => { const s = cells.map((c) => v[c]).sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))]; };

    // ---- light: the broad shapes, plus what stands out from its surroundings, such as wrinkles and hair
    const l = lum.map((v, c) => v / Math.max(sure[c], 1e-3)), soft = blur(lum, sure, cols, rows, 2.4), dark = at(soft, .03), bright = Math.max(dark + 12, at(soft, .97));
    const flat = !depth, z = flat ? new Float32Array(size) : near.map((v, c) => v / Math.max(sure[c], 1e-3));
    if (!flat) {
        const [far, close] = [at(z, .02), at(z, .995)];
        for (const c of cells) z[c] = clamp((z[c] - far) / (close - far || 1));
    }
    const tone = new Uint8Array(size), deep = new Uint8Array(size);
    // A cut-out never goes black, or parts of it would seem to be missing. In a whole photo black is just black.
    const floor = mask ? .2 : .03, range = .75 - floor;
    for (const c of cells) {
        const base = clamp((soft[c] - dark) / (bright - dark)) ** (.62 / light), detail = clamp((l[c] - soft[c]) / Math.max(soft[c], 30), -.35, .45);
        const broad = (floor + range * base) * (flat ? 1.1 : .62 + .5 * z[c] ** .8);
        tone[c] = 1 + Math.round(254 * clamp(.45 + (broad - .45) * (.4 + .6 * contrast) + contrast * .95 * detail * (.45 + .55 * Math.sqrt(base)), .02));
    }
    if (!flat) {
        // Where near meets far, a cell holds a bit of both. It goes with the side it is closest to, or edges fray when it turns.
        for (const c of cells) {
            let [top, low] = [0, 1];
            const row = Math.floor(c / cols), col = c % cols;
            for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) for (let k = Math.max(0, col - 1); k <= Math.min(cols - 1, col + 1); k++) if (on[r * cols + k]) { top = Math.max(top, z[r * cols + k]); low = Math.min(low, z[r * cols + k]); }
            const v = top - low > .18 ? (top - z[c] < (z[c] - low) * 1.6 ? top : low) : z[c];
            deep[c] = Math.round(v * 255);
        }
    }
    return { cols, rows, dx: Math.round(cw * 100), dy: Math.round(ch * 100), deep: flat ? 0 : Math.round(ch * rows * (mask ? .42 : .3)), tone, depth: deep };
}

/** Blurs sums and weights apart, so empty cells count for nothing. `s` is in rows. */
function blur(sum: Float32Array, weight: Float32Array, cols: number, rows: number, s: number) {
    const pass = (from: Float32Array, sigma: number, step: number, length: number, lines: number, next: number) => {
        const out = new Float32Array(from.length), reach = Math.ceil(sigma * 3), k = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-.5 * (i / sigma) ** 2));
        for (let a = 0; a < lines; a++) for (let b = 0; b < length; b++) {
            let t = 0;
            for (let d = -reach; d <= reach; d++) { const e = b + d; if (e >= 0 && e < length) t += from[a * next + e * step] * k[Math.abs(d)]; }
            out[a * next + b * step] = t;
        }
        return out;
    };
    const both = (v: Float32Array) => pass(pass(v, s / NARROW, 1, cols, rows, cols), s, cols, rows, cols, 1);
    const a = both(sum), b = both(weight);
    return a.map((v, i) => v / Math.max(b[i], 1e-3));
}
