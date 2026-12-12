// Procedural palace. Two styles share one plan:
//   the Gate (first court) → second court → Divan hall (throne room), Treasury, and through the
//   Gate of Felicity to the Harem.
// Topkapı (capital at Constantinople): stone and lead domes, the twin octagonal towers of the Gate of Salutation,
//   the Tower of Justice beside the Divan hall, cypresses.
// Edirne (before the move): the New Palace on the Tunca: timber pavilions with tiled roofs, the river along the
//   east side, a single gate tower, plane trees.
import * as THREE from 'three';
import { Builder } from '../models';
import { carpet, grass, iznik, marble, paving } from '../textures';

export type PalaceStyle = 'topkapi' | 'edirne';
export type RoomId = 'gate' | 'court' | 'divan' | 'treasury' | 'harem';

export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface Room {
  id: RoomId;
  name: string;
  rect: Rect;
  spawn: THREE.Vector3;
  roof?: THREE.Object3D; // hidden while the Sultan stands inside
}

export interface PalaceLayout {
  group: THREE.Group;
  colliders: Rect[];
  rooms: Room[];
  floor: THREE.Mesh; // walkable surface for click-to-move
  /** textured floors that real (PBR) materials can replace once loaded: kind and tile size in metres */
  surfaces: { mesh: THREE.Mesh; kind: 'grass' | 'paving' | 'marble'; tile: number }[];
  /** merged roofs (for a tile texture in the Edirne style) */
  roofs: THREE.Mesh[];
  /** standing places for characters */
  spots: {
    throne: THREE.Vector3;
    /** where the Sultan sits (on the dais) and the point before the throne he walks to first */
    seat: THREE.Vector3;
    approach: THREE.Vector3;
    /** where a minister stands to present a matter, facing the throne */
    present: THREE.Vector3;
    ministers: THREE.Vector3[]; // semicircle facing the throne
    treasury: THREE.Vector3;
    chests: THREE.Vector3[];
    harem: THREE.Vector3[];
    eunuch: THREE.Vector3;
    gate: THREE.Vector3[];
    guards: THREE.Vector3[];
  };
}

const H = 4; // wall height

/** Cutaway: while the Sultan is inside a room, everything above this plane is trimmed so walls never hide him. */
export const CUT = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
export const PALACE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, clippingPlanes: [CUT] });
export function setCutaway(on: boolean) { CUT.constant = on ? 2.3 : 1000; }
const T = 0.5; // wall thickness

interface StyleSet {
  wall: string; trim: string; roof: string; floorCourt: string; floorDivan: string; floorHarem: string; floorTreasury: string; floorGate: string; tree: string;
}
const STYLE: Record<PalaceStyle, StyleSet> = {
  topkapi: { wall: '#e6dfd0', trim: '#b9ab8e', roof: '#8d99a6', floorCourt: '#9cb07a', floorDivan: '#9b2a22', floorHarem: '#2f7f7c', floorTreasury: '#b9a37a', floorGate: '#b7ab96', tree: '#2f5d36' },
  edirne: { wall: '#e9dcc0', trim: '#8a6a45', roof: '#a8502f', floorCourt: '#93ad6c', floorDivan: '#8e2f24', floorHarem: '#356f8a', floorTreasury: '#b29a70', floorGate: '#b3a387', tree: '#4f7a3a' },
};

