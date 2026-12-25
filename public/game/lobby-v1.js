// Free-drive lobby: the player starts on foot in the dealership lot, opens the
// driver's door of the car they picked, gets in, finds the start button, starts
// the engine, shuts the door and drives out to the highway.
import {
    cn as Std, in as Mesh, wt as Cyl, an as Basic, Kn as V3, rn as M4, wn as Quat,
    ht as BufGeo, Ot as Euler, Nt as Group, ft as Box3, gt as CanvasTex, kn as SRGB, yn as Plane
} from "./index-v6.js";
import { buildWorld, LOT, ROAD, ROAD_Z, HIGHWAY_X, CAR_SPOT, SPAWN, SHOWROOM_Z } from "./lobby-world-v1.js";

// ---- feel ----
const WALK_SPEED = 3.4, RUN_SPEED = 5.8, EYE_HEIGHT = 1.68, BODY_RADIUS = .36;
const REACH = 2.3;            // how close to the door handle the player must stand
const AIM_CONE = .1;          // radians around the start button that count as aiming at it
const DOOR_TIME = .85, ENTER_TIME = 1.7;
const ACCEL = 5.2, BRAKE = 13, DRAG = .55, LOT_TOP = 24, REVERSE_TOP = 5, WHEELBASE = 2.7, STEER_LOCK = .55;
const HANDOFF_KMH = 70;

const DOORS = {
    svj: `scissor`, revuelto: `scissor`, veneno: `scissor`, jesko: `scissor`,
    laferrari: `butterfly`, valhalla: `butterfly`, tourbillon: `butterfly`, "utopia-roadster": `butterfly`,
    huayra: `gull`, valkyrie: `gull`
};
// Where the start button sits, as an offset from the driver's eyes.
const START_SPOTS = {
    console: [.36, -.42, -.5], consoleLow: [.37, -.5, -.36], wheel: [-.07, -.33, -.4], wheelRight: [.08, -.33, -.4], dash: [.25, -.3, -.56]
};
const START_KIND = {
    revuelto: `console`, svj: `console`, veneno: `console`, "huracan-evo": `console`, urus: `console`, jesko: `console`,
    huayra: `console`, "utopia-roadster": `console`, valhalla: `console`,
    m2: `consoleLow`, "m4-competition": `consoleLow`, "m8-competition": `consoleLow`,
    laferrari: `wheel`, valkyrie: `wheel`, chiron: `wheelRight`, "chiron-ss300": `wheelRight`, "voiture-noire": `wheelRight`, tourbillon: `wheelRight`,
    "mustang-rtr": `dash`, demon: `dash`
};
const DECOR = [
    [`ferrari`, -9, SHOWROOM_Z - 8.5, -.6], [`bugatti`, 9, SHOWROOM_Z - 8.5, .7],
    [`porsche`, -19.5, 17.4, 0], [`mustang`, -7.5, 17.4, 0], [`suv`, 10.5, 17.3, Math.PI], [`sedan`, 22.5, 17.4, 0],
    [`hatch`, -22.5, -17.6, Math.PI], [`pickup`, 19.5, -17.4, Math.PI]
];

