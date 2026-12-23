// The Heli Sim page. The helicopter loads on its own, after everything else, and the page works without it.
import './heli.css';

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;

// ---- the weather
const look = $('.look');
for (const button of look.querySelectorAll<HTMLButtonElement>('[data-pick]')) button.addEventListener('click', () => {
    const sky = button.dataset.pick!;
    look.dataset.time = sky;
    for (const b of look.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(b === button));
    for (const img of look.querySelectorAll<HTMLImageElement>('[data-sky]')) img.classList.toggle('on', img.dataset.sky === sky);
});

// ---- the film: plays while you look at it, unless you stopped it or asked for less movement
const film = $<HTMLVideoElement>('.fpv video'), knob = $<HTMLButtonElement>('[data-film]');
let wanted = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const label = () => { knob.textContent = film.paused ? 'Play' : 'Pause'; };
film.addEventListener('play', label);
film.addEventListener('pause', label);
// A film that can't be played leaves its picture behind.
film.addEventListener('error', (e) => {
    if (!film.lastElementChild || (e.target !== film && e.target !== film.lastElementChild)) return;
    wanted = false;
    film.replaceChildren();
    film.load();
    knob.hidden = true;
}, true);
knob.addEventListener('click', () => { wanted = film.paused; if (wanted) void film.play(); else film.pause(); });
new IntersectionObserver(([e]) => { if (!e.isIntersecting) film.pause(); else if (wanted) film.play().catch(label); }, { threshold: .4 }).observe(film);

// ---- the downloads
const agent = navigator.userAgent, os = /Windows/.test(agent) ? 'windows' : /Linux/.test(agent) && !/Android/.test(agent) ? 'linux' : '';
if (os === 'windows') {
    const row = $('[data-os=windows]'), get = $<HTMLAnchorElement>('[data-get]'), from = row.querySelector<HTMLAnchorElement>('.pill')!;
    row.classList.add('yours');
    get.href = from.href;
    get.setAttribute('download', '');
    get.textContent = 'Download for Windows';
} else if (os === 'linux') $('[data-get]').textContent = 'Download for Linux';
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(button.dataset.copy!); button.textContent = 'Copied'; } catch { button.textContent = 'Select it'; }
    setTimeout(() => { button.textContent = 'Copy'; }, 1600);
});

// ---- the helicopter
const start = () => import('./flight').then((m) => m.startFlight()).catch(() => { $('.hero__still').hidden = false; for (const el of document.querySelectorAll<HTMLElement>('.stick, .hero__score')) el.hidden = true; });
if (document.readyState === 'complete') void start(); else addEventListener('load', () => void start(), { once: true });
