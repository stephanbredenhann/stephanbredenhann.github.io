// What the characters can become. Every shape uses the same number of them, laid out in rows like text, so one can flow
// into the next. Units: the portrait is one high.

type V = [number, number, number];

export interface Cloud {
    /** x, y, z and tone (0 to 1) per character. */
    place: Float32Array;
    /** Surface direction, then how present the character is. A direction of zero means: lit already, seen from all sides.
     *  Presence above 1 marks a loose part, and how loose it is. */
    normal: Float32Array;
    /** Distance between two rows. */
    step: number;
    pitch: number; yaw: number;
    /** Size on screen compared with the portrait, and how far to move it to stand in the middle. */
    fit: number; shift: [number, number];
    /** A photo: on white paper its light parts stay empty. Everything else is simply drawn in ink. */
    photo?: boolean;
    /** Movement of its own: the radar's sweep, a voice, runners on a ridge, or loose parts that swing this far. */
    sweep?: number; wave?: number; run?: number; sway?: V;
}
export type Shape = 'face' | 'road' | 'radar' | 'voice' | 'board' | 'week' | 'cutout' | 'code' | 'elephant' | 'race' | 'month' | 'signs' | 'weights' | 'away';
/** The elephant is read from a file, the others are worked out. */
export type Drawn = Exclude<Shape, 'elephant'>;

const NARROW = 2 / 3; // a character is narrower than its line is high

export function dice(seed: number) {
    return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Collects characters on the surfaces of boxes and plates. */
class Pen {
    points: number[] = [];
    /** How loose the next characters are, 0 to 1. */
    loose: (p: V) => number = () => 0;
    constructor(readonly step: number, readonly pitch: number, readonly yaw: number) {}
    /** The direction after turning the shape the way it is shown. */
    turned([x, y, z]: V): V {
        const [sy, cy, sx, cx] = [Math.sin(this.yaw), Math.cos(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch)];
        const z1 = z * cy - x * sy;
        return [x * cy + z * sy, y * cx - z1 * sx, y * sx + z1 * cx];
    }
    dot(p: V, tone: number, n: V = [0, 0, 0]) { this.points.push(...p, tone, ...n, 1 + this.loose(p)); }
    /** Rows along `across`, stacked along `down`, centred on `at`. */
    plate(at: V, across: V, wide: number, down: V, high: number, n: V, tone: number) {
        // Sides that never come into view would only waste characters.
        if (this.turned(n)[2] < -.3) return;
        const cols = Math.max(1, Math.round(wide / (this.step * NARROW))), rows = Math.max(1, Math.round(high / this.step));
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const u = ((c + .5) / cols - .5) * wide, v = ((r + .5) / rows - .5) * high;
            this.dot([at[0] + across[0] * u + down[0] * v, at[1] + across[1] * u + down[1] * v, at[2] + across[2] * u + down[2] * v], tone, n);
        }
    }
    box([x, y, z]: V, [w, h, d]: V, tone = 1, tilt = 0, open = '', sides = tone) {
        const c = Math.cos(tilt), s = Math.sin(tilt), X: V = [c, s, 0], Y: V = [-s, c, 0], Z: V = [0, 0, 1];
        const side = (n: V, off: number, a: V, wide: number, b: V, high: number) => this.plate([x + n[0] * off, y + n[1] * off, z + n[2] * off], a, wide, b, high, n, n === Z ? tone : sides);
        const neg = (v: V): V => [-v[0], -v[1], -v[2]];
        side(Z, d / 2, X, w, Y, h);
        if (!open.includes('t')) side(Y, h / 2, X, w, Z, d);
        if (!open.includes('b')) side(neg(Y), h / 2, X, w, Z, d);
        if (!open.includes('r')) side(X, w / 2, Z, d, Y, h);
        if (!open.includes('l')) side(neg(X), w / 2, Z, d, Y, h);
    }
}

