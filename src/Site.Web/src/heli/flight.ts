// The helicopter over the title, and the two sticks that fly it. A toy, not the sim: it levels itself and always comes back.
import { BufferAttribute, CircleGeometry, Color, DirectionalLight, DoubleSide, Euler, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PerspectiveCamera, Quaternion, RingGeometry, Scene, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FOV = 28, FACING = 2.15, clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The model, painted in the colours of this page. */
async function build() {
    const packed = await fetch('/heli-sim/heli.bin');
    if (!packed.ok) throw new Error('no model');
    const bytes = await new Response(packed.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const [{ scene: model }, paint] = await Promise.all([new GLTFLoader().parseAsync(bytes, ''), new TextureLoader().loadAsync('/heli-sim/paint.webp')]);
    paint.colorSpace = SRGBColorSpace;
    paint.flipY = false;
    paint.wrapS = paint.wrapT = 1000;
    paint.anisotropy = 8;
    const shell = new MeshStandardMaterial({ map: paint, roughness: .3, side: DoubleSide }), parts = new MeshStandardMaterial({ vertexColors: true, roughness: .55, side: DoubleSide });
    const ink = new Color('#9a80ee'), pink = new Color('#ff8fbe'), c = new Color();
    model.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        if ((o.material as MeshStandardMaterial).name === 'CanopyPaint') { o.material = shell; o.geometry.deleteAttribute('color'); return; }
        o.material = parts;
        // Black carbon becomes lilac, so it shows against the dark letters; orange becomes pink, light parts stay light.
        const from = o.geometry.getAttribute('color'), to = new Float32Array(from.count * 3);
        for (let i = 0; i < from.count; i++) {
            c.setRGB(from.getX(i), from.getY(i), from.getZ(i));
            const top = Math.max(c.r, c.g, c.b), low = Math.min(c.r, c.g, c.b);
            if (top < .16) c.lerp(ink, .9); else if (c.r === top && (top - low) / top > .55) c.copy(pink);
            c.toArray(to, i * 3);
        }
        o.geometry.setAttribute('color', new BufferAttribute(to, 3));
    });
    return model;
}

