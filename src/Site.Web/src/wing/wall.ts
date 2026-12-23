// Every section in the library on one sheet, from thin to thick. Pick one and it goes into the tunnel.
import { type Foil, measure, outline } from './model';

export function startWall(foils: Foil[], choose: (f: Foil) => void) {
    const wall = document.querySelector<HTMLElement>('.wall')!, canvas = wall.querySelector('canvas')!, tag = wall.querySelector<HTMLElement>('.wall__tag')!, find = document.querySelector<HTMLInputElement>('[data-find]')!, count = document.querySelector('[data-count]')!;
    const g = canvas.getContext('2d')!, sort = () => foils.map((f) => ({ f, ...measure(f), shape: outline(f, 14), key: f.name.toLowerCase().replace(/[\s-]+/g, '') })).sort((a, b) => a.thick - b.thick);
    let all: ReturnType<typeof sort> = [], cols = 1, cw = 40, ch = 20, over = -1, hits = new Set<number>(), asked = '';

    function layout() {
        const w = wall.clientWidth, dpr = Math.min(2, devicePixelRatio);
        cols = Math.max(12, Math.min(38, Math.round(w / 34)));
        cw = w / cols;
        ch = cw * .56;
        const h = Math.ceil(foils.length / cols) * ch;
        canvas.style.height = `${h}px`;
        if (!all.length) return;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw();
    }
    function draw() {
        g.clearRect(0, 0, canvas.width, canvas.height);
        for (const pass of [0, 1]) {
            g.beginPath();
            all.forEach((a, i) => { if (hits.has(i) === !!pass) trace(i, a.shape); });
            g.fillStyle = pass ? '#c93f00' : asked ? 'rgb(38 37 30 / .16)' : '#26251e';
            g.fill();
        }
        if (over >= 0) {
            g.fillStyle = '#e6e5e0';
            g.fillRect(over % cols * cw, Math.floor(over / cols) * ch, cw, ch);
            g.beginPath();
            trace(over, all[over].shape);
            g.fillStyle = '#c93f00';
            g.fill();
        }
    }
    function trace(i: number, p: Float64Array) {
        const k = cw * .8, x = i % cols * cw + cw * .1, y = (Math.floor(i / cols) + .5) * ch + all[i].camber * k * .5;
        for (let j = 0; j < p.length; j += 2) if (j) g.lineTo(x + p[j] * k, y - p[j + 1] * k); else g.moveTo(x + p[j] * k, y - p[j + 1] * k);
        g.closePath();
    }
    const at = (e: MouseEvent) => {
        const r = canvas.getBoundingClientRect(), i = Math.floor((e.clientY - r.top) / ch) * cols + Math.floor((e.clientX - r.left) / cw);
        return i >= 0 && i < all.length ? i : -1;
    };
    function point(i: number) {
        if (i === over) return;
        over = i;
        tag.hidden = i < 0;
        if (i >= 0) {
            const a = all[i], x = (i % cols + .5) * cw, y = Math.floor(i / cols) * ch;
            tag.replaceChildren(Object.assign(document.createElement('b'), { textContent: a.f.name }), `${(a.thick * 100).toFixed(1)}% thick, ${(a.camber * 100).toFixed(1)}% camber`);
            tag.style.left = `${Math.max(0, Math.min(wall.clientWidth - tag.offsetWidth, x - tag.offsetWidth / 2))}px`;
            tag.style.top = `${y - tag.offsetHeight - 6}px`;
        }
        draw();
    }
    canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') point(at(e)); });
    canvas.addEventListener('pointerleave', () => point(-1));
    canvas.addEventListener('click', (e) => { const i = at(e); if (i >= 0) { point(-1); go(i); } });
    function go(i: number) {
        window.pulse?.('Airfoil picked', all[i].f.name);
        choose(all[i].f);
    }
    find.addEventListener('input', () => {
        asked = find.value.toLowerCase().replace(/[\s-]+/g, '');
        hits = new Set(asked ? all.flatMap((a, i) => a.key.includes(asked) ? [i] : []) : []);
        count.textContent = `${(asked ? hits.size : all.length).toLocaleString('en-US')} of ${all.length.toLocaleString('en-US')} sections`;
        draw();
    });
    find.form!.addEventListener('submit', (e) => {
        e.preventDefault();
        const best = [...hits].sort((a, b) => all[a].key.length - all[b].key.length)[0];
        if (best !== undefined) go(best);
    });
    new ResizeObserver(layout).observe(wall);
    // Measuring 1,682 outlines takes a moment, so not while the page is still opening.
    new IntersectionObserver(([e], me) => { if (e.isIntersecting) { me.disconnect(); all = sort(); layout(); } }, { rootMargin: '500px' }).observe(wall);
}
