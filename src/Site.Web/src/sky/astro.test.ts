import { expect, test } from 'vitest';
import { altAz, equatorial, solarSystem } from './astro';

test('the sky matches NASA JPL Horizons for Pretoria, 22 December 2026, 18:00 UTC', () => {
    const ms = Date.UTC(2026, 11, 22, 18), s = solarSystem(ms), planet = (n: string) => s.planets.find((p) => p.name === n)!.v;
    // Azimuth, altitude, and how far off is acceptable. The Moon is close enough for its position to depend on where you stand.
    for (const [name, v, az, alt, by] of [['Sun', s.sun, 235.748, -12.847, 0.5], ['Moon', s.moon, 39.449, 23.458, 1.2], ['Venus', planet('Venus'), 200.347, -48.914, 0.6],
        ['Mars', planet('Mars'), 98.397, -42.133, 0.6], ['Jupiter', planet('Jupiter'), 90.121, -32.476, 0.6], ['Saturn', planet('Saturn'), 319.288, 56.417, 0.7]] as const) {
        const got = altAz(v, ms);
        expect(Math.abs(got.az - az), `${name} azimuth`).toBeLessThan(by);
        expect(Math.abs(got.alt - alt), `${name} altitude`).toBeLessThan(by);
    }
    expect(s.moonLit).toBeCloseTo(0.974, 1);
    const pole = altAz(equatorial(0, -90), ms);
    expect(pole.alt).toBeCloseTo(25.748, 1);
    expect(pole.az).toBeCloseTo(180, 1);
});
