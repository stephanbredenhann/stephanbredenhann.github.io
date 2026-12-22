import test from 'node:test';
import assert from 'node:assert/strict';
import { altAz, equatorial, solarSystem } from '../../public/assets/astro.js';

test('the sky matches NASA JPL Horizons for Pretoria, 22 December 2026, 18:00 UTC', () => {
    const ms = Date.UTC(2026, 11, 22, 18), s = solarSystem(ms), planet = (n) => s.planets.find((p) => p.name === n).v;
    // Azimuth, altitude, and how far off is acceptable. The Moon is close enough for its position to depend on where you stand.
    for (const [name, v, az, alt, by] of [['Sun', s.sun, 235.748, -12.847, 0.5], ['Moon', s.moon, 39.449, 23.458, 1.2], ['Venus', planet('Venus'), 200.347, -48.914, 0.6], ['Mars', planet('Mars'), 98.397, -42.133, 0.6], ['Jupiter', planet('Jupiter'), 90.121, -32.476, 0.6], ['Saturn', planet('Saturn'), 319.288, 56.417, 0.7]]) {
        const got = altAz(v, ms); assert.ok(Math.abs(got.az - az) < by && Math.abs(got.alt - alt) < by, `${name}: ${got.az.toFixed(2)}, ${got.alt.toFixed(2)}`);
    }
    assert.ok(Math.abs(s.moonLit - 0.974) < 0.01);
    const pole = altAz(equatorial(0, -90), ms); assert.ok(Math.abs(pole.alt - 25.748) < 0.01 && Math.abs(pole.az - 180) < 0.01);
});
