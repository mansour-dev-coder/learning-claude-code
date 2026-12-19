// The battlefield in 3D: terrain, regiments as instanced soldiers that keep formation, wheel, fight and run,
// banners and labels, smoke, cannon shot, arrows, and the fallen left where they fell.
// Two cameras: the commander's view over the field, and the Sultan's own eye from his guard.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIELD, DEPLOY, STATS, radius, type BattleSim, type Unit } from './sim';
import { applySky, loadPbr, pbrMaterial } from '../assets';
import { guardContext, type GlGuard } from '../glguard';
import { createActor, type Actor } from '../palace/actors';

const FS = 1.7; // soldiers are drawn a little larger than life so regiments read at a distance

// ── soldier models ──────────────────────────────────────────────────────

type Hat = 'bork' | 'turban' | 'spike' | 'helmet' | 'kettle' | 'cap' | 'fur' | 'hood' | 'plume';
type Weapon = 'musket' | 'lance' | 'pike' | 'spear' | 'bow' | 'crossbow' | 'sword' | 'none';
interface FigureSpec { robe: string; trim: string; hat: Hat; hatColor: string; weapon: Weapon; mounted: boolean; horse?: string; caparison?: string; armour?: boolean }

const SKIN = '#c99a74';
const STEEL = '#9aa3ad';
const WOOD = '#5b3d22';

function tint(g: THREE.BufferGeometry, color: string) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function part(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sy = 1) {
  const geo = (g.index ? g.toNonIndexed() : g);
  geo.deleteAttribute('uv');
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, sy, 1)));
  return tint(geo, color);
}

function hatParts(h: Hat, color: string, y: number): THREE.BufferGeometry[] {
  switch (h) {
    case 'bork': return [part(new THREE.CylinderGeometry(0.11, 0.13, 0.42, 7), color, 0, y + 0.22, -0.02, -0.15), part(new THREE.BoxGeometry(0.16, 0.34, 0.03), color, 0, y + 0.12, -0.15, 0.35), part(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 7), '#c9a227', 0, y + 0.03, 0)];
    case 'turban': return [part(new THREE.SphereGeometry(0.16, 7, 5), color, 0, y + 0.06, 0, 0, 0, 0, 0.75)];
    case 'spike': return [part(new THREE.SphereGeometry(0.15, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, 0, y - 0.02, 0), part(new THREE.ConeGeometry(0.05, 0.25, 6), STEEL, 0, y + 0.22, 0), part(new THREE.SphereGeometry(0.17, 7, 4), color, 0, y - 0.02, 0, 0, 0, 0, 0.4)];
    case 'helmet': return [part(new THREE.SphereGeometry(0.15, 7, 5, 0, Math.PI * 2, 0, Math.PI / 1.7), STEEL, 0, y - 0.03, 0), part(new THREE.BoxGeometry(0.05, 0.22, 0.2), color, 0, y + 0.18, 0)];
    case 'kettle': return [part(new THREE.SphereGeometry(0.14, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, 0, y - 0.01, 0), part(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 9), STEEL, 0, y - 0.01, 0)];
    case 'cap': return [part(new THREE.CylinderGeometry(0.1, 0.14, 0.3, 7), color, 0, y + 0.1, 0), part(new THREE.BoxGeometry(0.03, 0.3, 0.03), '#e8e2d0', 0.08, y + 0.3, -0.05, 0, 0, -0.3)];
    case 'fur': return [part(new THREE.CylinderGeometry(0.15, 0.14, 0.2, 7), color, 0, y + 0.06, 0)];
    case 'hood': return [part(new THREE.SphereGeometry(0.15, 7, 5), color, 0, y, -0.02, 0, 0, 0, 1.1)];
    case 'plume': return [part(new THREE.CylinderGeometry(0.11, 0.13, 0.5, 7), '#f2efe6', 0, y + 0.26, 0), part(new THREE.ConeGeometry(0.06, 0.45, 5), color, 0, y + 0.7, -0.05, -0.4)];
  }
}

function weaponParts(w: Weapon, mounted: boolean): THREE.BufferGeometry[] {
  const y = mounted ? 1.85 : 1.0;
  switch (w) {
    case 'musket': return [part(new THREE.CylinderGeometry(0.025, 0.03, 1.35, 4), WOOD, 0.2, y + 0.35, 0.02, 0.15, 0, -0.2)];
    case 'lance': return [part(new THREE.CylinderGeometry(0.025, 0.03, 3.4, 4), WOOD, 0.28, y + 0.9, 0.15, 0.25)];
    case 'pike': return [part(new THREE.CylinderGeometry(0.022, 0.026, 4.2, 4), WOOD, 0.25, y + 1.0, 0), part(new THREE.ConeGeometry(0.05, 0.3, 4), STEEL, 0.25, y + 3.2, 0)];
    case 'spear': return [part(new THREE.CylinderGeometry(0.022, 0.026, 2.4, 4), WOOD, 0.25, y + 0.5, 0), part(new THREE.ConeGeometry(0.045, 0.25, 4), STEEL, 0.25, y + 1.8, 0)];
    case 'bow': return [part(new THREE.TorusGeometry(0.42, 0.018, 3, 8, Math.PI), WOOD, -0.25, y + 0.2, 0.1, 0, Math.PI / 2, Math.PI / 2)];
    case 'crossbow': return [part(new THREE.BoxGeometry(0.06, 0.06, 0.7), WOOD, 0.18, y + 0.15, 0.15), part(new THREE.BoxGeometry(0.6, 0.04, 0.04), WOOD, 0.18, y + 0.15, 0.45)];
    case 'sword': return [part(new THREE.BoxGeometry(0.04, 0.8, 0.02), STEEL, 0.25, y + 0.1, 0.1, 0.4)];
    case 'none': return [];
  }
}

