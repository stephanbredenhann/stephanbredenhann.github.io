// Reading values off the graphs in a post. One listener for all of them, so the editor's preview can redraw freely.

type Spot = [at: number, up: (number | null)[]];
let open: HTMLElement | null = null;

const make = (name: string) => Object.assign(document.createElement('div'), { className: name });
function close() { open?.querySelectorAll('.graph__tip, .graph__cross, .graph__dot.is-on').forEach((x) => x.remove()); open = null; }

/** The place in the list nearest to the pointer; with `y`, in both directions. */
export function nearest(spots: Spot[], x: number, y: number | null, shape = 1) {
    let best = -1, least = Infinity;
    spots.forEach(([at, up], i) => {
        const off = y === null ? Math.abs(at - x) : Math.hypot((at - x) * shape, (up[0] ?? 0) - y);
        if (off < least) [best, least] = [i, off];
    });
    return best;
}

function show(e: PointerEvent) {
    const plot = (e.target as Element).closest?.<HTMLElement>('.graph__plot[data-at]');
    if (!plot) return close();
    const box = plot.getBoundingClientRect(), spots = JSON.parse(plot.dataset.at!) as Spot[];
    const at = nearest(spots, (e.clientX - box.left) / box.width * 100, 'near' in plot.dataset ? (box.bottom - e.clientY) / box.height * 100 : null, box.width / box.height);
    if (at < 0) return;
    if (open !== plot) close();
    open = plot;
    const [x, ups] = spots[at], table = plot.closest('.graph')!.querySelector('table')!;
    const names = [...table.tHead!.rows[0].cells].map((c) => c.textContent!), cells = [...table.tBodies[0].rows[at].cells].map((c) => c.textContent!);

    const tip = plot.querySelector<HTMLElement>('.graph__tip') ?? plot.appendChild(make('graph__tip')), cross = plot.querySelector<HTMLElement>('.graph__cross') ?? plot.appendChild(make('graph__cross'));
    // Points without names have their first number in front, so it keeps its own name.
    const named = !('near' in plot.dataset) || cells.length > 2;
    tip.replaceChildren(...cells.map((text, i) => {
        if (i === 0 && named) return Object.assign(document.createElement('b'), { textContent: /^[\d.,]+$/.test(text) && names[0] ? `${names[0]} ${text}` : text });
        const row = document.createElement('span');
        row.append(names[i], Object.assign(document.createElement('b'), { textContent: text || 'Not known' }));
        return row;
    }));
    cross.style.left = `${x}%`;
    plot.querySelectorAll('.graph__dot.is-on').forEach((d) => d.remove());
    if (named && !('near' in plot.dataset)) for (const up of ups) {
        if (up === null) continue;
        const dot = Object.assign(document.createElement('i'), { className: 'graph__dot is-on' });
        dot.style.left = `${x}%`; dot.style.bottom = `${up}%`;
        plot.append(dot);
    }
    // Beside the line, on the side with room, and never out of view.
    const here = x / 100 * box.width, wide = tip.offsetWidth, left = here + 12 + wide <= box.width ? here + 12 : here - 12 - wide;
    tip.style.left = `${Math.max(-box.left + 8, Math.min(left, innerWidth - box.left - wide - 8))}px`;
}

document.addEventListener('pointermove', show, { passive: true });
document.addEventListener('pointerdown', show, { passive: true });
// A finger that lifts also leaves, but what it tapped should stay.
document.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') close(); });
document.addEventListener('scroll', () => { if (open && matchMedia('(hover: none)').matches) close(); }, { passive: true });