/** Draws with the size of character that uses just about all of them. */
function shape(n: number, look: Pick<Cloud, 'pitch' | 'yaw' | 'sweep' | 'wave' | 'run' | 'sway'>, draw: (pen: Pen, random: () => number) => void): Cloud {
    let step = .025, pen = new Pen(step, look.pitch, look.yaw);
    for (let i = 0; i < 9; i++) {
        pen = new Pen(step, look.pitch, look.yaw);
        draw(pen, dice(11));
        const used = pen.points.length / 8 / n;
        if (used > .93 && used <= 1) break;
        // Half the distance between rows takes four times as many characters.
        step = Math.max(.0062, step * Math.sqrt(used) * (i < 5 ? 1.01 : 1.04));
    }
    const count = Math.min(n, pen.points.length / 8);
    // Read like a page: top line first. That keeps neighbours together while they travel.
    const order = Array.from({ length: count }, (_, i) => {
        const p = pen.turned([pen.points[i * 8], pen.points[i * 8 + 1], pen.points[i * 8 + 2]]);
        return { i, row: -Math.round(p[1] / .03), x: p[0] };
    }).sort((a, b) => a.row - b.row || a.x - b.x);
    const place = new Float32Array(n * 4), normal = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
        // Characters left over share a place with others and stay unseen.
        const spare = Math.floor(k * count / n), first = k === 0 || spare !== Math.floor((k - 1) * count / n), from = order[spare].i * 8;
        place.set(pen.points.slice(from, from + 4), k * 4);
        normal.set(pen.points.slice(from + 4, from + 7), k * 4);
        normal[k * 4 + 3] = first ? pen.points[from + 7] : 0;
    }
    // As large as the space beside the text allows, seen from where the camera stands.
    let [left, right, low, high] = [9, -9, 9, -9];
    for (let i = 0; i < count; i++) {
        const p = pen.turned([pen.points[i * 8], pen.points[i * 8 + 1], pen.points[i * 8 + 2]]), near = 1 / (1 - p[2] / 2.4);
        [left, right, low, high] = [Math.min(left, p[0] * near), Math.max(right, p[0] * near), Math.min(low, p[1] * near), Math.max(high, p[1] * near)];
    }
    return { place, normal, step: pen.step, fit: Math.min(.84 / (right - left), .84 / (high - low), 1), shift: [-(left + right) / 2, -(low + high) / 2], ...look };
}

/** Bricks in a herringbone bond; the last ones are still on their way down. */
const road = (n: number) => shape(n, { pitch: .74, yaw: .6 }, (pen, random) => {
    const W = .072, gap = .009;
    for (let b = -9; b < 9; b++) for (let a = -5; a < 5; a++) {
        const k = (((a - b) % 4) + 4) % 4;
        if (k === 1 || k === 2) continue;
        const flat = k === 0, x = (a + (flat ? 1 : .5)) * W, z = (b + (flat ? .5 : 1)) * W;
        const chance = random(), tone = .72 + .28 * random(), ahead = Math.max(0, z - .2) / .5;
        if (Math.abs(x) > 4.6 * W || (ahead > 0 && chance < .3 + ahead * .6)) continue;
        const lift = ahead > 0 ? ahead * (.1 + .22 * random()) : 0;
        pen.box([x, lift - .1, z], [(flat ? 2 : 1) * W - gap, .042, (flat ? 1 : 2) * W - gap], tone);
    }
});

