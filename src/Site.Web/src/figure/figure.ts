// The one object on the homepage: a few thousand characters hanging in space. They arrive as a flat page of text, rise
// into a portrait, and become something else for every project you scroll to.
import { CanvasTexture, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer } from 'three';
import elephantUrl from './elephant.bin?url';
import faceUrl from './face.bin?url';
import type { Order } from './worker';
import { dice, makeShape, readElephant, readFace, type Cloud, type Drawn, type Shape } from './shapes';

/** Characters found in code. They are put in order of how much ink they hold once the font is known. */
const CHARACTERS = '.,:;-=+*/<>(){}[]!?%&#$@01aesm';
const CELL = 64;
const FOV = 24;
const MORPH_SECONDS = 1.7;

const vertex = /* glsl */ `
attribute vec4 placeA, placeB, normalA, normalB; // position + tone, direction + presence
attribute vec2 trait; // random, row from top 0..1
uniform float uSolid, uTime, uMix, uRise, uPrint, uInvert, uSize, uGlyphs, uSweep, uWave, uRun;
uniform vec2 uPointer;
uniform vec3 uSway;
varying vec2 vUv;
varying float vGlyph, vInk;

float lit(vec4 n) {
    if (dot(n.xyz, n.xyz) < .5) return 1.;
    vec3 v = normalize(mat3(modelViewMatrix) * n.xyz);
    return (.1 + .95 * max(0., dot(v, normalize(vec3(-.45, .7, .55))))) * smoothstep(-.02, .1, v.z);
}
void main() {
    float mine = smoothstep(0., 1., clamp(uMix * 1.6 - trait.x * .25 - trait.y * .35, 0., 1.));
    float away = sin(mine * 3.14159);
    vec3 place = mix(placeA.xyz, placeB.xyz, mine);
    vec3 drift = vec3(sin(trait.x * 91.), sin(trait.x * 57. + 1.), sin(trait.x * 73. + 2.));
    place += drift * away * .11;

    // The radar's beam, and a voice that keeps talking.
    float turn = fract(atan(place.z, place.x) / 6.28318 - uTime * .13);
    float beam = mix(1., .55 + 1.9 * exp(-(1. - turn) * 7.), uSweep * step(abs(place.y), .004));
    place.y *= 1. + uWave * step(place.x, .02) * .38 * sin(uTime * 3.2 + floor((place.x + .464) / .048) * 2.1);

    // Loose parts swing, the far end a moment after the near end.
    float loose = max(0., mix(normalA.w, normalB.w, mine) - 1.);
    place += uSway * loose * sin(uTime * 1.35 - loose * .9);
    // One runner per ridge, each at a pace of their own.
    float ridge = floor((place.z + .45) / .3), at_x = fract(uTime * (.085 - ridge * .017) + ridge * .31) * 1.1 - .55;
    float runner = uRun * step(.5, loose) * exp(-pow((place.x - at_x) / .022, 2.)) * (1. - away);
    place.y += runner * .045;

    float light = mix(1., .92, away) + runner;
    float toneA = placeA.w * lit(normalA), toneB = placeB.w * lit(normalB);
    float tone = clamp(mix(toneA, toneB, mine) * light * beam, 0., 1.);
    float there = clamp(mix(normalA.w, normalB.w, mine), 0., 1.);
    // A side that faces away is not dark, it is not there.
    float faces = mix(step(.0001, toneA), step(.0001, toneB), mine);
    tone = mix(tone, pow(1. - tone, .8), uInvert);

    // At first every character weighs the same, like any page of text.
    float early = .25 + .4 * fract(trait.x * 91.7);
    float rise = smoothstep(0., 1., clamp(uRise * 1.7 - (1. - trait.y) * .35 - trait.x * .35, 0., 1.));
    float ink = mix(early, tone, rise) * there * faces;

    vec4 at = modelViewMatrix * vec4(place.xy, place.z * rise, 1.);
    vec4 clip = projectionMatrix * at;
    // The pointer pulls characters towards you and lets them drift back.
    vec2 shape = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.);
    float near = exp(-pow(distance(clip.xy / clip.w * shape, uPointer) * 5.5, 2.)) * rise;
    at.z += near * (.05 + .16 * trait.x);
    at.xy += near * .012 * vec2(sin(uTime * 2. + trait.x * 40.), cos(uTime * 1.7 + trait.x * 60.));

    // Now and then a character changes into another of about the same weight. In flight they all do.
    float restless = step(.93 - away * .5, fract(trait.x * 17. + floor(uTime * 3. + trait.x * 9.) * .37)) * (fract(trait.x * 53. + away) - .5) * (4. + away * 14.);
    vGlyph = clamp(floor(ink * (uGlyphs - .01) + restless), 0., uGlyphs - 1.);
    vInk = smoothstep(.015, .09, ink) * mix(.42, 1., smoothstep(0., .6, ink)) * step(trait.y * .86 + trait.x * .1, uPrint);
    vUv = uv;
    // The first pass draws nothing but remembers what is in front, so nothing behind it shines through.
    float shown = mix(step(.001, vInk), step(.01, there * faces) * step(trait.y * .86 + trait.x * .1, uPrint), uSolid);
    at.xy += position.xy * uSize * shown * mix(vec2(1.), vec2(.62, .84), uSolid);
    at.z -= uSize * 1.5 * uSolid;
    gl_Position = projectionMatrix * at;
}`;

