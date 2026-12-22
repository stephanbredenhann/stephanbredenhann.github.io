// Post list and editor. Drafts save themselves; a published post only changes when you press Update.
import { h, num, table, when } from './charts.js';
import { api, sendJson } from './admin.js';

export async function posts(go) {
    const list = await api('posts');
    const add = async () => go(`/admin/posts/${(await api('posts', { method: 'POST' })).id}`);
    const state = (p) => (p.live ? `Published ${when(p.published_at)}` : p.status === 'published' ? `Goes out ${when(p.published_at)}` : `Draft, edited ${when(p.updated_at)}`);
    return [h('div', { class: 'head' }, h('h1', {}, 'Posts'), h('button', { class: 'primary', type: 'button', onclick: add }, 'New post')),
        table([['Title', (p) => h('a', { href: `/admin/posts/${p.id}`, 'data-nav': true }, p.title || 'Untitled')], ['', state], ['Words', (p) => num(p.words), 'num'], ['', (p) => (p.live ? h('a', { href: `/blog/${p.slug}`, target: '_blank' }, 'View') : ''), 'num']],
            list, 'No posts yet. The blog stays hidden on your site until you publish the first one.')];
}

/** Photos from a phone are huge. Shrink them here, so the server never needs an image library. */
async function shrink(file) {
    if (file.type === 'image/gif') return { blob: file };
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / bitmap.width);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.84));
    return { blob: blob ?? file, w: canvas.width, h: canvas.height };
}

const toLocal = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 16);
const fromLocal = (s) => Date.parse(`${s}:00+02:00`);

