// Cuts the subject out of a photo and works out how near everything is. Both models run here, in the browser: the photo
// goes nowhere. They are fetched once and kept. The server gives this file a policy of its own that allows it.
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasmUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';

env.wasm.wasmPaths = { wasm: new URL(wasmUrl, location.href).href };
env.wasm.numThreads = 1;

export type Job = 'mask' | 'depth';
export interface Ask { id: number; job: Job; pixels: ImageData }
export type Tell = { id: number; loaded: number } | { id: number; map: Float32Array } | { id: number; error: string };

// Pinned to one version each, so a change over there cannot change anything here. Both are Apache 2.0.
const MODELS = {
    mask: { url: 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx', step: 32, side: 512, longest: false, mean: [.5, .5, .5], std: [.5, .5, .5] },
    depth: { url: 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx', step: 14, side: 700, longest: true, mean: [.485, .456, .406], std: [.229, .224, .225] },
};
const ready = new Map<Job, Promise<InferenceSession>>();

async function load(job: Job, progress: (k: number) => void) {
    const { url } = MODELS[job], shelf = await caches.open('character-art-models');
    let answer = await shelf.match(url);
    if (!answer) {
        const fresh = await fetch(url);
        if (!fresh.ok || !fresh.body) throw new Error(`The model could not be downloaded (${fresh.status})`);
        const total = Number(fresh.headers.get('content-length')) || 1, parts: Uint8Array<ArrayBuffer>[] = [];
        let got = 0;
        for (const reader = fresh.body.getReader(); ;) {
            const { done, value } = await reader.read();
            if (done) break;
            parts.push(value);
            progress(Math.min(1, (got += value.length) / total));
        }
        answer = new Response(new Blob(parts));
        await shelf.put(url, answer.clone()).catch(() => { /* no room: it is fetched again next time */ });
    }
    return InferenceSession.create(new Uint8Array(await answer.arrayBuffer()), { executionProviders: ['wasm'] });
}

function resize(from: ImageData, w: number, h: number) {
    const a = new OffscreenCanvas(from.width, from.height), b = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    a.getContext('2d')!.putImageData(from, 0, 0);
    b.imageSmoothingQuality = 'high';
    b.drawImage(a, 0, 0, w, h);
    return b.getImageData(0, 0, w, h).data;
}

async function run(job: Job, pixels: ImageData, progress: (k: number) => void) {
    if (!ready.has(job)) ready.set(job, load(job, progress).catch((e) => { ready.delete(job); throw e; }));
    const session = await ready.get(job)!, { step, side, longest, mean, std } = MODELS[job], { width: W, height: H } = pixels;
    const k = Math.min(side / (longest ? Math.max(W, H) : Math.min(W, H)), 1024 / Math.max(W, H)), [w, h] = [W, H].map((v) => Math.max(step, Math.round(v * k / step) * step));
    const small = resize(pixels, w, h), input = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) input[c * w * h + i] = (small[i * 4 + c] / 255 - mean[c]) / std[c];
    const out = (await session.run({ [session.inputNames[0]]: new Tensor('float32', input, [1, 3, h, w]) }))[session.outputNames[0]];
    const map = out.data as Float32Array, [mh, mw] = out.dims.slice(-2);
    // Back to the size of the photo, smoothly.
    const full = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
        const v = Math.max(0, Math.min(mh - 1, (y + .5) / H * mh - .5)), r = Math.min(mh - 2, Math.floor(v)), b = v - r;
        for (let x = 0; x < W; x++) {
            const u = Math.max(0, Math.min(mw - 1, (x + .5) / W * mw - .5)), c = Math.min(mw - 2, Math.floor(u)), a = u - c, i = r * mw + c;
            full[y * W + x] = (map[i] * (1 - a) + map[i + 1] * a) * (1 - b) + (map[i + mw] * (1 - a) + map[i + mw + 1] * a) * b;
        }
    }
    return full;
}

// One at a time: both want all the memory they can get.
let line: Promise<unknown> = Promise.resolve();
onmessage = ({ data: { id, job, pixels } }: MessageEvent<Ask>) => {
    line = line.then(async () => {
        try {
            const map = await run(job, pixels, (loaded) => postMessage({ id, loaded } satisfies Tell));
            postMessage({ id, map } satisfies Tell, { transfer: [map.buffer] });
        } catch (e) { postMessage({ id, error: (e as Error).message } satisfies Tell); }
    });
};
