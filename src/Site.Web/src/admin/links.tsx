import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, send, type Report } from './api';
import { num, when } from './format';
import { Block, Head, Problem, Table, useScope } from './ui';

interface Redirect { path: string; target: string; hits: number }

export function Links() {
    const { bounds } = useScope(), client = useQueryClient(), query = new URLSearchParams(bounds).toString();
    const report = useQuery({ queryKey: ['report', query], queryFn: () => api<Report>(`report?${query}`) });
    const redirects = useQuery({ queryKey: ['redirects'], queryFn: () => api<Redirect[]>('redirects') });
    const [path, setPath] = useState(''), [target, setTarget] = useState(''), field = useRef<HTMLInputElement>(null);
    const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ['redirects'] }), client.invalidateQueries({ queryKey: ['report'] })]);
    const add = useMutation({ mutationFn: () => send('redirects', 'POST', { path, target }), onSuccess: () => { setPath(''); setTarget(''); return refresh(); } });
    const remove = useMutation({ mutationFn: (p: string) => send(`redirects?${new URLSearchParams({ path: p })}`, 'DELETE'), onSuccess: refresh });
    const error = report.error ?? redirects.error;
    if (error) return <><Head title="Links" /><Problem error={error} /></>;
    return <>
        <Head title="Links" />
        <Block title="Redirects">
            <form className="inline-form" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
                <label>When someone opens<input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/old-page" required /></label>
                <label>send them to<input ref={field} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="/new-page" required /></label>
                <button className="primary" disabled={add.isPending}>Add redirect</button>
            </form>
            {(add.error ?? remove.error) && <p className="problem" role="alert">{(add.error ?? remove.error)!.message}</p>}
            {redirects.data && <Table rows={redirects.data} empty="None yet. Renaming a published post adds one by itself." cols={[['Old address', (x) => x.path], ['Goes to', (x) => x.target], ['Used', (x) => num(x.hits), 'num'],
                ['', (x) => <button className="plain" type="button" onClick={() => remove.mutate(x.path)}>Remove</button>, 'num']]} />}
        </Block>
        <div className="grid"><Block title="Addresses that lead nowhere" wide note="break-in attempts are left out">
            {report.data && <Table rows={report.data.server.missing} empty="No broken links in this period." cols={[['Asked for', (x) => x.name], ['Linked from', (x) => x.referrer ?? 'Unknown'], ['Times', (x) => num(x.n), 'num'], ['Last', (x) => when(x.last), 'num'],
                ['', (x) => <button type="button" onClick={() => { setPath(x.name); field.current?.focus(); }}>Redirect</button>, 'num']]} />}
        </Block></div>
    </>;
}
