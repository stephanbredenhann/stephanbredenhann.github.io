// Posts: storage, publishing rules and Markdown.
import { Marked } from 'marked';
import hljs from 'highlight.js/lib/common';
import { all, get, run, transaction } from './db.mjs';
import { esc, slugify } from './html.mjs';
import { SITE_HOST } from './config.mjs';

const LIVE = "status = 'published' AND published_at <= ?";
export const livePosts = (now = Date.now()) => all(`SELECT * FROM posts WHERE ${LIVE} ORDER BY published_at DESC`, now);
export const livePost = (slug, now = Date.now()) => get(`SELECT * FROM posts WHERE slug = ? AND ${LIVE}`, slug, now);
export const postById = (id) => get('SELECT * FROM posts WHERE id = ?', id);
export const tagsOf = (post) => post.tags.split(',').map((t) => t.trim()).filter(Boolean);

function freeSlug(wanted, id) {
    const base = slugify(wanted) || 'untitled';
    // These would be shadowed by the blog's own routes.
    let slug = ['tag', 'feed'].includes(base) ? `${base}-post` : base;
    for (let n = 2; get('SELECT 1 FROM posts WHERE slug = ? AND id IS NOT ?', slug, id ?? null); n++) slug = `${base}-${n}`;
    return slug;
}

export function createPost(now = Date.now()) {
    const { lastInsertRowid } = run('INSERT INTO posts (slug, created_at, updated_at) VALUES (?, ?, ?)', freeSlug('untitled'), now, now);
    return postById(Number(lastInsertRowid));
}

/**
 * Saves whatever fields are given. A post that has been public keeps its old address working: renaming the slug
 * leaves a redirect behind.
 */