const TEXT = {
    pt: {
        walk: `Vá até o seu carro e abra a porta do motorista`, open: `Abrir porta`, close: `Fechar porta`, enter: `Entrar no carro`, exit: `Sair do carro`,
        find: `Olhe em volta e mire no botão de partida para ligar o carro`, start: `Ligar o motor`, shut: `Feche a porta para sair dirigindo`,
        drive: `Dirija pelo estacionamento e siga as placas até a rodovia`, skip: `Ir direto para a rodovia`, cam: `Câmera`,
        lookTouch: `Arraste o dedo para olhar`, lookMouse: `Segure o botão direito do mouse e arraste para olhar`, move: `WASD para andar · Shift para correr`,
        driveKeys: `W/S acelerar e frear · A/D virar · C câmera`, other: `Este não é o seu carro`, highway: `Rodovia`
    },
    en: {
        walk: `Walk to your car and open the driver's door`, open: `Open door`, close: `Close door`, enter: `Get in`, exit: `Get out`,
        find: `Look around and aim at the start button to start the car`, start: `Start engine`, shut: `Close the door to drive away`,
        drive: `Drive through the lot and follow the signs to the highway`, skip: `Go straight to the highway`, cam: `Camera`,
        lookTouch: `Drag a finger to look`, lookMouse: `Hold the right mouse button and drag to look`, move: `WASD to walk · Shift to run`,
        driveKeys: `W/S throttle and brake · A/D steer · C camera`, other: `This is not your car`, highway: `Highway`
    }
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

// ---------------------------------------------------------------------------
// Car scan: one pass over the model, in car space, that cuts the driver's door
// out of the body and finds the surface the start button sits on.
// ---------------------------------------------------------------------------
function measureCar(s3, eye) {
    const car = s3.player;
    // Bodywork only: light cones, halos and flames hang off the same group.
    const box = new Box3, part = new Box3, size = new V3;
    car.traverse(o => {
        if (!o.isMesh || !o.visible || !o.material?.isMeshStandardMaterial || o.material.depthWrite === false || o.userData.cabinOnly) return;
        part.setFromObject(o), part.getSize(size);
        if (size.x < 3 && size.z < 7 && size.y < 2.6 && Math.abs(part.min.z) < 4 && Math.abs(part.max.z) < 4) box.union(part);
    });
    if (box.isEmpty()) box.set(new V3(-1, 0, -2.3), new V3(1, 1.25, 2.3));
    const half = Math.min(1.2, Math.max(-box.min.x, box.max.x)), height = Math.min(2, box.max.y);
    const p = new V3;
    let front = -1.35, rear = 1.35, radius = .34;
    if (s3.playerWheels.length) {
        const zs = s3.playerWheels.map(w => (w.mesh.getWorldPosition(p), radius = w.radius || radius, p.z));
        front = Math.min(...zs), rear = Math.max(...zs);
    }
    const body = half - .09; // mirrors stick out past the bodywork
    return {
        half, body, height, radius, length: Math.min(5.6, box.max.z - box.min.z),
        doorFront: Math.max(front + radius + .08, eye[2] - .95),
        doorRear: Math.min(rear - radius - .08, eye[2] + .62),
        sill: Math.max(.22, radius * .72)
    };
}

function scanCar(s3, eye, dims, kind, spot) {
    const car = s3.player;
    car.updateMatrixWorld(true);
    const inv = new M4().copy(car.matrixWorld).invert(), m = new M4, v = new V3;
    const skip = new Set;
    for (const w of s3.playerWheels) w.mesh.traverse(o => skip.add(o));
    s3.steeringWheel?.traverse(o => skip.add(o));
    const low = eye[1] - .28, high = eye[1] + .05, roof = dims.height - .2;
    const inDoor = (x, y, z) => {
        if (z < dims.doorFront || z > dims.doorRear || y < dims.sill || x > 0) return false;
        const t = clamp((y - low) / (high - low), 0, 1);
        if (x < -lerp(dims.body - .33, .58, t)) return true;
        return kind === `gull` && y > roof && x < -.26;
    };
    // Ray from the driver's eyes toward where the start button should be.
    const dir = new V3(spot[0] - eye[0], spot[1] - eye[1], spot[2] - eye[2]);
    const want = dir.length();
    dir.normalize();
    let hitT = Infinity, hitN = null;
    const e1 = new V3, e2 = new V3, pv = new V3, tv = new V3, qv = new V3, a = new V3, b = new V3, c = new V3, o = new V3(eye[0], eye[1], eye[2]);
    const rayHit = () => {
        e1.subVectors(b, a), e2.subVectors(c, a), pv.crossVectors(dir, e2);
        const det = e1.dot(pv);
        if (Math.abs(det) < 1e-9) return;
        tv.subVectors(o, a);
        const u = tv.dot(pv) / det;
        if (u < 0 || u > 1) return;
        qv.crossVectors(tv, e1);
        const w = dir.dot(qv) / det;
        if (w < 0 || u + w > 1) return;
        const t = e2.dot(qv) / det;
        if (t > .22 && t < hitT) hitT = t, hitN = new V3().crossVectors(e1, e2).normalize();
    };
    const parts = [];
    const meshes = [];
    car.traverse(obj => {
        if (obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh && !skip.has(obj) && !Array.isArray(obj.material) && !obj.userData.cabinOnly && obj.geometry?.attributes?.position) meshes.push(obj);
    });
    for (const mesh of meshes) {
        const geo = mesh.geometry, pos = geo.attributes.position, n = pos.count;
        m.multiplyMatrices(inv, mesh.matrixWorld);
        const local = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) v.fromBufferAttribute(pos, i).applyMatrix4(m), local[i * 3] = v.x, local[i * 3 + 1] = v.y, local[i * 3 + 2] = v.z;
        const idx = geo.index?.array, tris = (idx ? idx.length : n) / 3 | 0;
        const mat = mesh.material, clear = mat.transparent || mat.transmission > 0 || mat.opacity < 1;
        const door = [], rest = [];
        for (let t = 0; t < tris; t++) {
            const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
            const ax = local[i0 * 3], ay = local[i0 * 3 + 1], az = local[i0 * 3 + 2];
            const isDoor = inDoor(ax, ay, az) && inDoor(local[i1 * 3], local[i1 * 3 + 1], local[i1 * 3 + 2]) && inDoor(local[i2 * 3], local[i2 * 3 + 1], local[i2 * 3 + 2]);
            (isDoor ? door : rest).push(i0, i1, i2);
            if (!clear && !isDoor && Math.abs(ax - eye[0]) < 1.2 && Math.abs(az - eye[2]) < 1.4) {
                a.set(ax, ay, az), b.set(local[i1 * 3], local[i1 * 3 + 1], local[i1 * 3 + 2]), c.set(local[i2 * 3], local[i2 * 3 + 1], local[i2 * 3 + 2]), rayHit();
            }
        }
        if (door.length) parts.push({ mesh, door, rest });
    }
    const point = new V3(spot[0], spot[1], spot[2]);
    let normal = new V3(-dir.x, -dir.y, -dir.z);
    if (hitN && hitT > want - .3 && hitT < want + .45) {
        point.copy(o).addScaledVector(dir, hitT);
        if (hitN.dot(dir) > 0) hitN.negate();
        normal = hitN;
    }
    return { parts, point, normal };
}

function subGeometry(source, indices) {
    const geo = new BufGeo;
    for (const name in source.attributes) geo.setAttribute(name, source.attributes[name]);
    geo.setIndex(indices);
    geo.boundingSphere = source.boundingSphere?.clone() ?? null, geo.boundingBox = source.boundingBox?.clone() ?? null;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    return geo;
}

function buildDoor(s3, parts, dims, kind, eye) {
    const car = s3.player, pivot = new Group;
    pivot.name = `driver-door`;
    const hingeZ = dims.doorFront + .04;
    if (kind === `gull`) pivot.position.set(-.3, dims.height - .08, (dims.doorFront + dims.doorRear) / 2);
    else if (kind === `scissor`) pivot.position.set(-(dims.body - .12), .62, hingeZ);
    else if (kind === `butterfly`) pivot.position.set(-(dims.body - .3), eye[1] - .05, hingeZ + .1);
    else pivot.position.set(-(dims.body - .06), .6, hingeZ);
    car.add(pivot), car.updateMatrixWorld(true);
    const restore = [];
    for (const { mesh, door, rest } of parts) {
        const original = mesh.geometry;
        const leaf = new Mesh(subGeometry(original, door), mesh.material);
        leaf.name = mesh.name + `:door`, leaf.castShadow = mesh.castShadow, leaf.receiveShadow = mesh.receiveShadow, leaf.userData.noDamage = true;
        leaf.position.copy(mesh.position), leaf.quaternion.copy(mesh.quaternion), leaf.scale.copy(mesh.scale);
        mesh.parent.add(leaf), leaf.updateMatrixWorld(true), pivot.attach(leaf);
        mesh.geometry = subGeometry(original, rest);
        restore.push({ mesh, original, leaf });
    }
    const open = { swing: [0, -1.12, 0], scissor: [-1.08, -.14, 0], butterfly: [-.85, -.5, -.2], gull: [0, 0, -1.2] }[kind];
    return {
        pivot, amount: 0,
        set(t) { this.amount = t; const k = ease(t); pivot.rotation.set(open[0] * k, open[1] * k, open[2] * k); },
        // Puts the model back exactly as it was loaded.
        dispose() {
            for (const { mesh, original, leaf } of restore) mesh.geometry.dispose(), mesh.geometry = original, leaf.geometry.dispose();
            pivot.removeFromParent();
        }
    };
}

