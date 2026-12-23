// One real sheet of ribs, cut again from the G-code the app wrote for it.
interface Head { unit: number; width: number; height: number; minutes: number; moves: number; runs: number[]; rings: number[]; ringsOf: number[] }

export function startCut({ head, data }: { head: Head; data: Int16Array }) {
    const box = document.querySelector<HTMLElement>('.cut__view')!, near = box.querySelector<HTMLCanvasElement>('canvas')!, far = document.querySelector<HTMLCanvasElement>('.cut__sheet')!;
    const time = document.querySelector<HTMLInputElement>('[data-replay]')!, play = document.querySelector<HTMLButtonElement>('[data-play]')!, clock = document.querySelector('[data-clock]')!;
    const g = near.getContext('2d')!, s = far.getContext('2d')!, k = head.unit;

    // Kind of each move: 0 with the beam off, 1 marking, 2 cutting.
    const x: number[] = [], y: number[] = [], kind: number[] = [], when: number[] = [];
    let at = 0, t = 0;
    for (let r = 0; r < head.runs.length; r += 2) for (let i = 0; i < head.runs[r + 1]; i++, at += 2) {
        const px = data[at] * k, py = data[at + 1] * k, what = i ? head.runs[r] : -1;
        if (i) t += Math.hypot(px - x[x.length - 1], py - y[y.length - 1]) / [6000, 2000, 600][what];
        x.push(px); y.push(py); kind.push(what); when.push(t);
    }
    const total = t, wood: Path2D[] = [];
    let ring = 0;
    for (const n of head.ringsOf) {
        const p = new Path2D();
        for (let j = 0; j < n; j++, ring++) {
            for (let i = 0; i < head.rings[ring]; i++, at += 2) if (i) p.lineTo(data[at] * k, head.height - data[at + 1] * k); else p.moveTo(data[at] * k, head.height - data[at + 1] * k);
            p.closePath();
        }
        wood.push(p);
    }

    let now = 0, eye = x[0], dpr = 1, wanted = !matchMedia('(prefers-reduced-motion: reduce)').matches, seen = false, running = false, last = 0;
    const upTo = () => { let a = 0, b = when.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (when[m] <= now) a = m; else b = m - 1; } return a; };
    function tip(i: number): [number, number] {
        const j = Math.min(i + 1, x.length - 1), span = when[j] - when[i], f = span > 0 ? (now - when[i]) / span : 0;
        return [x[i] + (x[j] - x[i]) * f, y[i] + (y[j] - y[i]) * f];
    }
    function paint(c: CanvasRenderingContext2D, w: number, h: number, scale: number, left: number, until: number, thin: number) {
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        const pad = (h - head.height * scale) / 2;
        c.setTransform(dpr * scale, 0, 0, dpr * scale, -left * scale * dpr, pad * dpr);
        c.fillStyle = '#f2f1ed';
        c.fillRect(0, 0, head.width, head.height);
        c.lineWidth = 1 / scale;
        c.strokeStyle = '#cdcdc9';
        c.strokeRect(0, 0, head.width, head.height);
        c.fillStyle = 'rgb(192 133 50 / .25)';
        for (const p of wood) c.fill(p, 'evenodd');
        const [hx, hy] = tip(until);
        for (const [what, colour] of [[1, '#1f8a65'], [2, '#26251e']] as const) {
            c.beginPath();
            for (let i = 1; i <= until; i++) if (kind[i] === what) { if (kind[i - 1] !== what) c.moveTo(x[i - 1], head.height - y[i - 1]); c.lineTo(x[i], head.height - y[i]); }
            if (kind[until + 1] === what) { if (kind[until] !== what) c.moveTo(x[until], head.height - y[until]); c.lineTo(hx, head.height - hy); }
            c.strokeStyle = colour;
            c.lineWidth = thin / scale;
            c.lineJoin = 'round';
            c.stroke();
        }
        if (now < total) {
            c.beginPath();
            c.arc(hx, head.height - hy, (thin > 1 ? 5 : 3) / scale, 0, 7);
            c.fillStyle = '#f54e00';
            c.fill();
        }
        return hx;
    }
    function draw(jump = false, dt = 0) {
        const i = upTo(), w = box.clientWidth, h = box.clientHeight, scale = h / (head.height * 1.12), half = w / scale / 2, [hx] = tip(i);
        eye = jump ? hx : eye + (hx - eye) * Math.min(1, dt * 2.2);
        paint(g, w, h, scale, w / scale > head.width ? -(w / scale - head.width) / 2 : Math.max(-6, Math.min(head.width + 6 - 2 * half, eye - half)), i, 1.8);
        const fw = far.clientWidth, fs = (fw - 2) / head.width;
        paint(s, fw, far.clientHeight, fs, -1 / fs, i, .7);
        const text = (q: number) => { const all = Math.round(q / total * head.minutes * 60); return `${Math.floor(all / 60)} min ${String(all % 60).padStart(2, '0')} s`; };
        clock.textContent = `${text(now)} of ${text(total)}, move ${Math.min(head.moves, Math.round(i / (x.length - 1) * head.moves)).toLocaleString('en-US')} of ${head.moves.toLocaleString('en-US')}`;
        time.value = String(now / total * 1000);
        time.setAttribute('aria-valuetext', text(now));
    }
    function size() {
        dpr = Math.min(2, devicePixelRatio);
        near.width = box.clientWidth * dpr;
        near.height = box.clientHeight * dpr;
        far.style.height = `${far.clientWidth * head.height / head.width + 2}px`;
        far.width = far.clientWidth * dpr;
        far.height = far.clientHeight * dpr;
        draw(true);
    }
    const name = () => { play.textContent = wanted ? 'Pause' : now >= total ? 'Cut it again' : 'Play'; };
    function frame(stamp: number) {
        if (!seen || !wanted || document.hidden) { running = false; return; }
        const dt = Math.min(.05, (stamp - last) / 1000);
        last = stamp;
        now = Math.min(total, now + dt * total / 48);
        if (now >= total) { wanted = false; name(); }
        draw(false, dt);
        requestAnimationFrame(frame);
    }
    const wake = () => { if (running || !seen || !wanted || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); };
    play.addEventListener('click', () => { wanted = !wanted; if (wanted && now >= total) now = 0; name(); wake(); });
    time.addEventListener('input', () => { wanted = false; now = +time.value / 1000 * total; name(); draw(true); });
    new ResizeObserver(size).observe(box);
    size();
    name();
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }, { threshold: .3 }).observe(box);
    document.addEventListener('visibilitychange', wake);
}