export function savePost(id, patch, now = Date.now()) {
    return transaction(() => {
        const old = postById(id);
        if (!old) return null;
        const next = { ...old };
        for (const key of ['title', 'description', 'body', 'tags']) if (typeof patch[key] === 'string') next[key] = patch[key];
        next.title = next.title.slice(0, 200);
        next.tags = [...new Set(next.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].join(', ');
        if (typeof patch.slug === 'string') next.slug = freeSlug(patch.slug || next.title, id);
        // Until it is first published, the address follows the title.
        else if (!old.published_at && next.title !== old.title) next.slug = freeSlug(next.title, id);
        if (patch.status === 'draft' || patch.status === 'published') next.status = patch.status;
        if (Number.isFinite(patch.published_at)) next.published_at = patch.published_at;
        if (next.status === 'published') next.published_at ??= now;

        const changed = ['title', 'description', 'body', 'tags'].some((k) => next[k] !== old[k]);
        if (changed && (old.title || old.body)) {
            const last = get('SELECT ts FROM revisions WHERE post_id = ? ORDER BY ts DESC LIMIT 1', id);
            // Autosave runs every few seconds; one snapshot per ten minutes is plenty to go back to.
            if (!last || now - last.ts > 600000) {
                run('INSERT INTO revisions (post_id, ts, title, body) VALUES (?, ?, ?, ?)', id, now, old.title, old.body);
                run('DELETE FROM revisions WHERE post_id = ? AND id NOT IN (SELECT id FROM revisions WHERE post_id = ? ORDER BY ts DESC LIMIT 50)', id, id);
            }
        }
        if (next.slug !== old.slug && old.published_at && old.published_at <= now) {
            run('INSERT INTO redirects (path, target, created_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET target = excluded.target',
                `/blog/${old.slug}`, `/blog/${next.slug}`, now);
            run('UPDATE redirects SET target = ? WHERE target = ?', `/blog/${next.slug}`, `/blog/${old.slug}`);
        }
        run('DELETE FROM redirects WHERE path = ?', `/blog/${next.slug}`);
        run(
            `UPDATE posts SET slug = ?, title = ?, description = ?, body = ?, tags = ?, status = ?, published_at = ?, updated_at = ? WHERE id = ?`,
            next.slug, next.title, next.description, next.body, next.tags, next.status, next.published_at, changed ? now : old.updated_at, id,
        );
        return postById(id);
    });
}

export const deletePost = (id) => run('DELETE FROM posts WHERE id = ?', id).changes > 0;

const plain = (html) => html.replace(/<[^>]+>/g, '');

/** Markdown to HTML, plus everything derived from it: contents list, word count, reading time, first image. */
export function render(markdown) {
    const toc = [], used = new Map();
    let images = 0, firstImage = null, internalLinks = 0, missingAlt = 0;
    const marked = new Marked({ gfm: true });
    marked.use({
        renderer: {
            heading({ tokens, depth }) {
                const html = this.parser.parseInline(tokens);
                // The page title is the only h1.
                const level = Math.max(2, depth);
                const base = slugify(plain(html).replace(/&[^;]+;/g, '')) || 'section';
                const n = used.get(base) ?? 0;
                used.set(base, n + 1);
                const id = n ? `${base}-${n + 1}` : base;
                if (level <= 3) toc.push({ id, level, html: plain(html) });
                return `<h${level} id="${id}"><a class="anchor" href="#${id}">${html}</a></h${level}>\n`;
            },
            link({ href, title, tokens }) {
                const html = this.parser.parseInline(tokens);
                if (/^\s*(javascript|data|vbscript):/i.test(href)) return html;
                let outside = false;
                try { outside = new URL(href).host !== SITE_HOST; } catch {}
                if (!outside && /^(\/|https?:)/.test(href)) internalLinks++;
                return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${outside ? ' rel="noopener"' : ''}>${html}</a>`;
            },
            image({ href, title, text }) {
                firstImage ??= href;
                if (!text) missingAlt++;
                const size = href.startsWith('/media/') ? get('SELECT width, height FROM media WHERE file = ?', href.slice(7)) : null;
                const dims = size?.width ? ` width="${size.width}" height="${size.height}"` : '';
                // The first picture may be the largest thing on screen, so it should not wait.
                const load = images++ === 0 ? ' fetchpriority="high"' : ' loading="lazy"';
                const img = `<img src="${esc(href)}" alt="${esc(text)}"${dims}${load} decoding="async">`;
                return title ? `<span class="figure">${img}<span class="figcaption">${esc(title)}</span></span>` : img;
            },
            code({ text, lang }) {
                const name = lang?.match(/^\S+/)?.[0];
                const known = name && hljs.getLanguage(name);
                const body = known ? hljs.highlight(text, { language: name }).value : esc(text);
                return `<pre tabindex="0"><code${known ? ` class="language-${esc(name)}"` : ''}>${body}</code></pre>\n`;
            },
            table(token) {
                const cell = (tag, c) => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`;
                const head = token.header.map((c) => cell('th', c)).join('');
                const rows = token.rows.map((r) => `<tr>${r.map((c) => cell('td', c)).join('')}</tr>`).join('');
                return `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
            },
        },
    });
    const html = marked.parse(markdown);
    const words = (plain(html).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
    return { html, toc, words, minutes: Math.max(1, Math.round(words / 220)), firstImage, images, missingAlt, internalLinks };
}

const cache = new Map();
/** Rendering is cheap but not free; a post's HTML only changes when the post does. */
export function rendered(post) {
    const hit = cache.get(post.id);
    if (hit?.at === post.updated_at && hit.body === post.body) return hit.out;
    const out = render(post.body);
    cache.set(post.id, { at: post.updated_at, body: post.body, out });
    return out;
}

/** What search results show: the written description, or the start of the post. */
export function summary(post) {
    if (post.description) return post.description;
    const text = plain(rendered(post).html.replace(/<pre[\s\S]*?<\/pre>/g, '')).replace(/&#39;/g, "'").replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    return text.length <= 155 ? text : `${text.slice(0, 155).replace(/\s\S*$/, '')}…`;
}
