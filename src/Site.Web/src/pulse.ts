// First-party, cookieless page statistics. What is measured, and the off switch, are described at /privacy.
export {};
declare global { interface Window { pulse?: (name: string, detail?: unknown) => void } }

type Mark = [name: string, detail: string | null];
type Click = [section: string, x: number, y: number, label: string | null];
interface View { v: string; d: number; s: number; x: Record<string, number>; m: Record<string, number>; e: Mark[]; c: Click[] }

(() => {
    let off = false;
    try { off = localStorage.getItem('sb-no-stats') === '1'; } catch {}
    // Frames are the admin's click-map preview, not visits.
    if (off || navigator.webdriver || window.top !== window.self) return;

    const path = location.pathname;
    const params = new URLSearchParams(location.search);
    const isTool = !document.querySelector('[data-site]');
    let state!: View, lastInput = Date.now(), lastTick = Date.now(), lastSent = '';

    function fresh() {
        const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
        state = { v: id, d: 0, s: 0, x: {}, m: {}, e: [], c: [] };
        lastSent = '';
    }

    function send(leaving = false) {
        const steady = JSON.stringify([Math.round(state.d / 5000), state.s, state.m]);
        if (!leaving && steady === lastSent && !state.e.length && !state.c.length) return;
        lastSent = steady;
        const body = JSON.stringify({
            ...state,
            p: path,
            r: document.referrer,
            q: { s: params.get('utm_source') ?? params.get('ref'), m: params.get('utm_medium'), c: params.get('utm_campaign') },
            l: navigator.language,
            z: Intl.DateTimeFormat().resolvedOptions().timeZone,
            w: screen.width,
            t: document.documentElement.dataset.theme,
        });
        state.e = [];
        state.c = [];
        if (!(leaving && navigator.sendBeacon?.('/api/pulse', body))) {
            fetch('/api/pulse', { method: 'POST', body, keepalive: true }).catch(() => {});
        }
    }

    const event = (name: string, detail?: unknown) => {
        if (state.e.length < 30) state.e.push([name, detail == null ? null : String(detail).slice(0, 200)]);
    };
    window.pulse = event;
    fresh();

    const sections = () => document.querySelectorAll<HTMLElement>('main section[id], [data-section]');
    const nameOf = (el: HTMLElement) => el.dataset.section || el.id;

    setInterval(() => {
        const now = Date.now(), gap = Math.min(2000, now - lastTick);
        lastTick = now;
        if (document.hidden || now - lastInput > 30000) return;
        state.d += gap;
        const middle = innerHeight / 2;
        for (const el of sections()) {
            const r = el.getBoundingClientRect();
            if (r.top <= middle && r.bottom > middle) {
                state.x[nameOf(el)] = (state.x[nameOf(el)] ?? 0) + gap;
                break;
            }
        }
    }, 1000);

    function measureScroll() {
        const full = document.documentElement.scrollHeight;
        state.s = Math.max(state.s, Math.min(100, Math.round(((scrollY + innerHeight) / full) * 100)));
    }
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchstart']) {
        addEventListener(type, () => { lastInput = Date.now(); }, { passive: true, capture: true });
    }
    addEventListener('scroll', measureScroll, { passive: true });

    const labelOf = (el: Element) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);

    addEventListener('click', (e) => {
        if (!e.isTrusted || !(e.target instanceof Element)) return;
        const control = e.target.closest<HTMLElement>('a, button, summary, [role=button]');
        const box = e.target.closest<HTMLElement>('main section[id], [data-section]') ?? document.body;
        const r = box.getBoundingClientRect();
        if (state.c.length < 60) {
            state.c.push([box === document.body ? 'body' : nameOf(box), Math.round(((e.clientX - r.left) / r.width) * 1000),
                Math.round(((e.clientY - r.top) / r.height) * 1000), control ? labelOf(control) : null]);
        }
        if (!control) return;
        const link = control instanceof HTMLAnchorElement ? control : null;
        const href = link?.getAttribute('href') ?? '';
        if (control.hasAttribute('download') || href.startsWith('blob:')) event('Download', labelOf(control));
        else if (/\.pdf$/i.test(link?.pathname ?? '')) event('CV opened');
        else if (href.startsWith('mailto:')) event('Email clicked');
        else if (href.startsWith('tel:')) event('Phone clicked');
        else if (link?.host && link.host !== location.host) event('Left for another site', link.host + link.pathname);
        else if (control.matches('[data-theme-toggle]')) event('Theme switched', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
        else if (isTool && control.tagName === 'BUTTON') event('Tool used', labelOf(control));
        if (link && link.target !== '_blank') send(true);
    }, true);

    let errors = 0;
    const failed = (message: string, where?: string) => { if (errors++ < 5) event('Script error', `${message} ${where ?? ''}`.trim()); };
    addEventListener('error', (e) => e.message && failed(e.message, e.filename ? `${new URL(e.filename, location.href).pathname}:${e.lineno}` : undefined));
    addEventListener('unhandledrejection', (e) => failed(e.reason?.message ?? String(e.reason)));

    // An article counts as read when its end was reached after a believable amount of time.
    const end = document.querySelector<HTMLElement>('[data-read-seconds]');
    if (end) {
        const seen = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            const need = Number(end.dataset.readSeconds) * 350;
            const check = setInterval(() => {
                if (state.d < need) return;
                clearInterval(check);
                event('Finished reading');
            }, 1000);
            seen.disconnect();
        });
        seen.observe(end);
    }

    // The DOM types do not know these entry fields yet.
    type Entry = PerformanceEntry & { value: number; hadRecentInput: boolean; interactionId: number };
    const watch = (type: string, fn: (e: Entry) => void, options?: object) => {
        try { new PerformanceObserver((l) => (l.getEntries() as Entry[]).forEach(fn)).observe({ type, buffered: true, ...options }); } catch {}
    };
    watch('largest-contentful-paint', (e) => { state.m.lcp = Math.round(e.startTime); });
    watch('paint', (e) => { if (e.name === 'first-contentful-paint') state.m.fcp = Math.round(e.startTime); });
    watch('layout-shift', (e) => { if (!e.hadRecentInput) state.m.cls = +((state.m.cls ?? 0) + e.value).toFixed(4); });
    watch('event', (e) => { if (e.interactionId) state.m.inp = Math.max(state.m.inp ?? 0, Math.round(e.duration)); }, { durationThreshold: 40 });
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav) state.m.ttfb = Math.round(nav.responseStart);

    const begin = () => {
        measureScroll();
        send();
    };
    if (document.readyState === 'complete') begin();
    else addEventListener('load', begin);
    setInterval(() => { if (!document.hidden && Date.now() - lastInput < 60000) send(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) send(true); });
    addEventListener('pagehide', () => send(true));
    // Back button restores the page from memory: that is a new view.
    addEventListener('pageshow', (e) => { if (e.persisted) { fresh(); begin(); } });
})();