/** A radar screen lying flat, with aircraft above it. */
const radar = (n: number) => shape(n, { pitch: .8, yaw: .3, sweep: 1 }, (pen) => {
    const R = .45, up: V = [0, 1, 0], rings = [R / 3, R * 2 / 3, R];
    for (let r = pen.step; r <= R + .001; r += pen.step) {
        const around = Math.round(2 * Math.PI * r / (pen.step * NARROW));
        const ring = rings.some((x) => Math.abs(x - r) <= pen.step / 2);
        for (let i = 0; i < around; i++) {
            const a = i / around * 2 * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r;
            pen.dot([x, 0, z], ring ? 1 : Math.min(Math.abs(x), Math.abs(z)) < pen.step * .45 ? .7 : .3, up);
        }
    }
    for (const [x, y, z, s, a] of [[-.2, .16, .1, 1, .5], [.16, .24, -.12, 1.15, 2.3], [.24, .12, .22, .8, -.6], [-.1, .3, -.26, .8, 1.2]]) {
        // Nose, wings and tail of a plane seen from above, on a grid turned to its heading.
        const c = Math.cos(a), t = Math.sin(a), g = pen.step * .8;
        for (let v = -.075 * s; v < .075 * s; v += g) for (let u = -.075 * s; u < .075 * s; u += g * NARROW) {
            const across = Math.abs(u) / s, along = v / s;
            const body = across < .011, wing = along > -.02 + across * .55 && along < .012 + across * .4 && across < .072, tail = along > .05 + across * .3 && along < .068 + across * .2 && across < .03;
            if (body || wing || tail) pen.dot([x + u * c - v * t, y, z + u * t + v * c], 1);
        }
    }
});

/** A voice on the left that turns into lines of writing on the right. */
const voice = (n: number) => shape(n, { pitch: .16, yaw: .4, wave: 1 }, (pen) => {
    [.1, .24, .5, .32, .72, .44, .6, .22, .34, .12].forEach((h, i) => pen.box([-.44 + i * .048, 0, 0], [.028, h, .05]));
    [.38, .3, .36, .18, .34, .26].forEach((w, i) => {
        const y = .235 - i * .094;
        pen.box([.09, y, 0], [.034, .034, .05], .8);
        pen.box([.13 + w / 2, y, 0], [w, .034, .05]);
    });
});

/** Three columns of cards, one of them being moved. */
const board = (n: number) => shape(n, { pitch: .14, yaw: .5 }, (pen) => {
    [[.17, .12, .2], [.12, .2], [.2, .12]].forEach((cards, i) => {
        const x = (i - 1) * .31;
        pen.box([x, 0, -.05], [.28, .84, .02], .3);
        let y = .385;
        for (const h of cards) { pen.box([x, y - h / 2, 0], [.235, h, .035]); y -= h + .03; }
    });
    pen.box([.17, -.14, .2], [.235, .15, .035], 1, -.13);
});

/** A week seen as a small town: five days, each class a block. Two of them clash. */
const week = (n: number) => shape(n, { pitch: .72, yaw: -.6 }, (pen) => {
    const D = .165, H = .083;
    pen.plate([0, -.1, 0], [1, 0, 0], .86, [0, 0, 1], .9, [0, 1, 0], .22);
    for (const [day, from, long, tall, part = 0] of [[0, 1, 2, .12], [0, 4, 1, .07], [0, 7, 2, .1], [1, 0, 1, .07], [1, 3, 2, .14], [1, 6, 3, .1], [2, 2, 2, .3, 1], [2, 3, 2, .22, 2], [2, 7, 1, .07], [3, 0, 2, .1], [3, 5, 1, .07], [3, 7, 2, .16], [4, 1, 3, .1], [4, 6, 1, .08]]) {
        const w = part ? D * .42 : D * .86, x = (day - 2) * D + (part === 1 ? -D * .22 : part === 2 ? D * .22 : 0);
        pen.box([x, tall / 2 - .1, (from + long / 2 - 5) * H], [w, tall, long * H - .014], part ? 1 : .85);
    }
});

