import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { BASE, serve, visit } from './setup.mjs';
const { createPost, livePosts, postById, render, savePost, summary } = await import('../blog.mjs');
const { get } = await import('../db.mjs');

let stop;
before(() => serve({ after: (fn) => { stop = fn; } }));
after(() => stop());

test('the address follows the title until the post is public, then leaves a redirect', async () => {
    let p = createPost();
    p = savePost(p.id, { title: 'Héllo, wêreld! It’s me', body: 'Hi' }); assert.equal(p.slug, 'hello-wereld-its-me');
    p = savePost(p.id, { status: 'published' }); assert.ok(p.published_at);
    p = savePost(p.id, { title: 'New title' }); assert.equal(p.slug, 'hello-wereld-its-me');
    p = savePost(p.id, { slug: 'second' }); p = savePost(p.id, { slug: 'third' });
    for (const old of ['hello-wereld-its-me', 'second']) { const r = await visit(`/blog/${old}`); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), '/blog/third'); }
    p = savePost(p.id, { slug: 'second' });
    assert.equal((await visit('/blog/second')).status, 200); assert.equal((await visit('/blog/third')).headers.get('location'), '/blog/second');
    const twin = savePost(createPost().id, { slug: 'second' }); assert.equal(twin.slug, 'second-2');
    assert.equal(savePost(createPost().id, { slug: 'tag' }).slug, 'tag-post');
});

test('drafts and scheduled posts are invisible everywhere', async () => {
    const draft = savePost(createPost().id, { title: 'Secret draft', body: 'x' });
    const later = savePost(createPost().id, { title: 'Later post', body: 'x', status: 'published', published_at: Date.now() + 1e6 });
    for (const p of [draft, later]) {
        assert.equal((await visit(`/blog/${p.slug}`)).status, 404); assert.equal((await visit(`/og/${p.slug}.png`)).status, 404);
        for (const u of ['/', '/blog', '/blog/feed.xml', '/sitemap.xml']) assert.ok(!(await (await visit(u)).text()).includes(p.slug), u);
    }
    assert.ok(livePosts(Date.now() + 2e6).some((p) => p.id === later.id));
});

test('what search engines need is on the page', async () => {
    const p = savePost(createPost().id, { title: 'Quotes "&" <tags>', description: 'A "described" post & more', body: '## One\n\ntext </script><b>x</b>\n\n## Two\n\n![cat](/media/a.webp)', tags: 'JS, js, Data', status: 'published' });
    assert.equal(p.tags, 'js, data');
    const html = await (await visit(`/blog/${p.slug}`)).text();
    assert.ok(html.includes(`<link rel="canonical" href="${BASE}/blog/${p.slug}">`)); assert.ok(html.includes('<title>Quotes &quot;&amp;&quot; &lt;tags&gt;</title>'));
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    const post = ld['@graph'].find((x) => x['@type'] === 'BlogPosting'); assert.equal(post.headline, p.title); assert.ok(post.datePublished && post.dateModified && post.image[0]);
    assert.equal((html.match(/<h1/g) ?? []).length, 1); assert.ok(html.includes('id="one"'));
    const map = await (await visit('/sitemap.xml')).text(); assert.ok(map.includes(`/blog/${p.slug}</loc>`) && map.includes('/timetable/') && !map.includes('/benchmark/'));
    const feed = await (await visit('/blog/feed.xml')).text(); assert.ok(feed.includes(`src="${BASE}/media/a.webp"`));
    const og = await visit(`/og/${p.slug}.png`); assert.equal(og.headers.get('content-type'), 'image/png'); assert.ok((await og.arrayBuffer()).byteLength > 20000);
    const tag = await (await visit('/blog/tag/data')).text(); assert.ok(tag.includes('noindex')); assert.equal((await visit('/blog/tag/none')).status, 404);
});

test('markdown: safe links, unique ids, image sizes, highlighting', () => {
    const r = render('# A\n\n## A\n\n[x](javascript:alert(1)) [in](/radar/) [out](https://x.example)\n\n```js\nconst a = "<b>";\n```\n\n```nope\n<i>\n```\n\n![](/a.png)');
    assert.ok(!r.html.includes('javascript:')); assert.ok(r.html.includes('id="a"') && r.html.includes('id="a-2"') && !r.html.includes('<h1'));
    assert.ok(r.html.includes('hljs-keyword') && r.html.includes('&lt;i&gt;') && !r.html.includes('"<b>"')); assert.equal(r.internalLinks, 1); assert.equal(r.missingAlt, 1);
    assert.ok(r.html.includes('href="https://x.example" rel="noopener"'));
    const long = summary({ id: -5, updated_at: 0, description: '', body: 'word '.repeat(100) }); assert.ok(long.length <= 156 && long.endsWith('…'));
});

test('earlier versions are kept, but not one per keystroke', () => {
    const t0 = Date.now(), p = createPost(t0);
    savePost(p.id, { title: 'T', body: 'one' }, t0); savePost(p.id, { body: 'two' }, t0 + 1000); savePost(p.id, { body: 'three' }, t0 + 2000); savePost(p.id, { body: 'four' }, t0 + 700000);
    assert.equal(get('SELECT count(*) AS n FROM revisions WHERE post_id = ?', p.id).n, 2); assert.equal(postById(p.id).body, 'four');
});
