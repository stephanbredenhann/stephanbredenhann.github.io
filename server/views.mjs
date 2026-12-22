// Public pages. Plain functions that return strings; no template engine.
import { chartSVG } from '../public/assets/astro.js';
import { AUTHOR, SITE } from './config.mjs';
import { clock, esc, json, longDate, slugify } from './html.mjs';
import { rendered, summary, tagsOf } from './blog.mjs';
import { TOOLS, toolSlug } from './tools.mjs';

const PERSON = { '@id': `${SITE}/#person` };
const iso = (ms) => new Date(ms).toISOString();
export const PULSE = '<script src="/assets/pulse.js" defer></script>';
export const THEME_INIT = `<script>(function(){try{var d=localStorage.getItem("sb-theme")!=="light",r=document.documentElement;r.dataset.theme=d?"dark":"light";r.style.colorScheme=d?"dark":"light"}catch(e){}})();</script>`;

export const shareUrl = (post) => `${SITE}/og/${post.slug}.png?v=${Math.floor(post.updated_at / 1000)}`;

const chart = (ms, label, maxMag) => `<svg class="sky-chart" viewBox="-100 -100 200 200" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${chartSVG(ms, { maxMag })}</svg>`;

const SUN = '<svg class="icon theme-toggle__icon theme-toggle__icon--sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/><path d="M12 2.25v2.5M12 19.25v2.5M2.25 12h2.5M19.25 12h2.5M5.4 5.4l1.77 1.77M16.83 16.83l1.77 1.77M18.6 5.4l-1.77 1.77M7.4 16.83l-1.77 1.77"/></svg>';
const MOON = '<svg class="icon theme-toggle__icon theme-toggle__icon--moon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.45 5.45 0 0 1-5.86-5 5.39 5.39 0 0 1 3.24-5.2c-.44-.06-.9-.1-1.36-.1Z"/></svg>';

export function head({ title, description, url, image, type = 'website', data = [], extra = '', index = true }) {
    return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${index ? '<meta name="robots" content="index, follow, max-image-preview:large">' : '<meta name="robots" content="noindex, follow">'}
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${AUTHOR}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:locale" content="en_ZA">
${image ? `<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">` : ''}
${extra}${data.length ? `<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': data })}</script>` : ''}`;
}

function page({ body, hasPosts = true, ...meta }) {
    return `<!DOCTYPE html>
<html lang="en-ZA" data-theme="dark">
<head>
${head(meta)}
${THEME_INIT}
<meta name="theme-color" content="#0E1621">
<link rel="icon" href="/icon.png" type="image/png">
<link rel="preload" href="/assets/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
<link rel="alternate" type="application/rss+xml" title="${AUTHOR}" href="/blog/feed.xml">
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/assets/blog.css">
</head>
<body data-site>
<a class="skip-link" href="#main">Skip to content</a>
<header class="page-header">
  <a class="page-header__home" href="/">${AUTHOR}</a>
  <nav aria-label="Primary">
    ${hasPosts ? '<a href="/blog">Blog</a>' : ''}
    <a href="/#projects">Projects</a>
    <a href="/#contact">Contact</a>
  </nav>
  <button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch theme">${MOON}${SUN}</button>
</header>
<main id="main" class="page">
${body}
</main>
<footer class="page-footer">
  <p>&copy; <span data-year>${new Date().getFullYear()}</span> ${AUTHOR}</p>
  <nav aria-label="Footer"><a href="/blog/feed.xml">RSS</a> <a href="/privacy">Privacy</a> <a href="https://github.com/stephanbredenhann">GitHub</a></nav>
</footer>
<script src="/main.js" defer></script>
${PULSE}
</body>
</html>`;
}

const tagLinks = (post) => tagsOf(post).map((t) => `<a class="tag" href="/blog/tag/${slugify(t)}">${esc(t)}</a>`).join(' ');

const entry = (post, level = 2) => `<li class="entry">
  <a class="entry__link" href="/blog/${esc(post.slug)}">
    ${chart(post.published_at, '', 2.9)}
    <div>
      <h${level} class="entry__title">${esc(post.title)}</h${level}>
      <p class="entry__summary">${esc(summary(post))}</p>
      <p class="entry__meta"><time datetime="${iso(post.published_at)}">${longDate(post.published_at)}</time>, ${rendered(post).minutes} min read</p>
    </div>
  </a>
</li>`;

const crumbs = (...items) => ({
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })),
});

export function blogIndex(posts) {
    const tags = new Map();
    for (const p of posts) for (const t of tagsOf(p)) tags.set(t, (tags.get(t) ?? 0) + 1);
    const common = [...tags].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
    return page({
        title: `Blog, ${AUTHOR}`,
        description: `Writing by ${AUTHOR}, an Information Science student in Pretoria, about building software and what it teaches.`,
        url: `${SITE}/blog`,
        image: `${SITE}/og/blog.png`,
        index: posts.length > 0,
        data: [{
            '@type': 'Blog', '@id': `${SITE}/blog#blog`, url: `${SITE}/blog`, name: `${AUTHOR}'s blog`, inLanguage: 'en-ZA', author: PERSON,
            blogPost: posts.slice(0, 20).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}/blog/${p.slug}`, datePublished: iso(p.published_at) })),
        }, crumbs(['Home', '/'], ['Blog', '/blog'])],
        body: `<header class="index-head">
  <h1>Blog</h1>
  <p>${posts.length ? 'Each star chart is the sky over Pretoria at the minute that post went up.' : 'Nothing published yet.'}</p>
  ${common.length ? `<p class="tags">${common.map(([t]) => `<a class="tag" href="/blog/tag/${slugify(t)}">${esc(t)}</a>`).join(' ')}</p>` : ''}
