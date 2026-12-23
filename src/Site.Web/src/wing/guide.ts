// The first wing guide. It reads without this; it adds a picture that moves in on the part a note is about.
import './wing.css';
import { startTabs } from './tabs';

startTabs();
for (const walk of document.querySelectorAll<HTMLElement>('[data-walk]')) {
    const inner = walk.querySelector<HTMLElement>('.shot__in')!, marks = [...walk.querySelectorAll<HTMLElement>('[data-mark]')], notes = [...walk.querySelectorAll<HTMLElement>('[data-note]')];
    let on = -1;
    const show = (i: number) => {
        on = i === on ? -1 : i;
        walk.classList.toggle('near-in', on >= 0);
        marks.forEach((m, j) => m.classList.toggle('on', j === on));
        notes.forEach((n, j) => { n.classList.toggle('on', j === on); n.querySelector('button')!.setAttribute('aria-pressed', String(j === on)); });
        if (on < 0) { inner.style.cssText = ''; return; }
        const m = marks[on], w = inner.clientWidth, h = inner.clientHeight, z = Math.max(1, Math.min(2.4, w * .62 / m.offsetWidth, h * .62 / m.offsetHeight));
        const slide = (at: number, size: number, all: number) => Math.min(0, Math.max(all - all * z, all / 2 - (at + size / 2) * z));
        inner.style.cssText = `--z:${z};transform:translate(${slide(m.offsetLeft, m.offsetWidth, w)}px,${slide(m.offsetTop, m.offsetHeight, h)}px) scale(${z})`;
    };
    marks.forEach((m, i) => m.addEventListener('click', () => show(i)));
    notes.forEach((n, i) => {
        // The heading becomes the button, so a keyboard reaches it too.
        const h = n.querySelector('h3')!, b = document.createElement('button');
        b.type = 'button';
        b.append(...h.childNodes);
        b.setAttribute('aria-pressed', 'false');
        h.append(b);
        n.addEventListener('click', () => { if (!getSelection()?.toString()) show(i); });
    });
    addEventListener('resize', () => { if (on >= 0) show(on); });
}