function buildStartButton(car, point, normal) {
    const group = new Group;
    group.name = `start-button`;
    const c = document.createElement(`canvas`);
    c.width = c.height = 128;
    const g = c.getContext(`2d`);
    g.fillStyle = `#b40f1d`, g.beginPath(), g.arc(64, 64, 62, 0, 7), g.fill();
    g.strokeStyle = `#ffffff`, g.lineWidth = 5, g.beginPath(), g.arc(64, 64, 52, 0, 7), g.stroke();
    g.fillStyle = `#ffffff`, g.textAlign = `center`, g.textBaseline = `middle`, g.font = `bold 26px Arial`, g.fillText(`START`, 64, 52), g.font = `bold 18px Arial`, g.fillText(`STOP`, 64, 80);
    const tex = new CanvasTex(c);
    tex.colorSpace = SRGB;
    const ring = new Mesh(new Cyl(.03, .032, .012, 28), new Std({ color: 0x1a1b1e, roughness: .3, metalness: .8 }));
    const cap = new Mesh(new Cyl(.024, .024, .018, 28), new Std({ color: 0xb40f1d, roughness: .35, emissive: 0xff2030, emissiveIntensity: .5 }));
    const face = new Mesh(new Plane(.046, .046), new Basic({ map: tex, transparent: true, toneMapped: false }));
    face.rotation.x = -Math.PI / 2, face.position.y = .0096;
    group.add(ring, cap, face);
    group.position.copy(point).addScaledVector(normal, .006);
    group.quaternion.setFromUnitVectors(new V3(0, 1, 0), normal);
    car.add(group);
    return {
        group, cap,
        dispose() { tex.dispose(); for (const m of [ring, cap, face]) m.geometry.dispose(), m.material.dispose(); group.removeFromParent(); }
    };
}

// ---------------------------------------------------------------------------
// Sounds, built on the game's own audio graph and the car's own recordings.
// ---------------------------------------------------------------------------
function thunk(audio, heavy) {
    const ctx = audio?.ctx;
    if (!ctx || !audio.master || !audio.noiseBuf) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = audio.noiseBuf, lp.type = `lowpass`, lp.frequency.value = heavy ? 420 : 900;
    gain.gain.setValueAtTime(0, t), gain.gain.linearRampToValueAtTime(heavy ? .9 : .4, t + .006), gain.gain.exponentialRampToValueAtTime(.001, t + (heavy ? .22 : .12));
    src.connect(lp), lp.connect(gain), gain.connect(audio.master), src.start(t, Math.random(), .3);
    const osc = ctx.createOscillator(), og = ctx.createGain();
    osc.frequency.setValueAtTime(heavy ? 95 : 160, t), osc.frequency.exponentialRampToValueAtTime(heavy ? 48 : 90, t + .16);
    og.gain.setValueAtTime(heavy ? .55 : .2, t), og.gain.exponentialRampToValueAtTime(.001, t + .2);
    osc.connect(og), og.connect(audio.master), osc.start(t), osc.stop(t + .22);
}

function step(audio) {
    const ctx = audio?.ctx;
    if (!ctx || !audio.master || !audio.noiseBuf) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = audio.noiseBuf, bp.type = `bandpass`, bp.frequency.value = 500 + Math.random() * 300, bp.Q.value = .8;
    gain.gain.setValueAtTime(0, t), gain.gain.linearRampToValueAtTime(.1, t + .004), gain.gain.exponentialRampToValueAtTime(.001, t + .07);
    src.connect(bp), bp.connect(gain), gain.connect(audio.master), src.start(t, Math.random() * 1.5, .1);
}

// Starter motor, then the engine catching with a flare from the car's own recording.
function ignition(audio) {
    const ctx = audio?.ctx;
    if (!ctx || !audio.master) return;
    const t = ctx.currentTime, crank = .62;
    if (audio.noiseBuf) {
        const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), gain = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
        src.buffer = audio.noiseBuf, src.loop = true, bp.type = `bandpass`, bp.frequency.value = 1500, bp.Q.value = 1.6;
        gain.gain.setValueAtTime(0, t), gain.gain.linearRampToValueAtTime(.3, t + .03), gain.gain.setValueAtTime(.3, t + crank - .05), gain.gain.linearRampToValueAtTime(0, t + crank + .05);
        lfo.type = `square`, lfo.frequency.setValueAtTime(11, t), lfo.frequency.linearRampToValueAtTime(17, t + crank), depth.gain.value = .22;
        lfo.connect(depth), depth.connect(gain.gain);
        src.connect(bp), bp.connect(gain), gain.connect(audio.master), src.start(t), src.stop(t + crank + .1), lfo.start(t), lfo.stop(t + crank + .1);
        const whine = ctx.createOscillator(), wg = ctx.createGain();
        whine.type = `sawtooth`, whine.frequency.setValueAtTime(180, t), whine.frequency.linearRampToValueAtTime(330, t + crank);
        wg.gain.setValueAtTime(0, t), wg.gain.linearRampToValueAtTime(.05, t + .05), wg.gain.linearRampToValueAtTime(0, t + crank + .04);
        whine.connect(wg), wg.connect(audio.master), whine.start(t), whine.stop(t + crank + .1);
    }
    const buffer = audio.playerCar === `svj` ? audio.svj?.bufs?.blip ?? audio.svj?.bufs?.pull : audio.playerCar === `chiron` ? audio.chironBuffer : audio.revBuf;
    if (!buffer) return;
    const at = t + crank - .04, src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buffer;
    const own = buffer === audio.chironBuffer || buffer === audio.svj?.bufs?.pull;
    if (own) {
        src.loop = true, src.loopStart = .1, src.loopEnd = Math.max(.3, buffer.duration - .1);
        src.playbackRate.setValueAtTime(.55, at), src.playbackRate.linearRampToValueAtTime(1.3, at + .32), src.playbackRate.exponentialRampToValueAtTime(.68, at + 1.5);
    }
    gain.gain.setValueAtTime(0, at), gain.gain.linearRampToValueAtTime(.95, at + .05), gain.gain.setValueAtTime(.95, at + .55), gain.gain.exponentialRampToValueAtTime(.001, at + 1.75);
    src.connect(gain), gain.connect(audio.master), src.start(at, own ? .1 : 0), src.stop(at + 1.8);
}