</header>
<ol class="entries" data-section="posts">${posts.map((p) => entry(p)).join('')}</ol>`,
    });
}

export const tagPage = (tag, posts) => page({
    title: `Posts about ${tag}, ${AUTHOR}`,
    description: `Everything ${AUTHOR} has written about ${tag}.`,
    url: `${SITE}/blog/tag/${slugify(tag)}`,
    image: `${SITE}/og/blog.png`,
    // One post under a tag is just that post again, so keep it out of the index.
    index: posts.length > 1,
    data: [crumbs(['Home', '/'], ['Blog', '/blog'], [tag, `/blog/tag/${slugify(tag)}`])],
    body: `<header class="index-head"><h1>${esc(tag)}</h1><p><a href="/blog">All posts</a></p></header>
<ol class="entries" data-section="posts">${posts.map((p) => entry(p)).join('')}</ol>`,
});

export function article(post, posts, { preview = false } = {}) {
    const r = rendered(post);
    const at = post.published_at ?? Date.now();
    const url = `${SITE}/blog/${post.slug}`;
    const description = summary(post);
    const i = posts.findIndex((p) => p.id === post.id);
    const mine = new Set(tagsOf(post));
    const near = (p) => tagsOf(p).filter((t) => mine.has(t)).length;
    // Same subject first, then whatever was written closest in time.
    const more = posts.filter((p) => p.id !== post.id)
        .sort((a, b) => near(b) - near(a) || Math.abs(a.published_at - at) - Math.abs(b.published_at - at)).slice(0, 2);
    const revised = post.updated_at - at > 86400000;
    const picture = r.firstImage ? new URL(r.firstImage, SITE).href : null;
    const toc = r.toc.length > 2
        ? `<details class="toc" open><summary>Contents</summary><ol>${r.toc.map((h) => `<li class="toc__${h.level}"><a href="#${h.id}">${h.html}</a></li>`).join('')}</ol></details>` : '';
    return page({
        title: post.title || 'Untitled',
        description,
        url,
        image: preview ? null : shareUrl(post),
        type: 'article',
        index: !preview,
        extra: `<meta property="article:published_time" content="${iso(at)}">