/** The site's own address as a QR code, standing up. */
export const QR = '#######...#.#.##..#######/#.....#..#.#.###..#.....#/#.###.#.#.##...##.#.###.#/#.###.#..#.##.###.#.###.#/#.###.#..###..##..#.###.#/#.....#...######..#.....#/#######.#.#.#.#.#.#######/........#..###.........../###.#####...##..###...#../##...#..##..##..#.#.....#/..###.#.#.#.#...####..###/#.##.#...######.##.#...#./.####.###.#.##.#####.#.##/..#.#..#..#.#...###..#..#/#..##.###...##...###..###/.#..##..###.##.#....#..#./#.#..##.##.###..######.../........#.#....##...##.##/#######.##..#.###.#.##.##/#.....#.#.#.##..#...##.../#.###.#.######..######.#./#.###.#..#..##.#...####../#.###.#.###.#.#..#..#...#/#.....#.###.######..##.#./#######.######.##.##...##'.split('/');
const code = (n: number) => shape(n, { pitch: .1, yaw: -.42 }, (pen) => {
    const size = QR.length, M = .82 / size, on = (r: number, c: number) => QR[r]?.[c] === '#';
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
        if (!on(r, c)) continue;
        // Modules that touch form one solid, so the walls between them are left out.
        const hidden = `${on(r - 1, c) ? 't' : ''}${on(r + 1, c) ? 'b' : ''}${on(r, c + 1) ? 'r' : ''}${on(r, c - 1) ? 'l' : ''}`;
        pen.box([(c + .5) * M - .41, .41 - (r + .5) * M, 0], [M, M, .06], 1, 0, hidden, .28);
    }
});

/** The portrait, lifted off the checkerboard that stands for "transparent". */
function cutout(face: Cloud): Cloud {
    const n = face.place.length / 4, place = new Float32Array(n * 4), normal = new Float32Array(n * 4);
    // The same face with fewer characters: the best one for every place on a wider grid.
    const step2 = face.step * 1.24, best = new Map<string, [number, number]>();
    const inside = new Set<string>(), cell = (x: number, y: number) => `${Math.round(x / .02)},${Math.round(y / .02)}`;
    for (let i = 0; i < n; i++) {
        const x = face.place[i * 4], y = face.place[i * 4 + 1], c = x / step2 / NARROW, r = y / step2, key = `${Math.round(r)},${Math.round(c)}`;
        for (const [u, v] of [[0, 0], [.02, 0], [-.02, 0], [0, .02], [0, -.02]]) inside.add(cell(x + u, y + v));
        const off = Math.hypot(c - Math.round(c), r - Math.round(r));
        if (off < (best.get(key)?.[0] ?? 9)) best.set(key, [off, i]);
    }
    const keep = [...best.values()].map(([, i]) => i);
    const spots: [number, number][] = [];
    const S = .095, free = n - keep.length;
    let step = .05;
    for (; step > .006; step *= .97) {
        const next: [number, number][] = [];
        for (let y = .475; y > -.475; y -= step) for (let x = -.475; x < .475; x += step * NARROW)
            if ((Math.floor(x / S + 50) + Math.floor(y / S + 50)) % 2 && !inside.has(cell(x * .92, y * .92))) next.push([x, y]);
        if (next.length > free) break;
        spots.splice(0, Infinity, ...next);
    }
    let k = 0;
    for (const i of keep) {
        place.set([Math.round(face.place[i * 4] / step2 / NARROW) * step2 * NARROW * .92, Math.round(face.place[i * 4 + 1] / step2) * step2 * .92 - .02, face.place[i * 4 + 2] * .92 + .1, face.place[i * 4 + 3]], k * 4);
        normal[k++ * 4 + 3] = face.normal[i * 4 + 3];
    }
    for (const [x, y] of spots) { place.set([x, y, -.3, .42], k * 4); normal[k++ * 4 + 3] = 1; }
    for (; k < n; k++) place.set(place.subarray(0, 4), k * 4);
    return { place, normal, step: step2 * .92, pitch: -.02, yaw: -.24, fit: .8, shift: [-.02, 0], photo: true };
}

/** Gone: everything drifts outwards and fades. */
function away(face: Cloud): Cloud {
    const place = face.place.slice(), random = dice(3);
    for (let i = 0; i < place.length; i += 4) for (let k = 0; k < 3; k++) place[i + k] = place[i + k] * 2.4 + (random() - .5) * .8;
    // Less than absent, so they are gone well before they arrive and don't cloud the text.
    return { ...face, place, normal: new Float32Array(place.length).map((_, i) => (i % 4 === 3 ? -1.5 : 0)) };
}