/** One soldier (or horseman) as a single vertex-coloured mesh, feet at y = 0, facing +z. */
function figureGeometry(sp: FigureSpec) {
  const parts: THREE.BufferGeometry[] = [];
  const robe = sp.armour ? STEEL : sp.robe;
  if (sp.mounted) {
    const horse = sp.horse ?? '#6b4a2e';
    parts.push(part(new THREE.BoxGeometry(0.5, 0.62, 1.55), horse, 0, 1.2, 0));
    parts.push(part(new THREE.BoxGeometry(0.28, 0.75, 0.3), horse, 0, 1.6, 0.75, 0.6));
    parts.push(part(new THREE.BoxGeometry(0.22, 0.24, 0.55), horse, 0, 1.92, 1.05, 0.25));
    for (const [lx, lz] of [[-0.17, 0.6], [0.17, 0.6], [-0.17, -0.6], [0.17, -0.6]]) parts.push(part(new THREE.BoxGeometry(0.11, 0.95, 0.12), horse, lx, 0.47, lz));
    parts.push(part(new THREE.BoxGeometry(0.08, 0.6, 0.12), '#2b2018', 0, 1.15, -0.85, -0.5));
    if (sp.caparison) parts.push(part(new THREE.BoxGeometry(0.56, 0.42, 1.6), sp.caparison, 0, 1.08, 0));
    // the rider
    parts.push(part(new THREE.CylinderGeometry(0.22, 0.36, 0.5, 7), robe, 0, 1.62, -0.05));
    parts.push(part(new THREE.CylinderGeometry(0.17, 0.22, 0.55, 7), robe, 0, 2.08, -0.05));
    parts.push(part(new THREE.BoxGeometry(0.4, 0.08, 0.2), sp.trim, 0, 1.9, -0.05));
    parts.push(part(new THREE.SphereGeometry(0.12, 7, 5), SKIN, 0, 2.47, -0.03));
    parts.push(...hatParts(sp.hat, sp.hatColor, 2.55));
  } else {
    parts.push(part(new THREE.CylinderGeometry(0.2, 0.31, 0.95, 7), robe, 0, 0.5, 0));
    parts.push(part(new THREE.CylinderGeometry(0.17, 0.2, 0.55, 7), robe, 0, 1.24, 0));
    parts.push(part(new THREE.BoxGeometry(0.42, 0.07, 0.22), sp.trim, 0, 1.0, 0));
    parts.push(part(new THREE.BoxGeometry(0.1, 0.5, 0.1), robe, -0.22, 1.2, 0.05, 0.2));
    parts.push(part(new THREE.SphereGeometry(0.115, 7, 5), SKIN, 0, 1.63, 0.02));
    parts.push(...hatParts(sp.hat, sp.hatColor, 1.7));
  }
  parts.push(...weaponParts(sp.weapon, sp.mounted));
  const g = mergeGeometries(parts, false)!;
  g.scale(FS, FS, FS);
  g.computeVertexNormals();
  return g;
}

function cannonGeometry() {
  const parts = [
    part(new THREE.CylinderGeometry(0.16, 0.24, 2.4, 8), '#a5793a', 0, 0.85, 0.2, Math.PI / 2 - 0.08),
    part(new THREE.BoxGeometry(0.55, 0.35, 1.6), WOOD, 0, 0.55, -0.3),
    part(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10), WOOD, -0.36, 0.42, -0.1, 0, 0, Math.PI / 2),
    part(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10), WOOD, 0.36, 0.42, -0.1, 0, 0, Math.PI / 2),
  ];
  const g = mergeGeometries(parts, false)!;
  g.scale(FS, FS, FS);
  g.computeVertexNormals();
  return g;
}

/** What each regiment looks like, by side, kind and nation. */
function specFor(u: Unit, nation: string): FigureSpec {
  if (u.side === 'ottoman') {
    switch (u.style) {
      case 'janissary': return { robe: '#2f4d7c', trim: '#b8322b', hat: 'bork', hatColor: '#f1ede2', weapon: 'musket', mounted: false };
      case 'sultan': return { robe: '#a3242a', trim: '#d4af37', hat: 'plume', hatColor: '#d4af37', weapon: 'bow', mounted: false };
      case 'kapikulu': return { robe: '#9c1d22', trim: '#d4af37', hat: 'spike', hatColor: '#f1ede2', weapon: 'lance', mounted: true, horse: '#3a2a1d', caparison: '#7a1418' };
      case 'sipahiR': return { robe: '#2f6b3c', trim: '#c9a227', hat: 'spike', hatColor: '#efe8d8', weapon: 'lance', mounted: true, horse: '#6b4a2e' };
      case 'sipahiA': return { robe: '#8a2f22', trim: '#c9a227', hat: 'turban', hatColor: '#efe8d8', weapon: 'lance', mounted: true, horse: '#7d5a36' };
      case 'akinci': return { robe: '#7a6040', trim: '#3c2c1c', hat: 'fur', hatColor: '#4a3524', weapon: 'bow', mounted: true, horse: '#8a6a44' };
      case 'ottoGuns': return { robe: '#7a2424', trim: '#c9a227', hat: 'turban', hatColor: '#efe8d8', weapon: 'none', mounted: false };
    }
  }
  const P: Record<string, [string, string]> = {
    hungary: ['#a8262a', '#f0ece2'], venice: ['#8c1c24', '#d9b14a'], papacy: ['#d9d3c0', '#b11d22'], serbia: ['#a8262a', '#2c4f8c'],
    wallachia: ['#2c4f8c', '#d9b14a'], byzantium: ['#6b1f5c', '#d9b14a'], albania: ['#9e1b1b', '#1c1c1c'],
    karaman: ['#2a6f8f', '#e6dcc4'], aqqoyunlu: ['#d9d3c0', '#2a6f8f'], mamluks: ['#e0c36a', '#7a2a1c'],
  };
  const [main, second] = P[nation] ?? P.hungary;
  const turk = ['karaman', 'aqqoyunlu', 'mamluks'].includes(nation);
  switch (u.kind) {
    case 'shot': return turk ? { robe: main, trim: second, hat: 'turban', hatColor: '#efe8d8', weapon: 'bow', mounted: false } : { robe: main, trim: second, hat: 'kettle', hatColor: STEEL, weapon: nation === 'hungary' ? 'musket' : 'crossbow', mounted: false };
    case 'foot': return turk ? { robe: main, trim: second, hat: 'spike', hatColor: second, weapon: 'spear', mounted: false } : { robe: main, trim: second, hat: 'kettle', hatColor: STEEL, weapon: 'pike', mounted: false, armour: false };
    case 'levy': return { robe: '#7d6b50', trim: '#4a3c2a', hat: 'hood', hatColor: '#6a5a42', weapon: 'spear', mounted: false };
    case 'heavyCav': return turk ? { robe: main, trim: second, hat: 'spike', hatColor: second, weapon: 'lance', mounted: true, horse: '#3a2a1d', caparison: second } : { robe: main, trim: second, hat: 'helmet', hatColor: main, weapon: 'lance', mounted: true, horse: '#e2dccf', caparison: main, armour: true };
    case 'lightCav': return { robe: main, trim: second, hat: turk ? 'turban' : nation === 'hungary' ? 'cap' : 'fur', hatColor: turk ? '#efe8d8' : main, weapon: 'lance', mounted: true, horse: '#5a3d24' };
    case 'horseArcher': return { robe: main, trim: second, hat: turk ? 'turban' : 'fur', hatColor: turk ? '#efe8d8' : '#4a3524', weapon: 'bow', mounted: true, horse: '#8a6a44' };
    case 'guns': return { robe: main, trim: second, hat: 'kettle', hatColor: STEEL, weapon: 'none', mounted: false };
    case 'general': return turk ? { robe: second, trim: main, hat: 'turban', hatColor: '#efe8d8', weapon: 'sword', mounted: true, horse: '#e2dccf', caparison: main } : { robe: main, trim: second, hat: 'plume', hatColor: second, weapon: 'sword', mounted: true, horse: '#e2dccf', caparison: main, armour: true };
  }
}

