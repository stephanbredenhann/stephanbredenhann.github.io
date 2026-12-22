import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, send } from './api';
import { when } from './format';
import { Block, Head, Problem, Table } from './ui';

interface Request { id: number; ts: string; project: string; email: string; github: string; why: string; mailedAt: string | null; settings: string[] }

/** People who asked to see the source of a private project. */
export function AccessRequests() {
    const client = useQueryClient();
    const { data, error } = useQuery({ queryKey: ['access'], queryFn: () => api<{ mail: boolean; requests: Request[] }>('access') });
    const remove = useMutation({ mutationFn: (id: number) => send(`access/${id}`, 'DELETE'), onSuccess: () => client.invalidateQueries({ queryKey: ['access'] }) });
    const problem = error ?? remove.error;
    return <>
        <Head title="Access requests" filters={false} />
        {problem && <Problem error={problem} />}
        {data && !data.mail && <p className="note">Requests are not mailed yet. Set RESEND_API_KEY and RESEND_FROM on the server.</p>}
        {data && <Block title="Requests" note="add someone on GitHub to say yes">
            <Table rows={data.requests} empty="Nobody has asked yet." cols={[
                ['Who', (r) => <a href={`https://github.com/${r.github}`} target="_blank" rel="noreferrer">{r.github}</a>], ['Project', (r) => r.project], ['Why', (r) => r.why || 'Not given'],
                ['Email', (r) => <a href={`mailto:${r.email}`}>{r.email}</a>], ['Asked', (r) => when(r.ts), 'num'], ['Mailed', (r) => (r.mailedAt ? 'Yes' : 'No')],
                ['', (r) => r.settings.map((s, i) => <a key={s} href={s} target="_blank" rel="noreferrer">{r.settings.length > 1 ? `Add on GitHub (${i + 1}) ` : 'Add on GitHub'}</a>)],
                ['', (r) => <button className="plain" type="button" onClick={() => remove.mutate(r.id)}>Remove</button>, 'num'],
            ]} />
        </Block>}
    </>;
}
