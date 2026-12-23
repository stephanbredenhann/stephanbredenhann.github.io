// The Wing Profiler page. The words and pictures work without this; it adds the tunnel, the library and the cutting replay.
import './wing.css';
import { type Header, library, load } from './model';
import { startTabs } from './tabs';
import { startTunnel } from './tunnel';
import { startWall } from './wall';

const $ = <T extends Element>(q: string) => document.querySelector<T>(q)!;

load<Header>('/wing-profiler/tunnel.bin').then((file) => {
    const lib = library(file), tunnel = startTunnel(lib, lib.foils.find((f) => f.name.startsWith('SD7037'))!);
    startWall(lib.foils, (f) => {
        tunnel.set(f);
        $('#tunnel').scrollIntoView();
        $<HTMLElement>('[data-set=foil]').focus({ preventScroll: true });
    });
}).catch(() => document.documentElement.classList.add('plain'));

// Further down, so only when it comes near.
new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return;
    me.disconnect();
    void Promise.all([import('./cut'), load<Parameters<typeof import('./cut')['startCut']>[0]['head']>('/wing-profiler/cut.bin')]).then(([cut, file]) => cut.startCut(file)).catch(() => $('.cut__view').remove());
}, { rootMargin: '900px' }).observe($('.cut__view'));

startTabs();

const agent = navigator.userAgent, os = /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) && !/Android/.test(agent) ? 'Linux' : '';
if (os) $('[data-get]').textContent = `Download for ${os}`;
if (os === 'Windows') {
    const from = $<HTMLAnchorElement>('[data-os=windows] a'), get = $<HTMLAnchorElement>('[data-get]');
    get.href = from.href;
    get.setAttribute('download', '');
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(button.dataset.copy!); button.textContent = 'Copied'; } catch { button.textContent = 'Select it'; }
    setTimeout(() => { button.textContent = 'Copy'; }, 1600);
});