// ---------------------------------------------------------------------------
// On-screen controls
// ---------------------------------------------------------------------------
const CSS = `
.lobby-ui{position:absolute;inset:0;z-index:30;pointer-events:none;font-family:Rajdhani,Oxanium,system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none;touch-action:none}
.lobby-ui *{box-sizing:border-box}
.lobby-hint{position:absolute;left:50%;top:max(env(safe-area-inset-top),14px);transform:translateX(-50%);max-width:min(78%,620px);padding:9px 18px;border-radius:999px;background:rgba(8,10,14,.72);border:1px solid rgba(255,255,255,.14);font-size:clamp(13px,1.9vw,17px);font-weight:600;letter-spacing:.02em;text-align:center;backdrop-filter:blur(6px)}
.lobby-sub{position:absolute;left:50%;top:calc(max(env(safe-area-inset-top),14px) + 46px);transform:translateX(-50%);font-size:12px;opacity:.72;text-shadow:0 1px 3px #000;white-space:nowrap}
.lobby-dot{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;border-radius:50%;border:1.5px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.5);transition:transform .15s,background .15s}
.lobby-dot[data-on]{background:#ff2a3a;transform:scale(2.2);border-color:#fff}
.lobby-actions{position:absolute;right:max(env(safe-area-inset-right),18px);bottom:42%;display:flex;flex-direction:column;gap:10px;align-items:flex-end}
.lobby-ui[data-touch] .lobby-actions{bottom:auto;top:22%}
.lobby-btn{pointer-events:auto;display:flex;align-items:center;gap:10px;min-height:52px;padding:10px 20px;border-radius:14px;border:1px solid rgba(255,255,255,.22);background:rgba(10,12,16,.78);color:#fff;font:inherit;font-size:16px;font-weight:700;letter-spacing:.03em;cursor:pointer;backdrop-filter:blur(6px);touch-action:none}
.lobby-btn:active{transform:scale(.96)}
.lobby-btn[data-kind=start]{background:#c8102e;border-color:#ff8090;box-shadow:0 0 26px rgba(255,40,60,.65);animation:lobby-pulse 1s ease-in-out infinite}
.lobby-btn kbd{display:inline-grid;place-items:center;min-width:24px;height:24px;padding:0 6px;border-radius:6px;background:rgba(255,255,255,.16);font:inherit;font-size:13px}
.lobby-ui[data-touch] .lobby-btn kbd{display:none}
@keyframes lobby-pulse{50%{box-shadow:0 0 40px rgba(255,40,60,.95)}}
.lobby-skip{position:absolute;right:max(env(safe-area-inset-right),14px);top:max(env(safe-area-inset-top),14px);min-height:40px;padding:6px 14px;font-size:13px;font-weight:600;opacity:.85}
.lobby-stick{position:absolute;left:max(env(safe-area-inset-left),26px);bottom:max(env(safe-area-inset-bottom),26px);width:132px;height:132px;border-radius:50%;background:rgba(10,12,16,.4);border:1px solid rgba(255,255,255,.22);pointer-events:auto;touch-action:none}
.lobby-stick i{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px;border-radius:50%;background:rgba(255,255,255,.82)}
.lobby-pad{position:absolute;bottom:max(env(safe-area-inset-bottom),22px);display:flex;gap:14px;pointer-events:none}
.lobby-pad[data-side=left]{left:max(env(safe-area-inset-left),22px)}
.lobby-pad[data-side=right]{right:max(env(safe-area-inset-right),22px);align-items:flex-end}
.lobby-key{pointer-events:auto;width:78px;height:78px;border-radius:18px;border:1px solid rgba(255,255,255,.24);background:rgba(10,12,16,.6);color:#fff;font:inherit;font-size:30px;font-weight:700;touch-action:none}
.lobby-key[data-held]{background:rgba(255,255,255,.3)}
.lobby-key[data-k=gas]{height:112px;background:rgba(200,16,46,.72);font-size:15px;letter-spacing:.06em}
.lobby-key[data-k=brake]{font-size:14px;letter-spacing:.06em}
.lobby-speed{position:absolute;left:50%;bottom:max(env(safe-area-inset-bottom),18px);transform:translateX(-50%);padding:6px 16px;border-radius:12px;background:rgba(8,10,14,.66);font-size:26px;font-weight:700;font-variant-numeric:tabular-nums}
.lobby-speed small{font-size:12px;opacity:.7;margin-left:4px}
.lobby-way{position:absolute;left:50%;top:calc(max(env(safe-area-inset-top),14px) + 70px);transform:translateX(-50%);font-size:14px;font-weight:700;text-shadow:0 1px 4px #000;display:flex;gap:8px;align-items:center}
.lobby-way b{display:inline-block;font-size:20px;transition:transform .1s linear}
.lobby-fade{position:absolute;inset:0;background:#000;opacity:0;transition:opacity .6s}
.lobby-ui [hidden]{display:none!important}
`;

function el(tag, cls, parent, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    parent?.appendChild(node);
    return node;
}

