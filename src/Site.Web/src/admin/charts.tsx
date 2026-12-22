import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { day, num, pointName, time } from './format';
import type { Point } from './api';

// ---- one tooltip for every chart

interface TipState { x: number; y: number; lines: ReactNode[] }
let setTip: (tip: TipState | null) => void = () => {};

export function Tip() {
    const [tip, set] = useState<TipState | null>(null);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => { setTip = set; return () => { setTip = () => {}; }; }, []);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !tip) return;
        const { offsetWidth: w, offsetHeight: h } = el;
        el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, tip.x - w / 2))}px`;
        el.style.top = `${tip.y - h - 14 < 8 ? tip.y + 18 : tip.y - h - 14}px`;
    }, [tip]);
    return tip && <div className="tip" ref={ref} role="status">{tip.lines.filter(Boolean).map((l, i) => (i ? <div key={i}>{l}</div> : <b key={i}>{l}</b>))}</div>;
}
export const hover = (...lines: ReactNode[]) => ({
    onPointerMove: (e: PointerEvent) => setTip({ x: e.clientX, y: e.clientY, lines }),
    onPointerLeave: () => setTip(null),
    onFocus: (e: FocusEvent) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ x: r.left + r.width / 2, y: r.top, lines }); },
    onBlur: () => setTip(null),
});
/** A chart that goes away takes its tooltip along. */
export const useTipCleanup = (key: unknown) => useEffect(() => () => setTip(null), [key]);

function useWidth() {
    const ref = useRef<HTMLDivElement>(null);
    const [width, set] = useState(0);
    useLayoutEffect(() => {
        const watch = new ResizeObserver(([e]) => set(Math.floor(e.contentRect.width)));
        watch.observe(ref.current!);
        return () => watch.disconnect();
    }, []);
    return [ref, width] as const;
}

function niceMax(v: number) {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 4, 5, 8, 10].map((m) => m * p).find((m) => m >= v)!;
}

/** One measure over time, with the period before it in grey behind. */
export function LineChart({ points, before, measure, bucket, label }: { points: Point[]; before: Point[]; measure: 'visitors' | 'views'; bucket: string; label: string }) {
    const [ref, W] = useWidth();
    const [at, setAt] = useState<number | null>(null);
    const H = 250, L = 42, R = 8, T = 10, B = 26, last = points.length - 1;
    const max = niceMax(Math.max(1, ...points.map((p) => p[measure]), ...before.map((p) => p[measure])));
    const x = (i: number) => L + (last < 1 ? 0 : (i / last) * (W - L - R));
    const y = (v: number) => T + (1 - v / max) * (H - T - B);
    const path = (list: Point[]) => list.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[measure]).toFixed(1)}`).join('');
    const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(W / 95))));
    const go = (i: number, box: DOMRect, cy?: number) => {
        const n = Math.max(0, Math.min(last, i)), p = points[n];
        setAt(n);
        setTip({ x: box.left + x(n), y: cy ?? box.top + y(p[measure]), lines: [`${num(p[measure])} ${label.toLowerCase()}`, pointName(p.t, bucket), before[n] && `${num(before[n][measure])} in the period before`] });
    };
    const leave = () => { setAt(null); setTip(null); };
    return <div ref={ref} style={{ minHeight: H }}>
        {W > 0 && <svg className="chart" height={H} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
            aria-label={`${label} over time, highest ${num(Math.max(0, ...points.map((p) => p[measure])))}`}
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(Math.round(((e.clientX - r.left - L) / (W - L - R)) * last), r, e.clientY); }}
            onPointerLeave={leave} onBlur={leave} onFocus={(e) => go(at ?? last, e.currentTarget.getBoundingClientRect())}
            onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); go((at ?? last) + d, e.currentTarget.getBoundingClientRect()); } }}>
            {[0, 1, 2, 3, 4].map((i) => <g key={i}><line x1={L} x2={W - R} y1={y((max / 4) * i)} y2={y((max / 4) * i)} stroke="var(--grid)" /><text x={L - 8} y={y((max / 4) * i) + 4} textAnchor="end">{num((max / 4) * i)}</text></g>)}
            {points.map((p, i) => i % every === 0 && <text key={p.t} x={x(i)} y={H - 6} textAnchor={i ? 'middle' : 'start'}>{bucket === 'hour' ? time(p.t) : day(p.t)}</text>)}
            <path d={path(before.slice(0, points.length))} fill="none" stroke="var(--before)" strokeWidth={1.5} strokeLinejoin="round" />
            <path d={`${path(points)}L${x(last)} ${y(0)}L${x(0)} ${y(0)}Z`} fill="var(--series)" opacity={0.1} />
            <path d={path(points)} fill="none" stroke="var(--series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {at !== null && points[at] && <><line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="var(--muted)" /><circle cx={x(at)} cy={y(points[at][measure])} r={5} fill="var(--series)" stroke="var(--bg)" strokeWidth={2} /></>}
        </svg>}
    </div>;
}

