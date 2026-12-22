// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { block } from './admin/graph-text';

vi.stubGlobal('document', { addEventListener: () => {} });
const { nearest } = await import('./graph');

test('the pointer finds the nearest value', () => {
    expect(nearest([[0, [1]], [50, [null]], [100, [3]]], 60, null)).toBe(1);
    // The same column, but a different height.
    expect(nearest([[50, [10]], [50, [90]]], 50, 80)).toBe(1);
    expect(nearest([], 50, null)).toBe(-1);
});

test('a graph survives being opened and put back', () => {
    const graph = { kind: 'bars', title: 'Frames: before and after', unit: 'ms', note: '', rows: 'Way, Time\nOld, 13' } as const;
    const text = block.write(graph);
    expect(text).toBe('```graph bars\ntitle: Frames: before and after\nunit: ms\n\nWay, Time\nOld, 13\n```');
    const post = `Before\n\n${text}\n\nAfter`;
    expect(block.at(post, post.indexOf('Old'))).toEqual({ graph, from: 8, to: 8 + text.length });
    expect(block.at(post, 2)).toBeNull();
});
