import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import '../graph';
import { send } from './api';
import { block, KINDS, type GraphText, type Kind } from './graph-text';
import { useDebounced } from './ui';

const NAMES: Record<Kind, [name: string, about: string]> = {
    line: ['Line', 'How something changes over time. The first column is the time.'],
    bars: ['Bars', 'Comparing things. The first column names them.'],
    points: ['Points', 'Whether two numbers go together. A column with names in front is optional.'],
    table: ['Table', 'Just the numbers, or text, in rows.'],
};
const EXAMPLE = 'Month, Phones, Computers\nJan, 120, 340\nFeb, 180, 310\nMar, 260, 330';
const EMPTY: GraphText = { kind: 'line', title: '', unit: '', note: '', rows: '' };

export function GraphMaker({ start, onClose, onText }: { start: GraphText | null; onClose: () => void; onText: (text: string) => void }) {
    const box = useRef<HTMLDialogElement>(null), chooser = useRef<HTMLInputElement>(null);
    const [graph, setGraph] = useState(start ?? EMPTY), set = (patch: Partial<GraphText>) => setGraph((g) => ({ ...g, ...patch }));
    const empty = !graph.rows.trim(), body = useDebounced(block.write(empty ? { ...graph, rows: EXAMPLE } : graph), 200);
    useEffect(() => { box.current!.showModal(); }, []);
    // The same drawing as on the page, by the same code.
    const { data, error } = useQuery({ queryKey: ['graph', body], queryFn: () => send<{ html: string }>('render', 'POST', { body }), placeholderData: keepPreviousData, gcTime: 0 });
    const open = (file?: File) => void file?.text().then((rows) => set({ rows: rows.replace(/^\uFEFF/, '').replace(/\r/g, '').trimEnd() }));
    const line = (name: 'title' | 'unit' | 'note', label: string, hint?: string) => <label>{label}<input value={graph[name]} maxLength={200} placeholder={hint} onChange={(e) => set({ [name]: e.target.value })} /></label>;

    return <dialog ref={box} className="maker" aria-labelledby="graph-h" onClose={onClose} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.dataTransfer.files[0]) { e.preventDefault(); open(e.dataTransfer.files[0]); } }}>
        <div className="head"><h2 id="graph-h">Graph</h2><button type="button" onClick={() => box.current!.close()}>Close</button></div>
        <div className="maker__body">
            <div className={`maker__graph prose${empty ? ' is-example' : ''}`}>
                {empty && <p className="muted">An example. It becomes yours when you fill in the numbers.</p>}
                {error ? <p className="problem" role="alert">No preview: {error.message}</p> : <div dangerouslySetInnerHTML={{ __html: data?.html ?? '' }} />}
            </div>
            <div className="fields">
                <fieldset className="kinds"><legend>Kind</legend>{KINDS.map((k) => <label key={k}><input type="radio" name="kind" checked={graph.kind === k} onChange={() => set({ kind: k })} />{NAMES[k][0]}</label>)}</fieldset>
                <p className="muted">{NAMES[graph.kind][1]}</p>
                <label>Numbers, with names in the first row<textarea className="numbers" rows={8} spellCheck={false} wrap="off" placeholder={EXAMPLE} value={graph.rows} onChange={(e) => set({ rows: e.target.value })} />
                    <span className="muted">Paste straight from Excel or Google Sheets, or type with commas.</span></label>
                <button type="button" onClick={() => chooser.current!.click()}>Open a CSV file</button>
                <input ref={chooser} type="file" accept=".csv,.tsv,.txt,text/csv" hidden onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
                {line('title', 'Title')}
                {graph.kind !== 'table' && line('unit', 'Unit', 'R, %, ms, people')}
                {line('note', 'Note below it', 'Where the numbers come from')}
                <button type="button" className="primary maker__done" disabled={empty} onClick={() => { onText(block.write(graph)); onClose(); }}>{start ? 'Update the graph' : 'Put in the text'}</button>
            </div>
        </div>
    </dialog>;
}
