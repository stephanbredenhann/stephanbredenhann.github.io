// Share images: the title next to the sky over Pretoria at the moment that matters.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { chartSVG } from '../public/assets/astro.js';
import { OG_DIR, ROOT, SITE_HOST } from './config.mjs';
import { clock, esc, longDate } from './html.mjs';

const font = {
    fontFiles: ['Fraunces-SemiBold', 'PlexSans-Regular', 'PlexSans-Medium'].map((f) => join(ROOT, 'server/fonts', `${f}.ttf`)),
    loadSystemFonts: false,
    defaultFontFamily: 'IBM Plex Sans',
};
const TITLE = 'font-family="Fraunces 144pt" font-weight="600"';
const wrapSvg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">${inner}</svg>`;

function widthOf(text, size) {
    const box = new Resvg(wrapSvg(`<text x="0" y="300" ${TITLE} font-size="${size}">${esc(text)}</text>`), { font }).getBBox();
    return box?.width ?? 0;
}

function fit(text, maxWidth, maxLines) {
    for (let size = 76; ; size -= 6) {
        const lines = [''];
        for (const word of text.split(/\s+/)) {
            const line = `${lines.at(-1)} ${word}`.trim();
            if (lines.at(-1) && widthOf(line, size) > maxWidth) lines.push(word);
            else lines[lines.length - 1] = line;
        }
        if (lines.length <= maxLines || size <= 40) return { size, lines: lines.slice(0, 6) };
    }
}

const INK = { ground: '#0A111A', rim: '#3A4A60', line: '#54708F', stars: ['#CFE0F5', '#F4EEE0', '#E9C27C'], planet: '#E9C27C', moon: '#F4EEE0' };

export function shareImage({ title, ms }) {
    const key = createHash('sha1').update(`4|${title}|${Math.floor(ms / 60000)}`).digest('hex').slice(0, 16);
    const file = join(OG_DIR, `${key}.png`);
    if (existsSync(file)) return readFileSync(file);
    const { size, lines } = fit(title, 555, 4);
    const step = size * 1.08;
    const top = 292 - ((lines.length - 1) * step) / 2 + size * 0.3;
    const png = new Resvg(wrapSvg(`
        <rect width="1200" height="630" fill="#0E1621"/>
        <g transform="translate(905 315) scale(2.62)">${chartSVG(ms, { maxMag: 4.6, ink: INK })}</g>
        ${lines.map((l, i) => `<text x="64" y="${top + i * step}" ${TITLE} font-size="${size}" fill="#D9B871">${esc(l)}</text>`).join('')}
        <text x="64" y="556" font-family="IBM Plex Sans" font-weight="500" font-size="26" fill="#E6ECF4">${esc(SITE_HOST)}</text>
        <text x="64" y="590" font-family="IBM Plex Sans" font-size="21" fill="#97A6BA">Sky over Pretoria, ${esc(longDate(ms))}, ${esc(clock(ms))}</text>
    `), { font }).render().asPng();
    writeFileSync(file, png);
    return png;
}
