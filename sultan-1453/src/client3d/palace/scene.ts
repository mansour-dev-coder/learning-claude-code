// The walkable palace: third-person Sultan, WASD/arrow keys or click/tap-to-walk, collision with walls,
// the court placed from GameState, and interaction with whoever has business with the Sultan.
//
// The Divan ceremony: when the Sultan enters the hall with matters pending, he walks up the aisle and takes
// the throne; the viziers bow, then each minister with business steps forward in order of precedence, bows,
// presents his matter (the app opens the audience), and on dismissal bows again and returns to his place.
import * as THREE from 'three';
import type { GameState, MinisterRole } from '../../engine/types';
import { MINISTER_ROLES } from '../../engine/types';
import { TITLES } from '../../engine/data/ministers';
import { livingPrinces, princeAge } from '../../engine/state';
import { Builder, labelSprite } from '../models';
import { buildPalace, roomAt, setCutaway, PALACE_MAT, type PalaceLayout, type PalaceStyle, type Rect, type Room, type RoomId } from './layout';
import { DRESS_FOR_ROLE, type Dress } from './people';
import { createActor, hasCourtRig, setCourtRig, type Act, type Actor } from './actors';
import { sky } from '../textures';
import { addTriplanarDetail, applySky, courtError, loadCourt, loadPbr, pbrMaterial } from '../assets';

export interface Npc {
  id: string;
  name: string;
  title: string;
  room: RoomId;
  dress: Dress;
  /** dilemma ids this person presents */
  dilemmas: string[];
  /** words for a person with no dilemma (petitions, reports) */
  note?: string;
  kind: 'minister' | 'treasurer' | 'valide' | 'consort' | 'prince' | 'eunuch' | 'petitioner' | 'guard';
}

interface NpcObj {
  npc: Npc;
  obj: THREE.Group;
  actor: Actor;
  badge: THREE.Sprite | null;
  name: THREE.Sprite;
  face: number;
  home: THREE.Vector3;
  /** waypoints being walked, and what to do on arrival */
  path: THREE.Vector3[];
  arrive: (() => void) | null;
  /** facing to hold (radians) while presenting, overriding the turn-to-the-Sultan rule */
  hold: number | null;
}

type Ceremony = {
  phase: 'approach' | 'seated';
  queue: string[]; // minister npc ids still to present
  current: string | null; // the one stepping forward, presenting or withdrawing
  step: 'none' | 'forward' | 'presenting' | 'returning';
};

const RADIUS = 0.35;
const SPEED = 4.2;
const WALK = 1.35; // a courtier's formal pace
const TALK = 2.4;