// ── per-regiment drawing state ──────────────────────────────────────────

interface Troop {
  unit: Unit;
  key: string;
  n: number; // figures at full strength
  files: number; ranks: number; sx: number; sz: number;
  px: Float32Array; pz: Float32Array; // current figure positions
  jitter: Float32Array; // per-figure offsets
  alive: Uint8Array;
  aliveCount: number;
  yaw: Float32Array;
  banner: THREE.Group;
  label: THREE.Sprite;
  labelKey: string;
  ring: THREE.Mesh;
  cannons: number;
  dustT: number;
}

interface Batch { mesh: THREE.InstancedMesh; fallen: THREE.InstancedMesh; fallenNext: number; used: number }

interface Puff { s: THREE.Sprite; t: number; life: number; grow: number; vy: number; base: number }
interface Ball { m: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number }
interface Arrow { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number }

export type CameraMode = 'commander' | 'sultan';

export class BattleView {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 0.5, 3000);
  mode: CameraMode = 'commander';
  showLabels = true;
  selected = new Set<Unit>();
  hover: Unit | null = null;
  /** picks: a unit or a spot on the ground */
  onPick: (hit: { unit: Unit | null; x: number; z: number; button: number; shift: boolean }) => void = () => {};
  private troops = new Map<string, Troop>();
  private batches = new Map<string, Batch>();
  private cannon!: THREE.InstancedMesh;
  private ground!: THREE.Mesh;
  private puffs: Puff[] = [];
  private balls: Ball[] = [];
  private arrows: Arrow[] = [];
  private arrowLines!: THREE.LineSegments;
  private smokeTex: THREE.Texture;
  private flashTex: THREE.Texture;
  private lines = new THREE.Group();
  private deployLine!: THREE.Line;
  private sultanActor: Actor | null = null;
  // the commander's camera
  private cam = { x: 0, z: 170, yaw: 0, pitch: 0.5, dist: 210 };
  private eye = { yaw: Math.PI, pitch: 0.06, fov: 55 };
  private keys = new Set<string>();
  private raf = 0;
  private last = performance.now();
  private dummy = new THREE.Object3D();
  private ray = new THREE.Raycaster();
  private disposed = false;
  private guard: GlGuard;
  private tmpV = new THREE.Vector3();
  onFrame: (dt: number) => void = () => {};

  constructor(private container: HTMLElement, private sim: BattleSim) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.guard = guardContext(this.renderer, container, 'battlefield');
    Object.assign(this.renderer.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' });
    this.smokeTex = radialTexture('rgba(235,232,226,1)', 'rgba(235,232,226,0)');
    this.flashTex = radialTexture('rgba(255,220,140,1)', 'rgba(255,140,40,0)');

    this.scene.background = new THREE.Color('#b9c9d6');
    this.scene.fog = new THREE.Fog('#c9d3da', 380, 1300);
    this.scene.add(new THREE.HemisphereLight('#dfeaff', '#6d5a3c', 1.1));
    const sun = new THREE.DirectionalLight('#ffe6c0', 2.6);
    sun.position.set(-260, 340, 180);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -380; sc.right = 380; sc.top = 300; sc.bottom = -300; sc.near = 10; sc.far = 1200;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
    this.scene.add(sun, this.lines);

    this.buildGround();
    this.buildTroops();
    this.buildEffects();
    void applySky(this.renderer, this.scene, { intensity: 0.5 });

    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    // start looking over the Sultan's shoulder at the field
    const s = this.sim.sultan;
    this.cam.x = s.x; this.cam.z = s.z - 70;
    this.loop();
  }

  h(x: number, z: number) { return this.sim.h(x, z); }

  // ── the ground ──
  private buildGround() {
    const W = FIELD.w + 700, D = FIELD.d + 600;
    const g = new THREE.PlaneGeometry(W, D, 200, 160);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const edge = Math.max(0, Math.max(Math.abs(x) - FIELD.w / 2 - 60, Math.abs(z) - FIELD.d / 2 - 60));
      const y = this.h(x, z) + edge * edge * 0.0025 + Math.sin(x * 0.02) * Math.cos(z * 0.025) * Math.min(1, edge / 80) * 12;
      pos.setY(i, y);
      const n = Math.sin(x * 0.05 + z * 0.03) * 0.5 + Math.sin(x * 0.013 - z * 0.021) * 0.5;
      c.setRGB(0.6 + n * 0.08, 0.74 + n * 0.06, 0.44 + n * 0.05);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: '#7d8f4e', vertexColors: true, roughness: 0.95 });
    this.ground = new THREE.Mesh(g, mat);
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    void loadPbr('leafy_grass').then((p) => {
      if (!p || this.disposed) return;
      const m = pbrMaterial(p, [W / 9, D / 9], { vertexColors: true, roughness: 1 });
      this.ground.material = m;
      mat.dispose();
    });
    // woods around the field
    const trunk = new THREE.CylinderGeometry(0.4, 0.6, 4, 5).translate(0, 2, 0);
    const crown = new THREE.ConeGeometry(3.6, 9, 7).translate(0, 8, 0);
    const tg = mergeGeometries([tint(trunk.toNonIndexed(), '#4a3423'), tint(crown.toNonIndexed(), '#3d5a2a')].map((x) => { x.deleteAttribute('uv'); return x; }))!;
    tg.computeVertexNormals();
    const N = 900;
    const trees = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), N);
    let k = 0;
    const rnd = mulberry(this.sim.setup.seed);
    for (let i = 0; i < N * 3 && k < N; i++) {
      const x = (rnd() - 0.5) * (W - 60), z = (rnd() - 0.5) * (D - 60);
      const out = Math.abs(x) > FIELD.w / 2 + 30 || Math.abs(z) > FIELD.d / 2 + 30;
      const copse = Math.sin(x * 0.013 + 1.3) * Math.cos(z * 0.017 - 0.4) > 0.55 && Math.abs(z) > 60 && Math.abs(z) < DEPLOY.z0 + 10 && Math.abs(x) > 220;
      if (!out && !copse) continue;
      if (out && rnd() < 0.35) continue;
      const s = 0.7 + rnd() * 0.8;
      this.dummy.position.set(x, this.groundY(x, z) - 0.3, z);
      this.dummy.rotation.set(0, rnd() * 6.28, 0);
      this.dummy.scale.set(s, s * (0.8 + rnd() * 0.5), s);
      this.dummy.updateMatrix();
      trees.setMatrixAt(k++, this.dummy.matrix);
    }
    trees.count = k;
    trees.castShadow = true;
    this.scene.add(trees);
    // the deployment zone
    const pts: THREE.Vector3[] = [];
    const x0 = -FIELD.w / 2 + 10, x1 = FIELD.w / 2 - 10;
    const edgeLine = (ax: number, az: number, bx: number, bz: number) => { for (let i = 0; i <= 40; i++) { const x = ax + (bx - ax) * (i / 40), z = az + (bz - az) * (i / 40); pts.push(new THREE.Vector3(x, this.groundY(x, z) + 0.6, z)); } };
    edgeLine(x0, DEPLOY.z0, x1, DEPLOY.z0); edgeLine(x1, DEPLOY.z0, x1, DEPLOY.z1); edgeLine(x1, DEPLOY.z1, x0, DEPLOY.z1); edgeLine(x0, DEPLOY.z1, x0, DEPLOY.z0);
    this.deployLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#e9c46a', transparent: true, opacity: 0.85 }));
    this.scene.add(this.deployLine);
  }

  /** The drawn ground's height (matches the mesh beyond the field edge too). */
  groundY(x: number, z: number) {
    const edge = Math.max(0, Math.max(Math.abs(x) - FIELD.w / 2 - 60, Math.abs(z) - FIELD.d / 2 - 60));
    return this.h(x, z) + edge * edge * 0.0025 + Math.sin(x * 0.02) * Math.cos(z * 0.025) * Math.min(1, edge / 80) * 12;
  }

  // ── the regiments ──
  private buildTroops() {
    const nation = this.sim.setup.enemy === 'practice' ? 'hungary' : this.sim.setup.enemy;
    const counts = new Map<string, number>();
    const specs = new Map<string, FigureSpec>();
    for (const u of this.sim.units) {
      const st = STATS[u.kind];
      const key = `${u.side}:${u.style}:${u.kind}`;
      const per = u.kind === 'guns' ? 0 : st.cav ? 55 : 70;
      const n = u.kind === 'guns' ? Math.min(24, u.guns) * 3 : Math.max(st.cav ? 12 : 16, Math.min(st.cav ? 72 : 96, Math.round(u.men0 / per)));
      const ranks = u.kind === 'guns' ? 3 : Math.min(st.ranks, Math.max(1, Math.round(n / 8)));
      const files = Math.ceil(n / ranks);
      const r = radius(u);
      const sx = Math.max(st.cav ? 2.4 : 1.6, (r * 1.8) / files) ;
      const sz = st.cav ? 4.2 : 2.3;
      const t: Troop = {
        unit: u, key, n, files, ranks, sx, sz,
        px: new Float32Array(n), pz: new Float32Array(n), jitter: new Float32Array(n * 3), alive: new Uint8Array(n).fill(1), aliveCount: n,
        yaw: new Float32Array(n).fill(u.face), banner: this.banner(u), label: new THREE.Sprite(), labelKey: '', ring: this.ring(u),
        cannons: u.kind === 'guns' ? Math.min(24, u.guns) : 0, dustT: 0,
      };
      const rnd = mulberry(u.id.charCodeAt(1) * 977 + n);
      for (let i = 0; i < n; i++) {
        t.jitter[i * 3] = (rnd() - 0.5) * sx * 0.45; t.jitter[i * 3 + 1] = (rnd() - 0.5) * sz * 0.35; t.jitter[i * 3 + 2] = rnd() * 6.28;
        const [lx, lz] = this.slot(t, i);
        const [wx, wz] = this.toWorld(u, lx, lz);
        t.px[i] = wx; t.pz[i] = wz;
      }
      t.label.material = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
      t.label.renderOrder = 10;
      this.scene.add(t.banner, t.label, t.ring);
      this.troops.set(u.id, t);
      counts.set(key, (counts.get(key) ?? 0) + n);
      specs.set(key, specFor(u, nation));
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 });
    for (const [key, n] of counts) {
      const geo = figureGeometry(specs.get(key)!);
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const fallen = new THREE.InstancedMesh(geo, mat, 260);
      fallen.count = 0;
      fallen.frustumCulled = false;
      const col = new THREE.Color();
      for (let i = 0; i < n; i++) { const v = 0.85 + ((i * 7919) % 100) / 100 * 0.3; mesh.setColorAt(i, col.setRGB(v, v, v)); }
      this.scene.add(mesh, fallen);
      this.batches.set(key, { mesh, fallen, fallenNext: 0, used: 0 });
    }
    const guns = this.sim.units.filter((u) => u.kind === 'guns').reduce((a, u) => a + Math.min(24, u.guns), 0);
    this.cannon = new THREE.InstancedMesh(cannonGeometry(), mat, Math.max(1, guns));
    this.cannon.castShadow = true;
    this.cannon.frustumCulled = false;
    this.scene.add(this.cannon);
  }

  /** Formation slot (local, metres) for figure i: files across, ranks back. Guns: a line of pieces with crews. */
  private slot(t: Troop, i: number): [number, number] {
    if (t.cannons) {
      const g = i % t.cannons, k = Math.floor(i / t.cannons);
      const span = Math.min(radius(t.unit) * 2, t.cannons * 6);
      const x = t.cannons > 1 ? -span / 2 + (span * g) / (t.cannons - 1) : 0;
      return [x + (k - 1) * 1.6, -3.5 - (k === 1 ? 1.5 : 0)];
    }
    const f = i % t.files, r = Math.floor(i / t.files);
    const x = (f - (t.files - 1) / 2) * t.sx + t.jitter[i * 3];
    const z = -r * t.sz + t.jitter[i * 3 + 1];
    return [x, z + ((t.ranks - 1) * t.sz) / 2];
  }

  private toWorld(u: Unit, lx: number, lz: number): [number, number] {
    const s = Math.sin(u.face), c = Math.cos(u.face);
    // local +z is the unit's front, local +x its left-hand… keep it simple: x across, z along facing
    return [u.x + lx * c + lz * s, u.z - lx * s + lz * c];
  }

  private banner(u: Unit) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 11, 5), new THREE.MeshStandardMaterial({ color: '#4a3420' }));
    pole.position.y = 5.5;
    g.add(pole);
    if (u.side === 'ottoman' && (u.general || u.style === 'kapikulu')) {
      // the horsetail standard (tuğ): a gilded ball and hanging tails
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.7, roughness: 0.3 }));
      ball.position.y = 11.3;
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.8, 3.6, 9, 1, true), new THREE.MeshStandardMaterial({ color: '#1d1a16', roughness: 1, side: THREE.DoubleSide }));
      tail.position.y = 9.2;
      tail.rotation.x = Math.PI;
      g.add(ball, tail);
    }
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.8, 8, 1), new THREE.MeshStandardMaterial({ map: flagTexture(u, this.sim.setup.enemy), side: THREE.DoubleSide, roughness: 0.9 }));
    flag.geometry.translate(2.1, 0, 0);
    flag.position.set(0.1, u.general ? 7.2 : 9.4, 0);
    flag.userData.wave = true;
    g.add(flag);
    g.traverse((o) => { o.castShadow = true; });
    return g;
  }

  private ring(u: Unit) {
    const r = radius(u);
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.98, r * 1.1, 40), new THREE.MeshBasicMaterial({ color: u.side === 'ottoman' ? '#f2c94c' : '#e05050', transparent: true, opacity: 0.85, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.renderOrder = 5;
    return m;
  }

  private buildEffects() {
    for (let i = 0; i < 220; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      this.scene.add(s);
      this.puffs.push({ s, t: 0, life: 0, grow: 1, vy: 0, base: 1 });
    }
    const pos = new Float32Array(600 * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.arrowLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#2a2018', transparent: true, opacity: 0.8 }));
    this.arrowLines.frustumCulled = false;
    this.scene.add(this.arrowLines);
  }

  /** The Sultan himself, as the rigged figure, among his guard (once the court figures are loaded). */
  placeSultan(actor: Actor | null) {
    if (!actor) return;
    this.sultanActor = actor;
    actor.obj.scale.setScalar(FS);
    // its geometry is the palace's court figure: never dispose it with the battlefield
    actor.obj.traverse((o) => { o.userData.shared = true; });
    this.scene.add(actor.obj);
  }

  // ── effects ──
  private puff(x: number, y: number, z: number, size: number, life: number, color: string, flash = false) {
    const p = this.puffs.find((q) => !q.s.visible);
    if (!p) return;
    p.s.visible = true;
    p.s.position.set(x, y, z);
    (p.s.material as THREE.SpriteMaterial).map = flash ? this.flashTex : this.smokeTex;
    (p.s.material as THREE.SpriteMaterial).color.set(color);
    (p.s.material as THREE.SpriteMaterial).blending = flash ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.t = 0; p.life = life; p.base = size; p.grow = flash ? 0.4 : 2.2; p.vy = flash ? 0 : 0.8;
    p.s.scale.setScalar(size);
  }

  /** Turn simulation events into smoke, flashes, shot and arrows. */
  consume(events: { kind: string; unit?: string; target?: string; guns?: boolean }[]) {
    for (const e of events) {
      if (e.kind !== 'volley') continue;
      const t = this.troops.get(e.unit!); const tg = this.troops.get(e.target!);
      if (!t || !tg) continue;
      const u = t.unit, v = tg.unit;
      if (e.guns) {
        for (let g = 0; g < Math.min(t.cannons, 8); g++) {
          const [lx, lz] = this.slot(t, g);
          const [x, z] = this.toWorld(u, lx, lz + 4);
          const y = this.groundY(x, z) + 1.6;
          this.puff(x + Math.sin(u.face) * 3, y, z + Math.cos(u.face) * 3, 6, 4.5, '#e9e6df');
          this.puff(x + Math.sin(u.face) * 2, y, z + Math.cos(u.face) * 2, 4, 0.18, '#ffd28a', true);
          if (g < 4) {
            const tx = v.x + (Math.random() - 0.5) * radius(v) * 1.6, tz = v.z + (Math.random() - 0.5) * radius(v);
            const ball = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 4), new THREE.MeshBasicMaterial({ color: '#1d1d1d' }));
            this.scene.add(ball);
            const from = new THREE.Vector3(x, y, z), to = new THREE.Vector3(tx, this.groundY(tx, tz), tz);
            this.balls.push({ m: ball, from, to, t: 0, dur: Math.max(0.35, from.distanceTo(to) / 260) });
          }
        }
      } else if (u.kind === 'shot' && (u.style === 'janissary' || this.sim.setup.enemy === 'hungary') && !['karaman', 'aqqoyunlu', 'mamluks'].includes(String(this.sim.setup.enemy))) {
        // matchlocks: a ragged line of smoke along the front rank
        const front = Math.min(t.files, 14);
        for (let k = 0; k < 6; k++) {
          const f = Math.floor((k / 6) * front + Math.random() * 2);
          const [lx] = this.slot(t, Math.min(f, t.n - 1));
          const [x, z] = this.toWorld(u, lx, (t.ranks * t.sz) / 2 + 2);
          const y = this.groundY(x, z) + 2.4;
          this.puff(x, y, z, 3.2, 3.2, '#ecebe6');
          if (k % 2 === 0) this.puff(x, y, z, 1.6, 0.12, '#ffd28a', true);
        }
      } else {
        // bows and crossbows: a flight of arrows
        for (let k = 0; k < 14; k++) {
          const [lx, lz] = this.slot(t, Math.floor(Math.random() * t.n));
          const [x, z] = this.toWorld(u, lx, lz);
          const tx = v.x + (Math.random() - 0.5) * radius(v) * 1.8, tz = v.z + (Math.random() - 0.5) * radius(v) * 1.4;
          const from = new THREE.Vector3(x, this.groundY(x, z) + 3, z), to = new THREE.Vector3(tx, this.groundY(tx, tz) + 0.5, tz);
          if (this.arrows.length < 600) this.arrows.push({ from, to, t: -Math.random() * 0.35, dur: 0.7 + from.distanceTo(to) / 90 });
        }
      }
    }
  }

  // ── input ──
  private bindInput() {
    const el = this.renderer.domElement;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    let down: { x: number; y: number; button: number; cx: number; cz: number; yaw: number; pitch: number } | null = null;
    let moved = false;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); down = null; return; }
      down = { x: e.clientX, y: e.clientY, button: e.button, cx: this.cam.x, cz: this.cam.z, yaw: this.mode === 'sultan' ? this.eye.yaw : this.cam.yaw, pitch: this.mode === 'sultan' ? this.eye.pitch : this.cam.pitch };
      moved = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.zoom((pinch - d) * 0.6);
        pinch = d;
        return;
      }
      if (!down) { this.hoverAt(e.clientX, e.clientY); return; }
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      if (this.mode === 'sultan') {
        this.eye.yaw = down.yaw + dx * 0.004;
        this.eye.pitch = Math.max(-0.5, Math.min(0.6, down.pitch + dy * 0.003));
      } else if (down.button === 2 || e.altKey) {
        this.cam.yaw = down.yaw - dx * 0.005;
        this.cam.pitch = Math.max(0.25, Math.min(1.45, down.pitch + dy * 0.004));
      } else {
        const k = this.cam.dist / 520;
        const s = Math.sin(this.cam.yaw), c = Math.cos(this.cam.yaw);
        this.cam.x = down.cx - (dx * c + dy * s) * k;
        this.cam.z = down.cz - (-dx * s + dy * c) * k;
        this.clampCam();
      }
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!down) return;
      const d = down; down = null;
      if (moved) return;
      const hit = this.pickAt(e.clientX, e.clientY);
      if (hit) this.onPick({ ...hit, button: d.button, shift: e.shiftKey || e.ctrlKey || e.metaKey });
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); down = null; });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY * 0.35); }, { passive: false });
    const kd = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return; this.keys.add(e.key.toLowerCase()); };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.unbind = () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }
  private unbind = () => {};

  private zoom(d: number) {
    if (this.mode === 'sultan') { this.eye.fov = Math.max(14, Math.min(70, this.eye.fov + d * 0.08)); return; }
    this.cam.dist = Math.max(35, Math.min(560, this.cam.dist * (1 + d * 0.002)));
  }

  private clampCam() {
    this.cam.x = Math.max(-FIELD.w / 2 - 60, Math.min(FIELD.w / 2 + 60, this.cam.x));
    this.cam.z = Math.max(-FIELD.d / 2 - 60, Math.min(FIELD.d / 2 + 80, this.cam.z));
  }

  private pickAt(cx: number, cy: number): { unit: Unit | null; x: number; z: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    // labels first (they float above the regiments)
    if (this.showLabels) {
      const labels = [...this.troops.values()].filter((t) => t.label.visible).map((t) => t.label);
      const lh = this.ray.intersectObjects(labels, false)[0];
      if (lh) { const t = [...this.troops.values()].find((x) => x.label === lh.object); if (t) return { unit: t.unit, x: t.unit.x, z: t.unit.z }; }
    }
    const g = this.ray.intersectObject(this.ground, false)[0];
    if (!g) return null;
    let best: Unit | null = null, bd = Infinity;
    for (const u of this.sim.units) {
      if (!this.sim.alive(u)) continue;
      const d = Math.hypot(u.x - g.point.x, u.z - g.point.z);
      if (d < radius(u) * 1.05 && d < bd) { bd = d; best = u; }
    }
    return { unit: best, x: g.point.x, z: g.point.z };
  }

  private hoverAt(cx: number, cy: number) {
    const h = this.pickAt(cx, cy);
    this.hover = h?.unit ?? null;
    this.renderer.domElement.style.cursor = this.hover ? 'pointer' : 'default';
  }

  focus(u: Unit) {
    if (this.mode === 'sultan') { this.eye.yaw = Math.atan2(u.x - this.sim.sultan.x, u.z - this.sim.sultan.z); return; }
    this.cam.x = u.x; this.cam.z = u.z + 30;
    this.cam.dist = Math.min(this.cam.dist, 170);
  }

  setMode(m: CameraMode) {
    this.mode = m;
    if (m === 'sultan') {
      const s = this.sim.sultan;
      const e = this.sim.nearestEnemy(s);
      this.eye.yaw = e ? Math.atan2(e.x - s.x, e.z - s.z) : Math.PI;
      this.eye.pitch = 0.04;
      this.eye.fov = 55;
    }
  }

  // ── per frame ──
  private resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.onFrame(dt);
    this.moveCamera(dt);
    this.drawTroops(dt);
    this.drawEffects(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private moveCamera(dt: number) {
    if (this.mode === 'commander') {
      const sp = this.cam.dist * 0.9 * dt;
      const s = Math.sin(this.cam.yaw), c = Math.cos(this.cam.yaw);
      let fx = 0, fz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) fz -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) fz += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) fx -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) fx += 1;
      this.cam.x += (fx * c + fz * s) * sp;
      this.cam.z += (-fx * s + fz * c) * sp;
      if (this.keys.has('q')) this.cam.yaw += dt * 1.2;
      if (this.keys.has('e')) this.cam.yaw -= dt * 1.2;
      this.clampCam();
      const gy = Math.max(0, this.groundY(this.cam.x, this.cam.z));
      const target = new THREE.Vector3(this.cam.x, gy, this.cam.z);
      const cp = Math.cos(this.cam.pitch), spch = Math.sin(this.cam.pitch);
      const want = new THREE.Vector3(this.cam.x + s * cp * this.cam.dist, gy + spch * this.cam.dist, this.cam.z + c * cp * this.cam.dist);
      const minY = this.groundY(want.x, want.z) + 6;
      if (want.y < minY) want.y = minY;
      this.camera.position.lerp(want, 1 - Math.pow(0.0005, dt));
      this.tmpV.lerp(target, 1 - Math.pow(0.0005, dt));
      this.camera.lookAt(this.tmpV);
      if (Math.abs(this.camera.fov - 48) > 0.1) { this.camera.fov += (48 - this.camera.fov) * Math.min(1, dt * 4); this.camera.updateProjectionMatrix(); }
    } else {
      // the Sultan's own eye: from among his guard, on horseback height
      const s = this.sim.sultan;
      if (this.keys.has('a') || this.keys.has('arrowleft') || this.keys.has('q')) this.eye.yaw += dt * 0.9;
      if (this.keys.has('d') || this.keys.has('arrowright') || this.keys.has('e')) this.eye.yaw -= dt * 0.9;
      const bx = s.x - Math.sin(this.eye.yaw) * 6, bz = s.z - Math.cos(this.eye.yaw) * 6;
      const want = new THREE.Vector3(bx, this.groundY(bx, bz) + 4.6 * FS, bz);
      this.camera.position.lerp(want, 1 - Math.pow(0.002, dt));
      const look = new THREE.Vector3(want.x + Math.sin(this.eye.yaw) * 100, want.y + Math.tan(this.eye.pitch) * 100 - 6, want.z + Math.cos(this.eye.yaw) * 100);
      this.tmpV.lerp(look, 1 - Math.pow(0.001, dt));
      this.camera.lookAt(this.tmpV);
      if (Math.abs(this.camera.fov - this.eye.fov) > 0.1) { this.camera.fov += (this.eye.fov - this.camera.fov) * Math.min(1, dt * 5); this.camera.updateProjectionMatrix(); }
    }
  }

  private drawTroops(dt: number) {
    for (const b of this.batches.values()) b.used = 0;
    let gi = 0;
    const t = performance.now() / 1000;
    const camPos = this.camera.position;
    this.deployLine.visible = this.sim.phase === 'deploy';
    for (const tr of this.troops.values()) {
      const u = tr.unit;
      const b = this.batches.get(tr.key)!;
      const gone = u.state === 'fled';
      // figures fall as men are lost
      const want = u.state === 'destroyed' ? 0 : Math.ceil(tr.n * Math.max(0, u.men) / u.men0);
      while (tr.aliveCount > want) {
        // the front rank goes first when fighting, anyone when shot
        let i = -1;
        const front = u.contacts.length ? Math.random() < 0.7 : false;
        for (let tries = 0; tries < 12; tries++) {
          const k = front ? Math.floor(Math.random() * Math.min(tr.n, tr.files)) : Math.floor(Math.random() * tr.n);
          if (tr.alive[k]) { i = k; break; }
        }
        if (i < 0) i = tr.alive.indexOf(1);
        if (i < 0) break;
        tr.alive[i] = 0; tr.aliveCount--;
        if (!gone && b.fallen.count < 260 + 1) {
          const y = this.groundY(tr.px[i], tr.pz[i]);
          this.dummy.position.set(tr.px[i], y + 0.25 * FS, tr.pz[i]);
          this.dummy.rotation.set(-Math.PI / 2, Math.random() * 6.28, 0, 'YXZ');
          this.dummy.scale.setScalar(1);
          this.dummy.updateMatrix();
          b.fallen.setMatrixAt(b.fallenNext, this.dummy.matrix);
          b.fallenNext = (b.fallenNext + 1) % 260;
          b.fallen.count = Math.min(260, b.fallen.count + 1);
          b.fallen.instanceMatrix.needsUpdate = true;
        }
      }
      const routing = u.state === 'routing';
      const moving = u.speedNow > 0.2;
      const fighting = u.contacts.length > 0;
      const st = STATS[u.kind];
      const follow = (st.speed * (routing ? 1.6 : 1.3) + 1.5) * dt;
      // cannons (and their crews below)
      if (tr.cannons && !gone) {
        const live = u.state === 'destroyed' ? 0 : Math.max(1, Math.ceil(tr.cannons * u.men / u.men0));
        for (let g = 0; g < tr.cannons; g++) {
          const [lx] = this.slot(tr, g);
          const [x, z] = this.toWorld(u, lx, 1.5);
          this.dummy.position.set(x, this.groundY(x, z), z);
          this.dummy.rotation.set(0, u.face, 0);
          this.dummy.scale.setScalar(g < live ? 1 : 0.001);
          this.dummy.updateMatrix();
          this.cannon.setMatrixAt(gi++, this.dummy.matrix);
        }
      }
      for (let i = 0; i < tr.n; i++) {
        if (!tr.alive[i] || gone) continue;
        let [lx, lz] = this.slot(tr, i);
        if (routing) { lx *= 2.4; lz = lz * 2.2 + Math.sin(i * 1.7) * 8; }
        if (fighting && i < tr.files) lz += Math.sin(t * 3 + tr.jitter[i * 3 + 2]) * 0.9 + 0.8;
        const [wx, wz] = this.toWorld(u, lx, lz);
        const dx = wx - tr.px[i], dz = wz - tr.pz[i];
        const d = Math.hypot(dx, dz);
        if (d > 0.01) {
          const step = Math.min(d, follow * (d > 12 ? 2.5 : 1));
          tr.px[i] += (dx / d) * step; tr.pz[i] += (dz / d) * step;
        }
        const walking = d > 0.4 || moving;
        const yawWant = routing && walking ? Math.atan2(dx, dz) : u.face;
        tr.yaw[i] += Math.atan2(Math.sin(yawWant - tr.yaw[i]), Math.cos(yawWant - tr.yaw[i])) * Math.min(1, dt * 4);
        const ph = tr.jitter[i * 3 + 2];
        const bob = walking ? Math.abs(Math.sin(t * (st.cav ? 9 : 7) + ph)) * (st.cav ? 0.35 : 0.18) : 0;
        const lean = fighting && i < tr.files * 2 ? Math.sin(t * 5 + ph) * 0.12 : 0;
        this.dummy.position.set(tr.px[i], this.groundY(tr.px[i], tr.pz[i]) + bob, tr.pz[i]);
        this.dummy.rotation.set(lean, tr.yaw[i] + (fighting ? Math.sin(t * 2 + ph) * 0.25 : 0), 0, 'YXZ');
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        b.mesh.setMatrixAt(b.used++, this.dummy.matrix);
      }
      // dust behind fast horse
      if (st.cav && u.speedNow > 4 && !gone) {
        tr.dustT -= dt;
        if (tr.dustT <= 0) {
          tr.dustT = 0.25;
          const [x, z] = this.toWorld(u, (Math.random() - 0.5) * radius(u) * 1.6, -radius(u) * 0.4);
          this.puff(x, this.groundY(x, z) + 1, z, 5, 2.2, '#b8a582');
        }
      }
      // banner, label, ring
      const alive = this.sim.alive(u);
      tr.banner.visible = alive && u.state !== 'fled' && !(this.mode === 'sultan' && u.general && u.side === 'ottoman');
      if (tr.banner.visible) {
        const [bx, bz] = this.toWorld(u, radius(u) * 0.3, -((tr.ranks - 1) * tr.sz) / 2 - 1.5);
        tr.banner.position.set(bx, this.groundY(bx, bz) + (st.cav ? 1.5 : 0), bz);
        tr.banner.rotation.y = u.face + Math.PI / 2 + Math.sin(t * 1.3 + bx) * 0.15;
        tr.banner.rotation.z = routing ? 0.5 : 0;
      }
      if (u.general && u.side === 'ottoman' && this.sultanActor) {
        const a = this.sultanActor;
        a.obj.visible = alive;
        const [sx, sz] = this.toWorld(u, 0, 3);
        a.obj.position.set(sx, this.groundY(sx, sz), sz);
        a.obj.rotation.y = u.face;
        a.set(u.speedNow > 0.2 ? 'walk' : this.sim.phase === 'battle' ? 'listen' : 'idle');
        a.update(dt, t);
      }
      const sel = this.selected.has(u);
      tr.ring.visible = alive && (sel || this.hover === u);
      if (tr.ring.visible) {
        tr.ring.position.set(u.x, this.groundY(u.x, u.z) + 0.8, u.z);
        (tr.ring.material as THREE.MeshBasicMaterial).opacity = sel ? 0.9 : 0.5;
      }
      const dist = camPos.distanceTo(tr.banner.position);
      tr.label.visible = alive && this.showLabels && (this.mode === 'commander' ? dist < 700 : dist < 260) && u.state !== 'fled';
      if (tr.label.visible) {
        this.updateLabel(tr, sel);
        tr.label.position.set(u.x, this.groundY(u.x, u.z) + 14 + dist * 0.012, u.z);
        const k = Math.max(0.35, dist * 0.0105) * (this.mode === 'sultan' ? 0.7 : 1);
        const img = (tr.label.material as THREE.SpriteMaterial).map?.image as HTMLCanvasElement | undefined;
        const aspect = img ? img.width / img.height : 4;
        tr.label.scale.set(k * 3.4 * aspect, k * 3.4, 1);
      }
      // the flag waves
      tr.banner.children.forEach((c) => { if (c.userData.wave) c.rotation.y = Math.sin(t * 2.2 + u.x) * 0.35; });
    }
    for (const b of this.batches.values()) { b.mesh.count = b.used; b.mesh.instanceMatrix.needsUpdate = true; }
    this.cannon.count = gi;
    this.cannon.instanceMatrix.needsUpdate = true;
    this.drawOrders();
  }

  /** Lines from selected regiments to where they are going. */
  private drawOrders() {
    this.lines.clear();
    for (const u of this.selected) {
      if (!this.sim.alive(u)) continue;
      const o = u.courier?.order ?? u.order;
      let x: number | null = null, z = 0;
      if (o.type === 'move') { x = o.x; z = o.z; }
      else if (o.type === 'attack' || o.type === 'flank' || o.type === 'skirmish') { const t = o.type === 'skirmish' && !o.target ? null : this.sim.byId.get((o as { target: string }).target); if (t) { x = t.x; z = t.z; } }
      if (x === null) continue;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) { const px = u.x + (x - u.x) * (i / 16), pz = u.z + (z - u.z) * (i / 16); pts.push(new THREE.Vector3(px, this.groundY(px, pz) + 1.2, pz)); }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: o.type === 'move' ? '#f2c94c' : '#ff6b5b', dashSize: 4, gapSize: 3, transparent: true, opacity: u.courier ? 0.5 : 0.9 }));
      line.computeLineDistances();
      this.lines.add(line);
    }
  }

  private updateLabel(tr: Troop, sel: boolean) {
    const u = tr.unit;
    const menK = Math.round(u.men / 25);
    const key = `${menK}|${Math.round(u.morale / 4)}|${u.state}|${sel}|${!!u.courier}|${this.hover === u}`;
    if (key === tr.labelKey) return;
    tr.labelKey = key;
    const old = (tr.label.material as THREE.SpriteMaterial).map;
    (tr.label.material as THREE.SpriteMaterial).map = labelTexture(u, sel || this.hover === u);
    (tr.label.material as THREE.SpriteMaterial).needsUpdate = true;
    old?.dispose();
  }

  private drawEffects(dt: number) {
    for (const p of this.puffs) {
      if (!p.s.visible) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { p.s.visible = false; continue; }
      p.s.scale.setScalar(p.base * (1 + k * p.grow));
      p.s.position.y += p.vy * dt;
      p.s.position.x += dt * 1.2; // a light breeze
      (p.s.material as THREE.SpriteMaterial).opacity = (1 - k) * (k < 0.1 ? k * 10 : 1) * 0.75;
    }
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.t += dt / b.dur;
      if (b.t >= 1) {
        this.puff(b.to.x, b.to.y + 1, b.to.z, 4, 1.6, '#8a7456');
        this.scene.remove(b.m); b.m.geometry.dispose();
        this.balls.splice(i, 1);
        continue;
      }
      b.m.position.lerpVectors(b.from, b.to, b.t);
      b.m.position.y += Math.sin(b.t * Math.PI) * b.from.distanceTo(b.to) * 0.06;
    }
    const pos = this.arrowLines.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.t += dt / a.dur;
      if (a.t >= 1) { this.arrows.splice(i, 1); continue; }
      if (a.t < 0) continue;
      const arc = a.from.distanceTo(a.to) * 0.25;
      const p = (k: number) => this.tmpV.lerpVectors(a.from, a.to, k).setY(a.from.y + (a.to.y - a.from.y) * k + Math.sin(k * Math.PI) * arc);
      const h = p(a.t).clone(), tl = p(Math.max(0, a.t - 0.04));
      pos.setXYZ(n * 2, h.x, h.y, h.z); pos.setXYZ(n * 2 + 1, tl.x, tl.y, tl.z); n++;
    }
    this.arrowLines.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = true;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unbind();
    // Free the GPU now rather than whenever the garbage collector gets to it: an abandoned battle context
    // counts against the browser's limit and its memory, and the map and palace contexts are what the
    // browser drops first when it runs short. (Shared assets — the court figure, the textures — are left
    // alone: they belong to the palace too.)
    this.guard.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.userData?.shared) return;
      m.geometry?.dispose?.();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