<meta property="article:modified_time" content="${iso(Math.max(at, post.updated_at))}">
<meta name="author" content="${AUTHOR}">
${tagsOf(post).map((t) => `<meta property="article:tag" content="${esc(t)}">`).join('\n')}
`,
        data: [{
            '@type': 'BlogPosting', '@id': `${url}#post`, mainEntityOfPage: url, url, headline: post.title.slice(0, 110), description,
            datePublished: iso(at), dateModified: iso(Math.max(at, post.updated_at)), wordCount: r.words, inLanguage: 'en-ZA',
            keywords: tagsOf(post).join(', ') || undefined, image: [shareUrl(post), picture].filter(Boolean),
            author: { '@type': 'Person', ...PERSON, name: AUTHOR, url: `${SITE}/` }, publisher: PERSON, isPartOf: { '@id': `${SITE}/blog#blog` },
        }, crumbs(['Home', '/'], ['Blog', '/blog'], [post.title, `/blog/${post.slug}`])],
        body: `${preview ? '<p class="preview-note">Preview. Only you can see this.</p>' : ''}
<article>
  <header class="post-head">
    <div>
      <h1>${esc(post.title || 'Untitled')}</h1>
      ${post.description ? `<p class="post-head__lead">${esc(post.description)}</p>` : ''}
      <p class="post-head__meta"><time datetime="${iso(at)}">${longDate(at)}</time>, ${r.minutes} min read${revised ? `. Updated <time datetime="${iso(post.updated_at)}">${longDate(post.updated_at)}</time>` : ''}</p>
    </div>
    <figure class="post-head__sky">
      ${chart(at, `Star chart of the sky over Pretoria at ${clock(at)} on ${longDate(at)}`, 3.9)}
      <figcaption>Pretoria, ${clock(at)}</figcaption>
    </figure>
  </header>
  <div class="post-body">
    ${toc}
    <div class="prose" data-section="article">
${r.html}
    </div>
  </div>
  <footer class="post-end" data-read-seconds="${r.minutes * 60}">
    ${tagLinks(post) ? `<p class="tags">${tagLinks(post)}</p>` : ''}
    <p>Spotted a mistake or want to argue? <a href="mailto:s.bredenhann456@gmail.com?subject=${encodeURIComponent(post.title)}">Email me</a>.</p>
  </footer>
</article>
${more.length ? `<section class="more" data-section="more-posts" aria-labelledby="more-heading"><h2 id="more-heading">Read next</h2><ol class="entries">${more.map((p) => entry(p, 3)).join('')}</ol></section>` : ''}`,
    });
}

/** The "Writing" block on the homepage. Empty until something is published, so the page never shows a gap. */
export const homeWriting = (posts) => (posts.length ? `<section id="writing" class="flow section" aria-labelledby="writing-heading">
            <h2 id="writing-heading" class="section-title">Writing <svg class="section-title__line" viewBox="0 0 160 6" aria-hidden="true"><path d="M 0 3 Q 40 0, 80 3 T 160 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></h2>
            <ol class="entries entries--home">${posts.slice(0, 3).map((p) => entry(p, 3)).join('')}</ol>
            ${posts.length > 3 ? '<p><a href="/blog">All posts</a></p>' : ''}
        </section>` : '');

export const notFound = (hasPosts) => page({
    title: `Page not found, ${AUTHOR}`, description: 'This page does not exist.', url: `${SITE}/404`, index: false, hasPosts,
    body: `<header class="index-head"><h1>Nothing here</h1>
<p>This page moved or never existed. These do:</p></header>
<ul class="plain-links"><li><a href="/">Home and CV</a></li>${hasPosts ? '<li><a href="/blog">Blog</a></li>' : ''}${TOOLS.filter((t) => !t.hidden).map((t) => `<li><a href="${t.path}">${esc(t.name)}</a></li>`).join('')}</ul>`,
});

