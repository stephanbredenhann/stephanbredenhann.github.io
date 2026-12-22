import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, type Named, type Report, type Visit } from './api';
import { Bars, Columns, Heat, hover, LineChart, useTipCleanup } from './charts';
import { country, day, language, num, pageName, pct, span, time, when } from './format';
import { Block, Change, Head, Kpi, Problem, Table, useScope } from './ui';

type View = (props: { r: Report }) => ReactNode;
/** Every report page is the same request, looked at from another side. */
export const report = (title: string, View: View, extra?: (query: string) => ReactNode) => function ReportPage() {
    const { query } = useScope();
    const { data, error, isPlaceholderData, refetch } = useQuery({ queryKey: ['report', query], queryFn: () => api<Report>(`report?${query}`), placeholderData: keepPreviousData });
    useTipCleanup(query);
    return <><Head title={title}>{extra?.(query)}</Head>{error ? <Problem error={error} retry={() => void refetch()} /> : data ? <div className={isPlaceholderData ? 'is-loading' : undefined}><View r={data} /></div> : null}</>;
};

const of = (r: Report) => Math.max(1, r.now.visitors);
const n = (x: Named) => x.n, name = (x: Named) => x.name;

function Ranked({ r, title, rows, filter, label = name, limit }: { r: Report; title: string; rows: Named[]; filter?: string; label?: (x: Named) => string; limit?: number }) {
    const { pick } = useScope();
    return <Block title={title}><Bars rows={rows} name={label} value={n} onPick={filter ? pick(filter) : undefined} limit={limit} detail={(x) => [label(x), `${pct(x.n / of(r))} of visitors`]} /></Block>;
}

// ---- overview

/** The dashboard, read aloud: a few plain sentences about what changed and what stands out. */
function Stories({ r }: { r: Report }) {
    const { params } = useScope();
    const { now, before } = r, out: ReactNode[] = [];
    if (!now.visitors) return <p className="note">No visits in this period. Try a longer one, or remove a filter.</p>;
    if (before.visitors >= 5) {
        const d = (now.visitors - before.visitors) / before.visitors;
        out.push(Math.abs(d) < 0.05 ? <>About as busy as the period before: <b>{num(now.visitors)} visitors</b>.</> : <>{d > 0 ? 'Up' : 'Down'} <b>{pct(Math.abs(d))}</b> on the period before, to {num(now.visitors)} visitors.</>);
    }
    const source = r.channels[0], site = r.referrers[0];
    if (source) out.push(<>{source.name === 'Direct' ? <>Most people <b>come directly</b>, by typing the address or from an app ({pct(source.n / now.visitors)})</> : <><b>{source.name}</b> brings the most people ({pct(source.n / now.visitors)})</>}
        {site && site.name !== source.name && <>, and <b>{site.name}</b> is the site that links to you most</>}.</>);
    const top = r.pages[0], landing = r.pages.toSorted((a, b) => b.entries - a.entries)[0];
    if (top && !params.get('path')) out.push(<><b>{top.name === '/' ? 'The homepage' : top.name}</b> is the busiest page, seen by {pct(top.n / now.visitors)} of visitors{landing.name !== top.name && <>, but most visits start at <b>{pageName(landing.name)}</b></>}.</>);
    if (now.cv) out.push(<><b>{num(now.cv)} {now.cv === 1 ? 'visit' : 'visits'}</b> opened your CV{now.contact ? `, and ${num(now.contact)} clicked your email or phone number` : ''}.</>);
    const peak = r.series.reduce((a, p) => (p.visitors > a.visitors ? p : a), r.series[0]), average = r.series.reduce((a, p) => a + p.visitors, 0) / r.series.length;
    if (r.bucket === 'day' && peak.visitors > average * 1.8 && peak.visitors > 5) out.push(<>The busiest day was <b>{day(peak.t)}</b>, with {num(peak.visitors)} visitors against {num(average)} on a normal day.</>);
    const slow = r.vitals.find((v) => v.name === 'lcp');
    if (slow?.p75 && slow.n > 20 && slow.p75 > 2500) out.push(<>A quarter of page loads take longer than <b>{(slow.p75 / 1000).toFixed(1)} s</b> to show their main content. Google wants 2.5 s.</>);
    if (r.errors.length) out.push(<><b>{num(r.errors.reduce((a, e) => a + e.n, 0))} script errors</b> reached visitors. They are listed under Speed and errors.</>);
    return <ul className="stories">{out.slice(0, 5).map((s, i) => <li key={i}>{s}</li>)}</ul>;
}