/** Reads the portrait's grid: its size, then a tone per cell (0 is empty), then a depth per cell. */
export function readFace(bytes: ArrayBuffer): Cloud {
    const [cols, rows, dx, dy, deep] = new Uint16Array(bytes, 0, 5);
    const cells = new Uint8Array(bytes, 10), size = cols * rows, high = rows * dy / 100, random = dice(7);
    const place: number[] = [], normal: number[] = [];
    for (let i = 0; i < size; i++) {
        if (!cells[i]) continue;
        const col = i % cols, row = Math.floor(i / cols), r = random();
        // The photo stops at the shoulders; there the characters thin out instead of ending in a straight cut.
        const fade = Math.min(1, Math.min(col, cols - 1 - col) / cols / .16) * Math.min(1, (rows - 1 - row) / rows / .2);
        if (fade < r * .95) continue;
        place.push(((col + .5) / cols - .5) * cols * dx / 100 / high, .5 - (row + .5) / rows, (cells[size + i] / 255 - .62) * deep / high, (cells[i] - 1) / 254);
        normal.push(0, 0, 0, Math.min(1, .35 + fade));
    }
    return { place: new Float32Array(place), normal: new Float32Array(normal), step: 1 / rows, pitch: -.02, yaw: -.21, fit: 1.06, shift: [0, 0], photo: true };
}

/** An elephant from a photo, in the same kind of grid. It gets as many characters as the portrait has. */
export function readElephant(bytes: ArrayBuffer, n: number): Cloud {
    const [cols, rows, dx, dy, deep] = new Uint16Array(bytes, 0, 5);
    const cells = new Uint8Array(bytes, 10), size = cols * rows, high = rows * dy / 100;
    const place = new Float32Array(n * 4), normal = new Float32Array(n * 4);
    let k = 0;
    for (let i = 0; i < size && k < n; i++) {
        if (!cells[i]) continue;
        const u = (i % cols + .5) / cols, v = (Math.floor(i / cols) + .5) / rows;
        place.set([(u - .5) * cols * dx / 100 / high, .5 - v, (cells[size + i] / 255 - .5) * deep / high, (cells[i] - 1) / 254], k * 4);
        normal[k++ * 4 + 3] = 1;
    }
    // Characters left over share a place with others and stay unseen.
    for (; k < n; k++) place.set(place.subarray(0, 4), k * 4);
    return { place, normal, step: 1 / rows, pitch: .02, yaw: .12, fit: .86, shift: [0, 0], photo: true };
}

/** Three days as three ridges, each a day's climb, with people on every one of them. */
const race = (n: number) => shape(n, { pitch: .34, yaw: -.46, run: 1 }, (pen) => {
    const days: [z: number, peaks: [at: number, high: number, wide: number][]][] = [
        [.3, [[-.24, .13, .13], [.13, .2, .12], [.36, .1, .09]]],
        [0, [[-.32, .2, .1], [-.04, .33, .13], [.3, .19, .12]]],
        [-.3, [[-.2, .36, .14], [.16, .55, .13], [.38, .25, .09]]],
    ];
    const T = .075, s = pen.step;
    for (const [z, peaks] of days) {
        const high = (x: number) => .05 + peaks.reduce((h, [at, top, wide]) => Math.max(h, top * Math.max(0, 1 - Math.abs(x - at) / wide / 1.7) ** 1.15), 0) + .008 * Math.sin(x * 61 + z * 20) + .006 * Math.sin(x * 113);
        for (let x = -.46; x < .46; x += s * NARROW) {
            const h = high(x), slope = (high(x + .004) - high(x - .004)) / .008, l = Math.hypot(1, slope);
            pen.loose = () => 0;
            // The face is darker lower down, so each day stands out against the next.
            for (let y = h - s * .6; y > 0; y -= s) pen.dot([x, y - .3, z + T / 2], .2 + .5 * (y / h) ** 2, [0, 0, 1]);
            // The road along the top.
            pen.loose = () => 1;
            const across = Math.max(2, Math.round(T / s)), along = Math.max(1, Math.round(l * .75));
            for (let c = 0; c <= across; c++) for (let k = 0; k < along; k++) { const at = x + k / along * s * NARROW; pen.dot([at, high(at) - .3, z + (c / across - .5) * T], .62, [0, 0, 0]); }
        }
        pen.loose = () => 0;
        pen.plate([.46, high(.46) / 2 - .3, z], [0, 0, 1], T, [0, 1, 0], high(.46), [1, 0, 0], .5);
        pen.plate([-.46, high(-.46) / 2 - .3, z], [0, 0, 1], T, [0, 1, 0], high(-.46), [-1, 0, 0], .8);
    }
});

