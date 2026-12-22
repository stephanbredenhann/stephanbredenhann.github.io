export const KINDS = ['line', 'bars', 'points', 'table'] as const;
export type Kind = (typeof KINDS)[number];
/** What a ```graph block in a post says. */
export interface GraphText { kind: Kind; title: string; unit: string; note: string; rows: string }

export const block = {
    write({ kind, title, unit, note, rows }: GraphText) {
        const set = Object.entries({ title, unit, note }).filter(([, v]) => v.trim()).map(([k, v]) => `${k}: ${v.trim()}`);
        return ['```graph ' + kind, ...set, ...(set.length ? [''] : []), rows.replace(/^\s*\n|\s+$/g, ''), '```'].join('\n');
    },
    /** The graph the cursor is in, if any. */
    at(post: string, cursor: number): { graph: GraphText; from: number; to: number } | null {
        for (const m of post.matchAll(/^```(?:graph|chart)[ \t]*(\w*)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)) {
            if (cursor < m.index || cursor > m.index + m[0].length) continue;
            const graph: GraphText = { kind: KINDS.find((k) => k === m[1].toLowerCase()) ?? 'line', title: '', unit: '', note: '', rows: '' };
            const lines = m[2].split('\n');
            let i = 0;
            for (; i < lines.length; i++) {
                const set = /^\s*(title|unit|note):\s*(.*?)\s*$/i.exec(lines[i]);
                if (set) graph[set[1].toLowerCase() as 'title' | 'unit' | 'note'] = set[2];
                else if (lines[i].trim()) break;
            }
            graph.rows = lines.slice(i).join('\n').trimEnd();
            return { graph, from: m.index, to: m.index + m[0].length };
        }
        return null;
    },
};