// ── canvas bits ─────────────────────────────────────────────────────────

function radialTexture(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function flagTexture(u: Unit, enemy: string) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 84;
  const g = c.getContext('2d')!;
  if (u.side === 'ottoman') {
    g.fillStyle = u.style === 'janissary' ? '#b5232b' : u.style === 'sipahiR' ? '#2f6b3c' : u.style === 'akinci' ? '#7a6040' : u.general ? '#1d6b3a' : '#a3242a';
    g.fillRect(0, 0, 128, 84);
    g.fillStyle = '#f1e6c8';
    g.beginPath(); g.arc(54, 42, 22, 0, Math.PI * 2); g.fill();
    g.fillStyle = g.fillStyle = u.style === 'janissary' ? '#b5232b' : u.style === 'sipahiR' ? '#2f6b3c' : u.style === 'akinci' ? '#7a6040' : u.general ? '#1d6b3a' : '#a3242a';
    g.beginPath(); g.arc(62, 42, 18, 0, Math.PI * 2); g.fill();
    if (u.general) { g.fillStyle = '#d4af37'; g.font = 'bold 30px serif'; g.fillText('✶', 82, 52); }
  } else {
    const P: Record<string, [string, string]> = { hungary: ['#b11d22', '#f4f1e8'], venice: ['#8c1c24', '#d9b14a'], papacy: ['#f4f1e8', '#b11d22'], serbia: ['#a8262a', '#2c4f8c'], wallachia: ['#2c4f8c', '#d9b14a'], byzantium: ['#6b1f5c', '#d9b14a'], albania: ['#9e1b1b', '#1c1c1c'], karaman: ['#2a6f8f', '#e6dcc4'], aqqoyunlu: ['#e8e2d0', '#2a6f8f'], mamluks: ['#e0c36a', '#7a2a1c'] };
    const [a, b] = P[enemy] ?? P.hungary;
    g.fillStyle = a; g.fillRect(0, 0, 128, 84);
    g.fillStyle = b;
    if (enemy === 'hungary') { for (let i = 0; i < 4; i++) g.fillRect(0, i * 21 + 5, 128, 9); }
    else if (['karaman', 'aqqoyunlu', 'mamluks'].includes(enemy)) { g.beginPath(); g.arc(64, 42, 18, 0, Math.PI * 2); g.fill(); }
    else { g.fillRect(56, 6, 16, 72); g.fillRect(24, 32, 80, 16); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const STATE_WORD: Record<string, string> = { ready: '', moving: '', engaged: '⚔ ', routing: '⚑ RUNNING · ', fled: 'fled', destroyed: 'destroyed' };

function labelTexture(u: Unit, hi: boolean) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = '700 30px "Alegreya Sans", system-ui, sans-serif';
  g.font = font;
  const line1 = `${u.courier ? '✉ ' : ''}${STATE_WORD[u.state] ?? ''}${u.name}`;
  const line2 = `${Math.round(u.men).toLocaleString()} men`;
  const w = Math.ceil(Math.max(g.measureText(line1).width, 160)) + 28;
  c.width = w; c.height = 92;
  g.font = font;
  const ours = u.side === 'ottoman';
  g.fillStyle = u.state === 'routing' ? 'rgba(120,20,16,0.9)' : ours ? 'rgba(18,24,34,0.82)' : 'rgba(70,16,16,0.82)';
  g.beginPath(); g.roundRect(0, 0, w, 92, 14); g.fill();
  if (hi) { g.strokeStyle = ours ? '#f2c94c' : '#ff6b5b'; g.lineWidth = 5; g.stroke(); }
  g.fillStyle = '#f4ecd8';
  g.fillText(line1, 14, 34);
  g.font = '500 24px "Alegreya Sans", system-ui, sans-serif';
  g.fillStyle = '#cfc6b2';
  g.fillText(line2, 14, 64);
  // morale bar
  const m = Math.max(0, Math.min(1, u.morale / 100));
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(14, 74, w - 28, 8);
  g.fillStyle = m > 0.55 ? '#5cb85c' : m > 0.3 ? '#e9c46a' : '#e05050';
  g.fillRect(14, 74, (w - 28) * m, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function unitCreateSultan() { return createActor('sultan'); }
