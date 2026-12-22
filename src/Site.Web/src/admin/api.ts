import { QueryClient } from '@tanstack/react-query';

export interface Me { signedIn: boolean; enabled: boolean; needsCode: boolean; demo: boolean; site: string }
export interface Named { name: string; n: number }
export interface Totals { visits: number; visitors: number; views: number; engaged: number; bounced: number; cv: number; contact: number }
export interface Point { t: string; visitors: number; views: number }
export interface Step { ts: string; path: string | null; engaged: number; scroll: number; name: string | null; detail: string | null }
export interface Visit { id: number; started: string; channel: string; referrer: string | null; campaign: string | null; country: string | null; device: string; trail: Step[] }
export interface Vital { name: string; n: number; p75: number | null; split: number[] }
export interface PageRow extends Named { views: number; engaged: number; scroll: number; entries: number; exits: number }
export interface Report {
    bucket: 'hour' | 'day' | 'week'; now: Totals; before: Totals; series: Point[]; previous: Point[]; pages: PageRow[];
    hours: { day: number; hour: number; n: number }[]; scroll: { k: number; n: number }[]; reading: { path: string; section: string; views: number; ms: number; share: number }[];
    vitals: Vital[]; events: (Named & { total: number })[]; details: (Named & { event: string; path: string })[];
    errors: (Named & { path: string; last: string; browsers: string })[]; flows: { from: string; to: string; n: number }[]; visits: Visit[];
    channels: Named[]; referrers: Named[]; campaigns: Named[]; countries: Named[]; languages: Named[]; devices: Named[]; browsers: Named[]; systems: Named[]; themes: Named[]; screens: Named[];
    posts: { id: number; title: string; minutes: number; views: number; n: number; engaged: number; source: string | null; read: number }[];
    server: {
        speed: { requests: number; p50: number | null; p95: number | null }; counts: { probes: number; feed: number; people: number; bots: number };
        crawls: { t: string; n: number }[]; statuses: { name: number; n: number }[]; bots: (Named & { kind: string; pages: number; last: string })[];
        crawled: (Named & { last: string })[]; missing: (Named & { last: string; referrer: string | null })[];
    };
}
export interface PostRow { id: number; slug: string; title: string; published: boolean; publishedAt: string | null; updatedAt: string; live: boolean; words: number }
export interface Post { id: number; slug: string; title: string; description: string; body: string; tags: string[]; art: string | null; published: boolean; publishedAt: string | null; updatedAt: string }

export const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
    const res = await fetch(`/admin/api/${path}`, options);
    // Signed out meanwhile: the login form slides over whatever was open, so nothing typed is lost.
    if (res.status === 401 && path !== 'login') queries.setQueryData<Me>(['me'], (me) => me && { ...me, signedIn: false });
    if (!res.ok) throw new Error((await res.text()) || (res.status === 401 ? 'You are signed out' : `The server answered ${res.status}`));
    return res.json() as Promise<T>;
}
export const send = <T>(path: string, method: string, data?: unknown) =>
    api<T>(path, { method, ...(data === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }) });