export const privacy = (hasPosts) => page({
    title: `Privacy, ${AUTHOR}`, description: 'What this site measures about visits, what it does not, and how to switch it off.',
    url: `${SITE}/privacy`, hasPosts,
    body: `<header class="index-head"><h1>Privacy</h1></header>
<div class="prose" data-section="privacy">
<p>This site counts visits with its own code on its own server. No cookies, no Google Analytics, nothing shared with anyone.</p>
<h2>What is recorded</h2>
<ul>
<li>The page, how long it was open and in use, how far it was scrolled, and which sections were on screen.</li>
<li>Where on the page clicks land, and which links and buttons they hit. Never anything you type.</li>
<li>The site you came from, and any campaign tag in the link.</li>
<li>Country (worked out from your time zone, not your address), language, screen width, and the type of browser, system and device.</li>
<li>Loading speed and script errors.</li>
</ul>
<h2>What is not</h2>
<p>Your IP address is never stored. Together with your browser's name and a random key it is turned into a code that tells one visitor from another for a single day. The key is deleted within two days, after which the code cannot be traced back to anyone.</p>
<p>Files you open in the background remover and text you put in the QR maker stay on your device.</p>
<h2>Switch it off</h2>
<p>This setting is kept in this browser only.</p>
<p><button type="button" class="stats-switch" data-stats-switch>Stop counting my visits</button></p>
</div>
<script src="/assets/privacy.js" defer></script>`,
});

export const toolHead = (tool) => head({
    title: tool.title, description: tool.description, url: SITE + tool.path, image: `${SITE}/og/${toolSlug(tool)}.png`, index: !tool.hidden,
    data: [{
        '@type': 'WebApplication', '@id': `${SITE}${tool.path}#app`, name: tool.name, url: SITE + tool.path, description: tool.description,
        applicationCategory: tool.category, operatingSystem: 'Any', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'ZAR' }, author: { '@type': 'Person', ...PERSON, name: AUTHOR, url: `${SITE}/` },
    }, crumbs(['Home', '/'], [tool.name, tool.path])],
});

export function feed(posts) {
    const absolute = (html) => html.replace(/(src|href)="\/(?!\/)/g, `$1="${SITE}/`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>${AUTHOR}</title>
<link>${SITE}/blog</link>
<description>Writing by ${AUTHOR}</description>
<language>en-za</language>
<atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
${posts[0] ? `<lastBuildDate>${new Date(Math.max(...posts.map((p) => p.updated_at))).toUTCString()}</lastBuildDate>` : ''}
${posts.slice(0, 30).map((p) => `<item>
<title>${esc(p.title)}</title>
<link>${SITE}/blog/${p.slug}</link>
<guid isPermaLink="false">${SITE}/#post-${p.id}</guid>
<pubDate>${new Date(p.published_at).toUTCString()}</pubDate>
<description>${esc(summary(p))}</description>
${tagsOf(p).map((t) => `<category>${esc(t)}</category>`).join('')}
<content:encoded><![CDATA[${absolute(rendered(p).html).replaceAll(']]>', ']]]]><![CDATA[>')}]]></content:encoded>
</item>`).join('\n')}
</channel>
</rss>`;
}

export function sitemap(posts, modified) {
    const urls = [
        ['/', modified('index.html')],
        ...(posts.length ? [['/blog', Math.max(...posts.map((p) => Math.max(p.updated_at, p.published_at)))]] : []),
        ...posts.map((p) => [`/blog/${p.slug}`, Math.max(p.updated_at, p.published_at)]),
        ...TOOLS.filter((t) => !t.hidden).map((t) => [t.path, modified(`${toolSlug(t)}/index.html`)]),
        ['/Stephan-Bredenhann-CV.pdf', modified('Stephan-Bredenhann-CV.pdf')],
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([path, at]) => `<url><loc>${SITE}${esc(path)}</loc><lastmod>${iso(at).slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>`;
}
