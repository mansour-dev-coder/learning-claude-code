// Court actors. With the CC0 rigged figure loaded, each person is a skinned mannequin played by motion clips
// (idle, talking, formal walk, sitting down, seated idle and seated talking), dressed for his office:
//   - the body is painted by bone region (skin, sleeves, robe with its open front, sash, boots);
//   - a kaftan skirt is skinned to the hips and legs, so it swings when he walks and drapes when he sits;
//   - face, beard and headgear are fixed to the head bone.
// Without the asset, the procedural figures from people.ts stand in, with the same interface.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CourtRig } from '../assets';
import { LOOK, SKIN, animatePerson, headFeatures, mat, personModel, type Dress } from './people';

export type Act = 'idle' | 'talk' | 'walk' | 'listen' | 'sit' | 'sitTalk';

export interface Actor {
  obj: THREE.Group; // at the feet, facing +z
  rigged: boolean;
  act: Act;
  set(act: Act): void;
  bow(): void;
  update(dt: number, t: number): void;
}

let rig: CourtRig | null = null;
export function setCourtRig(r: CourtRig | null) { rig = r; }
export function hasCourtRig() { return !!rig; }

export function createActor(dress: Dress): Actor {
  return rig ? riggedActor(dress, rig) : proceduralActor(dress);
}

// ── procedural fallback ───────────────────────────────────────────────────

function proceduralActor(dress: Dress): Actor {
  const obj = new THREE.Group();
  const person = personModel(dress);
  obj.add(person);
  let bowAt = -1;
  let clock = 0;
  const a: Actor = {
    obj, rigged: false, act: 'idle',
    set(act) { a.act = act; },
    bow() { bowAt = clock; },
    update(dt, t) {
      clock = t;
      const bowing = bowAt >= 0 && t - bowAt < 1.6;
      const sitting = a.act === 'sit' || a.act === 'sitTalk';
      person.position.y = sitting ? -0.32 : 0;
      animatePerson(person, t, bowing ? 'bow' : a.act === 'walk' ? 'walk' : a.act === 'talk' || a.act === 'sitTalk' ? 'talk' : a.act === 'listen' ? 'listen' : 'idle', bowing ? (t - bowAt) / 1.6 : 0);
    },
  };
  return a;
}

// ── the rigged figure ─────────────────────────────────────────────────────

/** three.js strips dots and other reserved characters from node names when it loads a glTF. */
const bn = (name: string) => THREE.PropertyBinding.sanitizeNodeName(name);
const boneIndex = (bones: THREE.Bone[], name: string) => {
  const i = bones.findIndex((b) => b.name === bn(name));
  if (i < 0) throw new Error(`court rig has no bone ${name}`);
  return i;
};

const CLIP: Record<Act, string> = {
  idle: 'Idle_Loop', talk: 'Idle_Talking_Loop', walk: 'Walk_Formal_Loop', listen: 'Idle_Loop', sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop',
};

type Region = 'skin' | 'sleeve' | 'robe' | 'inner' | 'sash' | 'leg' | 'boot';

function regionOfJoint(name: string): Region {
  if (/head|neck|hand|f_|thumb/.test(name)) return 'skin';
  if (/arm|shoulder/.test(name)) return 'sleeve';
  if (/foot|toe/.test(name)) return 'boot';
  if (/thigh|shin/.test(name)) return 'leg';
  return 'robe';
}

const BOOT: Partial<Record<Dress, string>> = { sultan: '#b8862f', vizier: '#c99a3a', defterdar: '#c99a3a', beylerbey: '#c99a3a', admiral: '#c99a3a', agha: '#8a2a20', guard: '#8a2a20' };

