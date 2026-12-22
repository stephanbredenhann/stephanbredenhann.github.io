import { useEffect, useState } from 'react';
import { country, num, span, time } from './format';
import { Block, Head, Table } from './ui';

interface Active { id: number; country: string | null; device: string; browser: string; channel: string; referrer: string | null; started: string; path: string }
interface Happened { ts: string; type: string; path: string; name: string | null; detail: string | null; country: string | null; device: string | null }

export function LivePage() {
    const [active, setActive] = useState<Active[]>([]);
    const [feed, setFeed] = useState<(Happened & { key: number })[]>([]);
    const [lost, setLost] = useState(false);
    useEffect(() => {
        const source = new EventSource('/admin/api/live');
        let key = 0;
        source.addEventListener('active', (e) => { setLost(false); setActive(JSON.parse(e.data)); });
        source.addEventListener('happened', (e) => { const x = { ...JSON.parse(e.data) as Happened, key: key++ }; setFeed((f) => [x, ...f].slice(0, 100)); });
        source.onerror = () => setLost(true);
        return () => source.close();
    }, []);
    return <>
        <Head title="Live" filters={false} />
        <div className="row"><span className="live-count">{num(active.length)}</span><span className="muted">{lost ? 'Connection lost, trying again' : 'on the site right now'}</span></div>
        <div className="grid">
            <Block title="Who is here" wide><Table rows={active} empty="Nobody at the moment." cols={[['Reading', (v) => v.path], ['Where', (v) => (v.country ? country(v.country) : 'Unknown')], ['On', (v) => `${v.browser}, ${v.device.toLowerCase()}`],
                ['Came from', (v) => v.referrer ?? v.channel], ['Here for', (v) => span(Date.now() - Date.parse(v.started)), 'num']]} /></Block>
            <Block title="As it happens" wide>
                {!feed.length && <p className="empty">Waiting for something to happen. Open your site in a private window to see yourself appear; signed-in visits are not counted.</p>}
                <ul className="feed">{feed.map((x) => <li key={x.key} className="is-new"><span className="muted">{time(x.ts)}</span>
                    <span>{x.type === 'view' ? <>Opened <b>{x.path}</b></> : <><b>{x.name}</b>{x.detail && ` (${x.detail})`} on {x.path}</>} <span className="muted">&nbsp;{x.country ? country(x.country) : 'Unknown country'}{x.device && `, ${x.device.toLowerCase()}`}</span></span></li>)}</ul>
            </Block>
        </div>
    </>;
}
