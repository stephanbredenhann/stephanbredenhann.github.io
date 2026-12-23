// The tab of the part you are looking at, as in the app.
export function startTabs() {
    const tabs = new Map([...document.querySelectorAll<HTMLAnchorElement>('.bar nav a')].filter((a) => a.hash).map((a) => [a.hash.slice(1), a]));
    const watch = new IntersectionObserver((list) => {
        for (const e of list) if (e.isIntersecting) for (const [id, a] of tabs) if (id === e.target.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    }, { rootMargin: '-45% 0px -54%' });
    for (const id of tabs.keys()) watch.observe(document.getElementById(id)!);
}