/** A rectangular room's walls with door gaps. `doors` lists [side, centre offset, width]. */
function walls(b: Builder, cols: Rect[], r: Rect, color: string, doors: ['n' | 's' | 'e' | 'w', number, number][], tiles?: THREE.Group) {
  let face: 'n' | 's' | 'e' | 'w' = 'n';
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    if (z0 === z1) {
      if (x1 - x0 < 0.05) return;
      b.box(x1 - x0, H, T, color, (x0 + x1) / 2, 0, z0);
      cols.push({ x0, z0: z0 - T / 2, x1, z1: z0 + T / 2 });
    } else {
      if (z1 - z0 < 0.05) return;
      b.box(T, H, z1 - z0, color, x0, 0, (z0 + z1) / 2);
      cols.push({ x0: x0 - T / 2, z0, x1: x0 + T / 2, z1 });
    }
    if (tiles) {
      const len = z0 === z1 ? x1 - x0 : z1 - z0;
      const h = 2.0;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), tileMat(len, h));
      const inward = face === 'n' ? 1 : face === 's' ? -1 : face === 'w' ? 1 : -1;
      if (z0 === z1) { m.position.set((x0 + x1) / 2, 0.15 + h / 2, z0 + inward * (T / 2 + 0.01)); m.rotation.y = inward > 0 ? 0 : Math.PI; }
      else { m.position.set(x0 + inward * (T / 2 + 0.01), 0.15 + h / 2, (z0 + z1) / 2); m.rotation.y = inward > 0 ? Math.PI / 2 : -Math.PI / 2; }
      m.receiveShadow = true;
      tiles.add(m);
    }
  };
  const side = (s: 'n' | 's' | 'e' | 'w') => {
    face = s;
    const horizontal = s === 'n' || s === 's';
    const fixed = s === 'n' ? r.z0 : s === 's' ? r.z1 : s === 'w' ? r.x0 : r.x1;
    const a = horizontal ? r.x0 : r.z0, bEnd = horizontal ? r.x1 : r.z1;
    const gaps = doors.filter((d) => d[0] === s).map((d) => [(a + bEnd) / 2 + d[1] - d[2] / 2, (a + bEnd) / 2 + d[1] + d[2] / 2]).sort((p, q) => p[0] - q[0]);
    let cur = a;
    for (const [g0, g1] of [...gaps, [bEnd, bEnd]]) {
      if (g0 > cur) horizontal ? seg(cur, fixed, g0, fixed) : seg(fixed, cur, fixed, g0);
      cur = g1;
    }
  };
  (['n', 's', 'e', 'w'] as const).forEach(side);
}

function tileMat(w: number, h: number) {
  const t = iznik().clone();
  t.repeat.set(w / 0.6, h / 0.6);
  t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, clippingPlanes: [CUT] });
}