export async function startFlight() {
    const hero = document.querySelector<HTMLElement>('.hero')!, canvas = hero.querySelector('canvas')!, land = hero.querySelector('.hero__land')!, score = hero.querySelector<HTMLElement>('.hero__score')!;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    const model = await build();

    const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, 1, 40), stage = new Group(), heli = new Group(), hang = new Group();
    const sun = new DirectionalLight('#fff', 2.6);
    sun.position.set(-3, 5, 4);
    scene.add(new HemisphereLight('#ffffff', '#cdbcff', 2.1), sun, stage);
    // It turns about its middle, not about its skids.
    const MIDDLE = .19;
    model.position.y = -MIDDLE;
    hang.add(model);
    heli.add(hang);
    stage.add(heli);
    const rotor = model.getObjectByName('MainRotor')!, tail = model.getObjectByName('TailRotor')!;
    const veil = (r: number, colour: string, opacity: number) => new Mesh(new CircleGeometry(r, 64), new MeshBasicMaterial({ color: colour, transparent: true, opacity, side: DoubleSide, depthWrite: false }));
    const rim = (a: number, b: number, colour: string, opacity: number) => new Mesh(new RingGeometry(a, b, 72), new MeshBasicMaterial({ color: colour, transparent: true, opacity, side: DoubleSide, depthWrite: false }));
    const disc = new Group();
    disc.add(veil(.79, '#ffffff', .2), rim(.72, .79, '#ff8fbe', .6), rim(.6, .64, '#ffd257', .5));
    disc.rotation.x = -Math.PI / 2;
    disc.position.copy(rotor.position);
    const fan = new Group();
    fan.add(veil(.14, '#ffffff', .25), rim(.12, .14, '#ff8fbe', .7));
    fan.rotation.y = Math.PI / 2;
    fan.position.copy(tail.position);
    model.add(disc, fan);
    const shadow = veil(.5, '#38285f', .2);
    scene.add(shadow);

    // ---- the room it has: metres, with 0,0 in the middle of the picture
    let wide = 4, high = 3, ground = -1, hover = .3;
    function measure() {
        const w = hero.clientWidth, h = hero.clientHeight, upright = w < 704;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.setSize(w, h, false);
        wide = upright ? 2.45 : Math.max(3.7, w / h * 2.3);
        high = wide * h / w;
        camera.aspect = w / h;
        camera.position.z = high / 2 / Math.tan(FOV / 2 * Math.PI / 180);
        camera.updateProjectionMatrix();
        const box = land.getBoundingClientRect(), top = hero.getBoundingClientRect().top;
        ground = (.5 - (box.top - top + box.height * (upright ? .2 : .42)) / h) * high;
        hover = (.5 - (upright ? .29 : .36)) * high;
        draw();
    }

    // ---- the sticks
    const stick = { lx: 0, ly: 0, rx: 0, ry: 0 }, keys = new Set<string>(), held = { left: false, right: false };
    let touched = false, seen = true;
    const grab = () => { if (!touched) { touched = true; window.pulse?.('Heli flown'); } };
    const sides = (['left', 'right'] as const).map((side) => {
        const el = hero.querySelector<HTMLElement>(`.stick--${side}`)!, x = side === 'left' ? 'lx' : 'rx', y = side === 'left' ? 'ly' : 'ry';
        const move = (e: PointerEvent) => {
            const r = el.getBoundingClientRect(), reach = r.width * .3;
            let a = (e.clientX - r.left - r.width / 2) / reach, b = -(e.clientY - r.top - r.height / 2) / reach;
            const l = Math.hypot(a, b);
            if (l > 1) { a /= l; b /= l; }
            stick[x] = a;
            stick[y] = b;
        };
        el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); held[side] = true; grab(); move(e); });
        el.addEventListener('pointermove', (e) => { if (held[side]) move(e); });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, () => { held[side] = false; });
        return { el, side, x, y } as const;
    });
    // The same keys as in the sim. The arrows also scroll the page, so they only fly once a stick has been picked.
    const FLY = ['KeyW', 'KeyS', 'KeyA', 'KeyD'], TILT = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || !seen) return;
        const onStick = document.activeElement?.classList.contains('stick');
        if (FLY.includes(e.code) || (onStick && TILT.includes(e.code))) { keys.add(e.code); grab(); e.preventDefault(); }
    });
    addEventListener('keyup', (e) => keys.delete(e.code));
    addEventListener('blur', () => keys.clear());
    const down = (plus: string, minus: string) => (keys.has(plus) ? 1 : 0) - (keys.has(minus) ? 1 : 0);

    // ---- flying
    const p = new Vector3(0, 0, 0), v = new Vector3(), lean = { x: 0, z: 0 }, turn = new Quaternion(), tip = new Quaternion(), angles = new Euler();
    let yaw = FACING, spin = 0, time = 0, crashes = 0, gone = 0;
    interface Bit { o: Object3D; v: Vector3; w: Vector3 }
    let bits: Bit[] = [];

    function crash() {
        crashes++;
        score.textContent = `${crashes} ${crashes === 1 ? 'crash' : 'crashes'}. Repairs: R0.`;
        score.classList.remove('hop');
        void score.offsetWidth;
        score.classList.add('hop');
        if (crashes === 1) window.pulse?.('Heli crashed');
        gone = 1.9;
        heli.updateWorldMatrix(true, true);
        if (!calm.matches) model.traverse((o) => {
            if (!(o instanceof Mesh) || disc.children.includes(o) || fan.children.includes(o)) return;
            // Turning about its own middle needs the shape's middle, not the place it was drawn at.
            o.geometry.computeBoundingBox();
            const middle = o.geometry.boundingBox!.getCenter(new Vector3()), bit = new Group(), copy = new Mesh(o.geometry, o.material);
            o.matrixWorld.decompose(bit.position, bit.quaternion, copy.scale);
            bit.position.copy(middle).applyMatrix4(o.matrixWorld);
            copy.position.copy(middle).multiply(copy.scale).negate();
            bit.add(copy);
            scene.add(bit);
            const r = () => Math.random() - .5;
            bits.push({ o: bit, v: new Vector3(v.x * .5 + r() * 3.4, 1.4 + Math.random() * 2.6, r() * 1.6), w: new Vector3(r() * 16, r() * 16, r() * 16) });
        });
        heli.visible = shadow.visible = false;
    }
    function again() {
        for (const b of bits) scene.remove(b.o);
        bits = [];
        heli.visible = shadow.visible = true;
        p.set(0, high / 2 + .5 - hover, 0);
        v.set(0, -1.2, 0);
        lean.x = lean.z = 0;
        yaw = FACING;
    }

    function step(dt: number) {
        time += dt;
        if (gone > 0) {
            gone -= dt;
            for (const b of bits) {
                b.v.y -= 9.8 * dt;
                b.o.position.addScaledVector(b.v, dt);
                b.o.quaternion.premultiply(tip.setFromEuler(angles.set(b.w.x * dt, b.w.y * dt, b.w.z * dt)));
                if (b.o.position.y < ground + .03 && b.v.y < 0) { b.o.position.y = ground + .03; b.v.multiplyScalar(.55); b.v.y *= -.7; b.w.multiplyScalar(.5); }
            }
            if (gone <= 0) again();
        }
        // Until somebody takes over, it shows what the sticks do.
        const idle = !touched && !calm.matches;
        const aim = idle ? { lx: Math.sin(time * .5) * .45, ly: Math.sin(time * 1.1) * .35, rx: Math.sin(time * .8) * .55, ry: Math.sin(time * .6 + 1) * .4 } : { lx: down('KeyD', 'KeyA'), ly: down('KeyW', 'KeyS'), rx: down('ArrowRight', 'ArrowLeft'), ry: down('ArrowUp', 'ArrowDown') };
        for (const { el, side, x, y } of sides) {
            if (!held[side]) for (const k of [x, y]) stick[k] += (aim[k] - stick[k]) * Math.min(1, dt * 9);
            el.style.setProperty('--x', stick[x].toFixed(3));
            el.style.setProperty('--y', stick[y].toFixed(3));
        }
        if (gone > 0) return;

        const ease = Math.min(1, dt * 5);
        lean.x += (stick.rx * .62 - lean.x) * ease;
        lean.z += (stick.ry * .62 - lean.z) * ease;
        yaw -= stick.lx * 2.6 * dt;
        if (idle) yaw += (FACING - yaw) * Math.min(1, dt * 2.5);
        v.x += (9.8 * Math.tan(lean.x) * .55 - v.x * 1.5 - p.x * (idle ? 5 : Math.abs(stick.rx) < .08 ? 1.6 : .25)) * dt;
        v.z += (-9.8 * Math.tan(lean.z) * .5 - v.z * 1.6 - p.z * 1.1) * dt;
        const lift = idle ? stick.ly - p.y * 1.4 : Math.abs(stick.ly) < .06 ? clamp(-p.y * 1.1, -.8, .8) : stick.ly * 2.3;
        v.y += (lift - v.y) * Math.min(1, dt * 3.5);
        p.addScaledVector(v, dt);
        const side = wide / 2 - .35;
        if (Math.abs(p.x) > side) { p.x = clamp(p.x, -side, side); v.x *= -.4; }
        const roof = high / 2 - hover - .3;
        if (p.y > roof && v.y > 0) { p.y = roof; v.y = 0; }
        p.z = clamp(p.z, -2.5, 1.2);
        const floor = ground - hover + MIDDLE;
        if (p.y < floor) {
            if (v.y < -1 || Math.hypot(lean.x, lean.z) > .3) { crash(); return; }
            p.y = floor;
            v.y = Math.max(0, v.y);
            v.x *= 1 - Math.min(1, dt * 6);
        }
        spin += dt;
        rotor.rotation.y = spin * 26;
        tail.rotation.x = spin * 41;
    }

    function draw() {
        const bob = touched || calm.matches ? 0 : Math.sin(time * 1.7) * .02;
        heli.position.set(p.x, hover + p.y + bob, p.z);
        // First which way it points, then the lean, so a stick always tilts it the way you push.
        turn.setFromEuler(angles.set(0, yaw, 0));
        tip.setFromEuler(angles.set(-lean.z + .1, 0, -lean.x));
        heli.quaternion.copy(tip).multiply(turn);
        const drop = clamp((hover + p.y - ground) / high, 0, 1);
        shadow.position.set(p.x, ground - .02, p.z);
        shadow.scale.set(1.15 - drop * .7, (1.15 - drop * .7) * .13, 1);
        (shadow.material as MeshBasicMaterial).opacity = .3 - drop * .32;
        renderer.render(scene, camera);
    }

    new ResizeObserver(measure).observe(hero);
    measure();
    let last = 0, running = false;
    const frame = (now: number) => {
        if (!seen || document.hidden) { running = false; return; }
        step(Math.min(.04, (now - last) / 1000));
        last = now;
        draw();
        requestAnimationFrame(frame);
    };
    const wake = () => { if (running || !seen || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); };
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(hero);
    document.addEventListener('visibilitychange', wake);
    wake();
}