function Trend({ r }: { r: Report }) {
    const [measure, setMeasure] = useState<'visitors' | 'views'>('visitors');
    const choice = (k: typeof measure, label: string) => <button type="button" aria-pressed={measure === k} onClick={() => setMeasure(k)}>{label}</button>;
    return <Block title="Over time" wide extra={<span className="switch">{choice('visitors', 'Visitors')}{choice('views', 'Page views')}</span>}>
        <LineChart points={r.series} before={r.previous} measure={measure} bucket={r.bucket} label={measure === 'visitors' ? 'Visitors' : 'Page views'} />
        <div className="legend"><span><i />This period</span><span><i className="is-before" />Period before</span></div>
    </Block>;
}

function Visits({ list }: { list: Visit[] }) {
    if (!list.length) return <p className="empty">Nothing yet in this period.</p>;
    return list.map((v) => {
        const pages = v.trail.filter((t) => t.path);
        return <details className="visit" key={v.id}>
            <summary><span className="muted">{when(v.started)}</span><span>{v.country ? country(v.country) : 'Unknown country'}, {v.device.toLowerCase()}</span><span className="muted">{v.referrer ?? v.campaign ?? v.channel}</span>
                <span className="num">{pages.length} {pages.length === 1 ? 'page' : 'pages'}, {span(pages.reduce((a, p) => a + p.engaged, 0))}</span></summary>
            <ol>{v.trail.map((t, i) => <li key={i}>{t.path ? <>{t.path} <span className="muted">&nbsp;{span(t.engaged)}, {t.scroll}% down</span></> : <><span className="muted">{t.name}</span>{t.detail && `: ${t.detail}`}</>}</li>)}</ol>
        </details>;
    });
}

export const Overview: View = ({ r }) => {
    const { pick } = useScope();
    const { now, before } = r, perVisit = (t: typeof now) => t.engaged / Math.max(1, t.visits), bounce = (t: typeof now) => t.bounced / Math.max(1, t.visits);
    return <>
        <Stories r={r} />
        <dl className="kpis">
            <Kpi name="Visitors" value={num(now.visitors)}><Change now={now.visitors} before={before.visitors} /></Kpi>
            <Kpi name="Page views" value={num(now.views)}><Change now={now.views} before={before.views} /></Kpi>
            <Kpi name="Time per visit" value={span(perVisit(now))}><Change now={perVisit(now)} before={perVisit(before)} /></Kpi>
            <Kpi name="Left at once" value={pct(bounce(now))}><Change now={bounce(now)} before={bounce(before)} downIsGood /></Kpi>
            <Kpi name="Opened the CV" value={num(now.cv)}><Change now={now.cv} before={before.cv} /></Kpi>
            <Kpi name="Emailed or phoned" value={num(now.contact)}><Change now={now.contact} before={before.contact} /></Kpi>
        </dl>
        <Trend r={r} />
        <div className="grid">
            <Ranked r={r} title="Where they come from" rows={r.channels} filter="channel" />
            <Ranked r={r} title="Sites that link here" rows={r.referrers} filter="referrer" />
            <Block title="Pages" note="by visitors"><Bars rows={r.pages} name={name} value={n} onPick={pick('path')} detail={(p) => [p.name, `${num(p.views)} views`, `${span(p.engaged)} on average`]} /></Block>
            <Ranked r={r} title="Countries" rows={r.countries} filter="country" label={(c) => country(c.name)} />
            <Block title="Latest visits" wide note="open one to follow it page by page"><Visits list={r.visits.slice(0, 12)} /></Block>
        </div>
    </>;
};