export class PalaceScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
  private layout!: PalaceLayout;
  private style: PalaceStyle | null = null;
  private sultan: Actor = createActor('sultan');
  private get avatar() { return this.sultan.obj; }
  private npcs = new Map<string, NpcObj>();
  private chests = new THREE.Group();
  private dynamic = new THREE.Group();
  private keys = new Set<string>();
  private target: THREE.Vector3 | null = null;
  private seek: string | null = null; // npc being walked to
  private autoPath: THREE.Vector3[] = []; // the Sultan's own walk in the ceremony
  private yaw = 0; // 0: camera south of the Sultan, looking north
  private dist = 9;
  private active = false;
  private clock = new THREE.Clock();
  private ray = new THREE.Raycaster();
  private room: Room | null = null;
  private near: string | null = null;
  private answered = new Set<string>();
  private walking = false;
  private seated = false;
  private speakingId: string | null = null;
  private audienceId: string | null = null;
  private bows: { id: string; at: number }[] = [];
  private lookAt = new THREE.Vector3();
  private ceremony: Ceremony | null = null;
  private ceremonyTurn = -1;
  private turn = -1;
  private hemi = new THREE.HemisphereLight('#dfeaff', '#7a6448', 1.25);
  onInteract: (npc: Npc) => void = () => {};
  onNear: (npc: Npc | null) => void = () => {};
  onRoom: (room: Room | null) => void = () => {};
  /** the Sultan walked away from an audience */
  onLeave: () => void = () => {};
  /** a minister has stepped forward and bowed: open his audience */
  onPresent: (npc: Npc) => void = () => {};
  /** the ceremony changed: seated / presenting / finished (for the HUD) */
  onCeremony: (state: { seated: boolean; presenting: string | null; remaining: number } | null) => void = () => {};

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'none';
    this.scene.background = sky('#6f9fd0', '#efe2c6');
    this.scene.fog = new THREE.Fog('#e6dcc6', 50, 120);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#ffe2b8', 3.0);
    sun.position.set(-22, 34, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -36; sun.shadow.camera.right = 36; sun.shadow.camera.top = 36; sun.shadow.camera.bottom = -36;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 100;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.scene.add(this.avatar, this.chests, this.dynamic);

    const el = this.renderer.domElement;
    el.tabIndex = 0;
    window.addEventListener('keydown', (e) => {
      if (!this.active || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k)) {
        const turnOnly = k === 'q' || k === 'arrowleft' || k === 'arrowright';
        if (k === 'e' && this.near && !this.seated) { this.interact(this.near); return; }
        if (this.ceremony && !turnOnly) { if (!this.audienceId) this.rise(); e.preventDefault(); return; }
        this.keys.add(k);
        this.target = null; this.seek = null;
        if (this.audienceId && !turnOnly) this.onLeave();
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    // drag to turn the camera, click/tap to walk or to speak
    let down: { x: number; y: number; yaw: number } | null = null;
    let dragged = false;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, yaw: this.yaw }; dragged = false; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 6) dragged = true;
      if (dragged) this.yaw = down.yaw - dx * 0.008;
    });
    el.addEventListener('pointerup', (e) => {
      const wasDrag = dragged;
      down = null;
      if (wasDrag) return;
      this.clickAt(e.clientX, e.clientY);
    });
    el.addEventListener('wheel', (e) => { this.dist = Math.max(4, Math.min(18, this.dist + e.deltaY * 0.01)); e.preventDefault(); }, { passive: false });

    new ResizeObserver(() => this.resize()).observe(container);
    this.loop();
    void this.loadAssets();
  }

  /** Real figures, textures and sky, when the asset files are present; otherwise the procedural look stays. */
  /** Loading and fallback notices for the room bar ('' when everything is in place). */
  onStatus: (text: string) => void = () => {};
  assetStatus = 'Loading the court’s figures and textures…';

  private async loadAssets() {
    this.onStatus(this.assetStatus);
    const [rig] = await Promise.all([loadCourt(), applySky(this.renderer, this.scene, { intensity: 0.55 }).then((ok) => { if (ok) { this.hemi.intensity = 0.7; this.scene.fog = new THREE.Fog('#d9dfe6', 60, 140); } })]);
    if (rig) { setCourtRig(rig); this.recast(); }
    this.assetStatus = rig ? '' : `The court's figure file could not be loaded${courtError ? ` (${courtError})` : ''}; simplified figures are shown. The palace itself works as usual.`;
    this.onStatus(this.assetStatus);
    if (this.layout) void this.dressLayout();
  }

  /** Replace every figure with a new actor (after the rigged figure loads). */
  private recast() {
    const old = this.sultan;
    this.sultan = createActor('sultan');
    this.avatar.position.copy(old.obj.position);
    this.avatar.rotation.copy(old.obj.rotation);
    this.scene.remove(old.obj);
    this.scene.add(this.avatar);
    if (this.seated) this.sultan.set('sit');
    for (const o of this.npcs.values()) {
      o.obj.remove(o.actor.obj);
      o.actor = createActor(o.npc.dress);
      o.obj.add(o.actor.obj);
    }
  }

  /** Put Poly Haven materials on the floors and a plaster texture into the walls. */
  private async dressLayout() {
    const L = this.layout;
    const [grass, paving, marble, plaster, tiles] = await Promise.all([loadPbr('leafy_grass'), loadPbr('large_sandstone_blocks'), loadPbr('marble_01'), loadPbr('painted_plaster_wall'), loadPbr('clay_roof_tiles')]);
    if (L !== this.layout) return;
    const sets = { grass, paving, marble };
    for (const s of L.surfaces) {
      const p = sets[s.kind];
      if (!p) continue;
      const g = s.mesh.geometry as THREE.BufferGeometry;
      g.computeBoundingBox();
      const size = g.boundingBox!.getSize(new THREE.Vector3());
      const old = s.mesh.material as THREE.Material;
      s.mesh.material = pbrMaterial(p, [size.x / s.tile, size.z / s.tile], { roughness: s.kind === 'marble' ? 0.55 : 1 });
      old.dispose();
    }
    if (plaster && !PALACE_MAT.userData.detailed) {
      PALACE_MAT.userData.detailed = true;
      addTriplanarDetail(PALACE_MAT, plaster.map, 0.45, 0.75);
    }
    if (tiles && this.style === 'edirne') {
      for (const r of L.roofs) {
        const m = (r.material as THREE.MeshStandardMaterial).clone();
        addTriplanarDetail(m, tiles.map, 0.6, 0.9, 0.45);
        r.material = m;
      }
    }
  }

  setActive(on: boolean) {
    this.active = on;
    this.renderer.domElement.style.display = on ? 'block' : 'none';
    if (on) { this.resize(); this.clock.getDelta(); this.renderer.domElement.focus({ preventScroll: true }); }
    this.keys.clear();
  }
  get isActive() { return this.active; }
  get inCeremony() { return !!this.ceremony; }

  private resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private ensureLayout(style: PalaceStyle) {
    if (this.style === style) return;
    if (this.layout) this.scene.remove(this.layout.group);
    this.layout = buildPalace(style);
    this.layout.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.receiveShadow = true; if (o !== this.layout.floor && !(o as THREE.Mesh).geometry.type.startsWith('Plane')) o.castShadow = true; } });
    this.scene.add(this.layout.group);
    this.style = style;
    this.teleport('gate');
    void this.dressLayout();
  }

  /** Place the court from the current state. `answered` holds dilemma ids the Sultan has already ruled on. */
  setState(s: GameState, answered: Set<string>) {
    this.ensureLayout(s.capital === 'constantinople' && !s.flags.lockTopkapi ? 'topkapi' : 'edirne');
    this.answered = answered;
    if (s.turn !== this.turn) { this.turn = s.turn; if (this.ceremony) this.endCeremony(); }
    const sp = this.layout.spots;
    const want: { npc: Npc; at: THREE.Vector3; face: THREE.Vector3 }[] = [];
    const byPresenter = new Map<string, string[]>();
    for (const d of s.pendingDilemmas) {
      const key = d.presenter === 'valide' ? 'valide' : d.presenter === 'chiefEunuch' ? 'eunuch' : d.presenter === 'sultan' ? 'min:grandVizier' : `min:${d.presenter}`;
      byPresenter.set(key, [...(byPresenter.get(key) ?? []), d.id]);
    }
    MINISTER_ROLES.forEach((role: MinisterRole, i) => {
      const m = s.ministers[role];
      const at = sp.ministers[i];
      want.push({ npc: { id: `min:${role}`, name: m.name, title: TITLES[role], room: 'divan', dress: DRESS_FOR_ROLE[role], dilemmas: byPresenter.get(`min:${role}`) ?? [], kind: 'minister' }, at, face: new THREE.Vector3(at.x, 0, sp.throne.z) });
    });
    want.push({ npc: { id: 'treasurer', name: 'The Hazinedarbaşı', title: 'Keeper of the Inner Treasury', room: 'treasury', dress: 'eunuch', dilemmas: [], kind: 'treasurer' }, at: sp.treasury, face: new THREE.Vector3(9, 0, -6) });
    const v = s.dynasty.valide;
    let hi = 0;
    if (v?.alive || byPresenter.has('valide')) {
      want.push({ npc: { id: 'valide', name: v?.alive ? v.name : 'The senior lady of the harem', title: v?.note ?? 'senior lady of the harem', room: 'harem', dress: 'lady', dilemmas: byPresenter.get('valide') ?? [], kind: 'valide' }, at: sp.harem[hi++], face: new THREE.Vector3(-3, 0, -19) });
    }
    for (const c of s.dynasty.consorts.filter((x) => x.alive).slice(0, 3)) {
      want.push({ npc: { id: `consort:${c.id}`, name: c.name, title: c.origin, room: 'harem', dress: 'lady', dilemmas: [], kind: 'consort' }, at: sp.harem[hi++], face: new THREE.Vector3(-3, 0, -19) });
    }
    for (const p of livingPrinces(s).filter((x) => !x.province && !x.heldBy).slice(0, 4)) {
      const age = princeAge(s, p.birthYear);
      want.push({ npc: { id: `prince:${p.id}`, name: `Şehzade ${p.name}`, title: `${p.relation === 'son' ? 'son' : p.relation} of the Sultan, aged ${age}`, room: 'harem', dress: 'prince', dilemmas: [], kind: 'prince' }, at: sp.harem[hi++ % sp.harem.length], face: new THREE.Vector3(-3, 0, -19) });
    }
    want.push({ npc: { id: 'eunuch', name: s.dynasty.chiefEunuch.name, title: s.dynasty.chiefEunuch.title, room: 'harem', dress: 'eunuch', dilemmas: byPresenter.get('eunuch') ?? [], kind: 'eunuch' }, at: sp.eunuch, face: new THREE.Vector3(-3, 0, -10) });
    // petitioners at the Gate bring last month's news
    const facts = (s.lastReport?.facts ?? []).filter((f) => !/^Enacted|^Work begins/.test(f)).slice(0, 5);
    facts.forEach((f, i) => {
      want.push({ npc: { id: `pet:${i}`, name: PETITIONERS[i % PETITIONERS.length], title: 'a petitioner at the Gate', room: 'gate', dress: 'petitioner', dilemmas: [], note: f, kind: 'petitioner' }, at: sp.gate[i], face: new THREE.Vector3(0, 0, 18) });
    });
    sp.guards.forEach((g, i) => want.push({ npc: { id: `guard:${i}`, name: 'A Janissary of the guard', title: 'gatekeeper (kapıcı)', room: 'gate', dress: 'guard', dilemmas: [], kind: 'guard' }, at: g, face: new THREE.Vector3(g.x > 0 ? -10 : 10, 0, g.z) }));

    const keep = new Set(want.map((w) => w.npc.id));
    for (const [id, o] of this.npcs) if (!keep.has(id)) { this.dynamic.remove(o.obj); this.npcs.delete(id); }
    for (const w of want) {
      let o = this.npcs.get(w.npc.id);
      if (!o || o.npc.dress !== w.npc.dress || o.npc.name !== w.npc.name) {
        if (o) this.dynamic.remove(o.obj);
        const obj = new THREE.Group();
        const actor = createActor(w.npc.dress);
        obj.add(actor.obj);
        const name = labelSprite(w.npc.name, { kind: 'city' });
        name.position.set(0, 2.3, 0);
        obj.add(name);
        obj.userData.npc = w.npc.id;
        this.dynamic.add(obj);
        o = { npc: w.npc, obj, actor, badge: null, name, face: 0, home: w.at.clone(), path: [], arrive: null, hold: null };
        this.npcs.set(w.npc.id, o);
        o.obj.position.copy(w.at);
      }
      o.npc = w.npc;
      o.home.copy(w.at);
      o.face = Math.atan2(w.face.x - w.at.x, w.face.z - w.at.z);
      const busy = this.ceremony?.current === o.npc.id || o.path.length > 0;
      if (!busy) { o.obj.position.copy(w.at); o.obj.rotation.y = o.face; }
      // a gold banner over anyone with an unanswered matter; green once ruled on
      const pending = w.npc.dilemmas.filter((id) => !answered.has(id)).length;
      if (o.badge) { o.obj.remove(o.badge); o.badge = null; }
      if (w.npc.dilemmas.length) {
        o.badge = labelSprite(pending ? `${pending > 1 ? `${pending} matters` : 'A matter for the Sultan'}` : 'Answered', { kind: pending ? 'army' : 'fleet', accent: pending ? '#c9a227' : '#2e7d32' });
        o.badge.position.set(0, 2.65, 0);
        o.obj.add(o.badge);
      }
    }

    // treasure chests: one per million akçe, up to thirty
    this.chests.clear();
    const n = Math.max(0, Math.min(30, Math.round(s.treasury / 1_000_000)));
    const b = new Builder();
    for (let i = 0; i < n; i++) {
      const p = sp.chests[i];
      b.box(0.9, 0.5, 0.6, '#6d4c33', p.x, 0.1, p.z).box(0.92, 0.12, 0.62, '#c9a227', p.x, 0.6, p.z).box(0.5, 0.18, 0.3, '#f2c94c', p.x, 0.72, p.z);
    }
    if (n) this.chests.add(b.mesh());
  }

  npcList() { return [...this.npcs.values()].map((o) => o.npc); }

  /** The person speaking in an audience gestures; others idle. 'sultan' is the Sultan himself. */
  setSpeaking(id: string, on: boolean) {
    if (on) this.speakingId = id;
    else if (this.speakingId === id) this.speakingId = null;
  }

  /** Begin (id) or end (null) an audience: the courtier bows and the camera frames the two of them. */
  faceAudience(id: string | null) {
    if (id && id !== this.audienceId && this.ceremony?.current !== id) this.bow(id);
    this.audienceId = id;
    if (id) { this.keys.clear(); this.target = null; this.seek = null; }
  }

  private bow(id: string, delay = 0) { this.bows.push({ id, at: this.clock.elapsedTime + delay }); }

  teleport(room: RoomId) {
    const r = this.layout?.rooms.find((x) => x.id === room);
    if (!r) return;
    if (this.ceremony) this.endCeremony();
    this.stand();
    this.avatar.position.copy(r.spawn);
    this.target = null; this.seek = null;
    this.room = null; // re-detect on the next frame (entering the Divan convenes it)
    this.yaw = room === 'divan' ? Math.PI / 2 : room === 'treasury' ? -Math.PI / 2 : 0;
  }

  interact(id: string) {
    const o = this.npcs.get(id);
    if (!o) return;
    if (this.seated) {
      // from the throne, a minister is summoned rather than approached
      if (o.npc.kind === 'minister' && this.ceremony && !this.ceremony.current) this.summon(id);
      return;
    }
    if (o.obj.position.distanceTo(this.avatar.position) > TALK) { this.seek = id; this.target = o.obj.position.clone(); return; }
    this.avatar.lookAt(o.obj.position.x, 0, o.obj.position.z);
    this.onInteract(o.npc);
  }

  // ── the Divan ceremony ──────────────────────────────────────────────────

  /** Begin the Divan: the Sultan walks to the throne and sits; those with business then present in turn. */
  holdDivan() {
    if (!this.layout || this.ceremony) return;
    const sp = this.layout.spots;
    this.target = null; this.seek = null; this.keys.clear();
    if (this.audienceId) this.onLeave();
    const pos = this.avatar.position;
    const aisle = new THREE.Vector3(Math.max(pos.x, sp.approach.x + 1), 0, sp.throne.z);
    this.autoPath = [aisle, sp.approach.clone()];
    this.ceremony = { phase: 'approach', queue: [], current: null, step: 'none' };
    this.ceremonyTurn = this.turn;
    for (const o of this.npcs.values()) if (o.npc.kind === 'minister') this.bow(o.npc.id, 0.2 + Math.random() * 0.4);
    this.emitCeremony();
  }

  private sitDown() {
    const sp = this.layout.spots;
    this.avatar.position.copy(sp.seat);
    this.avatar.rotation.y = Math.atan2(1, 0); // facing down the hall (+x)
    this.seated = true;
    this.sultan.set('sit');
    const c = this.ceremony!;
    c.phase = 'seated';
    // precedence: the Grand Vizier first, then the order of the Divan
    c.queue = MINISTER_ROLES.map((r) => `min:${r}`).filter((id) => this.npcs.get(id)?.npc.dilemmas.some((d) => !this.answered.has(d)));
    this.emitCeremony();
    setTimeout(() => this.next(), 2200);
  }

  /** Call the next minister with business to step forward. */
  private next() {
    const c = this.ceremony;
    if (!c || c.current) return;
    const id = c.queue.shift();
    if (!id) { c.step = 'none'; this.emitCeremony(); return; }
    this.summon(id);
  }

  private summon(id: string) {
    const c = this.ceremony;
    const o = this.npcs.get(id);
    if (!c || !o) return;
    c.queue = c.queue.filter((x) => x !== id);
    c.current = id;
    c.step = 'forward';
    const sp = this.layout.spots;
    const side = o.home.z < sp.throne.z ? -1 : 1;
    o.hold = null;
    o.path = [new THREE.Vector3(o.home.x, 0, sp.throne.z + side * 0.9), sp.present.clone().add(new THREE.Vector3(0, 0, side * 0.25))];
    o.arrive = () => {
      o.hold = Math.atan2(sp.seat.x - o.obj.position.x, sp.seat.z - o.obj.position.z);
      o.obj.rotation.y = o.hold;
      this.bow(id);
      setTimeout(() => {
        if (this.ceremony?.current !== id) return;
        this.ceremony.step = 'presenting';
        this.emitCeremony();
        this.onPresent(o.npc);
      }, 1500);
    };
    this.emitCeremony();
  }

  /** The audience is over: the minister bows, withdraws to his place, and the next is called. */
  dismiss() {
    const c = this.ceremony;
    if (!c?.current) return;
    const id = c.current;
    const o = this.npcs.get(id);
    c.step = 'returning';
    this.emitCeremony();
    if (!o) { c.current = null; this.next(); return; }
    this.bow(id);
    setTimeout(() => {
      const sp = this.layout.spots;
      const side = o.home.z < sp.throne.z ? -1 : 1;
      o.hold = null;
      o.path = [new THREE.Vector3(o.home.x, 0, sp.throne.z + side * 0.9), o.home.clone()];
      o.arrive = () => { o.obj.rotation.y = o.face; };
      // the next minister rises once this one has turned away
      setTimeout(() => { if (this.ceremony?.current === id) { this.ceremony.current = null; this.next(); } }, 1400);
    }, 1300);
  }

  /** The HUD's "next minister": dismiss whoever stands before the throne, or call the next in line. */
  advance() {
    const c = this.ceremony;
    if (!c || c.phase !== 'seated') return;
    if (c.current) { if (c.step === 'presenting') this.dismiss(); } else this.next();
  }

  /** The Sultan rises from the throne and the Divan ends. */
  rise() {
    if (this.ceremony) this.endCeremony();
    this.stand();
  }

  private stand() {
    if (!this.seated) return;
    this.seated = false;
    if (this.layout) this.avatar.position.copy(this.layout.spots.approach);
    this.sultan.set('idle');
  }

  private endCeremony() {
    const c = this.ceremony;
    this.ceremony = null;
    this.autoPath = [];
    if (c?.current) {
      const o = this.npcs.get(c.current);
      if (o) { o.path = [o.home.clone()]; o.hold = null; o.arrive = () => { o.obj.rotation.y = o.face; }; }
    }
    this.emitCeremony();
  }

  private emitCeremony() {
    const c = this.ceremony;
    this.onCeremony(c ? { seated: c.phase === 'seated', presenting: c.step === 'presenting' ? c.current : null, remaining: c.queue.length + (c.current && c.step !== 'returning' ? 1 : 0) } : null);
  }

  // ── input, movement, camera ─────────────────────────────────────────────

  private clickAt(cx: number, cy: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hit = this.ray.intersectObjects([...this.npcs.values()].map((o) => o.obj), true)[0];
    if (hit) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && !obj.userData.npc) obj = obj.parent;
      if (obj) { this.interact(obj.userData.npc as string); return; }
    }
    if (this.ceremony) return; // the floor does nothing while the Divan sits
    const f = this.ray.intersectObject(this.layout.floor, false)[0];
    if (f) { this.target = f.point.clone().setY(0); this.seek = null; if (this.audienceId) this.onLeave(); }
  }

  private collide(p: THREE.Vector3) {
    for (const c of this.layout.colliders) {
      const nx = Math.max(c.x0, Math.min(p.x, c.x1)), nz = Math.max(c.z0, Math.min(p.z, c.z1));
      const dx = p.x - nx, dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 < RADIUS * RADIUS) {
        const d = Math.sqrt(d2) || 0.0001;
        if (d2 === 0) { p.x += RADIUS; continue; }
        p.x = nx + (dx / d) * RADIUS;
        p.z = nz + (dz / d) * RADIUS;
      }
    }
    for (const o of this.npcs.values()) {
      if (o.path.length) continue; // walking courtiers step aside on their own
      const dx = p.x - o.obj.position.x, dz = p.z - o.obj.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.6 && d > 0) { p.x = o.obj.position.x + (dx / d) * 0.6; p.z = o.obj.position.z + (dz / d) * 0.6; }
    }
    p.x = Math.max(-30, Math.min(30, p.x));
    p.z = Math.max(-30, Math.min(34, p.z));
  }

  private loop = () => {
    requestAnimationFrame(this.loop);
    if (!this.active || !this.layout) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const pos = this.avatar.position;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const move = new THREE.Vector3();
    let speed = SPEED;
    if (!this.seated) {
      // movement: keys are relative to the camera; a click target walks straight there
      if (this.keys.has('w') || this.keys.has('arrowup')) move.add(fwd);
      if (this.keys.has('s') || this.keys.has('arrowdown')) move.sub(fwd);
      if (this.keys.has('d')) move.add(right);
      if (this.keys.has('a')) move.sub(right);
      if (this.autoPath.length) {
        // the ceremonial walk to the throne
        speed = WALK * 1.6;
        const to = this.autoPath[0].clone().sub(pos).setY(0);
        if (to.length() < 0.08) { this.autoPath.shift(); if (!this.autoPath.length && this.ceremony?.phase === 'approach') this.sitDown(); }
        else move.copy(to.normalize());
      } else if (this.target) {
        const to = this.target.clone().sub(pos).setY(0);
        const stop = this.seek ? TALK - 0.4 : 0.15;
        if (to.length() <= stop) {
          this.target = null;
          if (this.seek) { const id = this.seek; this.seek = null; this.interact(id); }
        } else move.copy(to.normalize());
      }
    }
    if (this.keys.has('arrowleft') || this.keys.has('q')) this.yaw += dt * 2.2;
    if (this.keys.has('arrowright')) this.yaw -= dt * 2.2;
    if (move.lengthSq() > 0) {
      const step = Math.min(move.length() * speed * dt, this.autoPath.length ? this.autoPath[0].clone().sub(pos).setY(0).length() : Infinity);
      move.normalize().multiplyScalar(step);
      const before = pos.clone();
      pos.add(move);
      if (!this.autoPath.length) this.collide(pos);
      if (pos.distanceTo(before) < speed * dt * 0.2 && this.target) {
        // blocked by a wall or a crowd: if we were walking to someone and are close enough, speak anyway
        const id = this.seek;
        this.target = null; this.seek = null;
        const o = id ? this.npcs.get(id) : null;
        if (o && o.obj.position.distanceTo(pos) < TALK + 1.6) this.onInteract(o.npc);
      }
      this.avatar.rotation.y = Math.atan2(move.x, move.z);
      this.walking = true;
    } else this.walking = false;
    const sultanAct: Act = this.seated ? (this.speakingId === 'sultan' ? 'sitTalk' : 'sit') : this.walking ? 'walk' : this.speakingId === 'sultan' ? 'talk' : 'idle';
    this.sultan.set(sultanAct);
    this.sultan.update(dt, t);
    if (this.walking && !this.sultan.rigged) this.avatar.position.y = 0;

    // the camera
    const indoors = !!this.room && this.room.id !== 'court' && this.room.id !== 'gate';
    const lift = indoors ? 0.95 : 0.55;
    const camTarget = new THREE.Vector3(pos.x, 1.2, pos.z);
    const camPos = camTarget.clone().add(new THREE.Vector3(Math.sin(this.yaw) * this.dist, this.dist * lift, Math.cos(this.yaw) * this.dist));
    if (!indoors) {
      // outdoors, pull the camera in front of any wall or gate between it and the Sultan
      const dir = camPos.clone().sub(camTarget);
      const len = dir.length();
      this.ray.set(camTarget, dir.normalize());
      this.ray.far = len;
      const hit = this.ray.intersectObjects(this.layout.group.children.filter((c) => c !== this.layout.floor), false)[0];
      this.ray.far = Infinity;
      if (hit) camPos.copy(camTarget).addScaledVector(dir, Math.max(1.2, hit.distance - 0.4));
    }
    const aud = this.audienceId ? this.npcs.get(this.audienceId) : null;
    const wide = this.container.clientWidth >= 1000;
    let tight = false;
    if (aud && this.seated) {
      // before the throne: a three-quarter two-shot from beside the dais, clear of the rows of viziers
      const np = aud.obj.position;
      const sp = this.layout.spots;
      const side = np.z >= sp.throne.z ? 1 : -1;
      // over the Sultan's shoulder from behind the throne: the minister faces us, the Sultan's turban frames the shot
      camPos.set(pos.x - 1.0, 2.45, sp.throne.z - side * 0.75);
      camTarget.set(np.x, 1.25, np.z);
      tight = true;
    } else if (aud) {
      // a two-shot from the side: the courtier faces the camera three-quarters, the Sultan at the frame's edge
      const np = aud.obj.position;
      const back = pos.clone().sub(np).setY(0).normalize();
      const side = new THREE.Vector3(-back.z, 0, back.x);
      const mid = pos.clone().lerp(np, 0.4);
      camPos.copy(mid).addScaledVector(side, 2.4).addScaledVector(back, 1.3).setY(1.95);
      camTarget.set(np.x, 1.4, np.z).addScaledVector(back, 0.3);
      if (!this.seated) this.avatar.rotation.y = Math.atan2(np.x - pos.x, np.z - pos.z);
      tight = true;
    } else if (this.ceremony?.phase === 'seated') {
      // the hall from the doors: the throne at the end of the aisle, the viziers on either hand
      const sp = this.layout.spots;
      camPos.set(sp.throne.x + 9.5, 3.1, sp.throne.z + 0.6);
      camTarget.set(sp.throne.x + 1.2, 1.15, sp.throne.z);
      tight = true;
    }
    if (tight && wide) {
      // the audience panel sits on the right: keep the action left of centre
      const f2 = camTarget.clone().sub(camPos).setY(0).normalize();
      camTarget.addScaledVector(new THREE.Vector3(-f2.z, 0, f2.x), aud ? (this.seated ? 0.55 : 0.9) : 1.6);
    }
    this.camera.position.lerp(camPos, 1 - Math.pow(tight ? 0.02 : 0.001, dt));
    this.lookAt.lerp(camTarget, 1 - Math.pow(tight ? 0.02 : 0.0001, dt));
    this.camera.lookAt(this.lookAt);

    // which room; hide its roof
    const room = roomAt(this.layout.rooms, pos.x, pos.z);
    if (room?.id !== this.room?.id) {
      for (const r of this.layout.rooms) if (r.roof) r.roof.visible = r.id !== room?.id;
      setCutaway(!!room && room.id !== 'court' && room.id !== 'gate');
      this.room = room;
      this.onRoom(room);
      // entering the hall with business pending convenes the Divan
      if (room?.id === 'divan' && this.ceremonyTurn !== this.turn && !this.ceremony && [...this.npcs.values()].some((o) => o.npc.kind === 'minister' && o.npc.dilemmas.some((d) => !this.answered.has(d)))) this.holdDivan();
      else if (room?.id === 'divan') for (const o of this.npcs.values()) if (o.npc.kind === 'minister') this.bow(o.npc.id, Math.random() * 0.3);
    }

    // bows that are due
    for (let i = this.bows.length - 1; i >= 0; i--) {
      const b = this.bows[i];
      if (t >= b.at) { this.npcs.get(b.id)?.actor.bow(); this.bows.splice(i, 1); }
    }

    // the court: walking, facing, acting
    let best: NpcObj | null = null;
    let bd = TALK;
    for (const o of this.npcs.values()) {
      const op = o.obj.position;
      let walking = false;
      if (o.path.length) {
        const to = o.path[0].clone().sub(op).setY(0);
        const d = to.length();
        if (d < 0.05) {
          o.path.shift();
          if (!o.path.length) { const f = o.arrive; o.arrive = null; f?.(); }
        } else {
          op.addScaledVector(to.normalize(), Math.min(d, WALK * dt));
          o.obj.rotation.y = turnToward(o.obj.rotation.y, Math.atan2(to.x, to.z), dt * 6);
          walking = true;
        }
      }
      const d = op.distanceTo(pos);
      o.name.visible = d < 9 && o.npc.id !== this.audienceId && !this.ceremony;
      if (d < bd && o.npc.kind !== 'guard' && !this.seated) { bd = d; best = o; }
      if (!walking) {
        // people turn to face the Sultan as he approaches, and back to their post when he leaves
        const want = o.hold ?? (this.ceremony && o.npc.kind === 'minister' ? Math.atan2(this.avatar.position.x - op.x, this.avatar.position.z - op.z)
          : d < 5 && o.npc.kind !== 'guard' ? Math.atan2(pos.x - op.x, pos.z - op.z) : o.face);
        o.obj.rotation.y = turnToward(o.obj.rotation.y, want, dt * 5);
      }
      if (o.badge) { o.badge.position.y = 2.65 + Math.sin(t * 2 + op.x) * 0.06; o.badge.visible = o.npc.id !== this.audienceId && !walking; }
      const act: Act = walking ? 'walk' : this.speakingId === o.npc.id ? 'talk' : 'idle';
      o.actor.set(act);
      if (d < 30) o.actor.update(dt, t);
    }
    const nearId = best?.npc.id ?? null;
    if (nearId !== this.near) { this.near = nearId; this.onNear(best?.npc ?? null); }
    this.renderer.render(this.scene, this.camera);
  };
}

function turnToward(cur: number, want: number, k: number) {
  let diff = want - cur;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return cur + diff * Math.min(1, k);
}

const PETITIONERS = ['A silk merchant of Bursa', 'A timariot from Filibe', 'A kadı’s clerk', 'A Greek shipmaster', 'A village headman'];

export { hasCourtRig };
export type { Rect };
