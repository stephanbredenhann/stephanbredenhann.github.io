import './site.css';
import './pulse';

const root = document.documentElement;
const store = {
    get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } },
    set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: it lasts until the page closes */ } },
};

const tint = () => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.dataset.theme === 'light' ? '#D5E2F1' : '#0A1220');
document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    store.set('sb-theme', root.dataset.theme);
    tint();
});
tint();

const canvas = document.querySelector<HTMLCanvasElement>('[data-sky]');
if (canvas) void import('./sky/sky').then((m) => m.startSky(canvas));

const code = document.querySelectorAll<HTMLElement>('.prose pre code[class*="language-"]');
if (code.length) void import('highlight.js/lib/common').then((m) => code.forEach((el) => m.default.highlightElement(el)));

const stats = document.querySelector<HTMLButtonElement>('[data-stats-switch]');
if (stats) {
    const show = () => { stats.textContent = store.get('sb-no-stats') === '1' ? 'Start counting my visits again' : 'Stop counting my visits'; };
    stats.addEventListener('click', () => { store.set('sb-no-stats', store.get('sb-no-stats') === '1' ? '0' : '1'); show(); });
    show();
}