/** A textured rug or paving laid over a floor rectangle. */
function overlay(group: THREE.Group, r: Rect, tex: THREE.Texture, tile: number | null, y: number, rough = 0.9) {
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  const t = tex.clone();
  if (tile) t.repeat.set(w / tile, d / tile); else t.repeat.set(1, 1);
  t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: rough }));
  m.position.set((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function roofOver(r: Rect, color: string, dome: boolean, lead: string) {
  const b = new Builder();
  const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  b.box(w + 0.8, 0.3, d + 0.8, color, cx, H, cz);
  if (dome) b.dome(Math.min(w, d) * 0.32, lead, cx, H + 0.3, cz).cyl(0.08, 0.9, 6, '#c9a227', cx, H + 0.3 + Math.min(w, d) * 0.32, cz);
  else b.add(new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.2, 4).rotateY(Math.PI / 4).scale(w / Math.max(w, d), 1, d / Math.max(w, d)), color, cx, H + 1.4, cz);
  return b.mesh(PALACE_MAT);
}

export function buildPalace(style: PalaceStyle): PalaceLayout {
  const S = STYLE[style];
  const group = new THREE.Group();
  const b = new Builder();
  const cols: Rect[] = [];

  // plan (x east, z south); the Sultan enters from the south
  const gate: Rect = { x0: -10, z0: 16, x1: 10, z1: 30 };
  const court: Rect = { x0: -16, z0: -10, x1: 16, z1: 16 };
  const divan: Rect = { x0: -15, z0: -9, x1: -3, z1: 3 };
  const treasury: Rect = { x0: 5, z0: -9, x1: 15, z1: 1 };
  const harem: Rect = { x0: -12, z0: -26, x1: 6, z1: -12 };

  // floors
  const floorB = new Builder();
  floorB.box(80, 0.1, 80, '#7e9a62', 0, -0.1, 0);
  floorB.box(gate.x1 - gate.x0, 0.12, gate.z1 - gate.z0, S.floorGate, 0, 0, (gate.z0 + gate.z1) / 2);
  floorB.box(court.x1 - court.x0, 0.12, court.z1 - court.z0, S.floorCourt, 0, 0, (court.z0 + court.z1) / 2);
  floorB.box(divan.x1 - divan.x0, 0.14, divan.z1 - divan.z0, S.floorDivan, (divan.x0 + divan.x1) / 2, 0, (divan.z0 + divan.z1) / 2);
  floorB.box(treasury.x1 - treasury.x0, 0.14, treasury.z1 - treasury.z0, S.floorTreasury, (treasury.x0 + treasury.x1) / 2, 0, (treasury.z0 + treasury.z1) / 2);
  floorB.box(harem.x1 - harem.x0, 0.14, harem.z1 - harem.z0, S.floorHarem, (harem.x0 + harem.x1) / 2, 0, (harem.z0 + harem.z1) / 2);
  floorB.box(2.4, 0.13, 26, '#d8ccb0', 0, 0, 3); // paved path through the courts
  floorB.box(2.4, 0.13, 4, '#d8ccb0', -3, 0, -12); // to the Harem
  const floor = floorB.mesh();
  group.add(floor);
  const deco = new THREE.Group(); // textured floors and tiles (not used for clicks)
  group.add(deco);
  const surfaces: PalaceLayout['surfaces'] = [];
  const surf = (kind: 'grass' | 'paving' | 'marble', tile: number, m: THREE.Mesh) => { surfaces.push({ mesh: m, kind, tile }); };
  surf('grass', 8, overlay(deco, { x0: -40, z0: -40, x1: 40, z1: 40 }, grass(), 6, -0.04));
  surf('grass', 4, overlay(deco, court, grass(), 5, 0.125));
  surf('paving', 3, overlay(deco, gate, paving(), 2.5, 0.125));
  surf('paving', 3, overlay(deco, { x0: -1.2, z0: -10, x1: 1.2, z1: 16 }, paving(), 2.4, 0.135));
  surf('paving', 3, overlay(deco, { x0: -4.2, z0: -14, x1: -1.8, z1: -10 }, paving(), 2.4, 0.135));
  surf('marble', 2, overlay(deco, divan, marble(), 1.5, 0.145, 0.4));
  overlay(deco, { x0: divan.x0 + 2.6, z0: divan.z0 + 2.2, x1: divan.x1 - 1.2, z1: divan.z1 - 2.2 }, carpet(), null, 0.15);
  surf('marble', 2, overlay(deco, treasury, marble(), 1.2, 0.145, 0.35));
  surf('marble', 2, overlay(deco, harem, marble(), 1.4, 0.145, 0.35));
  overlay(deco, { x0: -11, z0: -24.5, x1: 5, z1: -21 }, carpet(), null, 0.15);

  // outer enclosure (the gate court and second court share it)
  walls(b, cols, { x0: -16, z0: -10, x1: 16, z1: 16 }, S.wall, [['s', 0, 3.2], ['n', -3, 2.4]]);
  walls(b, cols, gate, S.wall, [['s', 0, 3.2], ['n', 0, 3.2]]);
  walls(b, cols, divan, S.wall, [['e', 0, 2.4]], deco);
  walls(b, cols, treasury, S.wall, [['w', 0, 2.4]]);
  walls(b, cols, harem, S.wall, [['s', 0, 2.4]], deco);

  // porticoes: slender columns and a deep eave before the Divan hall and the Treasury
  const portico = (x: number, z0: number, z1: number, toward: number, door: number) => {
    for (let z = z0; z <= z1 + 0.01; z += 2.1) {
      if (Math.abs(z - door) < 1.0) continue; // keep the doorway clear
      b.cyl(0.22, 0.3, 8, S.trim, x, 0, z).cyl(0.14, H - 0.6, 10, '#efe9dd', x, 0.3, z).cyl(0.24, 0.3, 8, S.trim, x, H - 0.3, z);
      cols.push({ x0: x - 0.2, z0: z - 0.2, x1: x + 0.2, z1: z + 0.2 });
    }
    b.box(Math.abs(toward) + 0.6, 0.3, z1 - z0 + 1.4, S.roof, x - toward / 2, H, (z0 + z1) / 2);
  };
  portico(-1.4, -8.4, 2.4, 1.6, -3);
  portico(3.5, -8.4, 0.4, -1.5, -4);

  // a marble fountain (şadırvan) in the second court
  const fx = 8, fz = 9;
  b.add(new THREE.CylinderGeometry(1.5, 1.6, 0.55, 8), '#e6dfd0', fx, 0.28, fz)
    .add(new THREE.CylinderGeometry(1.32, 1.32, 0.05, 8), '#4fa3c7', fx, 0.5, fz)
    .add(new THREE.CylinderGeometry(0.22, 0.3, 1.2, 8), '#e6dfd0', fx, 0.6, fz)
    .add(new THREE.CylinderGeometry(0.55, 0.35, 0.18, 8), '#e6dfd0', fx, 1.25, fz)
    .add(new THREE.ConeGeometry(0.16, 0.4, 8), S.roof, fx, 1.55, fz);
  cols.push({ x0: fx - 1.55, z0: fz - 1.55, x1: fx + 1.55, z1: fz + 1.55 });
  // corridor between the Gate of Felicity and the Harem door
  cols.push({ x0: -5.0, z0: -12, x1: -4.3, z1: -10 }, { x0: -1.7, z0: -12, x1: -1.0, z1: -10 });
  b.box(0.7, H, 2, S.wall, -4.65, 0, -11).box(0.7, H, 2, S.wall, -1.35, 0, -11);

  // gates and towers
  if (style === 'topkapi') {
    // Imperial Gate (Bab-ı Hümayun)
    b.box(9, 6, 2, S.wall, -5.7, 0, 30).box(9, 6, 2, S.wall, 5.7, 0, 30).box(3.4, 2, 2, S.wall, 0, 4, 30);
    // Gate of Salutation: twin octagonal towers with conical lead roofs
    for (const x of [-3.2, 3.2]) b.add(new THREE.CylinderGeometry(1.2, 1.2, 7, 8), S.wall, x, 3.5, 16).add(new THREE.ConeGeometry(1.4, 3, 8), S.roof, x, 8.5, 16);
    // Tower of Justice beside the Divan hall
    b.box(2.6, 11, 2.6, S.wall, -9, 0, -10.5).add(new THREE.CylinderGeometry(1.0, 1.2, 2, 8), S.trim, -9, 12, -10.5).add(new THREE.ConeGeometry(1.1, 3.5, 8), S.roof, -9, 14.7, -10.5);
    // cypresses
    for (const [x, z] of [[-12, 12], [-8, 12], [8, 12], [12, 12], [-12, 6], [12, 6], [1.5, 6], [-1.5, 6], [11, 25], [-11, 25]]) b.cyl(0.25, 0.8, 5, '#5d4037', x, 0, z).add(new THREE.ConeGeometry(0.75, 4.2, 6), S.tree, x, 2.9, z);
  } else {
    // Edirne: one gate tower, timber galleries, the Tunca along the east
    b.box(8, 4.6, 2, S.wall, -6, 0, 30).box(8, 4.6, 2, S.wall, 6, 0, 30).box(3.6, 6.5, 3.6, S.wall, 0, 0, 30).add(new THREE.ConeGeometry(2.8, 2.6, 4).rotateY(Math.PI / 4), S.roof, 0, 7.8, 30);
    for (let z = -8; z <= 14; z += 4) b.box(0.3, 3.2, 0.3, S.trim, 15.2, 0, z).box(0.3, 3.2, 0.3, S.trim, -15.2, 0, z);
    b.box(4, 0.15, 60, '#3d8fbf', 21, 0, 5); // the Tunca
    for (const [x, z] of [[-12, 11], [12, 11], [-12, 5], [12, 5], [10, 24], [-10, 24]]) b.cyl(0.35, 1.6, 5, '#6d4c41', x, 0, z).dome(1.5, S.tree, x, 1.6, z);
  }
  // Gate of Felicity (Bab-üs Saadet), with its eaves
  b.box(3.6, 0.4, 2.4, S.roof, -3, H, -10).box(0.5, H, 0.5, S.trim, -4.5, 0, -9).box(0.5, H, 0.5, S.trim, -1.5, 0, -9);

  // Divan hall interior: a raised dais with the throne (a cushioned sedir with a back), a canopy on gilded posts,
  // the grilled window (kafes) above, and low sofas along the side walls where the viziers sit.
  const throne = new THREE.Vector3(-13.6, 0, -3);
  const DAIS = 0.3;
  b.box(2.6, DAIS, 3.2, '#5a2a1c', throne.x, 0, throne.z).box(2.8, 0.08, 3.4, '#c9a227', throne.x, 0, throne.z);
  b.box(0.75, 0.45, 1.1, '#9b2a22', throne.x - 0.25, DAIS, throne.z) // the seat
    .box(0.8, 0.08, 1.15, '#c9a227', throne.x - 0.25, DAIS + 0.45, throne.z)
    .box(0.2, 1.1, 1.3, '#7a2a20', throne.x - 0.68, DAIS, throne.z) // the back
    .box(0.22, 0.12, 1.36, '#c9a227', throne.x - 0.68, DAIS + 1.1, throne.z)
    .box(0.55, 0.55, 0.18, '#7a2a20', throne.x - 0.3, DAIS, throne.z - 0.62).box(0.55, 0.55, 0.18, '#7a2a20', throne.x - 0.3, DAIS, throne.z + 0.62); // arms
  for (const [x, z] of [[-14.7, -4.5], [-14.7, -1.5], [-12.5, -4.5], [-12.5, -1.5]]) b.cyl(0.07, 3.2 - DAIS, 8, '#c9a227', x, DAIS, z);
  b.box(2.5, 0.15, 3.3, '#9b2a22', throne.x, 3.5, throne.z);
  b.box(0.1, 1.2, 2.2, '#c9a227', -14.75, 2.4, -3); // the kafes window
  for (let x = -11.5; x <= -4.5; x += 1.75) b.box(1.5, 0.4, 0.8, '#7a3b2e', x, 0, -8.3).box(1.5, 0.4, 0.8, '#7a3b2e', x, 0, 2.3);
  cols.push({ x0: throne.x - 1.3, z0: throne.z - 1.6, x1: throne.x + 1.1, z1: throne.z + 1.6 });
  // the viziers stand before the sofas on both sides of an open aisle, the most senior nearest the throne
  const ministers: THREE.Vector3[] = [];
  for (let i = 0; i < 9; i++) {
    const north = i % 2 === 0;
    const k = Math.floor(i / 2);
    ministers.push(new THREE.Vector3(-10.9 + k * 1.75, 0, north ? -7.0 : 1.0));
  }
  const seat = new THREE.Vector3(throne.x - 0.05, DAIS, throne.z);
  const approach = new THREE.Vector3(throne.x + 1.6, 0, throne.z);
  const present = new THREE.Vector3(throne.x + 3.0, 0, throne.z);

  // Treasury interior: chests are added by the scene according to the treasury; shelves and coffers here
  for (let z = -8.2; z <= 0; z += 2) b.box(0.6, 2.2, 1.6, '#5d4037', 14.4, 0, z);
  const chests: THREE.Vector3[] = [];
  for (let i = 0; i < 30; i++) chests.push(new THREE.Vector3(7 + (i % 6) * 1.2, 0, -7.8 + Math.floor(i / 6) * 1.25));

  // Harem: a pool with a fountain, sofas, tiled walls
  b.box(4, 0.25, 3, '#2f7f7c', -3, 0, -19).box(0.6, 0.9, 0.6, '#e6dfd0', -3, 0.25, -19).box(3.6, 0.1, 2.6, '#7fd3e6', -3, 0.2, -19);
  for (let x = -11; x <= 4; x += 2.2) b.box(1.8, 0.45, 0.8, '#8e3a59', x, 0, -25.3);
  const haremSpots = [[-9, -22], [-6.5, -23], [-4, -23], [-1.5, -23], [1, -22], [-9, -16], [-7, -15], [1.5, -16], [3.5, -17]].map(([x, z]) => new THREE.Vector3(x, 0, z));

  group.add(b.mesh(PALACE_MAT));

  // hanging oil lamps (kandil) and warm light in the halls
  const glass = new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffb347', emissiveIntensity: 1.6, roughness: 0.3, clippingPlanes: [CUT] });
  const chain = new THREE.MeshStandardMaterial({ color: '#8a6d2f', metalness: 0.6, roughness: 0.4, clippingPlanes: [CUT] });
  const lamp = (x: number, z: number, y = 2.6) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, H - y, 4), chain);
    c.position.set(x, y + (H - y) / 2, z);
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), glass);
    g.position.set(x, y, z);
    deco.add(c, g);
  };
  for (const [x, z] of [[-11, -6], [-11, 0], [-7, -6], [-7, 0], [-9, -3]]) lamp(x, z);
  for (const [x, z] of [[-8, -19], [-3, -22], [2, -19]]) lamp(x, z);
  for (const [x, z] of [[8, -6], [12, -3]]) lamp(x, z);
  const warm = (x: number, z: number, i: number, d: number) => { const l = new THREE.PointLight('#ffb867', i, d, 1.6); l.position.set(x, 3, z); group.add(l); };
  warm(-9, -3, 9, 13);
  warm(-3, -19, 8, 14);
  warm(10, -4, 6, 10);

  const roofs: THREE.Mesh[] = [];
  const rooms: Room[] = [
    { id: 'divan', name: style === 'topkapi' ? 'The Divan hall (Kubbealtı)' : 'The Divan pavilion', rect: divan, spawn: new THREE.Vector3(-4.6, 0, -3) },
    { id: 'treasury', name: 'The Treasury', rect: treasury, spawn: new THREE.Vector3(6.4, 0, -4) },
    { id: 'harem', name: 'The Harem', rect: harem, spawn: new THREE.Vector3(-3, 0, -14) },
    { id: 'gate', name: style === 'topkapi' ? 'The Imperial Gate' : 'The Palace Gate', rect: gate, spawn: new THREE.Vector3(0, 0, 25) },
    { id: 'court', name: 'The second court', rect: { x0: court.x0, z0: court.z0, x1: court.x1, z1: court.z1 }, spawn: new THREE.Vector3(0, 0, 8) },
  ];
  for (const r of rooms) {
    if (r.id === 'court' || r.id === 'gate') continue;
    r.roof = roofOver(r.rect, S.roof, style === 'topkapi' && r.id !== 'harem', '#8d99a6');
    roofs.push(r.roof as THREE.Mesh);
    group.add(r.roof);
  }

  return {
    group,
    colliders: cols,
    rooms,
    floor,
    surfaces,
    roofs,
    spots: {
      throne,
      seat,
      approach,
      present,
      ministers,
      treasury: new THREE.Vector3(9, 0, -0.5),
      chests,
      harem: haremSpots,
      eunuch: new THREE.Vector3(-0.8, 0, -13.2),
      gate: [[-4, 21], [-2, 22.5], [0.5, 21.5], [2.8, 22.3], [4.5, 21]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
      guards: [[-2.4, 28.5], [2.4, 28.5], [-2.4, 17.8], [2.4, 17.8], [-4.6, -8.6], [-1.4, -8.6]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
    },
  };
}

export function roomAt(rooms: Room[], x: number, z: number): Room | null {
  const order: RoomId[] = ['divan', 'treasury', 'harem', 'gate', 'court'];
  for (const id of order) {
    const r = rooms.find((q) => q.id === id)!;
    if (x > r.rect.x0 && x < r.rect.x1 && z > r.rect.z0 && z < r.rect.z1) return r;
  }
  return null;
}
