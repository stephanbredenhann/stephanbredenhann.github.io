import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { api, queries, send, type Post, type PostRow } from './api';
import { num, when } from './format';
import { Head, Problem, Table } from './ui';

const state = (p: PostRow) => (p.live ? `Published ${when(p.publishedAt!)}` : p.published ? `Goes out ${when(p.publishedAt!)}` : `Draft, edited ${when(p.updatedAt)}`);

export function PostList() {
    const go = useNavigate();
    const { data, error, refetch } = useQuery({ queryKey: ['posts'], queryFn: () => api<PostRow[]>('posts'), staleTime: 0 });
    const add = useMutation({ mutationFn: () => send<Post>('posts', 'POST'), onSuccess: (p) => { queries.setQueryData(['post', p.id], p); void go(`/posts/${p.id}`); } });
    return <>
        <Head title="Posts" filters={false}><a className="button" href="/admin/api/posts.zip" download>Export</a><button className="primary" type="button" disabled={add.isPending} onClick={() => add.mutate()}>New post</button></Head>
        {add.error && <Problem error={add.error} />}
        {error ? <Problem error={error} retry={() => void refetch()} /> : data && <Table rows={data} empty="No posts yet. The blog stays hidden on your site until you publish the first one." cols={[
            ['Title', (p) => <Link to={`/posts/${p.id}`}>{p.title || 'Untitled'}</Link>], ['', state], ['Words', (p) => num(p.words), 'num'], ['', (p) => p.live && <a href={`/blog/${p.slug}`} target="_blank">View</a>, 'num']]} />}
    </>;
}