export interface Column { key: string; name: string; title?: string; n: number }
export function Columns({ rows, label, height = 150 }: { rows: Column[]; label: string; height?: number }) {
    const [ref, W] = useWidth();
    const B = 24, T = 6, L = 36, max = niceMax(Math.max(1, ...rows.map((r) => r.n))), slot = (W - L) / Math.max(1, rows.length), w = Math.max(1, Math.min(24, slot - 2));
    const every = Math.ceil(rows.length / Math.max(2, Math.floor(W / 80)));
    return <div ref={ref} style={{ minHeight: height }}>
        {W > 0 && <svg className="chart" height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
            {[0, max / 2, max].map((v) => { const y = T + (1 - v / max) * (height - T - B); return <g key={v}><line x1={L} x2={W} y1={y} y2={y} stroke="var(--grid)" /><text x={L - 8} y={y + 4} textAnchor="end">{num(v)}</text></g>; })}
            {rows.map((r, i) => {
                const x = L + i * slot, h = (r.n / max) * (height - T - B), rad = Math.min(4, h, w / 2);
                return <g key={r.key}>
                    {r.n > 0 && <path d={`M${x + (slot - w) / 2} ${height - B}v${-(h - rad)}q0 ${-rad} ${rad} ${-rad}h${w - 2 * rad}q${rad} 0 ${rad} ${rad}v${h - rad}z`} fill="var(--series)" />}
                    {i % every === 0 && <text x={x + slot / 2} y={height - 6} textAnchor="middle">{r.name}</text>}
                    <rect x={x} y={T} width={slot} height={height - T - B} fill="transparent" {...hover(num(r.n), r.title ?? r.name)} />
                </g>;
            })}
        </svg>}
    </div>;
}

/** Ranked bars. With `onPick`, each row filters the whole page. */
export function Bars<T>({ rows, name, value, show = num, onPick, limit = 8, detail }: {
    rows: T[]; name: (r: T) => string; value: (r: T) => number; show?: (n: number) => string; onPick?: (r: T) => void; limit?: number; detail?: (r: T) => ReactNode[];
}) {
    const [all, setAll] = useState(false);
    if (!rows.length) return <p className="empty">Nothing yet in this period.</p>;
    const max = Math.max(...rows.map(value));
    return <ul className="bars">
        {rows.slice(0, all ? undefined : limit).map((r) => {
            const inside = <><span className="bar__name" title={name(r)}>{name(r)}</span><span className="bar__n">{show(value(r))}</span><span className="bar__track" style={{ width: `${(value(r) / max) * 100}%` }} /></>;
            const tip = detail && hover(show(value(r)), ...detail(r));
            return <li key={name(r)}>{onPick ? <button className="bar" type="button" onClick={() => onPick(r)} {...tip}>{inside}</button> : <div className="bar" {...tip}>{inside}</div>}</li>;
        })}
        {rows.length > limit && !all && <li><button className="plain" type="button" onClick={() => setAll(true)}>Show all {rows.length}</button></li>}
    </ul>;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], HOURS = Array.from({ length: 24 }, (_, i) => i);
const clock = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
export function Heat({ cells }: { cells: { day: number; hour: number; n: number }[] }) {
    const at = new Map(cells.map((c) => [`${c.day}-${c.hour}`, c.n])), max = Math.max(1, ...cells.map((c) => c.n));
    const shade = (n: number): CSSProperties => ({ background: `color-mix(in srgb, var(--series) ${n ? 14 + Math.round((n / max) * 86) : 0}%, var(--surface))` });
    return <div className="heat" role="img" aria-label="Page views by weekday and hour">
        {DAYS.map((d, i) => [<span key={d}>{d}</span>, ...HOURS.map((h) => {
            const n = at.get(`${i}-${h}`) ?? 0;
            return <span key={`${d}${h}`} className="heat__cell" style={shade(n)} {...hover(`${num(n)} views`, `${d}, ${clock(h)} to ${clock(h + 1)}`)} />;
        })])}
        <span />{HOURS.map((h) => <span key={h} className="heat__hour">{h % 6 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
    </div>;
}