export const Audience: View = ({ r }) => <>
    <Block title="When they visit" note="page views, Pretoria time"><Heat cells={r.hours} /></Block>
    <div className="grid">
        <Ranked r={r} title="Countries" rows={r.countries} filter="country" label={(c) => country(c.name)} />
        <Ranked r={r} title="Languages" rows={r.languages} filter="lang" label={(c) => language(c.name)} />
        <Ranked r={r} title="Devices" rows={r.devices} filter="device" />
        <Ranked r={r} title="Browsers" rows={r.browsers} filter="browser" />
        <Ranked r={r} title="Systems" rows={r.systems} filter="os" />
        <Ranked r={r} title="Screen width" rows={r.screens} />
        <Ranked r={r} title="Theme" rows={r.themes} filter="theme" label={(t) => (t.name === 'dark' ? 'Dark' : 'Light')} />
        <Ranked r={r} title="Campaigns" rows={r.campaigns} filter="campaign" />
    </div>
</>;

export const PagesReport: View = ({ r }) => {
    const { set } = useScope();
    return <>
        <Block title="All pages"><Table rows={r.pages} cols={[
            ['Page', (p) => <button className="plain" type="button" onClick={() => set('path', p.name)}>{p.name}</button>], ['Visitors', (p) => num(p.n), 'num'], ['Views', (p) => num(p.views), 'num'], ['Average time', (p) => span(p.engaged), 'num'],
            ['Scrolled', (p) => `${Math.round(p.scroll)}%`, 'num'], ['Started here', (p) => num(p.entries), 'num'], ['Left from here', (p) => num(p.exits), 'num']]} /></Block>
        <div className="grid">
            <Block title="Blog posts" wide note="not affected by filters"><Table rows={r.posts} empty="Publish a post and its readers show up here." cols={[
                ['Post', (p) => <Link to={`/posts/${p.id}`}>{p.title}</Link>], ['Views', (p) => num(p.views), 'num'], ['Read to the end', (p) => (p.views ? `${pct(p.read / p.views)} (${num(p.read)})` : '0'), 'num'],
                ['Average time', (p) => `${span(p.engaged)} of ${p.minutes}m`, 'num'], ['Mostly from', (p) => p.source ?? '']]} /></Block>
            <Block title="Where people go next" wide><Table rows={r.flows} cols={[['From', (f) => f.from], ['To', (f) => f.to], ['Times', (f) => num(f.n), 'num']]} /></Block>
        </div>
    </>;
};

export const Behaviour: View = ({ r }) => {
    const { params, pick } = useScope();
    const page = params.get('path') ?? '/', read = r.reading.filter((x) => x.path === page).sort((a, b) => b.share - a.share);
    const depth = Array.from({ length: 10 }, (_, i) => ({ key: String(i), name: `${i * 10}%`, title: `stopped ${i * 10} to ${i * 10 + 10}% of the way down`, n: r.scroll.find((x) => x.k === i)?.n ?? 0 }));
    return <div className="grid">
        <Block title={`What gets looked at on ${pageName(page)}`} note="share of views with it on screen"><Bars rows={read} name={(x) => x.section} value={(x) => x.share} show={pct} limit={12} detail={(x) => [x.section, `${span(x.ms)} on average`]} /></Block>
        <Block title="How far people scroll" note="page views"><Columns rows={depth} label="Page views by how far down they got" /></Block>
        <Block title="What people do" note="by visitors"><Bars rows={r.events} name={name} value={n} onPick={pick('event')} detail={(e) => [e.name, `${num(e.total)} times in total`]} /></Block>
        <Block title="In detail"><Table rows={r.details} cols={[['Action', (d) => d.event], ['What', (d) => d.name], ['On', (d) => d.path], ['Times', (d) => num(d.n), 'num']]} /></Block>
        <Block title="Visits, one by one" wide note="latest 60"><Visits list={r.visits} /></Block>
    </div>;
};

