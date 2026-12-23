import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import reference from './reference.json';
import { flow, type Header, library, measure, open, outline, reshape } from './model';

const bytes = gunzipSync(readFileSync(new URL('../../public/wing-profiler/tunnel.bin', import.meta.url)));
const lib = library(open<Header>(new Uint8Array(bytes).buffer));
const find = (start: string) => lib.foils.find((f) => f.name.startsWith(start))!;

test('the library is complete and every section has a drawable outline', () => {
    expect(lib.foils).toHaveLength(1682);
    for (const f of lib.foils) expect(outline(f, 20).every((v) => Math.abs(v) < 1.1), f.name).toBe(true);
});

test('readings match the app', () => {
    for (const r of reference) {
        const got = lib.analyze(find(r.name.replace(/ AIRFOIL$/, '')), r.alpha, r.re), name = `${r.name} at ${r.alpha}, ${r.re}`;
        for (const [a, b] of [[got.cl, r.CL], [got.cm, r.CM], [got.top, r.XtrTop], [got.bottom, r.XtrBottom], [got.trust, r.Confidence]]) expect(Math.abs(a - b), name).toBeLessThan(.006);
        expect(Math.abs(got.cd / r.CD - 1), name).toBeLessThan(.01);
        expect(Math.abs(got.hUp[5] / r.H5 - 1), name).toBeLessThan(.02);
    }
});

test('a new thickness and camber are met', () => {
    const now = measure(reshape(find('SD7037'), .15, .05));
    expect(now.thick).toBeCloseTo(.15, 3);
    expect(now.camber).toBeCloseTo(.05, 2);
});

test('the wind follows the skin and calms down far away', () => {
    const f = find('SD7037'), w = flow(f).wind(4, .8), v = new Float64Array(2), p = outline(f, 36);
    for (const i of [10, 20, 50, 60]) {
        const dx = p[i * 2 + 2] - p[i * 2], dy = p[i * 2 + 3] - p[i * 2 + 1], l = Math.hypot(dx, dy);
        w.at((p[i * 2] + p[i * 2 + 2]) / 2 + dy / l * .002, (p[i * 2 + 1] + p[i * 2 + 3]) / 2 - dx / l * .002, v);
        expect(Math.abs(v[0] * dy / l - v[1] * dx / l), `panel ${i}`).toBeLessThan(.08);
    }
    w.at(-60, 5, v);
    expect(Math.hypot(...v)).toBeCloseTo(1, 1);
});