/** Per-dress geometry: vertex colours by region, robes pushed out a little over the body. Cached by dress. */
const geoCache = new Map<string, THREE.BufferGeometry>();
function dressedGeometry(src: THREE.BufferGeometry, bones: THREE.Bone[], dress: Dress, key: string) {
  const k = `${dress}:${key}`;
  if (geoCache.has(k)) return geoCache.get(k)!;
  const l = LOOK[dress];
  const g = src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const si = g.attributes.skinIndex as THREE.BufferAttribute;
  const sw = g.attributes.skinWeight as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const colours: Record<Region, THREE.Color> = {
    skin: new THREE.Color(l.skin ?? SKIN), sleeve: new THREE.Color(l.robe), robe: new THREE.Color(l.robe), inner: new THREE.Color(l.inner),
    sash: new THREE.Color(l.trim), leg: new THREE.Color(l.inner).multiplyScalar(0.7), boot: new THREE.Color(BOOT[dress] ?? '#5a3a22'),
  };
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1;
    for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > bw) { bw = w; best = si.getComponent(i, j); } }
    let r = regionOfJoint(bones[best]?.name ?? '');
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (r === 'robe' && z > 0.04 && Math.abs(x) < 0.055 && y < 1.42) r = 'inner'; // the open front of the kaftan
    if ((r === 'robe' || r === 'inner') && y > 0.95 && y < 1.03) r = 'sash';
    if (r === 'skin' && y < 1.43 && y > 1.2) r = 'robe'; // collar: the neck's base sits inside the kaftan
    c.copy(colours[r]);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    const push = r === 'robe' || r === 'inner' || r === 'sleeve' ? 0.014 : r === 'sash' ? 0.024 : r === 'leg' ? 0.006 : 0;
    if (push) pos.setXYZ(i, x + nrm.getX(i) * push, y + nrm.getY(i) * push, z + nrm.getZ(i) * push);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geoCache.set(k, g);
  return g;
}

/** A kaftan skirt from the waist to the ankles, skinned to hips, thighs and shins. */
function skirtGeometry(bones: THREE.Bone[], open: boolean, grow: number) {
  const idx = (n: string) => boneIndex(bones, n);
  const J = { hips: idx('DEF-hips'), tL: idx('DEF-thigh.L'), sL: idx('DEF-shin.L'), tR: idx('DEF-thigh.R'), sR: idx('DEF-shin.R') };
  const top = 1.02, hem = 0.07;
  const profile: [number, number][] = [[0.165, top], [0.19, 0.9], [0.215, 0.7], [0.24, 0.45], [0.265, 0.2], [0.28, hem]];
  const gap = open ? 0.5 : 0;
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r + grow, y)), 28, gap / 2, Math.PI * 2 - gap); // lathe angle 0 faces +z: the gap is at the front
  g.scale(1, 1, 0.82); // flatter front to back, like a body
  const pos = g.attributes.position as THREE.BufferAttribute;
  const si = new Uint16Array(pos.count * 4), sw = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const t = THREE.MathUtils.clamp((top - y) / (top - hem), 0, 1);
    const hipsW = THREE.MathUtils.clamp(1 - t * 2.4, 0, 1);
    const leg = 1 - hipsW;
    const side = THREE.MathUtils.smoothstep(x, -0.1, 0.1); // +x is the figure's left
    const thighF = THREE.MathUtils.clamp(1 - (t - 0.42) / 0.3, 0, 1);
    const w: [number, number][] = [
      [J.hips, hipsW], [J.tL, leg * side * thighF], [J.sL, leg * side * (1 - thighF)], [J.tR, leg * (1 - side) * thighF], [J.sR, leg * (1 - side) * (1 - thighF)],
    ];
    w.sort((a, b) => b[1] - a[1]);
    const sum = w[0][1] + w[1][1] + w[2][1] + w[3][1] || 1;
    for (let j = 0; j < 4; j++) { si[i * 4 + j] = w[j][0]; sw[i * 4 + j] = w[j][1] / sum; }
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}

/**
 * Cloth that follows a chain of bones: rings around the line through the joints' bind positions, each ring
 * skinned to the bone of its segment and blended into the next near the joint. `radii` gives [across, depth]
 * per joint; `gap` leaves the front open (radians).
 */