const fragment = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uColour;
uniform float uGlyphs;
varying vec2 vUv;
varying float vGlyph, vInk;
void main() {
    float a = texture2D(uAtlas, vec2((vGlyph + clamp(vUv.x, .02, .98)) / uGlyphs, vUv.y)).a;
    if (a * vInk < .02) discard;
    gl_FragColor = vec4(uColour, a * vInk);
}`;

function atlas() {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    canvas.width = canvas.height = CELL;
    const draw = (c: string, x: number) => {
        ctx.font = `700 ${CELL * 1.08}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(c, x + CELL / 2, CELL * .53);
    };
    const weighed = [...CHARACTERS].map((c) => {
        ctx.clearRect(0, 0, CELL, CELL);
        draw(c, 0);
        const px = ctx.getImageData(0, 0, CELL, CELL).data;
        let ink = 0;
        for (let i = 3; i < px.length; i += 4) ink += px[i];
        return { c, ink };
    }).sort((a, b) => a.ink - b.ink);
    canvas.width = CELL * weighed.length;
    weighed.forEach(({ c }, i) => draw(c, i * CELL));
    const texture = new CanvasTexture(canvas);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 4;
    return { texture, count: weighed.length };
}

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export async function startFigure(canvas: HTMLCanvasElement) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
    const [faceFile, elephantFile] = await Promise.all([faceUrl, elephantUrl].map(async (url) => (await fetch(url)).arrayBuffer()));
    const face = readFace(faceFile);
    const n = face.place.length / 4;
    const made = new Map<Shape, Cloud>([['elephant', readElephant(elephantFile, n)]]);
    const cloud = (name: Shape) => made.get(name) ?? made.set(name, makeShape(name as Drawn, face)).get(name)!;

    // ---- which part of the page is being read
    const parts = [...document.querySelectorAll<HTMLElement>('[data-shape]')].map((el) => ({ el, shape: el.dataset.shape as Shape }));
    const lines = [...document.querySelectorAll<HTMLElement>('.scene__text > *')];
    const reading = () => (parts.find((p) => p.el.getBoundingClientRect().bottom > innerHeight * .5) ?? parts.at(-1)!).shape;
    let current = reading();

    // ---- the characters
    const { texture, count } = atlas();
    const geometry = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('uv', quad.getAttribute('uv'));
    const traits = new Float32Array(n * 2), random = dice(23);
    for (let i = 0; i < n; i++) traits.set([random(), i / n], i * 2);
    geometry.setAttribute('trait', new InstancedBufferAttribute(traits, 2));
    const first = cloud(current);
    const buffer = (name: string, from: Float32Array) => {
        const attribute = new InstancedBufferAttribute(from.slice(), 4).setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
        return attribute;
    };
    const placeA = buffer('placeA', first.place), placeB = buffer('placeB', first.place), normalA = buffer('normalA', first.normal), normalB = buffer('normalB', first.normal);
    geometry.instanceCount = n;
    const uniforms = {
        uTime: { value: 0 }, uMix: { value: 1 }, uRise: { value: 0 }, uPrint: { value: 0 }, uInvert: { value: 0 }, uSize: { value: first.step * 1.3 }, uGlyphs: { value: count },
        uSweep: { value: first.sweep ?? 0 }, uWave: { value: first.wave ?? 0 }, uRun: { value: first.run ?? 0 }, uSway: { value: new Vector3(...(first.sway ?? [0, 0, 0])) }, uPointer: { value: new Vector2(9, 9) }, uAtlas: { value: texture }, uColour: { value: [1, 1, 1] },
    };
    const body = new Group(), scene = new Scene();
    const layer = (solid: boolean) => {
        const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: solid ? 'void main() {}' : fragment, uniforms: { ...uniforms, uSolid: { value: solid ? 1 : 0 } }, transparent: true, depthWrite: solid, colorWrite: !solid });
        const mesh = new Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = solid ? 0 : 1;
        body.add(mesh);
    };
    layer(true);
    layer(false);
    scene.add(body);
    const camera = new PerspectiveCamera(FOV, 1, .1, 60);

    /** Pins every character where it is now, so a new shape can start from there. */
    function settle() {
        for (let i = 0; i < n; i++) {
            const m = smooth(uniforms.uMix.value * 1.6 - traits[i * 2] * .25 - traits[i * 2 + 1] * .35);
            if (m === 0) continue;
            for (let k = i * 4; k < i * 4 + 4; k++) {
                placeA.array[k] += (placeB.array[k] - placeA.array[k]) * m;
                normalA.array[k] = m > .5 || k % 4 === 3 ? normalA.array[k] + (normalB.array[k] - normalA.array[k]) * (k % 4 === 3 ? m : 1) : normalA.array[k];
            }
        }
        placeA.needsUpdate = normalA.needsUpdate = true;
    }
    function become(name: Shape) {
        const next = cloud(name);
        settle();
        placeB.array.set(next.place);
        normalB.array.set(next.normal);
        placeB.needsUpdate = normalB.needsUpdate = true;
        uniforms.uMix.value = calm.matches ? 1 : 0;
        current = name;
    }

    // ---- where it stands: beside the text, or above it when the window is taller than it is wide
    const stage = { fit: 1, upright: false };
    const pose = { pitch: first.pitch, yaw: first.yaw, fit: first.fit, x: first.shift[0], y: first.shift[1] };
    function measure() {
        const w = canvas.clientWidth, h = canvas.clientHeight, seen = document.documentElement.clientHeight;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.setSize(w, h, false);
        stage.upright = w <= seen;
        const box = document.querySelector<HTMLElement>('.scene')!, css = getComputedStyle(box);
        const left = parseFloat(css.paddingLeft), wide = w - left - parseFloat(css.paddingRight);
        const cx = stage.upright ? w / 2 : left + wide * .73, short = seen < 700, cy = stage.upright ? seen * (short ? .235 : .26) : seen / 2;
        const room = stage.upright ? { w: w - 40, h: seen * (short ? .39 : .47) } : { w: wide * .54 + Math.min(left, 80), h: seen };
        stage.fit = Math.min(room.h, room.w / .84);
        camera.aspect = w / h;
        // Moves the picture, not the camera, so the figure is never seen from the side.
        camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
        aimed.w = w; aimed.h = h; aimed.cx = cx; aimed.cy = cy;
        drawn = false;
    }
    const aimed = { w: 1, h: 1, cx: 0, cy: 0, x: 0, y: 0, nowX: 0, nowY: 0 }, touch = new Vector2(9, 9);
    let drawn = false;

    let paper = false;
    const theme = () => {
        const light = document.documentElement.dataset.theme === 'light';
        paper = light;
        uniforms.uInvert.value = light && cloud(current).photo ? 1 : 0;
        uniforms.uColour.value = light ? [.07, .07, .08] : [.96, .96, .97];
        drawn = false;
    };
    new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    theme();
    new ResizeObserver(measure).observe(canvas);
    measure();

    function scrolled() {
        const now = reading();
        if (now !== current) become(now);
        // Text bows out before it reaches the section's name at the top, or on a tall window the figure.
        const h = document.documentElement.clientHeight;
        for (const el of lines) {
            const { top } = el.getBoundingClientRect();
            // A form being filled in stays readable.
            el.style.opacity = el.querySelector('.ask-for[open]') ? '1' : String(smooth(stage.upright ? (top / h - .26) / .16 : (top - 26) / 26));
        }
        drawn = false;
    }
    addEventListener('scroll', scrolled, { passive: true });
    addEventListener('resize', scrolled);

    addEventListener('pointermove', (e) => {
        touch.set((e.clientX / aimed.w * 2 - 1) * camera.aspect, 1 - e.clientY / aimed.h * 2);
        const near = (v: number) => Math.max(-1, Math.min(1, v));
        // A mouse is looked at. A finger that moves sideways turns the figure; up and down is for scrolling.
        aimed.x = e.pointerType === 'mouse' ? near((e.clientX - aimed.cx) / aimed.w * 1.5) : near((e.clientX - held) / aimed.w * 2.4) * 1.6;
        aimed.y = e.pointerType === 'mouse' ? near((e.clientY - aimed.cy) / aimed.h * 2) : 0;
    }, { passive: true });
    let held = 0;
    addEventListener('pointerdown', (e) => { held = e.clientX; }, { passive: true });
    const let_go = () => { touch.set(9, 9); aimed.x = aimed.y = 0; };
    document.documentElement.addEventListener('pointerleave', let_go);
    for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, (e) => { if (e.pointerType !== 'mouse') let_go(); });

    const sway = new Vector3();
    let began = 0, last = 0;
    renderer.setAnimationLoop((ms) => {
        began ||= ms;
        const t = (ms - began) / 1000, dt = Math.min(.05, (ms - last) / 1000), still = calm.matches;
        last = ms;
        const gone = current === 'away' && uniforms.uMix.value >= 1;
        if (drawn && (still || gone)) return;
        const target = cloud(current), to = (now: number, end: number, speed: number) => (still ? end : now + (end - now) * (1 - Math.exp(-dt * speed)));
        uniforms.uTime.value = still ? 0 : t;
        uniforms.uPrint.value = still ? 1 : Math.min(1, t / 1.1);
        uniforms.uRise.value = still ? 1 : 1 - (1 - Math.max(0, Math.min(1, (t - .9) / 2.2))) ** 3;
        uniforms.uMix.value = Math.min(1, uniforms.uMix.value + dt / MORPH_SECONDS);
        uniforms.uSize.value = to(uniforms.uSize.value, target.step * 1.3, 3);
        uniforms.uInvert.value = to(uniforms.uInvert.value, paper && target.photo ? 1 : 0, 4);
        uniforms.uSweep.value = to(uniforms.uSweep.value, target.sweep ?? 0, 3);
        uniforms.uWave.value = to(uniforms.uWave.value, target.wave ?? 0, 3);
        uniforms.uRun.value = to(uniforms.uRun.value, target.run ?? 0, 3);
        uniforms.uSway.value.lerp(sway.set(...(target.sway ?? [0, 0, 0])), still ? 1 : 1 - Math.exp(-dt * 3));
        pose.pitch = to(pose.pitch, target.pitch, 3);
        pose.yaw = to(pose.yaw, target.yaw, 3);
        pose.fit = to(pose.fit, target.fit, 3);
        pose.x = to(pose.x, target.shift[0], 3);
        pose.y = to(pose.y, target.shift[1], 3);
        body.position.set(pose.x, pose.y, 0);
        aimed.nowX = still ? 0 : to(aimed.nowX, aimed.x, 4);
        aimed.nowY = still ? 0 : to(aimed.nowY, aimed.y, 4);
        const pointer = uniforms.uPointer.value;
        pointer.lerp(touch, still || touch.x > 8 || pointer.x > 8 ? 1 : 1 - Math.exp(-dt * 9));
        body.rotation.set(pose.pitch + aimed.nowY * .16, pose.yaw + aimed.nowX * (target.photo ? .3 : .48) + (still ? 0 : Math.sin(t * .45) * .1 * uniforms.uRise.value), 0);
        camera.position.z = aimed.h / 2 / Math.tan(FOV / 2 * Math.PI / 180) / (stage.fit * pose.fit);
        renderer.render(scene, camera);
        drawn = true;
    });
    scrolled();
    const names = [...new Set(parts.map((p) => p.shape))].filter((name): name is Drawn => !made.has(name)), worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: [name, ready] }: MessageEvent<[Drawn, Cloud]>) => {
        // Someone who got there first has it already.
        if (!made.has(name)) made.set(name, ready);
        if (name === names.at(-1)) worker.terminate();
    };
    worker.postMessage({ face, names } satisfies Order);
}
