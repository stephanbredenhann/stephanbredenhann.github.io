type Time = string | number;
const count = new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 0 });
export const num = (n?: number | null) => count.format(n ?? 0).replace(/\u00a0/g, ' ');
export const pct = (x: number) => `${Math.round((x || 0) * 100)}%`;
export const span = (ms: number) => {
    const s = Math.round((ms || 0) / 1000);
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};
const zoned = (o: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', ...o });
    return (t: Time) => f.format(new Date(t));
};
export const day = zoned({ day: 'numeric', month: 'short' });
const weekday = zoned({ weekday: 'short', day: 'numeric', month: 'short' });
export const time = zoned({ hour: '2-digit', minute: '2-digit' });
export const when = (t: Time) => `${day(t)}, ${time(t)}`;
export const pointName = (t: Time, bucket: string) => (bucket === 'hour' ? when(t) : bucket === 'week' ? `Week of ${day(t)}` : weekday(t));

const named = (type: 'region' | 'language') => {
    const names = new Intl.DisplayNames('en', { type });
    return (code: string) => { try { return names.of(code) ?? code; } catch { return code; } };
};
export const country = named('region');
export const language = named('language');
export const pageName = (p: string) => (p === '/' ? 'the homepage' : p);
