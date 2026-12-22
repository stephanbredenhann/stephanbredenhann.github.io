import { useEffect, useRef, useState } from 'react';
import { convert, pack, unpack, type Grid } from '../art/grid';
import type { Ask, Job, Tell } from '../art/models.worker';
import { play } from '../art/show';
import { api } from './api';
import { num } from './format';

/** A picture in the text that is being turned into art, or nothing to start from. */
export interface Start { file?: Blob; alt?: string }
interface Settings { count: number; contrast: number; light: number; mask: boolean; depth: boolean }
const DEFAULTS: Settings = { count: 9000, contrast: 1, light: 1, mask: false, depth: false };
const NAMES: Record<Job, string> = { mask: 'Cutting out the subject', depth: 'Working out the depth' };

let worker: Worker | undefined, asked = 0;
function ask(job: Job, pixels: ImageData, progress: (k: number) => void) {
    worker ??= new Worker(new URL('../art/models.worker.ts', import.meta.url), { type: 'module' });
    const at = worker, id = ++asked;
    return new Promise<Float32Array>((done, fail) => {
        const stop = () => { at.removeEventListener('message', hear); at.removeEventListener('error', broke); };
        const hear = ({ data }: MessageEvent<Tell>) => {
            if (data.id !== id) return;
            if ('loaded' in data) return progress(data.loaded);
            stop();
            if ('map' in data) done(data.map); else fail(new Error(data.error));
        };
        const broke = () => { stop(); worker = undefined; fail(new Error('The models could not start in this browser')); };
        at.addEventListener('message', hear);
        at.addEventListener('error', broke);
        at.postMessage({ id, job, pixels } satisfies Ask);
    });
}

async function read(file: Blob) {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This file is not a picture the browser can open'); });
    const k = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height)), w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k);
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(bitmap, 0, 0, w, h);
    return c.getImageData(0, 0, w, h);
}
const upload = async (grid: Grid) => (await api<{ url: string }>('art', { method: 'POST', body: pack(grid) })).url;

/** Shows a stored piece, or one that is still being made. */
export function Piece({ grid, url }: { grid?: Grid; url?: string }) {
    const canvas = useRef<HTMLCanvasElement>(null), [loaded, setLoaded] = useState<Grid>();
    useEffect(() => {
        if (!url) return;
        let here = true;
        void fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error()))).then((b) => { if (here) setLoaded(unpack(b)); }).catch(() => {});
        return () => { here = false; };
    }, [url]);
    const shown = grid ?? loaded;
    useEffect(() => (shown && canvas.current ? play(canvas.current, shown, false) : undefined), [shown]);
    return <canvas ref={canvas} className="piece" style={shown && { aspectRatio: `${shown.cols * shown.dx} / ${shown.rows * shown.dy}` }} aria-hidden="true" />;
}

export function ArtMaker({ start, onClose, onHead, onText }: { start: Start; onClose: () => void; onHead: (url: string) => void; onText: (url: string, alt: string) => void }) {
    const box = useRef<HTMLDialogElement>(null), chooser = useRef<HTMLInputElement>(null);
    const [pixels, setPixels] = useState<ImageData>(), [maps, setMaps] = useState<{ [k in Job]?: Float32Array }>({}), [grid, setGrid] = useState<Grid>();
    const [set, setSet] = useState(DEFAULTS), [alt, setAlt] = useState(start.alt ?? ''), [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
    const current = useRef<ImageData>(undefined);

    async function open(file: Blob) {
        setStatus('');
        try {
            const next = await read(file);
            current.current = next;
            setMaps({}); setPixels(next);
        } catch (e) { setStatus((e as Error).message); }
    }
    useEffect(() => { box.current!.showModal(); if (start.file) void open(start.file); }, []);

    // Whatever is switched on and not known yet for this picture, one after the other.
    const missing = pixels && (['mask', 'depth'] as const).find((job) => set[job] && !maps[job]);
    useEffect(() => {
        if (!missing || !pixels) return;
        setStatus(`${NAMES[missing]}…`);
        ask(missing, pixels, (k) => setStatus(`Fetching the model, only this once: ${Math.round(k * 100)}%`)).then(
            (map) => { if (current.current === pixels) { setMaps((m) => ({ ...m, [missing]: map })); setStatus(''); } },
            (e: Error) => { setSet((s) => ({ ...s, [missing]: false })); setStatus(e.message); });
    }, [missing, pixels]);
    useEffect(() => {
        if (!pixels) return;
        const t = setTimeout(() => {
            try { setGrid(convert(pixels.data, pixels.width, pixels.height, { ...set, mask: set.mask ? maps.mask : undefined, depth: set.depth ? maps.depth : undefined })); }
            catch (e) { setGrid(undefined); setStatus((e as Error).message); }
        }, 60);
        return () => clearTimeout(t);
    }, [pixels, maps, set]);

    async function keep(use: (url: string) => void) {
        setBusy(true);
        try { use(await upload(grid!)); onClose(); } catch (e) { setStatus(`Not saved: ${(e as Error).message}`); setBusy(false); }
    }
    const slide = (name: 'count' | 'contrast' | 'light', label: string, min: number, max: number, step: number) =>
        <label>{label}<input type="range" min={min} max={max} step={step} value={set[name]} onChange={(e) => setSet({ ...set, [name]: Number(e.target.value) })} /></label>;
    const tick = (name: Job, label: string, about: string) =>
        <label className="tick"><input type="checkbox" checked={set[name]} onChange={(e) => setSet({ ...set, [name]: e.target.checked })} /><span>{label}<span className="muted">{about}</span></span></label>;

    return <dialog ref={box} className="maker" aria-labelledby="maker-h" onClose={onClose} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void open(f); }}>
        <div className="head"><h2 id="maker-h">Character art</h2><button type="button" onClick={() => box.current!.close()}>Close</button></div>
        <div className="maker__body">
            <div className="maker__view">{grid ? <Piece grid={grid} /> : <p className="muted">Choose a picture, or drop one here. It stays on this device; only the characters are saved.</p>}</div>
            <div className="fields">
                <button type="button" className={pixels ? undefined : 'primary'} onClick={() => chooser.current!.click()}>{pixels ? 'Another picture' : 'Choose a picture'}</button>
                <input ref={chooser} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ''; }} />
                {pixels && <>
                    {tick('mask', 'Cut out the subject', 'Works best with one person, animal or thing.')}
                    {tick('depth', 'Give it depth', 'It turns towards the mouse, like the portrait.')}
                    {slide('count', `Characters: ${grid ? num(grid.tone.reduce((n, t) => n + (t ? 1 : 0), 0)) : ''}`, 1500, 14000, 500)}
                    {slide('contrast', 'Contrast', .2, 2, .1)}
                    {slide('light', 'Brightness', .4, 2.2, .1)}
                    <label>What it shows, for people who cannot see it<input value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} /></label>
                    <div className="row">
                        <button type="button" className="primary" disabled={!grid || busy || !!missing} onClick={() => void keep(onHead)}>Use at the top</button>
                        <button type="button" disabled={!grid || busy || !!missing} onClick={() => void keep((url) => onText(url, alt.trim()))}>Put in the text</button>
                    </div>
                </>}
                <p className="muted" role="status">{status}</p>
            </div>
        </div>
    </dialog>;
}