// ---------------------------------------------------------------------------
export async function runLobby({ scene: s3, audio, surface, car: carKey, eyes, loadCar, snapshot }) {
    const lang = (localStorage.getItem(`revuelto-lang`) || `pt`).startsWith(`en`) ? `en` : `pt`;
    const L = TEXT[lang];
    const car = s3.player;
    if (!car) return {};
    const eye = (eyes?.[carKey]?.eye ?? [-.36, 1, .1]).slice();
    const look = s3.freeLook;

    // Light and sky as the highway has them at the start line.
    try { await s3.render({ ...snapshot, dt: .016, traffic: [], particles: [] }, true); } catch {}

    // ---- car ----
    car.position.set(0, 0, 0), car.rotation.set(0, 0, 0), car.updateMatrixWorld(true);
    const dims = measureCar(s3, eye);
    const kind = DOORS[carKey] ?? `swing`;
    const off = START_SPOTS[START_KIND[carKey] ?? `console`];
    const spot = [eye[0] + off[0], eye[1] + off[1], eye[2] + off[2]];
    const scan = scanCar(s3, eye, dims, kind, spot);
    const door = buildDoor(s3, scan.parts, dims, kind, eye);
    const button = buildStartButton(car, scan.point, scan.normal);
    button.group.visible = false;
    const handle = new V3(-dims.half - .15, .9, (dims.doorFront + dims.doorRear) / 2);

    // ---- world ----
    const world = buildWorld(s3.low);
    const hidden = [];
    const keep = new Set([car, s3.sun, s3.sun.target, s3.hemi, s3.rimWarm, s3.rimCool, s3.playerShadow].filter(Boolean));
    for (const child of s3.scene.children) if (!keep.has(child) && child.visible) child.visible = false, hidden.push(child);
    s3.scene.add(world.group);
    const fogWas = [s3.fog.near, s3.fog.far];
    s3.fog.near = 70, s3.fog.far = 270;
    const obstacles = world.colliders.slice();
    let disposed = false;
    const decor = [];
    if (loadCar) for (const [key, x, z, ry] of DECOR) loadCar(key).then(model => {
        if (disposed) return;
        const copy = model.clone(true);
        copy.position.set(x, z < SHOWROOM_Z ? .21 : 0, z), copy.rotation.y = ry;
        copy.traverse(o => { if (o.isMesh) o.castShadow = true; });
        world.group.add(copy), decor.push(copy);
        const size = new Box3().setFromObject(copy);
        obstacles.push({ minX: size.min.x, maxX: size.max.x, minZ: size.min.z, maxZ: size.max.z, other: true });
    }).catch(() => {});

    // ---- state ----
    const state = {
        mode: `walk`,            // walk | entering | exiting | seated
        px: SPAWN.x, pz: SPAWN.z, bob: 0, stepAt: 0,
        cx: CAR_SPOT.x, cz: CAR_SPOT.z, heading: CAR_SPOT.heading, speed: 0, steer: 0,
        doorOpen: false, doorT: 0, engine: false, engineAt: 0, anim: 0, from: null,
        view: `cockpit`, done: false, t: 0, noteAt: 0, note: ``
    };
    look.reset(), look.yaw = SPAWN.yaw, look.yawLimit = Math.PI, look.pitchMin = -1.2, look.pitchMax = 1.1;
    const placeCar = () => {
        car.position.set(state.cx, 0, state.cz), car.rotation.set(0, state.heading, 0), car.updateMatrixWorld(true);
        if (s3.playerShadow) s3.playerShadow.position.x = state.cx, s3.playerShadow.position.z = state.cz, s3.playerShadow.rotation.z = -state.heading;
    };
    placeCar();

    // ---- interface ----
    const style = el(`style`, ``, document.head);
    style.textContent = CSS;
    const ui = el(`div`, `lobby-ui`, surface);
    const hint = el(`div`, `lobby-hint`, ui), sub = el(`div`, `lobby-sub`, ui), dot = el(`div`, `lobby-dot`, ui);
    const way = el(`div`, `lobby-way`, ui);
    const wayArrow = el(`b`, ``, way, `↑`), wayText = el(`span`, ``, way);
    const actions = el(`div`, `lobby-actions`, ui);
    const skip = el(`button`, `lobby-btn lobby-skip`, ui, L.skip);
    const stick = el(`div`, `lobby-stick`, ui), knob = el(`i`, ``, stick);
    const padL = el(`div`, `lobby-pad`, ui), padR = el(`div`, `lobby-pad`, ui);
    padL.dataset.side = `left`, padR.dataset.side = `right`;
    const speedo = el(`div`, `lobby-speed`, ui);
    const fade = el(`div`, `lobby-fade`, ui);
    const coarse = window.matchMedia(`(pointer: coarse)`).matches || navigator.maxTouchPoints > 0;
    const setTouch = on => { on ? ui.dataset.touch = `` : delete ui.dataset.touch; };
    setTouch(coarse);

    const input = { fwd: 0, strafe: 0, run: false, gas: false, brake: false, left: false, right: false };
    const keys = new Set, held = new Set;
    const drivePad = {};
    for (const [k, label, parent] of [[`left`, `◀`, padL], [`right`, `▶`, padL], [`brake`, lang === `en` ? `BRAKE` : `FREIO`, padR], [`gas`, lang === `en` ? `GAS` : `ACELERAR`, padR]]) {
        const b = el(`button`, `lobby-key`, parent, label);
        b.dataset.k = k, drivePad[k] = b;
        const set = on => e => { e.preventDefault(); on ? (held.add(k), b.dataset.held = ``, b.setPointerCapture?.(e.pointerId)) : (held.delete(k), delete b.dataset.held); };
        b.addEventListener(`pointerdown`, set(true)), b.addEventListener(`pointerup`, set(false)), b.addEventListener(`pointercancel`, set(false)), b.addEventListener(`lostpointercapture`, set(false));
        b.addEventListener(`contextmenu`, e => e.preventDefault());
    }
    // Walking stick: tracks one finger; the vector is in screen space of the game.
    let stickId = null, stickX = 0, stickY = 0;
    const stickMove = e => {
        if (e.pointerId !== stickId) return;
        const r = stick.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        if (surface.closest(`[data-phone-rotated]`)) [dx, dy] = [dy, -dx];
        const max = 46, len = Math.hypot(dx, dy) || 1, k = Math.min(1, max / len);
        dx *= k, dy *= k, knob.style.transform = `translate(${dx}px,${dy}px)`;
        stickX = dx / max, stickY = dy / max;
    };
    const stickEnd = e => { if (e.pointerId === stickId) stickId = null, stickX = stickY = 0, knob.style.transform = ``; };
    stick.addEventListener(`pointerdown`, e => { e.preventDefault(), stickId = e.pointerId, stick.setPointerCapture?.(e.pointerId), stickMove(e); });
    stick.addEventListener(`pointermove`, stickMove), stick.addEventListener(`pointerup`, stickEnd), stick.addEventListener(`pointercancel`, stickEnd);

    let buttons = [];   // [{ id, label, key, kind, run }]
    let shown = ``;
    const setButtons = list => {
        buttons = list;
        const sig = list.map(b => b.id).join(`|`);
        if (sig === shown) return;
        shown = sig, actions.replaceChildren();
        for (const b of list) {
            const node = el(`button`, `lobby-btn`, actions);
            node.dataset.kind = b.kind ?? ``, node.dataset.action = b.id;
            el(`kbd`, ``, node, b.key), el(`span`, ``, node, b.label);
            node.addEventListener(`pointerdown`, e => { e.preventDefault(), e.stopPropagation(), b.run(); });
        }
    };
    const onKey = down => e => {
        if (e.repeat && down) { if (/^(Arrow|Space|Key[WASDEFC])/.test(e.code)) e.preventDefault(); return; }
        if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
        down ? keys.add(e.code) : keys.delete(e.code);
        if (!down) return;
        setTouch(false);
        const key = e.code === `Enter` ? `E` : e.code.replace(`Key`, ``);
        if (key === `C` && state.mode === `seated`) { toggleView(); return; }
        buttons.find(b => b.key === key)?.run();
    };
    const kd = onKey(true), ku = onKey(false);
    window.addEventListener(`keydown`, kd), window.addEventListener(`keyup`, ku);
    const onTouch = e => { if (e.pointerType === `touch`) setTouch(true); };
    window.addEventListener(`pointerdown`, onTouch, true);
    const onBlur = () => { keys.clear(), held.clear(); };
    window.addEventListener(`blur`, onBlur);

    // ---- actions ----
    const setDoor = open => {
        if (state.doorOpen === open) return;
        state.doorOpen = open;
        open ? thunk(audio, false) : setTimeout(() => thunk(audio, true), DOOR_TIME * 620);
    };
    const seatWorld = (target = new V3) => target.set(eye[0], eye[1], eye[2]).applyMatrix4(car.matrixWorld);
    const enter = () => {
        state.mode = `entering`, state.anim = 0;
        state.from = { x: state.px, y: EYE_HEIGHT, z: state.pz, yaw: look.yaw, pitch: look.pitch };
        look.enabled = false;
    };
    const leave = () => {
        state.mode = `exiting`, state.anim = 0, state.from = { yaw: look.yaw, pitch: look.pitch };
        look.enabled = false, state.view = `cockpit`;
    };
    const start = () => {
        if (state.engine || state.engineAt) return;
        audio?.unlock?.(), ignition(audio), state.engineAt = state.t + .7;
        button.cap.material.emissiveIntensity = 2.4;
    };
    const toggleView = () => { state.view = state.view === `cockpit` ? `chase` : `cockpit`, look.reset(); };
    const finish = () => {
        if (state.done) return;
        state.done = true, fade.style.opacity = `1`;
        setTimeout(end, 650);
    };
    skip.addEventListener(`pointerdown`, e => { e.preventDefault(), e.stopPropagation(), finish(); });

    // ---- collision ----
    const walkAreas = [
        { minX: LOT.minX, maxX: LOT.maxX, minZ: SHOWROOM_Z, maxZ: LOT.maxZ },
        { minX: -25.3, maxX: 25.3, minZ: SHOWROOM_Z - 19.3, maxZ: SHOWROOM_Z + .5 },
        { minX: ROAD.minX, maxX: ROAD.maxX + 1, minZ: ROAD.minZ, maxZ: ROAD.maxZ }
    ];
    const driveAreas = [
        { minX: LOT.minX, maxX: LOT.maxX, minZ: LOT.minZ, maxZ: LOT.maxZ },
        { minX: ROAD.minX, maxX: ROAD.maxX + 2, minZ: ROAD.minZ, maxZ: ROAD.maxZ }
    ];
    // Keeps a circle inside the union of the areas and out of the boxes.
    const confine = (p, r, areas, boxes) => {
        let best = null, bestD = Infinity, hit = false;
        for (const a of areas) {
            const x = clamp(p.x, a.minX + r, a.maxX - r), z = clamp(p.z, a.minZ + r, a.maxZ - r), d = (x - p.x) ** 2 + (z - p.z) ** 2;
            if (d < bestD) bestD = d, best = { x, z };
        }
        if (best && bestD > 1e-8) p.x = best.x, p.z = best.z, hit = true;
        for (const b of boxes) {
            const nx = clamp(p.x, b.minX, b.maxX), nz = clamp(p.z, b.minZ, b.maxZ), dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
            if (d2 >= r * r) continue;
            hit = true;
            if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * r, p.z = nz + dz / d * r; }
            else {
                const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z, m = Math.min(l, rr, t, bt);
                if (m === l) p.x = b.minX - r; else if (m === rr) p.x = b.maxX + r; else if (m === t) p.z = b.minZ - r; else p.z = b.maxZ + r;
            }
        }
        return hit;
    };
    const tmp = new V3, tmp2 = new V3, invCar = new M4;
    // The player's own car is a box in its own frame.
    const avoidCar = p => {
        invCar.copy(car.matrixWorld).invert(), tmp.set(p.x, 0, p.z).applyMatrix4(invCar);
        const hw = dims.half + BODY_RADIUS - .05, hl = dims.length / 2 + BODY_RADIUS;
        if (Math.abs(tmp.x) >= hw || Math.abs(tmp.z) >= hl) return;
        const dx = hw - Math.abs(tmp.x), dz = hl - Math.abs(tmp.z);
        if (dx < dz) tmp.x = Math.sign(tmp.x || 1) * hw; else tmp.z = Math.sign(tmp.z || 1) * hl;
        tmp.y = 0, tmp.applyMatrix4(car.matrixWorld), p.x = tmp.x, p.z = tmp.z;
    };

    // ---- camera ----
    const cam = s3.camera, euler = new Euler(0, 0, 0, `YXZ`), q = new Quat, carQ = new Quat, forward = new V3, buttonWorld = new V3, eyeWorld = new V3;
    const setCabin = on => {
        s3.setCockpitGlass?.(on);
        for (const o of s3.cabinOnly ?? []) o.visible = on;
        button.group.visible = on;
    };
    const firstPerson = (x, y, z, yaw, pitch) => {
        cam.position.set(x, y, z), cam.quaternion.setFromEuler(euler.set(pitch, yaw, 0));
    };
    const seatedCamera = () => {
        seatWorld(eyeWorld), cam.position.copy(eyeWorld);
        car.getWorldQuaternion(carQ), cam.quaternion.copy(carQ).multiply(q.setFromEuler(euler.set(look.pitch - .12, look.yaw, 0)));
    };
    const chaseCamera = dt => {
        const fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
        const yaw = state.heading + look.yaw, dist = 6.4, up = clamp(.3 - look.pitch, .08, 1.3);
        const bx = Math.sin(yaw) * Math.cos(up) * dist, bz = Math.cos(yaw) * Math.cos(up) * dist;
        tmp.set(state.cx + bx, .9 + Math.sin(up) * dist, state.cz + bz);
        cam.position.lerp(tmp, 1 - Math.exp(-9 * dt));
        cam.up.set(0, 1, 0), cam.lookAt(state.cx + fx * 1.5, .95, state.cz + fz * 1.5);
    };
    const setLens = (fov, near) => {
        if (Math.abs(cam.fov - fov) > .05 || cam.near !== near) cam.fov = fov, cam.near = near, cam.updateProjectionMatrix();
    };

    // ---- frame ----
    let raf = 0, last = 0, resolve;
    const result = new Promise(r => { resolve = r; });
    const say = (text, secs = 2.2) => { state.note = text, state.noteAt = state.t + secs; };

    const update = dt => {
        state.t += dt;
        const touch = `touch` in ui.dataset;
        // merged input
        const kx = (keys.has(`KeyD`) || keys.has(`ArrowRight`) ? 1 : 0) - (keys.has(`KeyA`) || keys.has(`ArrowLeft`) ? 1 : 0);
        const ky = (keys.has(`KeyW`) || keys.has(`ArrowUp`) ? 1 : 0) - (keys.has(`KeyS`) || keys.has(`ArrowDown`) ? 1 : 0);
        input.strafe = clamp(kx + stickX, -1, 1), input.fwd = clamp(ky - stickY, -1, 1);
        input.run = keys.has(`ShiftLeft`) || keys.has(`ShiftRight`) || Math.hypot(stickX, stickY) > .92;
        input.gas = ky > 0 || held.has(`gas`), input.brake = ky < 0 || keys.has(`Space`) || held.has(`brake`);
        input.left = kx < 0 || held.has(`left`), input.right = kx > 0 || held.has(`right`);

        // door
        const target = state.doorOpen ? 1 : 0;
        if (state.doorT !== target) state.doorT = clamp(state.doorT + Math.sign(target - state.doorT) * dt / DOOR_TIME, 0, 1), door.set(state.doorT);
        if (state.engineAt && state.t >= state.engineAt) state.engine = true, state.engineAt = 0;

        const driving = state.mode === `seated` && state.engine && !state.doorOpen && state.doorT === 0;
        let acts = [], message = L.walk, aimed = false;

        if (state.mode === `walk`) {
            look.enabled = true, look.yawLimit = Math.PI, look.pitchMin = -1.2, look.pitchMax = 1.1;
            const len = Math.hypot(input.fwd, input.strafe);
            if (len > .05) {
                const sp = (input.run ? RUN_SPEED : WALK_SPEED) * Math.min(1, len) * dt;
                const fx = -Math.sin(look.yaw), fz = -Math.cos(look.yaw);
                const p = { x: state.px + (fx * input.fwd - fz * input.strafe) / Math.max(1, len) * sp, z: state.pz + (fz * input.fwd + fx * input.strafe) / Math.max(1, len) * sp };
                confine(p, BODY_RADIUS, walkAreas, obstacles), avoidCar(p), confine(p, BODY_RADIUS, walkAreas, obstacles);
                const moved = Math.hypot(p.x - state.px, p.z - state.pz);
                state.px = p.x, state.pz = p.z, state.bob += moved * 3.4;
                if (state.bob - state.stepAt > Math.PI) state.stepAt = state.bob, step(audio);
            }
            setLens(66, .08), setCabin(false);
            firstPerson(state.px, EYE_HEIGHT + Math.sin(state.bob * 2) * .028, state.pz, look.yaw, look.pitch);
            tmp2.copy(handle).applyMatrix4(car.matrixWorld);
            const near = Math.hypot(tmp2.x - state.px, tmp2.z - state.pz) < REACH;
            if (near) {
                acts = state.doorOpen
                    ? [{ id: `enter`, label: L.enter, key: `E`, run: enter }, { id: `close`, label: L.close, key: `F`, run: () => setDoor(false) }]
                    : [{ id: `open`, label: L.open, key: `E`, run: () => setDoor(true) }];
                message = state.doorOpen ? L.enter : L.open;
            } else if (obstacles.some(b => b.other && Math.hypot(clamp(state.px, b.minX, b.maxX) - state.px, clamp(state.pz, b.minZ, b.maxZ) - state.pz) < 1.3)) message = L.other;
            sub.textContent = touch ? L.lookTouch : `${L.move} · ${L.lookMouse}`;
        } else if (state.mode === `entering` || state.mode === `exiting`) {
            state.anim = Math.min(1, state.anim + dt / ENTER_TIME);
            const inward = state.mode === `entering`, t = inward ? state.anim : 1 - state.anim, k = ease(t);
            seatWorld(eyeWorld);
            // Standing spot beside the open door, then duck under the roof into the seat.
            tmp2.set(-dims.half - .75, 0, eye[2] + .35).applyMatrix4(car.matrixWorld);
            const from = inward ? state.from : { x: tmp2.x, y: EYE_HEIGHT, z: tmp2.z };
            const mid = { x: lerp(tmp2.x, eyeWorld.x, .35), y: eye[1] + .22, z: lerp(tmp2.z, eyeWorld.z, .35) };
            const a = Math.min(1, k * 2), b = Math.max(0, k * 2 - 1);
            const x = lerp(lerp(from.x, mid.x, a), eyeWorld.x, b), y = lerp(lerp(from.y, mid.y, a), eyeWorld.y, b) - Math.sin(k * Math.PI) * .12, z = lerp(lerp(from.z, mid.z, a), eyeWorld.z, b);
            const seatYaw = state.heading, outYaw = inward ? state.from.yaw : state.heading - Math.PI / 2;
            const seatPitch = inward ? -.12 : state.from.pitch - .12, outPitch = inward ? state.from.pitch : -.05;
            const yaw = angleLerp(outYaw, inward ? seatYaw : seatYaw + state.from.yaw, k), pitch = lerp(outPitch, seatPitch, k) - Math.sin(k * Math.PI) * .3;
            setLens(lerp(66, 72, k), k > .4 ? .03 : .08), setCabin(k > .45);
            firstPerson(x, y, z, yaw, pitch);
            message = ``, sub.textContent = ``;
            if (state.anim >= 1) {
                look.enabled = true;
                if (inward) state.mode = `seated`, look.reset(), look.yawLimit = 2.6, look.pitchMin = -.8, look.pitchMax = .75;
                else state.mode = `walk`, state.px = tmp2.x, state.pz = tmp2.z, look.reset(), look.yaw = state.heading - Math.PI / 2, look.yawLimit = Math.PI;
            }
        } else {
            // seated: parked with the engine off, idling, or driving
            const cockpit = state.view === `cockpit` || !driving;
            look.enabled = true;
            look.yawLimit = cockpit ? 2.6 : Math.PI, look.pitchMin = cockpit ? -.8 : -1.2, look.pitchMax = cockpit ? .75 : .3;
            if (driving) {
                const want = (input.right ? 1 : 0) - (input.left ? 1 : 0);
                state.steer += (want - state.steer) * (1 - Math.exp(-(want ? 5 : 8) * dt));
                if (input.gas) state.speed = state.speed < 0 ? Math.min(0, state.speed + BRAKE * dt) : Math.min(LOT_TOP, state.speed + ACCEL * dt);
                else if (input.brake) state.speed = state.speed > .3 ? Math.max(0, state.speed - BRAKE * dt) : Math.max(-REVERSE_TOP, state.speed - ACCEL * .6 * dt);
                else state.speed *= Math.exp(-DRAG * dt), Math.abs(state.speed) < .05 && (state.speed = 0);
                const lock = STEER_LOCK * (1 - Math.min(.6, Math.abs(state.speed) / 34));
                state.heading -= state.speed / WHEELBASE * Math.tan(state.steer * lock) * dt;
                const fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
                state.cx += fx * state.speed * dt, state.cz += fz * state.speed * dt;
                // three circles along the car against the lot edges and obstacles
                let bumped = false;
                for (const o of [-1.5, 0, 1.5]) {
                    const p = { x: state.cx + fx * o, z: state.cz + fz * o }, x0 = p.x, z0 = p.z;
                    if (confine(p, dims.half + .05, driveAreas, obstacles)) state.cx += p.x - x0, state.cz += p.z - z0, bumped = true;
                }
                if (bumped && Math.abs(state.speed) > 2.5) state.speed *= .35, thunk(audio, true);
                placeCar();
                for (const w of s3.playerWheels) w.mesh.rotation.x -= state.speed / Math.max(.05, w.radius) * dt, w.front && (w.mesh.rotation.y = -state.steer * .49);
                if (s3.steeringWheel) s3.steeringWheel.quaternion.setFromAxisAngle(s3.steeringWheel.userData.axis, state.steer * 1.75);
                if (state.cx < HIGHWAY_X) finish();
            } else state.speed = 0;
            setCabin(cockpit);
            if (cockpit) setLens(72, .03), seatedCamera(); else setLens(62, .1), chaseCamera(dt);
            // aiming at the start button
            if (!state.engine && !state.engineAt) {
                button.group.getWorldPosition(buttonWorld), cam.getWorldDirection(forward);
                tmp.subVectors(buttonWorld, cam.position).normalize();
                aimed = forward.angleTo(tmp) < AIM_CONE;
                button.cap.material.emissiveIntensity = aimed ? 1.6 + Math.sin(state.t * 9) * .5 : .5;
                if (aimed) acts.push({ id: `start`, label: L.start, key: `E`, kind: `start`, run: start });
            }
            const still = Math.abs(state.speed) < .4;
            if (still && !state.engineAt) {
                acts.push({ id: state.doorOpen ? `close` : `open`, label: state.doorOpen ? L.close : L.open, key: `F`, run: () => setDoor(!state.doorOpen) });
                if (state.doorOpen && state.doorT === 1 && !aimed) acts.push({ id: `exit`, label: L.exit, key: `E`, run: leave });
            }
            message = !state.engine ? L.find : state.doorOpen || state.doorT > 0 ? L.shut : L.drive;
            sub.textContent = driving ? (touch ? L.lookTouch : `${L.driveKeys} · ${L.lookMouse}`) : touch ? L.lookTouch : L.lookMouse;
        }

        // engine sound follows the lot speed; revving in place when stopped with the door open
        const kmh = Math.abs(state.speed) * 3.6;
        if (state.engine) audio?.setEngine?.(kmh, driving && input.gas, true, false, 0, 0, driving && input.brake);
        else audio?.setEngine?.(0, false, false);

        const lift = world.update(dt, state.cx, state.cz, driving);
        if (driving && lift < .6 && state.cx < LOT.minX + 3.2 && state.cx > LOT.minX - 2 && state.speed > 0) state.speed = Math.min(state.speed, 1.2);

        // interface
        setButtons(acts);
        if (state.noteAt > state.t) message = state.note;
        hint.hidden = !message, hint.textContent = message;
        dot.hidden = state.mode === `entering` || state.mode === `exiting` || (driving && state.view !== `cockpit`);
        aimed ? dot.dataset.on = `` : delete dot.dataset.on;
        stick.hidden = !(touch && state.mode === `walk`);
        padL.hidden = padR.hidden = !(touch && driving);
        speedo.hidden = !driving;
        if (driving) speedo.innerHTML = `${Math.round(kmh)}<small>km/h</small>`;
        way.hidden = !driving;
        if (driving) {
            // arrow toward the gate, then down the exit road, relative to the car's nose
            const tx = state.cx > LOT.minX + 1 ? LOT.minX - 2 : HIGHWAY_X - 10, dx = tx - state.cx, dz = ROAD_Z - state.cz;
            const rel = Math.atan2(-dx, -dz) - state.heading;
            wayArrow.style.transform = `rotate(${-rel}rad)`;
            wayText.textContent = `${L.highway} · ${Math.max(0, Math.round(state.cx - HIGHWAY_X))} m`;
        }
        skip.hidden = state.mode !== `walk` && !driving;

        // sun shadow follows the action
        const fx = state.mode === `walk` ? state.px : state.cx, fz = state.mode === `walk` ? state.pz : state.cz;
        s3.sun.position.set(fx + 8, 22, fz - 6), s3.sun.target.position.set(fx, 0, fz), s3.sun.target.updateMatrixWorld();
        s3.renderer.shadowMap.needsUpdate = true;
        surface.dataset.lobby = state.mode + (driving ? `:drive` : ``);
    };

    const frame = now => {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min((now - last) / 1000, .05) : .016;
        last = now;
        if (document.hidden || state.ended) return;
        try {
            update(dt);
            s3.gfx.setSpeed?.(0, dt), s3.gfx.render();
        } catch (error) {
            console.error(`lobby`, error), finish();
        }
    };

    function end() {
        if (state.ended) return;
        state.ended = true, disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener(`keydown`, kd), window.removeEventListener(`keyup`, ku), window.removeEventListener(`pointerdown`, onTouch, true), window.removeEventListener(`blur`, onBlur);
        door.set(0), door.dispose(), button.dispose();
        setCabin(false);
        for (const w of s3.playerWheels) w.front && (w.mesh.rotation.y = 0);
        for (const model of decor) model.removeFromParent();
        world.dispose();
        for (const child of hidden) child.visible = true;
        s3.fog.near = fogWas[0], s3.fog.far = fogWas[1];
        car.position.set(0, 0, 0), car.rotation.set(0, 0, 0), cam.up.set(0, 1, 0);
        look.enabled = true, look.reset(), look.yawLimit = Math.PI;
        delete surface.dataset.lobby;
        const started = state.engine;
        // Leave the black cover up for a beat so the highway appears under it.
        setTimeout(() => { fade.style.opacity = `0`; setTimeout(() => { ui.remove(), style.remove(); }, 650); }, 250);
        for (const node of [hint, sub, dot, way, actions, skip, stick, padL, padR, speedo]) node.remove();
        resolve({ speed: started ? HANDOFF_KMH : 0, gas: started && input.gas, view: started ? state.view : null });
    }

    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__lobby = { state, look, dims, scan, eye, finish, setDoor, enter, start, input, keys };
    update(.016);
    raf = requestAnimationFrame(frame);
    return { ready: true, result };
}
