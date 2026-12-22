import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { makeShape, readFace, type Shape } from './shapes';

const file = readFileSync(new URL('./face.bin', import.meta.url));
const face = readFace(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const n = face.place.length / 4;

test.each<Shape>(['face', 'road', 'radar', 'voice', 'board', 'week', 'cutout', 'code', 'away'])('%s uses every character and stays in view', (name) => {
    const { place, normal, step } = makeShape(name, face);
    expect(place.length).toBe(n * 4);
    expect(normal.length).toBe(n * 4);
    expect(step).toBeGreaterThan(0);
    let shown = 0;
    for (let i = 0; i < n; i++) {
        const [x, y, z, tone] = place.subarray(i * 4, i * 4 + 4), there = normal[i * 4 + 3];
        expect(Number.isFinite(x + y + z + tone)).toBe(true);
        if (there <= 0) continue;
        shown++;
        expect(Math.hypot(x, y, z)).toBeLessThan(.95);
        expect(tone).toBeGreaterThanOrEqual(0);
        expect(tone).toBeLessThanOrEqual(1);
    }
    if (name === 'away') expect(shown).toBe(0);
    else expect(shown / n).toBeGreaterThan(.7);
});