/** A desk calendar: rings, a month of days, and activities standing out from it. One corner is about to turn. */
const month = (n: number) => shape(n, { pitch: .12, yaw: -.52, sway: [0, .012, .05] }, (pen) => {
    const W = .78, H = .74, D = .07, C = W / 7.6, R = .098, top = .16;
    const corner = (x: number, y: number) => Math.max(0, Math.min(1, ((x + y * -1) - (W / 2 + H / 2 - .26)) / .26));
    // The sheet in front, with its corner lifted, and the block of months behind it.
    const bend = (at: V): V => { const c = corner(at[0], at[1]); return [at[0] - c * c * .05, at[1] + c * c * .05, at[2] + c * c * .13]; };
    pen.loose = ([x, y]) => corner(x, y) ** 2;
    const s = pen.step, busy: Record<string, number> = { '0,3': .1, '1,1': .06, '1,4': .14, '1,5': .14, '2,2': .1, '2,6': .06, '3,0': .12, '3,3': .07, '3,4': .07, '4,2': .1 };
    for (let y = H / 2 - s / 2; y > -H / 2; y -= s) for (let x = -W / 2; x < W / 2; x += s * NARROW) {
        const head = y > top + .06, gx = (x + 3.5 * C) / C, gy = (top - y) / R, cx = gx - Math.floor(gx), cy = gy - Math.floor(gy);
        const inside = gx > 0 && gx < 7 && gy > 0 && gy < 5 && !(gy >= 4 && gx >= 5);
        const day = inside && cx > .1 && cx < .9 && cy > .12 && cy < .88;
        const hole = Math.abs(Math.abs(x) - .2) < .022 && Math.abs(y - H / 2 + .05) < .022;
        if (hole || (day && busy[`${Math.floor(gy)},${Math.floor(gx)}`])) continue;
        const c = corner(x, y);
        pen.points.push(...bend([x, y, D / 2 + .012]), c > 0 ? .45 + .55 * c : head ? 1 : day ? .5 : .1, 0, 0, 0, 1 + pen.loose([x, y, 0]));
        if (c > 0 && c < .02) pen.dot([x, y, D / 2], .2);
    }
    pen.loose = () => 0;
    pen.box([0, 0, 0], [W, H, D], .14, 0, '', .7);
    for (const [at, high] of Object.entries(busy)) {
        const [row, col] = at.split(',').map(Number);
        pen.box([(col - 3) * C, top - (row + .5) * R, D / 2 + high / 2], [C * .8, R * .76, high], 1, 0, '', .75);
    }
    for (const side of [-1, 1]) for (const off of [-.016, 0, .016]) for (let a = 0; a < 6.283; a += s * NARROW / .075) pen.dot([side * .2 + off, H / 2 + .012 + Math.sin(a) * .075, D / 2 - .01 + Math.cos(a) * .075], 1);
});

