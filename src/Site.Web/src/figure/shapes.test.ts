import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { makeShape, readElephant, readFace, type Shape } from './shapes';

const read = (name: string) => { const file = readFileSync(new URL(name, import.meta.url)); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer; };
const face = readFace(read('./face.bin'));
const n = face.place.length / 4;

test.each<Shape>(['face', 'road', 'radar', 'voice', 'board', 'week', 'cutout', 'code', 'elephant', 'race', 'month', 'signs', 'weights', 'radio', 'wing', 'away'])('%s uses every character and stays in view', (name) => {
    const { place, normal, step } = name === 'elephant' ? readElephant(read('./elephant.bin'), n) : makeShape(name, face);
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
