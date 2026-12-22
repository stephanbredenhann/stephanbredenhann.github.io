import './site.css';
import './pulse';

const root = document.documentElement;
const store = {
    get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } },
    set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: it lasts until the page closes */ } },
};

const tint = () => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.dataset.theme === 'light' ? '#ffffff' : '#000000');
document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    store.set('sb-theme', root.dataset.theme);
    tint();
});
tint();

// Without WebGL the page is simply text.
const canvas = document.querySelector<HTMLCanvasElement>('[data-figure]');
if (canvas) import('./figure/figure').then((m) => m.startFigure(canvas)).catch(() => canvas.remove());

const pieces = document.querySelectorAll<HTMLImageElement>('img[data-art]');
if (pieces.length) import('./art/show').then((m) => pieces.forEach(m.bring)).catch(() => pieces.forEach((p) => p.classList.add('is-plain')));

if (document.querySelector('.graph__plot')) void import('./graph');

// The menu is a full screen on a phone; choosing something closes it.
document.querySelectorAll<HTMLElement>('#menu a').forEach((a) => a.addEventListener('click', () => { if (a.closest('#menu:popover-open')) a.closest<HTMLElement>('#menu')!.hidePopover(); }));

// Asking for access answers in place. Without this script the form opens a page that says the same.
// The form opens below the fold on a phone.
document.querySelectorAll<HTMLDetailsElement>('.ask-for').forEach((d) => d.addEventListener('toggle', () => { if (d.open) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }));
document.querySelectorAll<HTMLFormElement>('[data-ask]').forEach((form) => form.addEventListener('submit', (e) => {
    e.preventDefault();
    const button = form.querySelector('button')!, label = button.textContent;
    const say = (text: string) => {
        const p = form.querySelector<HTMLElement>('.ask__problem') ?? Object.assign(document.createElement('p'), { className: 'ask__problem' });
        p.setAttribute('role', 'alert');
        p.textContent = text;
        button.before(p);
    };
    button.disabled = true;
    button.textContent = 'Sending…';
    void fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(new FormData(form) as unknown as Record<string, string>) })
        .then(async (r) => (r.headers.get('content-type')?.includes('json') ? (await r.json()) as { ok: boolean; message: string } : { ok: false, message: await r.text() }))
        .catch(() => ({ ok: false, message: 'That did not go through. Check your connection and send it again.' }))
        .then(({ ok, message }) => {
            button.disabled = false;
            button.textContent = label;
            if (!ok) { say(message || 'That did not go through. Try again in a while.'); return; }
            window.pulse?.('Access requested', form.closest('section')?.id);
            const done = Object.assign(document.createElement('p'), { className: 'ask__done', textContent: message, tabIndex: -1 });
            done.setAttribute('role', 'status');
            form.replaceWith(done);
            done.focus({ preventScroll: true });
        });
}));

// The DNS lookup is an ordinary form; this only shows that it is busy, and copies.
const find = document.querySelector<HTMLFormElement>('[data-find]');
if (find) {
    const button = find.querySelector('button')!, label = button.textContent;
    find.addEventListener('submit', () => { button.textContent = button.dataset.wait!; window.pulse?.('Tool used', 'Look up'); });
    addEventListener('pageshow', () => { button.textContent = label; });
}
// Certificate logs take their time, so the subdomains follow after the rest of the page.
const names = document.querySelector<HTMLElement>('[data-subdomains]');
if (names) {
    void fetch(names.dataset.subdomains!).then((r) => (r.ok ? r.text() : Promise.reject(new Error()))).then((html) => {
        names.innerHTML = html;
        const count = names.querySelector<HTMLElement>('[data-count]')?.dataset.count;
        if (count) document.querySelector('[data-names-count]')!.textContent = count;
    }).catch(() => { names.innerHTML = '<p role="status">The certificate logs did not answer. Look again in a minute.</p>'; }).finally(() => names.removeAttribute('aria-busy'));
}
document.querySelectorAll<HTMLButtonElement>('[data-copy], [data-copy-link]').forEach((button) => {
    if (!navigator.clipboard) return;
    const label = button.textContent;
    button.hidden = false;
    button.addEventListener('click', () => void navigator.clipboard.writeText(button.dataset.copy ? document.querySelector(button.dataset.copy)!.textContent! : location.href).then(() => {
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = label; }, 1600);
    }));
});

const code = document.querySelectorAll<HTMLElement>('.prose pre code[class*="language-"]');
if (code.length) void import('highlight.js/lib/common').then((m) => code.forEach((el) => m.default.highlightElement(el)));

const stats = document.querySelector<HTMLButtonElement>('[data-stats-switch]');
if (stats) {
    const show = () => { stats.textContent = store.get('sb-no-stats') === '1' ? 'Start counting my visits again' : 'Stop counting my visits'; };
    stats.addEventListener('click', () => { store.set('sb-no-stats', store.get('sb-no-stats') === '1' ? '0' : '1'); show(); });
    show();
}