function skinnedTube(skeleton: THREE.Skeleton, chain: string[], radii: [number, number][], opts: { gap?: number; perSeg?: number; sides?: number; extend?: number } = {}) {
  const bones = skeleton.bones;
  const ids = chain.map((n) => boneIndex(bones, n));
  const pts = ids.map((i) => new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert()));
  if (opts.extend) { const d = pts[pts.length - 1].clone().sub(pts[pts.length - 2]); pts[pts.length - 1].addScaledVector(d, opts.extend); }
  const perSeg = opts.perSeg ?? 5, sides = opts.sides ?? 18, gap = opts.gap ?? 0;
  const t0 = -Math.PI / 2 + gap / 2, span = Math.PI * 2 - gap;
  const closed = gap === 0;
  const cols = closed ? sides : sides + 1;
  const pos: number[] = [], si: number[] = [], sw: number[] = [], index: number[] = [];
  const X = new THREE.Vector3(1, 0, 0);
  let rings = 0;
  for (let j = 0; j < pts.length - 1; j++) {
    const a = pts[j], b = pts[j + 1];
    const d = b.clone().sub(a).normalize();
    const u = X.clone().sub(d.clone().multiplyScalar(X.dot(d))).normalize();
    const v = new THREE.Vector3().crossVectors(d, u);
    for (let k = 0; k <= perSeg; k++) {
      if (j > 0 && k === 0) continue; // shared ring
      const sP = k / perSeg;
      const c = a.clone().lerp(b, sP);
      const rx = THREE.MathUtils.lerp(radii[j][0], radii[j + 1][0], sP), rz = THREE.MathUtils.lerp(radii[j][1], radii[j + 1][1], sP);
      const next = j + 1 < ids.length - 1 ? THREE.MathUtils.smoothstep(sP, 0.6, 1) * 0.5 : 0;
      const prev = j > 0 ? (1 - THREE.MathUtils.smoothstep(sP, 0, 0.4)) * 0.5 : 0;
      for (let q = 0; q < cols; q++) {
        const th = t0 + (q / sides) * span;
        const p = c.clone().addScaledVector(u, Math.cos(th) * rx).addScaledVector(v, Math.sin(th) * rz);
        pos.push(p.x, p.y, p.z);
        si.push(ids[j], j + 1 < ids.length - 1 ? ids[j + 1] : ids[j], j > 0 ? ids[j - 1] : ids[j], 0);
        sw.push(1 - next - prev, next, prev, 0);
      }
      rings++;
    }
  }
  for (let r = 0; r < rings - 1; r++) for (let q = 0; q < (closed ? sides : sides); q++) {
    const a = r * cols + q, b = r * cols + ((q + 1) % cols), c2 = a + cols, d2 = b + cols;
    index.push(a, c2, b, b, c2, d2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const matCache = new Map<string, THREE.Material>();
function bodyMat() {
  if (!matCache.has('body')) matCache.set('body', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
  return matCache.get('body')!;
}
function clothMat(c: string, side: THREE.Side = THREE.DoubleSide) {
  const k = `${c}|${side}`;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, side }));
  return matCache.get(k)!;
}

/** Fix `child` to `bone` so that, in the bind pose, it sits at `at` (mesh space), scaled by `k`. */
function attach(bone: THREE.Bone, boneInverse: THREE.Matrix4, bindMatrix: THREE.Matrix4, child: THREE.Object3D, at: THREE.Vector3, k: number) {
  const m = boneInverse.clone().multiply(bindMatrix).multiply(new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(k, k, k)));
  child.matrixAutoUpdate = false;
  child.matrix.copy(m);
  bone.add(child);
}

