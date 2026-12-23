// The numbers behind the wind tunnel, taken over from Wing Profiler: the airfoil library, its quick prediction model
// (NeuralFoil by Peter Sharpe, MIT) and the ideal flow that carries the smoke. Lengths are in chords, angles in degrees.

export interface Foil { name: string; up: number[]; low: number[]; nose: number; gap: number; turn: number }
export interface Reading {
    cl: number; cd: number; cm: number; top: number; bottom: number; trust: number;
    /** 32 stations a side: thickness of the slow layer of air at the skin, and its shape. */
    thetaUp: number[]; thetaLow: number[]; hUp: number[]; hLow: number[];
}
export interface Library { foils: Foil[]; analyze: (foil: Foil, alpha: number, re: number) => Reading }

/** Our own files: gzip, then the length of a JSON header, the header, and 16-bit numbers. */
export async function load<T>(url: string): Promise<{ head: T; data: Int16Array }> {
    const packed = await fetch(url);
    if (!packed.ok) throw new Error(url);
    return open<T>(await new Response(packed.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export function open<T>(bytes: ArrayBuffer): { head: T; data: Int16Array } {
    const size = new DataView(bytes).getInt32(0, true);
    return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, size))), data: new Int16Array(bytes, 4 + size) };
}

export interface Header { names: string[]; foilK: number; layers: [number, number][]; cov: number[] }
export function library({ head, data }: { head: Header; data: Int16Array }): Library {
    const n = head.names.length, at = (column: number, i: number) => data[column * n + i];
    const foils = head.names.map((name, i): Foil => {
        const w = Array.from({ length: 18 }, (_, c) => at(c, i) * head.foilK);
        return { name, up: w.slice(0, 8), low: w.slice(8, 16), nose: w[16], gap: w[17], turn: at(18, i) * .001 };
    });
    let from = 19 * n;
    const parts = head.layers.map(([length, k]) => { const v = Float32Array.from(data.subarray(from, from + length), (x) => x * k); from += length; return v; });
    const mean = parts.pop()!;

    const net = (x: Float32Array) => {
        for (let l = 0; l < parts.length; l += 2) {
            const w = parts[l], b = parts[l + 1], y = new Float32Array(b.length), last = l === parts.length - 2;
            for (let r = 0; r < y.length; r++) {
                let v = b[r];
                for (let i = 0, k = r * x.length; i < x.length; i++) v += w[k + i] * x[i];
                y[r] = last ? v : v / (1 + Math.exp(-v));
            }
            x = y;
        }
        return x;
    };
    /** How far a question lies from what the model was trained on. */
    const strange = (x: Float32Array) => {
        let s = 0;
        for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) s += (x[i] - mean[i]) * head.cov[i * 25 + j] * (x[j] - mean[j]);
        return s / 50;
    };

    function analyze(foil: Foil, alpha: number, re: number): Reading {
        const a = (alpha + foil.turn) * Math.PI / 180, x = new Float32Array(25);
        x.set(foil.up);
        x.set(foil.low, 8);
        x.set([foil.nose, foil.gap * 50, Math.sin(2 * a), Math.cos(a), 1 - Math.cos(a) ** 2, (Math.log(re) - 12.5) / 3.5, 0, 1, 1], 16);
        // Asked twice, the second time upside down, and averaged.
        const m = x.slice();
        for (let i = 0; i < 8; i++) { m[i] = -x[8 + i]; m[8 + i] = -x[i]; }
        m[16] = -x[16];
        m[18] = -x[18];
        const y = net(x), z = net(m), mix = (i: number, j: number, sign = 1) => (y[i] + sign * z[j]) / 2, clamp = (v: number) => Math.max(0, Math.min(1, v));
        const row = (i: number, j: number, sign = 1) => Array.from({ length: 32 }, (_, k) => mix(6 + 32 * i + k, 6 + 32 * j + k, sign));
        const theta = (t: number[], u: number[]) => t.map((v, i) => (10 ** v - .1) / (Math.abs(u[i]) * re));
        return {
            cl: mix(1, 1, -1) / 2, cd: Math.exp((mix(2, 2) - 2) * 2), cm: mix(3, 3, -1) / 20, top: clamp(mix(4, 5)), bottom: clamp(mix(5, 4)),
            trust: 1 / (1 + Math.exp(-(y[0] - strange(x) + z[0] - strange(m)) / 2)),
            thetaUp: theta(row(0, 3), row(2, 5, -1)), thetaLow: theta(row(3, 0), row(5, 2, -1)),
            hUp: row(1, 4).map((v) => 2.6 * Math.exp(v)), hLow: row(4, 1).map((v) => 2.6 * Math.exp(v)),
        };
    }
    return { foils, analyze };
}

