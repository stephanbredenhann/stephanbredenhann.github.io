import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, type Named } from './api';
import { Bars } from './charts';
import { num } from './format';
import { Block, Head, Problem, useScope } from './ui';

interface Point { section: string; x: number; y: number }
interface ClickData { points: Point[]; labels: (Named & { section: string })[]; idle: number; pages: Named[] }

/** The real page in a frame, with every click drawn where it landed. */
export function ClickMap() {
    const { params, bounds, set } = useScope();
    const path = params.get('path') ?? '/', device = params.get('device') ?? 'Computer';
    const query = new URLSearchParams({ ...bounds, path, device }).toString();
    const { data, error, refetch } = useQuery({ queryKey: ['clicks', query], queryFn: () => api<ClickData>(`clicks?${query}`), placeholderData: keepPreviousData });
    return <>
        <Head title="Click map" chips={false} />
        {error ? <Problem error={error} retry={() => void refetch()} /> : data && <>
            <div className="row" style={{ marginBottom: '1.25rem' }}>
                <select aria-label="Page" style={{ width: 'auto', maxWidth: '100%' }} value={path} onChange={(e) => set('path', e.target.value)}>{[...new Set([path, ...data.pages.map((p) => p.name)])].map((p) => <option key={p}>{p}</option>)}</select>
                <span className="switch">{['Computer', 'Phone', 'Tablet'].map((d) => <button key={d} type="button" aria-pressed={d === device} onClick={() => set('device', d)}>{d}</button>)}</span>
                <span className="muted">{num(data.points.length)} clicks, {num(data.idle)} on nothing clickable</span>
            </div>
            <div className="split">
                <Preview key={`${path} ${device}`} path={path} device={device} points={data.points} />
                <Block title="Most clicked"><Bars rows={data.labels} limit={20} name={(l) => `${l.name}, in ${l.section}`} value={(l) => l.n} /></Block>
            </div>
        </>}
    </>;
}

/** The page keeps the size of a real window, so it looks as it did to visitors. The clicks scroll on top, the page follows. */
function Preview({ path, device, points }: { path: string; device: string; points: Point[] }) {
    const [wide, high] = device === 'Phone' ? [390, 760] : device === 'Tablet' ? [820, 1000] : [1280, 800];
    const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const [full, setFull] = useState(0), [k, setK] = useState(0);

    async function loaded() {
        const doc = frame.current?.contentDocument;
        if (!doc) return;
        doc.head.append(Object.assign(doc.createElement('style'), { textContent: 'html{overflow:hidden;scroll-behavior:auto!important}' }));
        // Pictures that load late would push everything below them down after the clicks are drawn.
        for (const img of doc.images) img.loading = 'eager';
        await Promise.all([doc.fonts?.ready, ...[...doc.images].map((i) => i.decode().catch(() => {}))]);
        setFull(Math.min(16000, doc.documentElement.scrollHeight));
    }
    useEffect(() => {
        const watch = new ResizeObserver(([e]) => setK(Math.min(1, e.contentRect.width / wide)));
        watch.observe(box.current!.parentElement!);
        return () => watch.disconnect();
    }, [wide]);
    useEffect(() => {
        const doc = frame.current?.contentDocument;
        if (full && doc) heat(canvas.current!, doc, points, k, wide, full);
    }, [full, points, k, wide]);

    return <div><div className="map" ref={box} style={{ width: wide * k, height: high * k }}>
        <iframe ref={frame} src={path} title={`Preview of ${path}`} tabIndex={-1} width={wide} height={high} style={{ transform: `scale(${k})` }} onLoad={() => void loaded()} />
        <div className="map__scroll" tabIndex={0} role="group" aria-label="Clicks on the page, scrollable" onScroll={(e) => frame.current?.contentWindow?.scrollTo({ top: e.currentTarget.scrollTop / k, behavior: 'instant' })}><canvas ref={canvas} /></div>
    </div></div>;
}

function heat(canvas: HTMLCanvasElement, doc: Document, points: Point[], k: number, wide: number, full: number) {
    const W = canvas.width = Math.round(wide * k), H = canvas.height = Math.round(full * k), r = 24;
    if (!W || !H) return;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    const dot = g.createRadialGradient(0, 0, 0, 0, 0, r);
    dot.addColorStop(0, 'rgba(0,0,0,.42)'); dot.addColorStop(.5, 'rgba(0,0,0,.18)'); dot.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = dot;
    const down = doc.defaultView?.scrollY ?? 0;
    const places = new Map<string, DOMRect | undefined>([['body', doc.body.getBoundingClientRect()]]);
    for (const el of doc.querySelectorAll<HTMLElement>('section[id], [data-section]')) places.set(el.dataset.section || el.id, el.getBoundingClientRect());
    for (const p of points) {
        const b = places.get(p.section);
        if (!b) continue;
        g.setTransform(1, 0, 0, 1, (b.left + (p.x / 1000) * b.width) * k, (b.top + down + (p.y / 1000) * b.height) * k);
        g.fillRect(-r, -r, 2 * r, 2 * r);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Density becomes colour: pale gold where a few clicks land, bright where many do.
    const img = g.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (!a) continue;
        const t = Math.min(1, a / 220);
        d[i] = 255; d[i + 1] = Math.round(214 - 130 * t); d[i + 2] = Math.round(120 - 80 * t); d[i + 3] = Math.min(215, a * 1.25);
    }
    g.putImageData(img, 0, 0);
}