const VITALS: Record<string, [name: string, good: number, poor: number]> = { lcp: ['Main content shown', 2500, 4000], inp: ['Reaction to a tap', 200, 500], cls: ['Layout jumping', 0.1, 0.25], fcp: ['First thing drawn', 1800, 3000], ttfb: ['Server answers', 800, 1800] };
const STATES = [['Good', 'var(--good)'], ['Could be better', 'var(--warn)'], ['Poor', 'var(--bad)']];
const SERVER: Record<number, string> = { 2: 'Worked', 3: 'Redirected or unchanged', 4: 'Not found or refused', 5: 'Server errors' };

export const Speed: View = ({ r }) => {
    const show = (k: string, v: number) => (k === 'cls' ? v.toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
    return <>
        <Block title="Measured on real visits" note="three out of four loads are at least this fast"><div className="vitals">{r.vitals.map((v) => {
            const [label, good, poor] = VITALS[v.name], state = v.p75 === null ? null : STATES[v.p75 <= good ? 0 : v.p75 <= poor ? 1 : 2];
            return <div key={v.name}>
                <div>{label} <span className="muted">{v.name.toUpperCase()}</span></div>
                <div className="vital__value">{v.p75 === null ? 'No data' : show(v.name, v.p75)}</div>
                {state && <span className="state" style={{ '--c': state[1] }}>{state[0]}</span>}
                <div className="vital__split">{v.split.map((x, i) => x > 0 && <i key={i} style={{ flex: x, background: STATES[i][1] }} {...hover(pct(x / v.n), STATES[i][0])} />)}</div>
                {v.n > 0 && <span className="muted">{pct(v.split[0] / v.n)} of {num(v.n)} loads are good</span>}
            </div>;
        })}</div></Block>
        <div className="grid">
            <Block title="Script errors" wide><Table rows={r.errors} empty="No script errors. Good." cols={[['Error', (e) => e.name], ['Page', (e) => e.path], ['Browsers', (e) => e.browsers], ['Times', (e) => num(e.n), 'num'], ['Last', (e) => when(e.last), 'num']]} /></Block>
            <Block title="The server itself" wide note="includes bots"><dl className="kpis">
                <Kpi name="Page requests" value={num(r.server.speed.requests)} /><Kpi name="Typical answer" value={`${(r.server.speed.p50 ?? 0).toFixed(1)} ms`} /><Kpi name="Slowest 5%" value={`over ${(r.server.speed.p95 ?? 0).toFixed(0)} ms`} />
                {r.server.statuses.map((x) => <Kpi key={x.name} name={SERVER[x.name] ?? String(x.name)} value={num(x.n)} />)}
            </dl></Block>
        </div>
    </>;
};

const KIND: Record<string, string> = { search: 'Search engine', ai: 'AI', social: 'Link preview', seo: 'SEO tool', feed: 'Feed reader', monitor: 'Monitor', script: 'Script', other: 'Other' };
export const Crawlers: View = ({ r }) => {
    const { counts, crawls, bots, crawled } = r.server;
    return <>
        <dl className="kpis">
            <Kpi name="CV fetched by people" value={num(counts.people)} /><Kpi name="CV fetched by bots" value={num(counts.bots)} /><Kpi name="Feed checked" value={num(counts.feed)} />
            <Kpi name="Break-in attempts" value={num(counts.probes)}><span className="kpi__delta">For software this site does not run</span></Kpi>
        </dl>
        <Block title="Bot visits over time" note="from the server log, so nothing is missed. Filters do not apply here"><Columns rows={crawls.map((c) => ({ key: c.t, n: c.n, name: r.bucket === 'hour' ? time(c.t) : day(c.t) }))} label="Bot requests over time" /></Block>
        <div className="grid">
            <Block title="Who"><Table rows={bots} cols={[['Bot', (b) => b.name], ['Kind', (b) => KIND[b.kind] ?? b.kind], ['Pages', (b) => num(b.pages), 'num'], ['Requests', (b) => num(b.n), 'num'], ['Last seen', (b) => when(b.last), 'num']]} /></Block>
            <Block title="What search engines and AI read"><Table rows={crawled} cols={[['Page', name], ['Requests', (b) => num(b.n), 'num'], ['Last', (b) => when(b.last), 'num']]} /></Block>
        </div>
    </>;
};