const CHOOSE = [1, 7, 21, 35, 35, 21, 7, 1];
/** Height of the skin at a point along the chord. */
export function skin(f: Foil, x: number, up: boolean) {
    x = Math.max(0, Math.min(1, x));
    const w = up ? f.up : f.low;
    let y = f.nose * x * (1 - x) ** 8.5 + (up ? 1 : -1) * x * f.gap / 2;
    for (let i = 0; i < 8; i++) y += w[i] * Math.sqrt(x) * (1 - x) * CHOOSE[i] * x ** i * (1 - x) ** (7 - i);
    return y;
}
/** The outline as x, y, x, y: from the tail over the top to the nose, and back underneath. */
export function outline(f: Foil, side: number) {
    const p = new Float64Array(4 * side + 2);
    for (let i = 0; i <= 2 * side; i++) {
        const x = (1 + Math.cos(Math.PI * i / side)) / 2;
        p[i * 2] = x;
        p[i * 2 + 1] = skin(f, x, i <= side);
    }
    return p;
}
export function measure(f: Foil) {
    let thick = 0, camber = 0;
    for (let i = 1; i < 50; i++) {
        const u = skin(f, i / 50, true), l = skin(f, i / 50, false);
        thick = Math.max(thick, u - l);
        if (Math.abs(u + l) / 2 > Math.abs(camber)) camber = (u + l) / 2;
    }
    return { thick, camber };
}
/** The same section, thicker or thinner, and with more or less bend. */
export function reshape(f: Foil, thick: number, camber: number): Foil {
    const was = measure(f), k = thick / Math.max(.001, was.thick), bend = f.up.map((_, i) => 2.2 * Math.sqrt((i + .5) / 8));
    const one = measure({ ...f, up: bend, low: bend, nose: 0, gap: 0 }).camber, more = (camber - was.camber) / one;
    const half = f.up.map((u, i) => (u - f.low[i]) / 2 * k), mid = f.up.map((u, i) => (u + f.low[i]) / 2 + bend[i] * more);
    return { ...f, up: mid.map((m, i) => m + half[i]), low: mid.map((m, i) => m - half[i]), gap: f.gap * k };
}

/** Ideal flow round a section: a source on every panel and one swirl shared by all (Hess and Smith). It cannot stall. */
export function flow(f: Foil, side = 36) {
    const p = outline(f, side), n = 2 * side, w = n + 3, a = new Float64Array(n * w), out = new Float64Array(2);
    const tx = new Float64Array(n), ty = new Float64Array(n), long = new Float64Array(n);
    let round = 0;
    for (let j = 0; j < n; j++) {
        const dx = p[j * 2 + 2] - p[j * 2], dy = p[j * 2 + 3] - p[j * 2 + 1], l = Math.hypot(dx, dy);
        [tx[j], ty[j], long[j]] = [dx / l, dy / l, l];
        round += l;
    }
    /** What a source on panel j does at a point. A swirl does the same, turned a quarter. */
    const pull = (j: number, x: number, y: number, self: boolean) => {
        const dx = x - p[j * 2], dy = y - p[j * 2 + 1], u = dx * tx[j] + dy * ty[j], v = dy * tx[j] - dx * ty[j], l = long[j], e = u - l;
        const along = Math.log((u * u + v * v + 1e-12) / (e * e + v * v + 1e-12)) / (4 * Math.PI), off = self ? -.5 : Math.atan2(v * l, u * e + v * v) / (2 * Math.PI);
        out[0] = tx[j] * along - ty[j] * off;
        out[1] = ty[j] * along + tx[j] * off;
    };
    for (let i = 0; i < n; i++) {
        const x = (p[i * 2] + p[i * 2 + 2]) / 2, y = (p[i * 2 + 1] + p[i * 2 + 3]) / 2, nx = ty[i], ny = -tx[i];
        let g = 0;
        for (let j = 0; j < n; j++) {
            pull(j, x, y, i === j);
            a[i * w + j] = out[0] * nx + out[1] * ny;
            g += -out[1] * nx + out[0] * ny;
        }
        a[i * w + n] = -nx;
        a[i * w + n + 1] = -ny;
        a[i * w + n + 2] = -g;
    }
    for (let k = 0; k < n; k++) {
        let best = k;
        for (let i = k + 1; i < n; i++) if (Math.abs(a[i * w + k]) > Math.abs(a[best * w + k])) best = i;
        if (best !== k) for (let j = k; j < w; j++) { const t = a[k * w + j]; a[k * w + j] = a[best * w + j]; a[best * w + j] = t; }
        const d = a[k * w + k];
        for (let j = k; j < w; j++) a[k * w + j] /= d;
        for (let i = 0; i < n; i++) if (i !== k) { const q = a[i * w + k]; if (q) for (let j = k; j < w; j++) a[i * w + j] -= q * a[k * w + j]; }
    }
    const [qx, qy, qg] = [0, 1, 2].map((c) => Float64Array.from({ length: n }, (_, i) => a[i * w + n + c]));
    return {
        /** The three parts of the wind at a point: level wind, rising wind and swirl. Mix them for any angle and lift. */
        basis(x: number, y: number, into: Float32Array, at: number) {
            let ax = 1, ay = 0, bx = 0, by = 1, gx = 0, gy = 0;
            for (let j = 0; j < n; j++) {
                pull(j, x, y, false);
                const [u, v] = out;
                ax += u * qx[j]; ay += v * qx[j]; bx += u * qy[j]; by += v * qy[j]; gx += u * qg[j] - v; gy += v * qg[j] + u;
            }
            into.set([ax, ay, bx, by, gx, gy], at);
        },
        /** The wind at any point, for one angle and one lift. */
        wind(alpha: number, cl: number) {
            const wx = Math.cos(alpha * Math.PI / 180), wy = Math.sin(alpha * Math.PI / 180), wg = -cl / 2 / round, q = qx.map((v, j) => v * wx + qy[j] * wy + qg[j] * wg);
            return {
                mix: [wx, wy, wg] as const,
                at(x: number, y: number, into: Float64Array) {
                    let u = wx, v = wy;
                    for (let j = 0; j < n; j++) { pull(j, x, y, false); u += out[0] * q[j] - out[1] * wg; v += out[1] * q[j] + out[0] * wg; }
                    into[0] = u;
                    into[1] = v;
                },
            };
        },
    };
}

/** Where the air leaves the skin for good, as a part of the chord. A bubble that closes again does not count. */
export function leaves(h: number[], turbulent: number) {
    let i = h.length;
    while (i > 0 && h[i - 1] > 3) i--;
    const x = Math.max((i + .5) / h.length, turbulent < .99 ? turbulent : 0);
    return x > .94 ? null : x;
}
