import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { country, language, num, pct } from './format';

// The period and filters live in the address, so any view can be bookmarked and the back button undoes a filter.
const RANGES = [['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']];
const LABELS: Record<string, string> = { path: 'Page', channel: 'Source', referrer: 'From', country: 'Country', lang: 'Language', device: 'Device', browser: 'Browser', os: 'System', theme: 'Theme', campaign: 'Campaign', event: 'Did' };
const pretty = (k: string, v: string) => (k === 'country' ? country(v) : k === 'lang' ? language(v) : v);
const DAY = 86400000, PRETORIA = 2 * 3600000;

export function useScope() {
    const [params, setParams] = useSearchParams();
    const range = params.get('range') ?? '30';
    const midnight = Math.floor((Date.now() + PRETORIA) / DAY) * DAY - PRETORIA;
    const days = range === 'today' ? 1 : Number(range) || 30;
    const bounds = { from: new Date(midnight - (days - 1) * DAY).toISOString(), to: new Date(midnight + DAY).toISOString() };
    const query = new URLSearchParams(bounds);
    for (const k of Object.keys(LABELS)) if (params.get(k)) query.set(k, params.get(k)!);
    const set = (k: string, v: string | null) => setParams((p) => { if (v === null) p.delete(k); else p.set(k, v); return p; }, { preventScrollReset: true });
    return { params, range, bounds, query: query.toString(), set, pick: (k: string) => (r: { name: string }) => set(k, r.name) };
}

export function Head({ title, filters = true, chips = filters, children }: { title: string; filters?: boolean; chips?: boolean; children?: ReactNode }) {
    const { params, range, set } = useScope();
    useEffect(() => { document.title = title; }, [title]);
    return <div className="head">
        <h1>{title}</h1>
        <div className="filters">
            {chips && [...params].filter(([k]) => LABELS[k]).map(([k, v]) =>
                <button key={k} className="chip" type="button" aria-label={`Remove filter ${LABELS[k]} ${pretty(k, v)}`} onClick={() => set(k, null)}>{LABELS[k]}: {pretty(k, v)} &nbsp;×</button>)}
            {filters && <select aria-label="Period" value={range} onChange={(e) => set('range', e.target.value)}>{RANGES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>}
            {children}
        </div>
    </div>;
}

export function Block({ title, note, wide, extra, children }: { title: string; note?: string; wide?: boolean; extra?: ReactNode; children: ReactNode }) {
    return <section className={`block${wide ? ' wide' : ''}`}><header><h2>{title}</h2>{note && <span className="muted">{note}</span>}{extra}</header>{children}</section>;
}

export type Col<T> = [name: string, cell: (r: T) => ReactNode, className?: string];
export function Table<T>({ cols, rows, empty = 'Nothing yet in this period.' }: { cols: Col<T>[]; rows: T[]; empty?: string }) {
    if (!rows.length) return <p className="empty">{empty}</p>;
    return <div className="table"><table>
        <thead><tr>{cols.map(([name, , c], i) => <th key={i} className={c} scope="col">{name}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(([, cell, c], j) => <td key={j} className={c}>{cell(r)}</td>)}</tr>)}</tbody>
    </table></div>;
}

export const Kpi = ({ name, value, children }: { name: string; value: string; children?: ReactNode }) =>
    <div className="kpi"><dt>{name}</dt><dd><div className="kpi__value">{value}</div>{children}</dd></div>;

export function Change({ now, before, downIsGood = false }: { now: number; before: number; downIsGood?: boolean }) {
    if (!before) return <span className="kpi__delta">{now ? 'Nothing to compare with yet' : '\u00a0'}</span>;
    const d = (now - before) / before;
    if (Math.abs(d) < 0.005) return <span className="kpi__delta">Same as before</span>;
    return <span className="kpi__delta"><span className={d > 0 !== downIsGood ? 'up' : 'down'}>{d > 0 ? '▲' : '▼'} {Math.abs(d) >= 10 ? `${num(Math.abs(d) + 1)}×` : pct(Math.abs(d))}</span> vs period before</span>;
}

export const Problem = ({ error, retry }: { error: Error; retry?: () => void }) =>
    <div className="row"><p className="problem" role="alert">That did not load: {error.message}</p>{retry && <button type="button" onClick={retry}>Try again</button>}</div>;

export function useDebounced<T>(value: T, ms: number) {
    const [settled, set] = useState(value);
    useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
    return settled;
}