function riggedActor(dress: Dress, r: CourtRig): Actor {
  const l = LOOK[dress];
  const obj = new THREE.Group();
  const model = SkeletonUtils.clone(r.gltf.scene) as THREE.Group;
  obj.add(model);
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  const skeleton = meshes[0].skeleton;
  const bones = skeleton.bones;
  const bindMatrix = meshes[0].bindMatrix;
  for (const [i, m] of meshes.entries()) {
    m.geometry = dressedGeometry(m.geometry, bones, dress, String(i));
    m.material = bodyMat();
    m.castShadow = true;
    m.frustumCulled = false;
  }

  // kaftan: a full inner skirt and an outer one open at the front
  const parent = meshes[0].parent!;
  for (const [open, colour, grow] of [[false, l.inner, 0], [true, l.robe, 0.012]] as const) {
    const sk = new THREE.SkinnedMesh(skirtGeometry(bones, open, grow), clothMat(colour));
    sk.position.copy(meshes[0].position); sk.quaternion.copy(meshes[0].quaternion); sk.scale.copy(meshes[0].scale);
    parent.add(sk);
    sk.bind(skeleton, bindMatrix);
    sk.castShadow = true;
    sk.frustumCulled = false;
  }

  // the kaftan's bodice (inner layer, then the outer one open at the front) and its wide sleeves
  const cloth = (g: THREE.BufferGeometry, colour: string) => {
    const m = new THREE.SkinnedMesh(g, clothMat(colour));
    m.position.copy(meshes[0].position); m.quaternion.copy(meshes[0].quaternion); m.scale.copy(meshes[0].scale);
    parent.add(m);
    m.bind(skeleton, bindMatrix);
    m.castShadow = true;
    m.frustumCulled = false;
  };
  const spineChain = ['DEF-hips', 'DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003', 'DEF-neck'];
  const body: [number, number][] = [[0.175, 0.135], [0.17, 0.13], [0.19, 0.145], [0.225, 0.145], [0.1, 0.085]];
  cloth(skinnedTube(skeleton, spineChain, body), l.inner);
  cloth(skinnedTube(skeleton, spineChain, body.map(([x, z]) => [x + 0.012, z + 0.012] as [number, number]), { gap: 0.42 }), l.robe);
  for (const side of ['L', 'R']) {
    cloth(skinnedTube(skeleton, [`DEF-shoulder.${side}`, `DEF-upper_arm.${side}`, `DEF-forearm.${side}`, `DEF-hand.${side}`], [[0.07, 0.07], [0.092, 0.092], [0.078, 0.078], [0.088, 0.088]], { extend: -0.25, sides: 14 }), l.robe);
  }

  // head: find the skull's centre and size from the vertices the head bone drives
  const hi = boneIndex(bones, 'DEF-head');
  const geo = meshes[0].geometry;
  const p = geo.attributes.position as THREE.BufferAttribute, si = geo.attributes.skinIndex as THREE.BufferAttribute, sw = geo.attributes.skinWeight as THREE.BufferAttribute;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) for (let j = 0; j < 4; j++) if (si.getComponent(i, j) === hi && sw.getComponent(i, j) > 0.8) { box.expandByPoint(v.fromBufferAttribute(p, i)); break; }
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const k = (Math.max(size.x, size.z) / 2) / 0.105;
  attach(bones[hi], skeleton.boneInverses[hi], bindMatrix, headFeatures(dress), centre, k);
  // a sash knotted over the kaftan at the waist
  const hipsI = boneIndex(bones, 'DEF-hips');
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 6, 24).rotateX(Math.PI / 2).scale(1, 1, 0.82), mat(l.trim, 0.5, 0.3));
  sash.castShadow = true;
  attach(bones[hipsI], skeleton.boneInverses[hipsI], bindMatrix, sash, new THREE.Vector3(0, 1.0, 0), 1);

  if (l.scale) obj.scale.setScalar(l.scale);

  // motion
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  const action = (name: string) => {
    if (!actions.has(name)) { const c = r.clips.get(name); if (!c) return null; actions.set(name, mixer.clipAction(c)); }
    return actions.get(name)!;
  };
  let current: THREE.AnimationAction | null = null;
  const play = (name: string, fade = 0.35, once = false) => {
    const next = action(name);
    if (!next || next === current) return;
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.time = once ? 0 : Math.random() * next.getClip().duration;
    next.play();
    if (current) current.crossFadeTo(next, fade, false);
    current = next;
  };
  const spine = ['DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003'].map((n) => bones[boneIndex(bones, n)]);
  const head = bones[hi];
  let bowAt = -1, clock = 0, sitting = false;

  const a: Actor = {
    obj, rigged: true, act: 'idle',
    set(act) {
      if (act === a.act && current) return;
      const wasSitting = sitting;
      a.act = act;
      sitting = act === 'sit' || act === 'sitTalk';
      if (sitting && !wasSitting) {
        // sit down, then settle into the seated loop
        play('Sitting_Enter', 0.25, true);
        const enter = action('Sitting_Enter');
        const done = (e: { action: THREE.AnimationAction }) => { if (e.action === enter) { mixer.removeEventListener('finished', done); if (sitting) { const want = a.act; current = enter; play(CLIP[want], 0.3); } } };
        mixer.addEventListener('finished', done);
        return;
      }
      if (sitting && current && current === action('Sitting_Enter') && current.isRunning()) return; // still sitting down
      play(CLIP[act]);
    },
    bow() { bowAt = clock; },
    update(dt, t) {
      clock = t;
      mixer.update(dt);
      // a bow from the waist laid over whatever the body is doing
      if (bowAt >= 0 && t - bowAt < 1.8) {
        const k = Math.sin(((t - bowAt) / 1.8) * Math.PI);
        for (const b of spine) b.rotateX(BOW_SIGN * k * (sitting ? 0.12 : 0.32));
        head?.rotateX(BOW_SIGN * k * 0.25);
      }
    },
  };
  a.set('idle');
  return a;
}

/** Which way a positive rotation about a spine bone's local x tips the figure: forward is +1. */
const BOW_SIGN = 1;
