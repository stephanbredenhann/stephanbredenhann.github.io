import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { ArtMaker, Piece, type Start } from './art';
import { api, queries, send, type Me, type Post } from './api';
import { num, when } from './format';
import { GraphMaker } from './graph';
import { block, type GraphText } from './graph-text';
import { Problem, Table, useDebounced } from './ui';

interface Revision { id: number; ts: string; title: string; body: string }
interface Preview { html: string; words: number; minutes: number; checks: { ok: boolean; text: string }[]; summary: string }

export function EditorPage() {
    const id = Number(useParams().id);
    // The editor owns the text from here on, so nothing may refetch underneath it.
    const { data, error } = useQuery({ queryKey: ['post', id], queryFn: () => api<Post>(`posts/${id}`), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
    return error ? <Problem error={error} /> : data ? <Editor key={id} initial={data} /> : null;
}

const PRETORIA = 2 * 3600000;
const toLocal = (t: string | null) => (t ? new Date(Date.parse(t) + PRETORIA).toISOString().slice(0, 16) : '');
const fromLocal = (s: string) => new Date(`${s}:00+02:00`).toISOString();
const fields = (p: Post) => ({ title: p.title, body: p.body, description: p.description, tags: p.tags.join(', '), slug: p.slug, date: toLocal(p.publishedAt), art: p.art ?? '' });
type Fields = ReturnType<typeof fields>;
const tagList = (s: string) => s.split(',').map((t) => t.trim()).filter(Boolean);

/** Drafts save themselves; a published post only changes when you press Update. */
function Editor({ initial }: { initial: Post }) {
    const go = useNavigate(), id = initial.id, site = queries.getQueryData<Me>(['me'])?.site ?? location.origin;
    const [post, setPost] = useState(initial), [form, setForm] = useState(() => fields(initial)), [dirty, setDirty] = useState(false), [status, setStatus] = useState('');
    const [history, setHistory] = useState<Revision[] | null>(null), [over, setOver] = useState(false), [making, setMaking] = useState<Start | null>(null), [graphing, setGraphing] = useState<{ start: GraphText | null } | null>(null);
    const body = useRef<HTMLTextAreaElement>(null), chooser = useRef<HTMLInputElement>(null);
    // What the timers and shortcuts below need is always the newest value, not the one from the render that made them.
    const now = useRef({ form, post, dirty, slugTouched: false, dateTouched: false }), queue = useRef<Promise<unknown>>(Promise.resolve()), timer = useRef(0);
    const mark = (d: boolean) => { now.current.dirty = d; setDirty(d); };

    /** Resolves once everything typed so far is stored. Saves wait for each other, so an older text never lands last. */
    function save(extra: { published?: boolean; publishedAt?: string } = {}, done?: string) {
        clearTimeout(timer.current);
        const run = queue.current.catch(() => {}).then(async () => {
            const sent = now.current.form;
            setStatus('Saving…');
            try {
                const saved = await send<Post>(`posts/${id}`, 'PUT', { title: sent.title, body: sent.body, description: sent.description, tags: tagList(sent.tags), art: sent.art, ...(now.current.slugTouched ? { slug: sent.slug } : {}), ...extra });
                now.current.post = saved;
                setPost(saved);
                if (now.current.form === sent) {
                    now.current.slugTouched = now.current.dateTouched = false;
                    now.current.form = { ...sent, slug: saved.slug, date: toLocal(saved.publishedAt) || sent.date };
                    setForm(now.current.form);
                    mark(false);
                }
                setStatus(done ?? (saved.published ? 'Updated' : 'Draft saved'));
            } catch (e) {
                mark(true);
                setStatus(`Not saved: ${(e as Error).message}`);
                throw e;
            }
        });
        queue.current = run;
        return run;
    }
    // save() already said what went wrong
    const quietly = (p: Promise<unknown>) => void p.catch(() => {});

    function change(patch: Partial<Fields>) {
        now.current.form = { ...now.current.form, ...patch };
        if ('slug' in patch) now.current.slugTouched = true;
        if ('date' in patch) now.current.dateTouched = true;
        setForm(now.current.form);
        mark(true);
        clearTimeout(timer.current);
        if (now.current.post.published) setStatus('Changes not published yet');
        else {
            setStatus('Editing');
            timer.current = window.setTimeout(() => quietly(save()), 1500);
        }
    }

    function publish() {
        const { form, post, dateTouched } = now.current;
        if (!form.title.trim() || !form.body.trim()) return setStatus('Give it a title and some text first');
        const publishedAt = form.date && (dateTouched || !post.published) ? fromLocal(form.date) : undefined;
        const waits = publishedAt && Date.parse(publishedAt) > Date.now();
        quietly(save({ published: true, ...(publishedAt ? { publishedAt } : {}) }, waits ? `Goes out ${when(publishedAt)}` : post.published ? 'Updated' : 'Published'));
    }

    // ---- writing

    // execCommand is old but is still the only way to insert text and keep the browser's own undo.
    function insert(text: string, from = body.current!.selectionStart, to = body.current!.selectionEnd) {
        const el = body.current!;
        el.focus();
        el.setSelectionRange(from, to);
        if (!(text ? document.execCommand('insertText', false, text) : document.execCommand('delete'))) { el.setRangeText(text, from, to, 'end'); change({ body: el.value }); }
    }
    const wrap = (a: string, b = a, sample = 'text') => () => {
        const el = body.current!, at = el.selectionStart, picked = el.value.slice(at, el.selectionEnd) || sample;
        insert(a + picked + b);
        requestAnimationFrame(() => el.setSelectionRange(at + a.length, at + a.length + picked.length));
    };
    const prefix = (p: string) => () => {
        const el = body.current!, start = el.value.lastIndexOf('\n', el.selectionStart - 1) + 1;
        insert(el.value.slice(start, el.selectionEnd).split('\n').map((l) => p + l).join('\n'), start, el.selectionEnd);
    };
    async function upload(files: File[]) {
        let problem = '';
        for (const file of files.filter((f) => f.type.startsWith('image/'))) {
            const hold = `![Uploading ${file.name}…]()`;
            insert(`\n${hold}\n`);
            let result = '';
            try {
                const { blob, size } = await shrink(file);
                result = `![Describe this image](${(await api<{ url: string }>(`media?${new URLSearchParams(size)}`, { method: 'POST', body: blob })).url})`;
            } catch (e) {
                problem = `${file.name} was not uploaded: ${(e as Error).message}`;
            }
            const at = body.current?.value.indexOf(hold) ?? -1;
            if (at >= 0) insert(result, at, at + hold.length);
        }
        if (problem) setStatus(problem);
    }
    /** With the cursor on a picture in the text, that picture is turned into art. */
    const target = useRef<[from: number, to: number] | null>(null);
    async function makeArt() {
        const el = body.current!, at = el.selectionStart;
        target.current = null;
        for (const m of el.value.matchAll(/!\[([^\]]*)\]\((\/media\/[^)\s]+)\)/g)) {
            if (at < m.index || at > m.index + m[0].length || m[2].endsWith('.art')) continue;
            const file = await fetch(m[2]).then((r) => (r.ok ? r.blob() : undefined), () => undefined);
            target.current = [m.index, m.index + m[0].length];
            return setMaking({ file, alt: m[1] === 'Describe this image' ? '' : m[1] });
        }
        setMaking({});
    }
    function placeArt(url: string, alt: string) {
        const text = `![${(alt || 'Describe this image').replace(/[[\]]/g, '')}](${url})`;
        if (target.current) insert(text, ...target.current); else insert(`\n${text}\n`);
    }
    /** With the cursor in a graph, that graph is opened again. */
    function makeGraph() {
        const found = block.at(body.current!.value, body.current!.selectionStart);
        target.current = found && [found.from, found.to];
        setGraphing({ start: found?.graph ?? null });
    }
    function placeGraph(text: string) {
        if (target.current) return insert(text, ...target.current);
        // A block of its own, so it never ends up in the middle of a sentence.
        const { value, selectionStart: from, selectionEnd: to } = body.current!;
        insert(`${/(^|\n\n)$/.test(value.slice(0, from)) ? '' : /\n$/.test(value.slice(0, from)) ? '\n' : '\n\n'}${text}${/^\n\n/.test(value.slice(to)) ? '' : /^\n/.test(value.slice(to)) ? '\n' : '\n\n'}`);
    }
    const paste = (e: ClipboardEvent) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void upload(files); } };
    const drop = (e: DragEvent) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void upload([...e.dataTransfer.files]); } };

    // ---- leaving

    const blocker = useBlocker(() => now.current.dirty && now.current.post.published);
    useEffect(() => {
        if (blocker.state !== 'blocked') return;
        if (confirm('Leave without publishing your changes? They will be lost.')) blocker.proceed();
        else blocker.reset();
    }, [blocker]);
    useEffect(() => {
        const keys = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            const act = { s: () => (now.current.post.published ? publish() : quietly(save())), b: wrap('**'), i: wrap('*'), k: wrap('[', '](https://)') }[e.key.toLowerCase()];
            if (!act || (e.key.toLowerCase() !== 's' && document.activeElement !== body.current)) return;
            e.preventDefault();
            act();
        };
        const warn = (e: BeforeUnloadEvent) => { if (now.current.dirty) e.preventDefault(); };
        document.addEventListener('keydown', keys);
        addEventListener('beforeunload', warn);
        return () => {
            document.removeEventListener('keydown', keys);
            removeEventListener('beforeunload', warn);
            clearTimeout(timer.current);
            if (now.current.dirty && !now.current.post.published) quietly(save());
        };
    }, []);
    useEffect(() => { document.title = form.title || 'Untitled'; }, [form.title]);

    async function remove() {
        if (!confirm(`Delete "${post.title || 'Untitled'}" for good? Its earlier versions go too.`)) return;
        clearTimeout(timer.current);
        try { await queue.current.catch(() => {}); await send(`posts/${id}`, 'DELETE'); } catch (e) { return setStatus(`Not deleted: ${(e as Error).message}`); }
        now.current.dirty = false;
        void go('/posts');
    }

    const settled = useDebounced(form, 250);
    const { data: preview } = useQuery({
        queryKey: ['render', id, settled.title, settled.body, settled.description, settled.tags], placeholderData: keepPreviousData, gcTime: 0,
        queryFn: () => send<Preview>('render', 'POST', { title: settled.title, body: settled.body, description: settled.description, tags: tagList(settled.tags) }),
    });
    const live = post.published && !dirty && Date.parse(post.publishedAt!) <= Date.now();
    const tool = (name: string, act: () => void, hint?: string) => <button type="button" title={hint} onClick={act}>{name}</button>;

    return <>
        <div className="head">
            <textarea className="editor__title" aria-label="Title" placeholder="Title" rows={1} maxLength={200} value={form.title} onChange={(e) => change({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })} />
            <span className="row">
                <span className="muted" role="status">{status}</span>
                <a className="button" href={live ? `/blog/${post.slug}` : `/admin/api/posts/${id}/preview`} target="_blank">{live ? 'View' : 'Preview'}</a>
                {post.published && <button type="button" onClick={() => quietly(save({ published: false }, 'Back to draft. It is off the site.'))}>Unpublish</button>}
                <button className="primary" type="button" disabled={post.published && !dirty} onClick={publish}>{post.published ? 'Update' : 'Publish'}</button>
            </span>
        </div>
        <div className="editor">
            <div>
                <div className="tools">
                    {tool('Heading', prefix('## '))}{tool('Bold', wrap('**'), 'Ctrl+B')}{tool('Italic', wrap('*'), 'Ctrl+I')}{tool('Link', wrap('[', '](https://)'), 'Ctrl+K')}{tool('List', prefix('- '))}{tool('Quote', prefix('> '))}
                    {tool('Code', wrap('\n```js\n', '\n```\n', 'code'))}{tool('Image', () => chooser.current!.click())}{tool('Character art', () => void makeArt(), 'Put the cursor on an image to turn that one into characters')}{tool('Graph', makeGraph, 'Put the cursor in a graph to change that one')}
                    <input ref={chooser} type="file" accept="image/*" multiple hidden onChange={(e) => { void upload([...e.target.files!]); e.target.value = ''; }} />
                </div>
                <textarea ref={body} className={`editor__body${over ? ' is-over' : ''}`} aria-label="Post, in Markdown" placeholder="Write in Markdown. Drop or paste images straight in." spellCheck value={form.body}
                    onChange={(e) => change({ body: e.target.value })} onPaste={paste} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} />
            </div>
            <div>
                <div className="tools" style={{ minHeight: '2.1rem' }}>{preview && <span className="muted">{num(preview.words)} words, {preview.minutes} min read</span>}</div>
                {/* The author's own Markdown, rendered by the server; the page's policy blocks any script in it. */}
                <div className="preview prose" dangerouslySetInnerHTML={{ __html: preview?.html || '<p class="muted">Your post appears here as you type.</p>' }} />
            </div>
        </div>
        <div className="settings">
            <div className="fields">
                <h2>Details</h2>
                <label>Description for search results and shares<textarea rows={3} maxLength={300} value={form.description} onChange={(e) => change({ description: e.target.value })} /><span className="muted">{form.description.length} of 160</span></label>
                <label>Address, after /blog/<input spellCheck={false} value={form.slug} onChange={(e) => change({ slug: e.target.value })} /></label>
                <label>Tags<input placeholder="javascript, university" value={form.tags} onChange={(e) => change({ tags: e.target.value })} /></label>
                <label>Publish at (Pretoria time). In the future means it waits<input type="datetime-local" value={form.date} onChange={(e) => change({ date: e.target.value })} /></label>
                <div className="top-art">
                    <span className="muted">Art at the top, also used when shared</span>
                    {form.art && <Piece url={form.art} />}
                    <div className="row">
                        <button type="button" onClick={() => { target.current = null; setMaking({}); }}>{form.art ? 'Make another' : 'Make a piece'}</button>
                        {form.art && <button type="button" onClick={() => change({ art: '' })}>Take away</button>}
                    </div>
                </div>
                <div className="row">
                    <button type="button" onClick={() => void api<Revision[]>(`posts/${id}/revisions`).then(setHistory, (e: Error) => setStatus(e.message))}>Earlier versions</button>
                    <button className="danger" type="button" onClick={() => void remove()}>Delete post</button>
                </div>
                {history && <Table rows={history} empty="No earlier versions yet." cols={[['Version from', (r) => when(r.ts)], ['Title', (r) => r.title || 'Untitled'],
                    ['', (r) => <button type="button" onClick={() => { insert(r.body, 0, body.current!.value.length); change({ title: r.title }); }}>Bring back</button>, 'num']]} />}
            </div>
            <div className="fields"><h2>Before you publish</h2><ul className="checks">{preview?.checks.map((c, i) => <li key={i} className={c.ok ? 'is-ok' : undefined}><span>{c.text}</span></li>)}</ul></div>
            <div className="fields">
                <h2>On Google</h2>
                <div className="google"><div className="google__url">{site.replace(/^https?:\/\//, '')} › blog › {form.slug}</div><div className="google__title">{form.title.length > 62 ? `${form.title.slice(0, 60)}…` : form.title || 'Untitled'}</div><div className="google__text">{preview?.summary}</div></div>
                <h2>When shared</h2>
                <img className="share" alt="Share image for this post" src={`/admin/api/posts/${id}/share?${post.updatedAt}`} />
            </div>
        </div>
        {making && <ArtMaker start={making} onClose={() => setMaking(null)} onHead={(art) => change({ art })} onText={placeArt} />}
        {graphing && <GraphMaker start={graphing.start} onClose={() => setGraphing(null)} onText={placeGraph} />}
    </>;
}

/** Photos from a phone are huge. Shrink them here, so the server never has to. */
async function shrink(file: File): Promise<{ blob: Blob; size: Record<string, string> }> {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = file.type === 'image/gif' ? 1 : Math.min(1, 1600 / bitmap.width), w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k), size = { w: String(w), h: String(h) };
    if (file.type === 'image/gif') return { blob: file, size };
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.84));
    return { blob: blob ?? file, size };
}
