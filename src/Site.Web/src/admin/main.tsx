import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, NavLink, Outlet, RouterProvider, ScrollRestoration, useLocation, useSearchParams } from 'react-router';
import './admin.css';
import { AccessRequests } from './access';
import { api, queries, send, type Me } from './api';
import { Tip } from './charts';
import { ClickMap } from './clicks';
import { EditorPage } from './editor';
import { Links } from './links';
import { LivePage } from './live';
import { PostList } from './posts';
import { Audience, Behaviour, Crawlers, Overview, PagesReport, report, Speed } from './reports';
import { Problem } from './ui';

declare module 'react' { interface CSSProperties { '--c'?: string } }

const NAV: [group: string, items: [name: string, to: string][]][] = [
    ['Visitors', [['Overview', '/'], ['Live', '/live'], ['Audience', '/audience'], ['Pages', '/pages'], ['Behaviour', '/behaviour'], ['Click map', '/clicks']]],
    ['Site', [['Speed and errors', '/speed'], ['Crawlers', '/crawlers'], ['Links', '/links'], ['Access requests', '/access']]],
    ['Writing', [['Posts', '/posts']]],
];

function Frame() {
    const [open, setOpen] = useState(false), { pathname } = useLocation(), [params] = useSearchParams();
    const demo = useQuery<Me>({ queryKey: ['me'], enabled: false }).data?.demo;
    useEffect(() => setOpen(false), [pathname]);
    // Keep the chosen period when moving between reports.
    const range = params.get('range'), search = range ? `?range=${range}` : '';
    const theme = () => {
        const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('sb-theme', next); } catch { /* private mode */ }
    };
    const leave = () => void send('logout', 'POST').then(() => queries.setQueryData<Me>(['me'], (me) => me && { ...me, signedIn: false }));
    return <div className="app">
        <div className={`side${open ? ' is-open' : ''}`}>
            <NavLink className="side__home" to={`/${search}`}>Stephan Bredenhann</NavLink>
            <button className="side__menu" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Menu</button>
            <nav aria-label="Admin">{NAV.map(([group, items]) => <div key={group}><h2>{group}</h2><ul>{items.map(([name, to]) => <li key={to}><NavLink to={to + search} end={to === '/'}>{name}</NavLink></li>)}</ul></div>)}</nav>
            <div className="side__foot"><a href="/" target="_blank">Open the site</a><button type="button" onClick={theme}>Dark or light</button><button type="button" onClick={leave}>Sign out</button></div>
        </div>
        <main>{demo && <p className="demo">Demo data. Every visit here is made up.</p>}<Outlet /></main>
        <ScrollRestoration />
    </div>;
}

const router = createBrowserRouter([{
    element: <Frame />,
    children: [
        { index: true, Component: report('Overview', Overview, (q) => <a className="button" href={`/admin/api/export.csv?${q}`} download>Export CSV</a>) },
        { path: 'live', Component: LivePage }, { path: 'audience', Component: report('Audience', Audience) }, { path: 'pages', Component: report('Pages', PagesReport) },
        { path: 'behaviour', Component: report('Behaviour', Behaviour) }, { path: 'clicks', Component: ClickMap }, { path: 'speed', Component: report('Speed and errors', Speed) },
        { path: 'crawlers', Component: report('Crawlers', Crawlers) }, { path: 'links', Component: Links }, { path: 'access', Component: AccessRequests }, { path: 'posts', Component: PostList }, { path: 'posts/:id', Component: EditorPage },
        { path: '*', element: <p className="note">There is no page here.</p> },
    ],
}], { basename: '/admin' });

function Login({ me }: { me: Me }) {
    const [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        setProblem('');
        try {
            await send('login', 'POST', { password: form.get('password'), code: form.get('code') });
            await queries.invalidateQueries();
        } catch (err) { setProblem((err as Error).message); }
        setBusy(false);
    }
    return <div className="login"><form onSubmit={(e) => void submit(e)}>
        <h1>Sign in</h1>
        {!me.enabled && <p className="note">The admin is off until ADMIN_PASSWORD is set on the server.</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <label>Password<input name="password" type="password" autoComplete="current-password" required autoFocus /></label>
        {me.needsCode && <label>Code from your authenticator app<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" required /></label>}
        <button className="primary" disabled={busy || !me.enabled}>Sign in</button>
    </form></div>;
}

function App() {
    const { data: me, error, refetch } = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('me'), staleTime: Infinity });
    const [started, setStarted] = useState(false);
    useEffect(() => { if (me?.signedIn) setStarted(true); }, [me]);
    if (error) return <Problem error={error} retry={() => void refetch()} />;
    if (!me) return null;
    return <>{!me.signedIn && <Login me={me} />}{started && <div hidden={!me.signedIn}><RouterProvider router={router} /></div>}<Tip /></>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queries}><App /></QueryClientProvider></StrictMode>);