/** A signpost: names that point somewhere. */
const signs = (n: number) => shape(n, { pitch: .06, yaw: -.3 }, (pen) => {
    const post = .026;
    for (let y = .47; y > -.47; y -= pen.step) for (let a = 0; a < 6.283; a += pen.step * NARROW / post) pen.dot([Math.cos(a) * post, y, Math.sin(a) * post], .8, [Math.cos(a), 0, Math.sin(a)]);
    for (const [y, turn, long, tip] of [[.36, .35, .44, 1], [.2, -.5, .4, -1], [.04, .75, .36, 1], [-.12, -.15, .46, -1]]) {
        const c = Math.cos(turn), s = Math.sin(turn), H = .115, D = .04, at = (u: number, v: number, out: number): V => { const w = out + .05; return [u * c + w * s, y + v, -u * s + w * c]; };
        const from = -.1 * tip, end = from + long * tip, point = end - .07 * tip;
        for (const face of [1, -1]) {
            const n: V = [s * face, 0, c * face];
            if (pen.turned(n)[2] < -.3) continue;
            for (let v = H / 2 - pen.step / 2; v > -H / 2; v -= pen.step) for (let u = Math.min(from, end); u < Math.max(from, end); u += pen.step * NARROW) {
                const beyond = (u - point) * tip;
                if (beyond > .07 * (1 - Math.abs(v) / (H / 2))) continue;
                // A line of writing on every board.
                const word = Math.abs(v) < .017 && (u - from) * tip > .05 && beyond < -.03 && Math.sin(u * 47 + y * 60) > -.75;
                pen.dot(at(u, v, D / 2 * face), word ? .04 : 1, n);
            }
        }
        const flat = (point - from) * tip;
        for (const up of [1, -1]) pen.plate(at((from + point) / 2, H / 2 * up, 0), [c, 0, -s], flat, [s, 0, c], D, [0, up, 0], .8);
        pen.plate(at(from, 0, 0), [s, 0, c], D, [0, 1, 0], H, [-c * tip, 0, s * tip], .8);
        const lean = Math.hypot(.07, H / 2), nx = H / 2 / lean, ny = .07 / lean;
        for (const up of [1, -1]) pen.plate(at((point + end) / 2, H / 4 * up, 0), [.07 / lean * c * tip, -H / 2 / lean * up, -.07 / lean * s * tip], lean, [s, 0, c], D, [nx * c * tip, ny * up, -nx * s * tip], .8);
    }
});

/** A dumbbell: a bar with three plates on each side, smaller towards the ends. */
const weights = (n: number) => shape(n, { pitch: .3, yaw: -.72 }, (pen) => {
    const s = pen.step, seen = (d: V) => pen.turned(d)[2] > -.3;
    /** A round bar from one x to another. */
    const bar = (from: number, to: number, r: number, tone: number) => {
        const around = Math.max(6, Math.round(2 * Math.PI * r / (s * NARROW))), rows = Math.max(1, Math.round((to - from) / s));
        for (let i = 0; i < around; i++) {
            const a = i / around * 2 * Math.PI, d: V = [0, Math.cos(a), Math.sin(a)];
            if (seen(d)) for (let k = 0; k < rows; k++) pen.dot([from + (k + .5) / rows * (to - from), d[1] * r, d[2] * r], tone, d);
        }
    };
    /** The flat side of a plate, with a groove near its edge. */
    const side = (x: number, out: number, r: number) => {
        if (!seen([out, 0, 0])) return;
        for (let q = r - s / 2; q > 0; q -= s) {
            const around = Math.max(1, Math.round(2 * Math.PI * q / (s * NARROW))), groove = r > .1 && Math.abs(q - r * .8) < .009;
            for (let i = 0; i < around; i++) { const a = i / around * 2 * Math.PI; pen.dot([x, Math.cos(a) * q, Math.sin(a) * q], groove ? .15 : .85, [out, 0, 0]); }
        }
    };
    bar(-.18, .18, .034, .6);
    for (const end of [-1, 1]) for (const [at, thick, r] of [[.18, .085, .27], [.275, .07, .215], [.355, .055, .16], [.41, .05, .045]]) {
        const [a, b] = [at * end, (at + thick) * end];
        bar(Math.min(a, b), Math.max(a, b), r, 1);
        side(b, end, r); side(a, -end, r);
    }
});

export function makeShape(name: Drawn, face: Cloud): Cloud {
    const n = face.place.length / 4;
    switch (name) {
        case 'face': return face;
        case 'cutout': return cutout(face);
        case 'away': return away(face);
        default: return { road, radar, voice, board, week, code, race, month, signs, weights }[name](n);
    }
}
