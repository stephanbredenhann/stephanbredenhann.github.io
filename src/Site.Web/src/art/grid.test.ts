import { expect, test } from 'vitest';
import { convert, pack, unpack } from './grid';

const W = 120, H = 90;
/** Light on the left, dark on the right, with a bright square in the middle. */
function photo() {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { const x = i % W, y = Math.floor(i / W), v = x > 50 && x < 70 && y > 35 && y < 55 ? 255 : 220 - x * 1.6; px.set([v, v, v, 255], i * 4); }
    return px;
}
const plain = { count: 2000, contrast: 1, light: 1 };
const drawn = (t: Uint8Array) => t.reduce((n, v) => n + (v ? 1 : 0), 0);

test('a photo becomes about as many characters as asked, light where it is light', () => {
    const g = convert(photo(), W, H, plain);
    expect(Math.abs(drawn(g.tone) - 2000)).toBeLessThan(200);
    expect(g.deep).toBe(0);
    const row = 3 * g.cols;
    expect(g.tone[row + 2]).toBeGreaterThan(g.tone[row + g.cols - 3] + 60);
});

test('only the subject is drawn, and it fills the grid', () => {
    const mask = new Float32Array(W * H).map((_, i) => ((i % W - 60) ** 2 + (Math.floor(i / W) - 45) ** 2 < 900 ? 1 : 0));
    const depth = new Float32Array(W * H).map((_, i) => i % W);
    const g = convert(photo(), W, H, { ...plain, mask, depth });
    expect(g.tone[0]).toBe(0);
    expect(drawn(g.tone) / g.tone.length).toBeCloseTo(Math.PI / 4, 1);
    expect(Math.abs(drawn(g.tone) - 2000)).toBeLessThan(250);
    expect(g.deep).toBeGreaterThan(0);
    const middle = Math.floor(g.rows / 2) * g.cols;
    expect(g.depth[middle + g.cols - 3]).toBeGreaterThan(g.depth[middle + 3]);
});

test('see-through parts of a picture stay empty, and an empty picture is refused', () => {
    const px = photo();
    for (let i = 0; i < W * H; i++) if (i % W < 60) px[i * 4 + 3] = 0;
    const g = convert(px, W, H, plain);
    expect(g.cols / g.rows * 2 / 3).toBeCloseTo(60 / 90, 1);
    expect(() => convert(new Uint8ClampedArray(W * H * 4), W, H, plain)).toThrow('nothing to draw');
});

test('packing and unpacking gives the same grid', () => {
    const g = convert(photo(), W, H, plain);
    expect(unpack(pack(g))).toEqual(g);
});