export async function editor(id, { go, onLeave }) {
    let post = await api(`posts/${id}`), dirty = false, saving = null, timer = null, renderTimer = null, renderTurn = 0;
    const site = post.site;
    const isLive = () => post.status === 'published';

    const title = h('input', { class: 'editor__title', 'aria-label': 'Title', placeholder: 'Title', value: post.title, maxlength: 200 });
    const body = h('textarea', { class: 'editor__body', 'aria-label': 'Post, in Markdown', placeholder: 'Write in Markdown. Drop or paste images straight in.', spellcheck: true, value: post.body });
    const description = h('textarea', { rows: 3, value: post.description, maxlength: 300 });
    const slug = h('input', { value: post.slug, spellcheck: 'false' });
    const tags = h('input', { value: post.tags, placeholder: 'javascript, university' });
    const date = h('input', { type: 'datetime-local', value: post.published_at ? toLocal(post.published_at) : '' });
    const status = h('span', { class: 'muted', role: 'status' });
    const preview = h('div', { class: 'preview prose' }), checks = h('ul', { class: 'checks' });
    const facts = h('span', { class: 'muted' }), descriptionCount = h('span', { class: 'muted' });
    const google = { url: h('div', { class: 'google__url' }), title: h('div', { class: 'google__title' }), text: h('div', { class: 'google__text' }) };
    const shareImage = h('img', { class: 'share', alt: 'Share image for this post', src: `/admin/api/posts/${id}/share?${post.updated_at}` });
    const buttons = h('span', { class: 'row' });
    let slugTouched = false;

    const values = () => ({ title: title.value, body: body.value, description: description.value, tags: tags.value, ...(slugTouched ? { slug: slug.value } : {}) });

    /** Resolves once everything typed so far is stored. Throws if it is not. */
    async function save(extra = {}) {
        clearTimeout(timer);
        while (saving) await saving.catch(() => {});
        dirty = false;
        status.textContent = 'Saving…';
        saving = sendJson(`posts/${id}`, 'PUT', { ...values(), ...extra });
        try {
            post = await saving;
            slugTouched = false;
            if (document.activeElement !== slug) slug.value = post.slug;
            if (post.published_at) date.value = toLocal(post.published_at);
            status.textContent = isLive() ? 'Updated' : 'Draft saved';
            shareImage.src = `/admin/api/posts/${id}/share?${Date.now()}`;
        } catch (e) {
            dirty = true;
            status.textContent = `Not saved: ${e.message}`;
            throw e;
        } finally {
            saving = null;
            actions();
        }
    }
    const tried = (fn) => async () => { try { await fn(); } catch { /* save() already said what went wrong */ } };

    function changed() {
        dirty = true;
        clearTimeout(timer);
        if (isLive()) status.textContent = 'Changes not published yet';
        else {
            status.textContent = 'Editing';
            timer = setTimeout(tried(save), 1500);
        }
        clearTimeout(renderTimer);
        renderTimer = setTimeout(paint, 250);
        actions();
    }

    async function paint() {
        const mine = ++renderTurn;
        let r;
        try { r = await sendJson('render', 'POST', values()); } catch { return; }
        if (mine !== renderTurn) return;
        // The author's own Markdown, rendered by the server; the page's policy blocks any script in it.
        preview.innerHTML = r.html || '<p class="muted">Your post appears here as you type.</p>';
        checks.replaceChildren(...r.checks.map((c) => h('li', { class: c.ok && 'is-ok' }, h('span', {}, c.text))));
        facts.textContent = `${num(r.words)} words, ${r.minutes} min read`;
        descriptionCount.textContent = `${description.value.length} of 160`;
        google.url.textContent = `${site.replace(/^https?:\/\//, '')} › blog › ${slug.value}`;
        google.title.textContent = title.value.length > 62 ? `${title.value.slice(0, 60)}…` : title.value || 'Untitled';
        google.text.textContent = r.summary;
    }

    async function publish() {
        if (!title.value.trim() || !body.value.trim()) { status.textContent = 'Give it a title and some text first'; return; }
        await save({ status: 'published', ...(date.value ? { published_at: fromLocal(date.value) } : {}) });
        status.textContent = post.published_at > Date.now() ? `Goes out ${when(post.published_at)}` : 'Published';
    }
    function actions() {
        const live = isLive();
        buttons.replaceChildren(...[
            h('a', { class: 'button', href: live && !dirty && post.published_at <= Date.now() ? `/blog/${post.slug}` : `/admin/preview/${id}`, target: '_blank' }, live && !dirty ? 'View' : 'Preview'),
            live && h('button', { type: 'button', onclick: tried(async () => { await save({ status: 'draft' }); status.textContent = 'Back to draft. It is off the site.'; }) }, 'Unpublish'),
            h('button', { class: 'primary', type: 'button', disabled: live && !dirty, onclick: tried(publish) }, live ? 'Update' : 'Publish'),
        ].filter(Boolean));
    }

    // execCommand is old but is still the only way to insert text and keep the browser's own undo.
    function insert(text, from = body.selectionStart, to = body.selectionEnd) {
        body.focus();
        body.setSelectionRange(from, to);
        if (!document.execCommand('insertText', false, text)) { body.setRangeText(text, from, to, 'end'); changed(); }
    }
    const wrap = (a, b = a, sample = 'text') => () => {
        const picked = body.value.slice(body.selectionStart, body.selectionEnd) || sample, at = body.selectionStart;
        insert(a + picked + b);
        body.setSelectionRange(at + a.length, at + a.length + picked.length);
    };
    const prefix = (p) => () => {
        const start = body.value.lastIndexOf('\n', body.selectionStart - 1) + 1;
        insert(body.value.slice(start, body.selectionEnd).split('\n').map((l) => p + l).join('\n'), start, body.selectionEnd);
    };

    async function upload(files) {
        let problem = '';
        for (const file of files) {
            if (!file.type.startsWith('image/')) continue;
            const mark = `![Uploading ${file.name}…]()`;
            insert(`\n${mark}\n`);
            let result = '';
            try {
                const small = await shrink(file);
                const { url } = await api(`media?${new URLSearchParams({ name: file.name, w: small.w ?? '', h: small.h ?? '' })}`, { method: 'POST', body: small.blob });
                result = `![Describe this image](${url})`;
            } catch (e) {
                problem = `${file.name} was not uploaded: ${e.message}`;
            }
            const at = body.value.indexOf(mark);
            if (at >= 0) insert(result, at, at + mark.length);
        }
        if (problem) status.textContent = problem;
    }
    const chooser = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { upload([...chooser.files]); chooser.value = ''; } });
    const tool = (name, fn, hint) => h('button', { type: 'button', title: hint, onclick: fn }, name);

    for (const el of [title, body, description, tags]) el.addEventListener('input', changed);
    slug.addEventListener('input', () => { slugTouched = true; changed(); });
    date.addEventListener('change', () => { if (isLive()) changed(); });
    body.addEventListener('paste', (e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); upload(files); } });
    body.addEventListener('dragover', (e) => { e.preventDefault(); body.classList.add('is-over'); });
    body.addEventListener('dragleave', () => body.classList.remove('is-over'));
    body.addEventListener('drop', (e) => { body.classList.remove('is-over'); if (e.dataTransfer.files.length) { e.preventDefault(); upload([...e.dataTransfer.files]); } });

    const keys = (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        const act = { s: tried(() => (isLive() ? publish() : save())), b: wrap('**'), i: wrap('*'), k: wrap('[', '](https://)') }[e.key.toLowerCase()];
        if (!act || (e.key !== 's' && document.activeElement !== body)) return;
        e.preventDefault();
        act();
    };
    const warn = (e) => { if (dirty) e.preventDefault(); };
    document.addEventListener('keydown', keys);
    addEventListener('beforeunload', warn);
    onLeave(async () => {
        document.removeEventListener('keydown', keys);
        removeEventListener('beforeunload', warn);
        clearTimeout(timer);
        clearTimeout(renderTimer);
        if (dirty && !isLive()) await save().catch(() => {});
        else if (dirty && confirm('Publish the changes you made to this post?')) await save().catch(() => {});
    });

    const history = h('div', {});
    const showHistory = async () => {
        const list = await api(`posts/${id}/revisions`);
        history.replaceChildren(table([['Version from', (r) => when(r.ts)], ['Title', (r) => r.title || 'Untitled'], ['', (r) => h('button', { type: 'button', onclick: () => {
            title.value = r.title;
            insert(r.body, 0, body.value.length);
            changed();
        } }, 'Bring back'), 'num']], list, 'No earlier versions yet.'));
    };
    const remove = async () => {
        if (!confirm(`Delete "${post.title || 'Untitled'}" for good? Its earlier versions go too.`)) return;
        await api(`posts/${id}`, { method: 'DELETE' });
        dirty = false;
        go('/admin/posts');
    };

    actions();
    paint();
    return [h('div', { class: 'head' }, h('h1', { hidden: true }, post.title || 'Post'), title, h('span', { class: 'row' }, status, buttons)),
        h('div', { class: 'editor' },
            h('div', {}, h('div', { class: 'tools' }, tool('Heading', prefix('## ')), tool('Bold', wrap('**'), 'Ctrl+B'), tool('Italic', wrap('*'), 'Ctrl+I'), tool('Link', wrap('[', '](https://)'), 'Ctrl+K'), tool('List', prefix('- ')), tool('Quote', prefix('> ')), tool('Code', wrap('\n```js\n', '\n```\n', 'code')), tool('Image', () => chooser.click()), chooser), body),
            h('div', {}, h('div', { class: 'tools', style: 'min-height:2.1rem' }, facts), preview)),
        h('div', { class: 'settings' },
            h('div', { class: 'fields' }, h('h2', {}, 'Details'), h('label', {}, 'Description for search results and shares', description, descriptionCount), h('label', {}, 'Address, after /blog/', slug), h('label', {}, 'Tags', tags), h('label', {}, 'Publish at (Pretoria time). In the future means it waits', date),
                h('div', { class: 'row' }, h('button', { type: 'button', onclick: showHistory }, 'Earlier versions'), h('button', { class: 'danger', type: 'button', onclick: remove }, 'Delete post')), history),
            h('div', { class: 'fields' }, h('h2', {}, 'Before you publish'), checks),
            h('div', { class: 'fields' }, h('h2', {}, 'On Google'), h('div', { class: 'google' }, google.url, google.title, google.text), h('h2', {}, 'When shared'), shareImage))];
}
