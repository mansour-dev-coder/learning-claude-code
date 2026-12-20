// The battlefield: a real-time simulation of regiments, fixed 10 Hz steps, no rendering.
// Units move, wheel, shoot, charge, fight in contact, lose heart and run. The enemy has a commander;
// Ottoman wings without direct orders are handled by their pashas. The result is reported to the engine
// as shares of each side's men lost (see BattleOutcome).
import type { BattleOutcome, BattleSide, NeighbourId } from '../../engine/types';
import { Rng } from '../../engine/rng';

export type Side = 'ottoman' | 'enemy';
export type Kind = 'shot' | 'foot' | 'levy' | 'heavyCav' | 'lightCav' | 'horseArcher' | 'guns' | 'general';
export type Wing = 'left' | 'centre' | 'right' | 'reserve';
export type UnitState = 'ready' | 'moving' | 'engaged' | 'routing' | 'fled' | 'destroyed';

export interface Stats {
  speed: number; melee: number; charge: number; defence: number;
  range: number; fire: number; reload: number; morale: number; cav: boolean; ranks: number;
}

export const STATS: Record<Kind, Stats> = {
  shot: { speed: 2.6, melee: 0.95, charge: 1.2, defence: 1.0, range: 62, fire: 1.0, reload: 6, morale: 72, cav: false, ranks: 4 },
  foot: { speed: 2.5, melee: 1.15, charge: 1.3, defence: 1.25, range: 0, fire: 0, reload: 0, morale: 68, cav: false, ranks: 5 },
  levy: { speed: 2.4, melee: 0.7, charge: 1.1, defence: 0.75, range: 0, fire: 0, reload: 0, morale: 48, cav: false, ranks: 5 },
  heavyCav: { speed: 6.2, melee: 1.5, charge: 2.6, defence: 1.35, range: 0, fire: 0, reload: 0, morale: 78, cav: true, ranks: 3 },
  lightCav: { speed: 7.2, melee: 1.05, charge: 1.9, defence: 0.95, range: 38, fire: 0.45, reload: 4, morale: 62, cav: true, ranks: 3 },
  horseArcher: { speed: 7.8, melee: 0.75, charge: 1.4, defence: 0.8, range: 48, fire: 0.6, reload: 3.5, morale: 58, cav: true, ranks: 2 },
  guns: { speed: 0.9, melee: 0.25, charge: 1, defence: 0.6, range: 300, fire: 1, reload: 10, morale: 60, cav: false, ranks: 1 },
  general: { speed: 5.5, melee: 1.6, charge: 2.2, defence: 1.6, range: 0, fire: 0, reload: 0, morale: 92, cav: true, ranks: 3 },
};

export type Order =
  | { type: 'hold' }
  | { type: 'move'; x: number; z: number; face?: number }
  | { type: 'attack'; target: string; charge?: boolean }
  | { type: 'flank'; target: string; dir: 1 | -1; stage: 0 | 1 }
  | { type: 'skirmish'; target?: string }
  | { type: 'fallBack' };

export interface Unit {
  id: string;
  side: Side;
  kind: Kind;
  name: string;
  /** render style */
  style: string;
  wing: Wing;
  men: number;
  men0: number;
  guns: number;
  x: number; z: number; face: number;
  order: Order;
  /** Ottoman units on 'hold' with initiative are run by their pasha; enemy units always by their commander */
  initiative: boolean;
  fireAtWill: boolean;
  state: UnitState;
  morale: number;
  moraleMax: number;
  quality: number;
  general: boolean;
  fireCd: number;
  chargeT: number;
  movingT: number;
  quietT: number; // seconds since last loss
  contacts: string[];
  taken: number; dealt: number; // recent (decaying) losses taken/dealt
  courier: { order: Order; initiative: boolean; fireAtWill?: boolean; at: number; sent: number } | null;
  kills: number;
  aiT: number;
  speedNow: number;
}

export type BattleEvent =
  | { kind: 'volley'; unit: string; target: string; guns: boolean }
  | { kind: 'impact'; x: number; z: number }
  | { kind: 'charge'; unit: string; target: string }
  | { kind: 'rout'; unit: string }
  | { kind: 'rally'; unit: string }
  /** a courier reached the regiment (lost: it found the men running, and the order came to nothing) */
  | { kind: 'courier'; unit: string; lost: boolean }
  | { kind: 'fled'; unit: string }
  | { kind: 'destroyed'; unit: string }
  | { kind: 'loss'; unit: string; n: number }
  | { kind: 'msg'; text: string; tone?: 'good' | 'bad' | 'info' }
  | { kind: 'end' };

export interface BattleSetup {
  title: string;
  enemy: NeighbourId | 'practice';
  enemyName: string;
  enemyRuler: string;
  sultanName: string;
  ours: BattleSide;
  theirs: BattleSide;
  seed: number;
  /** true when the enemy came to us (relief armies): they attack */
  enemyAttacks?: boolean;
}

/**
 * Where every man who took the field ended up. killed + retreat + scattered + standing = took the field.
 * Only killed and retreat are carried to the campaign as losses (ourLoss/theirLoss); scattered men
 * (regiments that ran off the field, or were broken up) find their standards again after the battle.
 */
export interface Ledger { took: number; killed: number; retreat: number; scattered: number; standing: number }

export interface BattleResult extends BattleOutcome {
  /** killed + retreat, the men carried to the campaign as lost */
  ourDead: number; theirDead: number; ourMen: number; theirMen: number;
  ours: Ledger; theirs: Ledger;
  summary: string;
}

export const FIELD = { w: 640, d: 460 };
/** A courier's ride from the Sultan to a regiment d metres away, in battle seconds. */
export const courierDelay = (d: number) => 0.8 + d / 70;
/** A running regiment re-forms when no enemy is within this distance and its morale climbs back to RALLY_MORALE. */
export const RALLY_CLEAR = 70;
export const RALLY_MORALE = 45;
export const DEPLOY = { z0: 55, z1: 215 };
const KM = 0.0085; // melee: men struck per man per second at parity
const DT = 0.1;
const TIME_LIMIT = 15 * 60;

/** Unit radius in world units, from its size at the start. */
export function radius(u: { men0: number; kind: Kind }) {
  if (u.kind === 'guns') return 14;
  if (u.kind === 'general') return 9;
  return 9 + Math.sqrt(u.men0) / 4.2;
}

export function height(x: number, z: number, seed: number) {
  // a gentle rise behind each army, a few seeded hillocks, and a low swale between the lines
  let h = 5 * Math.exp(-(((z - 175) / 80) ** 2)) + 3.5 * Math.exp(-(((z + 185) / 80) ** 2)) - 1.5 * Math.exp(-((z / 70) ** 2));
  const r = new Rng(seed);
  for (let i = 0; i < 6; i++) {
    const cx = r.range(-300, 300), cz = r.range(-200, 200), s = r.range(35, 80), a = r.range(2.5, 8);
    if (Math.abs(cx) < 70 && Math.abs(cz) < 110) continue; // keep the centre of the field open
    h += a * Math.exp(-(((x - cx) ** 2 + (z - cz) ** 2) / (2 * s * s)));
  }
  return h;
}

// ── armies ──────────────────────────────────────────────────────────────

interface Style { shot: string; foot: string; levy: string; heavyCav: string; lightCav: string; horseArcher: string; guns: string; general: string; adj: string; mix: Partial<Record<'shotShare' | 'lightShare' | 'archerShare', number>> }

const CHRISTIAN = { shot: 'crossbowmen', foot: 'foot', levy: 'levy', heavyCav: 'knights', lightCav: 'light horse', horseArcher: 'mounted archers', guns: 'guns', general: 'banner' };
const STYLES: Record<string, Style> = {
  hungary: { ...CHRISTIAN, shot: 'handgunners', heavyCav: 'knights', lightCav: 'hussars', general: 'banner', adj: 'Hungarian', mix: { shotShare: 0.4, lightShare: 0.5 } },
  venice: { ...CHRISTIAN, lightCav: 'stradiots', heavyCav: 'men-at-arms', adj: 'Venetian', mix: { shotShare: 0.5, lightShare: 0.5 } },
  papacy: { ...CHRISTIAN, heavyCav: 'men-at-arms', adj: 'Crusader', mix: { shotShare: 0.4, lightShare: 0.3 } },
  serbia: { ...CHRISTIAN, adj: 'Serbian', mix: { shotShare: 0.3, lightShare: 0.4 } },
  wallachia: { ...CHRISTIAN, lightCav: 'boyar horse', levy: 'peasant host', adj: 'Wallachian', mix: { shotShare: 0.3, lightShare: 0.7 } },
  byzantium: { ...CHRISTIAN, foot: 'guardsmen', heavyCav: 'kataphraktoi', adj: 'Byzantine', mix: { shotShare: 0.4, lightShare: 0.3 } },
  albania: { ...CHRISTIAN, lightCav: 'mountain horse', foot: 'highlanders', adj: 'Albanian', mix: { shotShare: 0.3, lightShare: 0.8 } },
  karaman: { shot: 'foot archers', foot: 'spearmen', levy: 'Turkmen levy', heavyCav: 'beylik horse', lightCav: 'light horse', horseArcher: 'Turkmen horse archers', guns: 'guns', general: 'banner', adj: 'Karamanid', mix: { shotShare: 0.5, archerShare: 0.65 } },
  aqqoyunlu: { shot: 'foot archers', foot: 'spearmen', levy: 'tribal levy', heavyCav: 'cuirassed horse', lightCav: 'light horse', horseArcher: 'Turkmen horse archers', guns: 'guns', general: 'banner', adj: 'Akkoyunlu', mix: { shotShare: 0.5, archerShare: 0.75 } },
  mamluks: { shot: 'archers', foot: 'foot', levy: 'Bedouin', heavyCav: 'Mamluk horse', lightCav: 'light horse', horseArcher: 'horse archers', guns: 'guns', general: 'banner', adj: 'Mamluk', mix: { shotShare: 0.5, archerShare: 0.4 } },
};

let seq = 0;
function mk(side: Side, kind: Kind, name: string, style: string, wing: Wing, men: number, x: number, z: number, quality: number, morale: number): Unit {
  const st = STATS[kind];
  const m = Math.max(1, Math.round(men));
  const mor = Math.min(100, st.morale * (0.75 + morale / 200));
  return {
    id: `${side === 'ottoman' ? 'o' : 'e'}${++seq}`, side, kind, name, style, wing, men: m, men0: m, guns: 0,
    x, z, face: side === 'ottoman' ? Math.PI : 0, order: { type: 'hold' }, initiative: true, fireAtWill: true,
    state: 'ready', morale: mor, moraleMax: mor, quality, general: kind === 'general',
    fireCd: Math.random() * 3, chargeT: 0, movingT: 0, quietT: 99, contacts: [], taken: 0, dealt: 0, courier: null, kills: 0, aiT: 0, speedNow: 0,
  };
}

function split(total: number, per: number, max: number) {
  const n = Math.max(1, Math.min(max, Math.round(total / per)));
  return Array.from({ length: n }, () => total / n);
}

const ROMAN = ['I', 'II', 'III', 'IV'];
const nth = (arr: unknown[], i: number) => (arr.length > 1 ? ` ${ROMAN[i]}` : '');

/** Lay out both armies from the engine's numbers. */
export function buildArmies(b: BattleSetup): Unit[] {
  seq = 0;
  const units: Unit[] = [];
  const o = b.ours;
  const oq = o.quality, om = o.morale;
  // the Ottoman order of battle: guns and Janissaries in the centre, the Sultan behind them with the Porte
  // cavalry in reserve, the Rumelian sipahis on the left and the Anatolians on the right, akıncı on the far wings
  const guard = Math.min(600, Math.max(120, o.infantry * 0.1));
  const jan = Math.max(0, o.infantry - guard);
  const janU = jan > 200 ? split(jan, 2600, 3) : [];
  const spanJ = janU.length * 52;
  janU.forEach((m, i) => units.push(mk('ottoman', 'shot', `Janissaries${nth(janU, i)}`, 'janissary', 'centre', m, -spanJ / 2 + 26 + i * 52, 118, oq * 1.1, om)));
  const gunsN = Math.round(o.guns);
  if (gunsN >= 1) {
    const batteries = gunsN >= 8 ? 2 : 1;
    for (let i = 0; i < batteries; i++) {
      const u = mk('ottoman', 'guns', `Great guns${batteries > 1 ? ` ${ROMAN[i]}` : ''}`, 'ottoGuns', 'centre', Math.max(30, (gunsN / batteries) * 12), (batteries > 1 ? (i ? 40 : -40) : 0), 88, oq, om);
      u.guns = Math.max(1, Math.round(gunsN / batteries));
      units.push(u);
    }
  }
  units.push(mk('ottoman', 'general', `${b.sultanName} and the Solaks`, 'sultan', 'centre', guard, 0, 158, oq * 1.2, Math.max(om, 75)));
  const cav = o.cavalry;
  const cavU = cav > 150 ? split(cav, 2400, 2) : [];
  cavU.forEach((m, i) => units.push(mk('ottoman', 'heavyCav', `Sipahis of the Porte${nth(cavU, i)}`, 'kapikulu', 'reserve', m, cavU.length > 1 ? (i ? 55 : -55) : 60, 160, oq * 1.15, om)));
  const akinci = o.levy * 0.15;
  const tim = o.levy - akinci;
  const half = tim / 2;
  const leftU = half > 200 ? split(half, 3400, 3) : [];
  const rightU = half > 200 ? split(half, 3400, 3) : [];
  const wingX = Math.max(110, spanJ / 2 + 70);
  leftU.forEach((m, i) => units.push(mk('ottoman', 'lightCav', `Rumelian sipahis${nth(leftU, i)}`, 'sipahiR', 'left', m, -wingX - i * 55, 122 + (i % 2) * 14, oq, om)));
  rightU.forEach((m, i) => units.push(mk('ottoman', 'lightCav', `Anatolian sipahis${nth(rightU, i)}`, 'sipahiA', 'right', m, wingX + i * 55, 122 + (i % 2) * 14, oq, om)));
  if (akinci > 300) {
    const a = split(akinci, 2500, 2);
    const edge = wingX + Math.max(leftU.length, 1) * 55 + 40;
    a.forEach((m, i) => units.push(mk('ottoman', 'horseArcher', `Akıncı raiders${nth(a, i)}`, 'akinci', i ? 'right' : 'left', m, i ? edge : -edge, 105, oq * 0.9, om)));
  }

  // the enemy
  const t = b.theirs;
  const key = b.enemy === 'practice' ? 'hungary' : b.enemy;
  const S = STYLES[key] ?? { ...CHRISTIAN, adj: b.enemyName, mix: { shotShare: 0.35, lightShare: 0.4 } };
  const tq = t.quality, tm = t.morale;
  const shotShare = S.mix.shotShare ?? 0.35;
  const shot = t.infantry * shotShare, foot = t.infantry - shot;
  const archers = t.levy * (S.mix.archerShare ?? 0);
  const levy = t.levy - archers;
  const lightShare = S.mix.lightShare ?? 0.4;
  const heavy = t.cavalry * (1 - lightShare), light = t.cavalry * lightShare;
  const ez = -120;
  const centre: Unit[] = [];
  if (foot > 150) split(foot, 2600, 3).forEach((m, i, a) => centre.push(mk('enemy', 'foot', `${S.adj} ${S.foot}${nth(a, i)}`, `${key}Foot`, 'centre', m, 0, ez, tq, tm)));
  if (shot > 150) split(shot, 2400, 2).forEach((m, i, a) => centre.push(mk('enemy', 'shot', `${S.adj} ${S.shot}${nth(a, i)}`, `${key}Shot`, 'centre', m, 0, ez + 22, tq, tm)));
  if (levy > 150) split(levy, 3500, 3).forEach((m, i, a) => centre.push(mk('enemy', 'levy', `${S.adj} ${S.levy}${nth(a, i)}`, `${key}Levy`, 'centre', m, 0, ez - 30, tq * 0.9, tm)));
  // spread the centre in two lines: shot in front, foot behind, levy behind that
  const lines: Record<string, Unit[]> = { shot: [], foot: [], levy: [] };
  for (const u of centre) lines[u.kind].push(u);
  const lineZ = { shot: ez + 20, foot: ez, levy: ez - 38 };
  for (const [k, arr] of Object.entries(lines)) {
    const span = arr.reduce((a, u) => a + radius(u) * 2 + 8, 0);
    let x = -span / 2;
    for (const u of arr) { const r = radius(u); u.x = x + r; u.z = lineZ[k as keyof typeof lineZ]; x += r * 2 + 8; units.push(u); }
  }
  const front = Math.max(90, ...centre.map((u) => Math.abs(u.x) + radius(u)));
  const heavyU = heavy > 150 ? split(heavy, 2000, 2) : [];
  heavyU.forEach((m, i) => units.push(mk('enemy', 'heavyCav', `${S.adj} ${S.heavyCav}${nth(heavyU, i)}`, `${key}Heavy`, i ? 'right' : 'left', m, (i ? 1 : -1) * (front + 40), ez - 5, tq * 1.05, tm)));
  const lightU = light > 150 ? split(light, 2400, 2) : [];
  lightU.forEach((m, i) => units.push(mk('enemy', 'lightCav', `${S.adj} ${S.lightCav}${nth(lightU, i)}`, `${key}Light`, i ? 'left' : 'right', m, (i ? -1 : 1) * (front + 95), ez + 10, tq, tm)));
  if (archers > 150) split(archers, 2600, 3).forEach((m, i, a) => units.push(mk('enemy', 'horseArcher', `${S.adj === 'Karamanid' || S.adj === 'Akkoyunlu' ? S.horseArcher : `${S.adj} ${S.horseArcher}`}${nth(a, i)}`, `${key}Archer`, i % 2 ? 'left' : 'right', m, (i % 2 ? -1 : 1) * (front + 150 + Math.floor(i / 2) * 50), ez + 30, tq, tm)));
  if (Math.round(t.guns) >= 2) {
    const g = mk('enemy', 'guns', `${S.adj} guns`, 'enemyGuns', 'centre', Math.round(t.guns) * 12, 0, ez + 48, tq, tm);
    g.guns = Math.round(t.guns);
    units.push(g);
  }
  units.push(mk('enemy', 'general', `${b.enemyRuler}'s ${S.general}`, `${key}General`, 'reserve', Math.max(150, (t.cavalry + t.infantry) * 0.04), 0, ez - 75, tq * 1.2, Math.max(tm, 70)));
  // clamp everything to the field
  for (const u of units) { u.x = Math.max(-FIELD.w / 2 + 20, Math.min(FIELD.w / 2 - 20, u.x)); }
  return units;
}

// ── the simulation ──────────────────────────────────────────────────────

export class BattleSim {
  units: Unit[];
  byId = new Map<string, Unit>();
  t = 0;
  phase: 'deploy' | 'battle' | 'over' = 'deploy';
  events: BattleEvent[] = [];
  result: BattleResult | null = null;
  stance: 'attack' | 'defend';
  /** all men lost so far (killed in the fighting + cut down covering a withdrawal or in the pursuit) */
  dead = { ottoman: 0, enemy: 0 };
  /** of which: lost after the fighting, in the rearguard of a withdrawal or the pursuit */
  retreatLost = { ottoman: 0, enemy: 0 };
  men0 = { ottoman: 0, enemy: 0 };
  private acc = 0;
  private rng: Rng;
  private enemyPatience: number;
  private sultanDown = false;
  private enemyGeneralDown = false;

  constructor(public setup: BattleSetup) {
    this.units = buildArmies(setup);
    for (const u of this.units) { this.byId.set(u.id, u); this.men0[u.side] += u.men0; }
    this.rng = new Rng(setup.seed >>> 0);
    const ratio = this.power('enemy') / Math.max(1, this.power('ottoman'));
    this.stance = setup.enemyAttacks || ratio > 0.95 ? 'attack' : 'defend';
    this.enemyPatience = this.stance === 'attack' ? 25 : 130 + this.rng.range(0, 60);
  }

  h(x: number, z: number) { return height(x, z, this.setup.seed); }
  get sultan() { return this.units.find((u) => u.side === 'ottoman' && u.general)!; }
  alive(u: Unit) { return u.state !== 'fled' && u.state !== 'destroyed'; }
  fighting(u: Unit) { return this.alive(u) && u.state !== 'routing'; }
  power(side: Side) {
    return this.units.filter((u) => u.side === side && this.fighting(u)).reduce((a, u) => {
      const st = STATS[u.kind];
      return a + (u.kind === 'guns' ? u.guns * 40 : u.men * (st.melee + st.fire * 0.6 + (st.cav ? 0.4 : 0))) * u.quality * (0.5 + u.morale / 200);
    }, 0);
  }
  strength(side: Side) { return this.units.filter((u) => u.side === side && this.alive(u)).reduce((a, u) => a + u.men, 0); }
  /** Men still in the ranks (fighting), running (routing), and off the field or broken up (fled, destroyed remnants). */
  tally(side: Side) {
    let ranks = 0, running = 0, gone = 0;
    for (const u of this.units) if (u.side === side) {
      if (this.fighting(u)) ranks += u.men; else if (u.state === 'routing') running += u.men; else gone += u.men;
    }
    return { ranks, running, gone, dead: this.dead[side] };
  }
  /** What a withdrawal now would cost: the rearguard in contact (a quarter of each engaged regiment), then the pursuit. */
  withdrawCost() { return this.withdrawSplit().total; }
  withdrawSplit() {
    let rear = 0, pursuit = 0, engaged = 0;
    for (const u of this.units) {
      if (u.side !== 'ottoman' || u.state === 'destroyed') continue;
      const r = this.alive(u) && u.contacts.length ? u.men * 0.25 : 0;
      if (r) engaged++;
      rear += r;
      pursuit += (u.men - r) * (u.state === 'routing' ? 0.1 : 0.02);
    }
    return { rear: Math.round(rear), pursuit: Math.round(pursuit), total: Math.round(rear + pursuit), engaged };
  }
  /** Whether and how a running regiment can rally (see spirit()). */
  rallyInfo(u: Unit): { can: boolean; why: string } {
    if (u.state !== 'routing') return { can: false, why: '' };
    if (u.general) return { can: false, why: 'the guard does not re-form once broken' };
    if (u.men <= u.men0 * 0.4) return { can: false, why: 'too few men left to re-form' };
    const near = this.nearestEnemy(u);
    if (near && Math.hypot(near.x - u.x, near.z - u.z) <= RALLY_CLEAR) return { can: true, why: `pursued by the ${near.name}; they re-form only once clear` };
    return { can: true, why: `re-forming: morale ${Math.round(u.morale)} of ${RALLY_MORALE}${this.aura(u) ? ', quicker near the Sultan' : ''}` };
  }

  private emit(e: BattleEvent) { this.events.push(e); }
  private msg(text: string, tone: 'good' | 'bad' | 'info' = 'info') { this.emit({ kind: 'msg', text, tone }); }

  /** Deployment: move a unit instantly within the Ottoman zone. */
  deploy(u: Unit, x: number, z: number) {
    if (this.phase !== 'deploy' || u.side !== 'ottoman') return false;
    u.x = Math.max(-FIELD.w / 2 + 20, Math.min(FIELD.w / 2 - 20, x));
    u.z = Math.max(DEPLOY.z0, Math.min(DEPLOY.z1, z));
    return true;
  }

  begin() {
    if (this.phase !== 'deploy') return;
    this.phase = 'battle';
    this.msg(this.stance === 'attack' ? `The ${this.setup.enemyName} army advances to attack.` : `The ${this.setup.enemyName} army waits in its lines. The field is ours to cross.`, 'info');
  }

  /** Send an order by courier from the Sultan's position (a short delay with distance). */
  command(u: Unit, order: Order, opts: { initiative?: boolean; fireAtWill?: boolean; instant?: boolean } = {}) {
    if (u.side !== 'ottoman' || !this.alive(u)) return;
    if (this.phase === 'deploy' && order.type === 'move') { this.deploy(u, order.x, order.z); return; }
    const s = this.sultan;
    const d = s && this.alive(s) ? Math.hypot(u.x - s.x, u.z - s.z) : 200;
    const delay = opts.instant || u === s ? 0 : courierDelay(d);
    u.courier = { order, initiative: opts.initiative ?? false, fireAtWill: opts.fireAtWill, at: this.t + delay, sent: this.t };
  }

  setFire(u: Unit, on: boolean) { u.fireAtWill = on; }

  /** Advance by real seconds × speed. */
  update(dt: number) {
    if (this.phase !== 'battle') return;
    this.acc += dt;
    while (this.acc >= DT && this.phase === 'battle') { this.acc -= DT; this.step(); }
  }

  withdraw() {
    if (this.phase !== 'battle' && this.phase !== 'deploy') return;
    // the rearguard covers the retreat; men caught in contact are lost
    for (const u of this.units) if (u.side === 'ottoman' && this.alive(u) && u.contacts.length) { const l = u.men * 0.25; u.men -= l; this.dead.ottoman += l; this.retreatLost.ottoman += l; }
    this.finish('enemy', true);
  }

  private step() {
    this.t += DT;
    const live = this.units.filter((u) => this.alive(u));
    // couriers arrive
    for (const u of live) if (u.courier && this.t >= u.courier.at) {
      this.emit({ kind: 'courier', unit: u.id, lost: u.state === 'routing' });
      if (u.state !== 'routing') {
        u.order = u.courier.order;
        u.initiative = u.courier.initiative;
        if (u.courier.fireAtWill !== undefined) u.fireAtWill = u.courier.fireAtWill;
      }
      u.courier = null;
    }
    // contacts
    for (const u of live) u.contacts = [];
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.side === b.side) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < (radius(a) + radius(b)) * 0.78) { a.contacts.push(b.id); b.contacts.push(a.id); }
    }
    // decide and move
    for (const u of live) {
      if (u.side === 'enemy') this.enemyAI(u); else if (u.initiative && u.order.type === 'hold') this.pashaAI(u);
      this.move(u);
    }
    this.separate(live);
    // fire and fight
    const loss = new Map<Unit, number>();
    const hurt = (b: Unit, n: number, by: Unit) => { loss.set(b, (loss.get(b) ?? 0) + n); by.kills += n; by.dealt += n; };
    for (const u of live) this.shoot(u, hurt);
    for (const u of live) this.melee(u, hurt);
    for (const [b, n] of loss) {
      const l = Math.min(b.men, n);
      b.men -= l; b.taken += l; b.quietT = 0;
      this.dead[b.side] += l;
      b.morale -= (l / b.men0) * 150;
      if (l >= 1) this.emit({ kind: 'loss', unit: b.id, n: l });
    }
    // morale and state
    for (const u of live) this.spirit(u);
    if (Math.round(this.t * 10) % 10 === 0) this.checkEnd();
  }

  // ── movement ──
  private goal(u: Unit): { x: number; z: number; stop: number; face?: number; charge?: boolean } | null {
    const o = u.order;
    if (u.state === 'routing') {
      const back = u.side === 'ottoman' ? FIELD.d / 2 + 40 : -FIELD.d / 2 - 40;
      const near = this.nearestEnemy(u);
      const away = near ? Math.sign(u.x - near.x) * 25 : 0;
      return { x: u.x + away, z: back, stop: 0 };
    }
    if (u.contacts.length) return null; // locked in combat
    switch (o.type) {
      case 'hold': return null;
      case 'move': return { x: o.x, z: o.z, stop: 2, face: o.face };
      case 'fallBack': return { x: u.x, z: u.z + (u.side === 'ottoman' ? 1 : -1) * 2, stop: 0 };
      case 'attack': {
        const t = this.byId.get(o.target);
        if (!t || !this.alive(t)) { this.done(u); return null; }
        const st = STATS[u.kind];
        if (st.range && !o.charge && t.state !== 'routing') {
          const d = Math.hypot(t.x - u.x, t.z - u.z);
          if (d < st.range * 0.85) return null; // in range: stand and shoot
        }
        return { x: t.x, z: t.z, stop: (radius(u) + radius(t)) * 0.7, charge: true };
      }
      case 'flank': {
        const t = this.byId.get(o.target);
        if (!t || !this.alive(t)) { this.done(u); return null; }
        if (o.stage === 0) {
          const fx = Math.sin(t.face), fz = Math.cos(t.face);
          const px = -fz * o.dir, pz = fx * o.dir; // the target's side
          const off = radius(t) + radius(u) + 30;
          const wx = t.x + px * off - fx * 15, wz = t.z + pz * off - fz * 15;
          if (Math.hypot(wx - u.x, wz - u.z) < 12) { o.stage = 1; return null; }
          return { x: wx, z: wz, stop: 0 };
        }
        return { x: t.x, z: t.z, stop: (radius(u) + radius(t)) * 0.7, charge: true };
      }
      case 'skirmish': {
        const t = (o.target && this.byId.get(o.target)) || this.nearestEnemy(u);
        if (!t || !this.alive(t)) { this.done(u); return null; }
        const d = Math.hypot(t.x - u.x, t.z - u.z);
        const st = STATS[u.kind];
        const threat = this.nearestEnemy(u, (e) => !STATS[e.kind].range || STATS[e.kind].cav);
        if (threat && Math.hypot(threat.x - u.x, threat.z - u.z) < radius(u) + radius(threat) + 22) {
          const ax = u.x - threat.x, az = u.z - threat.z, l = Math.hypot(ax, az) || 1;
          return { x: u.x + (ax / l) * 40, z: u.z + (az / l) * 40, stop: 0 };
        }
        if (d > st.range * 0.9) return { x: t.x, z: t.z, stop: st.range * 0.75 };
        return null;
      }
    }
  }

  private done(u: Unit) {
    u.order = { type: 'hold' };
    u.initiative = true;
  }

  private move(u: Unit) {
    const st = STATS[u.kind];
    const g = this.goal(u);
    if (u.chargeT > 0) u.chargeT -= DT;
    if (!g) {
      u.movingT = 0;
      u.speedNow = 0;
      if (u.state === 'moving') u.state = 'ready';
      // face the enemy in contact, or the target in range, or as ordered
      const c = u.contacts.map((id) => this.byId.get(id)!).sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z))[0];
      const tgt = c ?? this.fireTarget(u);
      if (tgt) this.turn(u, Math.atan2(tgt.x - u.x, tgt.z - u.z), c ? 1.2 : 0.8);
      else if (u.order.type === 'move' && u.order.face !== undefined) this.turn(u, u.order.face, 0.8);
      if (u.order.type === 'move') { const d = Math.hypot(u.order.x - u.x, u.order.z - u.z); if (d < 3) this.done(u); }
      if (u.order.type === 'fallBack') this.done(u);
      return;
    }
    let dx = g.x - u.x, dz = g.z - u.z;
    const d = Math.hypot(dx, dz);
    if (d <= g.stop + 0.5) {
      u.speedNow = 0;
      if (u.order.type === 'move') { this.done(u); if (g.face !== undefined) u.face = g.face; }
      return;
    }
    dx /= d; dz /= d;
    const want = Math.atan2(dx, dz);
    const diff = this.turn(u, want, st.cav ? 1.6 : 0.9);
    let speed = st.speed * (u.state === 'routing' ? 1.15 : 1);
    if (Math.abs(diff) > 1.0 && u.state !== 'routing') speed *= 0.3; // wheel before marching
    if (g.charge && st.cav && d < 60) speed *= 1.35;
    // slope
    const ahead = this.h(u.x + dx * 4, u.z + dz * 4) - this.h(u.x, u.z);
    speed *= Math.max(0.6, Math.min(1.15, 1 - ahead * 0.12));
    const stepLen = Math.min(speed * DT, d - g.stop);
    u.x += dx * stepLen; u.z += dz * stepLen;
    u.speedNow = speed;
    u.movingT += DT;
    if (u.state === 'ready') u.state = 'moving';
    if (u.side === 'ottoman' && u.order.type === 'fallBack') {
      // fall back about 70 paces, then hold
      const f = (u as Unit & { fbZ?: number });
      f.fbZ ??= u.z + 70;
      if (u.z >= f.fbZ) { delete f.fbZ; this.done(u); }
    }
    if (u.state === 'routing' && (Math.abs(u.z) > FIELD.d / 2 + 25 || Math.abs(u.x) > FIELD.w / 2 + 25)) {
      u.state = 'fled';
      this.emit({ kind: 'fled', unit: u.id });
    }
    u.x = Math.max(-FIELD.w / 2 - 30, Math.min(FIELD.w / 2 + 30, u.x));
  }

  private turn(u: Unit, want: number, rate: number) {
    let diff = want - u.face;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const max = rate * DT;
    u.face += Math.max(-max, Math.min(max, diff));
    return diff;
  }

  private separate(live: Unit[]) {
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.side !== b.side) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz) || 0.01;
      const min = (radius(a) + radius(b)) * 0.85;
      if (d >= min) continue;
      const push = (min - d) * 0.25;
      const am = a.contacts.length ? 0 : 1, bm = b.contacts.length ? 0 : 1;
      if (!am && !bm) continue;
      const k = push / (am + bm);
      a.x -= (dx / d) * k * am; a.z -= (dz / d) * k * am;
      b.x += (dx / d) * k * bm; b.z += (dz / d) * k * bm;
    }
  }

  // ── combat ──
  private fireTarget(u: Unit): Unit | null {
    const st = STATS[u.kind];
    if (!st.range || u.contacts.length || u.state === 'routing') return null;
    if (u.side === 'ottoman' && !u.fireAtWill && u.order.type !== 'attack') return null;
    const ordered = (u.order.type === 'attack' || u.order.type === 'skirmish') && u.order.target ? this.byId.get(u.order.target) : null;
    const ok = (e: Unit) => this.alive(e) && e.side !== u.side && Math.hypot(e.x - u.x, e.z - u.z) <= st.range && (u.kind === 'guns' || !this.inMeleeWithFriend(e, u.side));
    if (ordered && ok(ordered)) return ordered;
    let best: Unit | null = null, bd = Infinity;
    for (const e of this.units) {
      if (!ok(e)) continue;
      // guns prefer dense, close targets; shot the nearest
      const d = Math.hypot(e.x - u.x, e.z - u.z) - (u.kind === 'guns' ? e.men / 60 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  private inMeleeWithFriend(e: Unit, side: Side) {
    return e.contacts.some((id) => this.byId.get(id)!.side === side);
  }

  private shoot(u: Unit, hurt: (b: Unit, n: number, by: Unit) => void) {
    const st = STATS[u.kind];
    if (!st.range) return;
    u.fireCd -= DT;
    if (u.fireCd > 0) return;
    const t = this.fireTarget(u);
    if (!t) return;
    // must face the target (guns and horse archers turn quickly)
    let diff = Math.atan2(t.x - u.x, t.z - u.z) - u.face;
    diff = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff)));
    if (diff > (u.kind === 'horseArcher' ? 2.2 : 0.9)) return;
    if (u.kind !== 'guns' && u.speedNow > 0 && u.kind !== 'horseArcher') return; // foot shoot standing
    u.fireCd = st.reload * this.rng.range(0.85, 1.15);
    const d = Math.hypot(t.x - u.x, t.z - u.z);
    const acc = Math.max(0.3, Math.min(1, 1.25 - d / st.range));
    const def = STATS[t.kind].defence;
    if (u.kind === 'guns') {
      const n = u.guns * 1.7 * acc * (STATS[t.kind].cav ? 1.2 : 1) * this.rng.range(0.5, 1.5) * u.quality;
      hurt(t, n, u);
      t.morale -= Math.min(12, u.guns * 0.45) * (t.kind === 'levy' ? 1.5 : 1);
      this.emit({ kind: 'volley', unit: u.id, target: t.id, guns: true });
    } else {
      const per = u.kind === 'shot' ? 0.016 : 0.009;
      const n = u.men * per * st.fire * u.quality * acc * (0.5 + u.morale / 200) / def * this.rng.range(0.7, 1.3);
      hurt(t, n, u);
      if (u.kind === 'shot' && u.side === 'ottoman') t.morale -= 1.2; // the Janissaries' volleys shook men unused to them
      this.emit({ kind: 'volley', unit: u.id, target: t.id, guns: false });
    }
  }

  private melee(a: Unit, hurt: (b: Unit, n: number, by: Unit) => void) {
    if (!a.contacts.length) { return; }
    if (a.state !== 'routing') a.state = 'engaged';
    const foes = a.contacts.map((id) => this.byId.get(id)!).filter((b) => this.alive(b));
    if (!foes.length || a.state === 'routing') return;
    const sa = STATS[a.kind];
    for (const b of foes) {
      // charge impact
      if (a.chargeT <= 0 && a.movingT > 1.5 && (sa.cav || (a.order.type === 'attack' && a.order.charge))) {
        a.chargeT = sa.cav ? 5 : 3;
        a.movingT = 0;
        const fl = this.flank(a, b);
        b.morale -= (sa.cav ? 10 : 5) * (fl > 1 ? 1.8 : 1) * (b.kind === 'foot' && fl === 1 ? 0.5 : 1);
        this.emit({ kind: 'charge', unit: a.id, target: b.id });
      }
      let charge = a.chargeT > 0 ? sa.charge : 1;
      const fl = this.flank(a, b);
      if (charge > 1 && b.kind === 'foot' && fl === 1) charge = 1 + (charge - 1) * 0.35; // spears and halberds blunt a frontal charge
      const up = Math.max(-0.15, Math.min(0.2, (this.h(a.x, a.z) - this.h(b.x, b.z)) * 0.03));
      const near = this.aura(a) ? 1.1 : 1;
      let n = a.men * KM * sa.melee * a.quality * (0.5 + Math.max(0, a.morale) / 200) * charge * fl * (1 + up) * near / STATS[b.kind].defence / foes.length * DT;
      if (b.state === 'routing') n *= STATS[a.kind].cav ? 1.8 : 1.2;
      hurt(b, n * this.rng.range(0.8, 1.2), a);
      if (fl > 1) b.morale -= (fl > 2 ? 4 : 2) * DT;
    }
  }

  /** Damage multiplier from where the blow lands: front 1, flank 1.6, rear 2.3. */
  private flank(a: Unit, b: Unit) {
    const ux = a.x - b.x, uz = a.z - b.z, l = Math.hypot(ux, uz) || 1;
    const c = (ux / l) * Math.sin(b.face) + (uz / l) * Math.cos(b.face);
    return c > 0.45 ? 1 : c > -0.35 ? 1.6 : 2.3;
  }

  private aura(u: Unit) {
    const g = this.units.find((x) => x.side === u.side && x.general);
    return !!g && g !== u && this.fighting(g) && Math.hypot(g.x - u.x, g.z - u.z) < 85;
  }

  private spirit(u: Unit) {
    if (!this.alive(u)) return;
    u.taken *= 0.97; u.dealt *= 0.97; u.quietT += DT;
    const st = STATS[u.kind];
    if (u.state === 'routing') {
      const near = this.nearestEnemy(u);
      const safe = !near || Math.hypot(near.x - u.x, near.z - u.z) > RALLY_CLEAR;
      if (safe) {
        u.morale += (this.aura(u) ? 3 : 1.5) * DT;
        if (u.morale >= RALLY_MORALE && u.men > u.men0 * 0.4 && !u.general) {
          u.state = 'ready';
          u.moraleMax = Math.max(30, u.moraleMax - 15);
          u.morale = Math.min(u.morale, u.moraleMax);
          this.done(u);
          this.emit({ kind: 'rally', unit: u.id });
        }
      }
    } else {
      if (u.contacts.length && u.taken > u.dealt * 1.25) u.morale -= 1.1 * DT;
      if (this.aura(u)) u.morale += 0.9 * DT;
      if (u.quietT > 5 && !u.contacts.length) u.morale += 0.45 * DT;
      const lost = this.dead[u.side] / Math.max(1, this.men0[u.side]);
      if (lost > 0.35) u.morale -= (lost - 0.35) * 2 * DT;
      u.morale = Math.min(u.moraleMax, u.morale);
      const brk = this.aura(u) ? 9 : 13;
      if (u.morale < brk || (u.men < u.men0 * 0.22 && u.morale < 40)) {
        u.state = 'routing';
        u.order = { type: 'hold' };
        u.chargeT = 0;
        this.emit({ kind: 'rout', unit: u.id });
        for (const f of this.units) if (f !== u && f.side === u.side && this.fighting(f) && Math.hypot(f.x - u.x, f.z - u.z) < 90) f.morale -= 6;
        if (u.general) this.generalDown(u, false);
      }
    }
    if (u.men < Math.max(15, u.men0 * 0.06)) {
      u.state = 'destroyed';
      this.emit({ kind: 'destroyed', unit: u.id });
      if (u.general) this.generalDown(u, true);
    }
    void st;
  }

  private generalDown(u: Unit, destroyed: boolean) {
    if (u.side === 'ottoman') {
      if (this.sultanDown) return;
      this.sultanDown = true;
      for (const f of this.units) if (f.side === 'ottoman' && this.fighting(f)) f.morale -= destroyed ? 28 : 14;
      this.msg(destroyed ? 'The Sultan\'s guard is cut down around him!' : 'The Sultan\'s guard gives way; he is carried back from the press.', 'bad');
    } else {
      if (this.enemyGeneralDown) return;
      this.enemyGeneralDown = true;
      for (const f of this.units) if (f.side === 'enemy' && this.fighting(f)) f.morale -= destroyed ? 25 : 12;
      this.msg(`${u.name} ${destroyed ? 'is overthrown' : 'turns and flees'}. Panic runs through their ranks.`, 'good');
    }
  }

  nearestEnemy(u: Unit, filter: (e: Unit) => boolean = () => true) {
    let best: Unit | null = null, bd = Infinity;
    for (const e of this.units) {
      if (e.side === u.side || !this.fighting(e) || !filter(e)) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ── commanders ──
  /** An Ottoman wing left to its pasha: guns and shot hold and fire; cavalry fall on enemies attacking friends nearby. */
  private pashaAI(u: Unit) {
    u.aiT -= DT;
    if (u.aiT > 0 || u.contacts.length || u.state === 'routing') return;
    u.aiT = 1.5;
    const st = STATS[u.kind];
    if (!st.cav || u.general) return;
    // a friend in trouble within reach?
    let best: Unit | null = null, bd = 120;
    for (const f of this.units) {
      if (f.side !== 'ottoman' || !this.fighting(f) || !f.contacts.length) continue;
      for (const id of f.contacts) {
        const e = this.byId.get(id)!;
        const d = Math.hypot(e.x - u.x, e.z - u.z);
        if (d < bd) { bd = d; best = e; }
      }
    }
    if (best) {
      u.order = u.kind === 'horseArcher' ? { type: 'skirmish', target: best.id } : { type: 'attack', target: best.id, charge: true };
      u.initiative = true;
      return;
    }
    if (u.kind === 'horseArcher') {
      const e = this.nearestEnemy(u);
      if (e && Math.hypot(e.x - u.x, e.z - u.z) < 140) { u.order = { type: 'skirmish', target: e.id }; u.initiative = true; }
    }
  }

  private enemyAI(u: Unit) {
    if (u.state === 'routing') return;
    u.aiT -= DT;
    if (u.aiT > 0) return;
    u.aiT = 2 + this.rng.range(0, 1);
    if (u.contacts.length) return;
    const st = STATS[u.kind];
    // when to go
    const pressed = this.dead.enemy / Math.max(1, this.men0.enemy) > 0.06;
    const close = this.units.some((o) => o.side === 'ottoman' && this.fighting(o) && o.z < -20);
    const go = this.stance === 'attack' ? this.t > this.enemyPatience : this.t > this.enemyPatience || pressed || close;
    if (!go && u.kind !== 'horseArcher') {
      if (st.range && u.kind !== 'guns') u.order = { type: 'hold' };
      return;
    }
    if (u.kind === 'guns') { u.order = { type: 'hold' }; return; }
    if (u.general) {
      // the commander follows his centre and joins when the Ottomans waver
      const ours = this.units.filter((x) => x.side === 'enemy' && this.fighting(x) && !x.general);
      if (!ours.length) return;
      const routing = this.units.filter((x) => x.side === 'ottoman' && x.state === 'routing').length;
      if (routing >= 2 || this.t > 420) {
        const t = this.pick(u);
        if (t) u.order = { type: 'attack', target: t.id, charge: true };
        return;
      }
      const cx = ours.reduce((a, x) => a + x.x, 0) / ours.length, cz = ours.reduce((a, x) => a + x.z, 0) / ours.length;
      u.order = { type: 'move', x: cx, z: cz - 60 };
      return;
    }
    if (u.wing === 'reserve' && this.t < this.enemyPatience + 60) return;
    const cur = (u.order.type === 'attack' || u.order.type === 'skirmish') && u.order.target ? this.byId.get(u.order.target) : null;
    if (cur && this.fighting(cur) && this.rng.chance(0.75)) return;
    const t = this.pick(u);
    if (!t) return;
    if (u.kind === 'horseArcher') u.order = { type: 'skirmish', target: t.id };
    else u.order = { type: 'attack', target: t.id, charge: st.cav || !st.range };
  }

  /** The enemy chooses a target: cavalry hunts guns, shot and engaged units; foot takes the nearest. */
  private pick(u: Unit) {
    const st = STATS[u.kind];
    let best: Unit | null = null, bs = Infinity;
    for (const e of this.units) {
      if (e.side === u.side || !this.fighting(e)) continue;
      let s = Math.hypot(e.x - u.x, e.z - u.z);
      if (st.cav) {
        if (e.kind === 'guns') s -= 90;
        if (e.kind === 'shot') s -= 35;
        if (e.contacts.length) s -= 60;
        if (e.kind === 'foot') s += 40;
      }
      if (e.general) s += u.general ? -40 : 30;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  // ── the end ──
  /** An army breaks when fewer than a quarter of its men still stand in the ranks. */
  private broken(side: Side) {
    const standing = this.units.filter((u) => u.side === side && this.fighting(u) && u.kind !== 'guns').reduce((a, u) => a + u.men, 0);
    return standing < this.men0[side] * 0.25;
  }

  private checkEnd() {
    const ob = this.broken('ottoman'), eb = this.broken('enemy');
    if (ob || eb) { this.finish(eb && !ob ? 'ottoman' : 'enemy', false); return; }
    if (this.t >= TIME_LIMIT) {
      this.msg('Night falls on the field.', 'info');
      this.finish(this.power('ottoman') >= this.power('enemy') * 1.1 ? 'ottoman' : 'enemy', false);
    }
  }

  private ledger(side: Side): Ledger {
    const t = this.tally(side);
    const r = Math.round;
    const took = r(this.men0[side]), killed = r(this.dead[side] - this.retreatLost[side]), retreat = r(this.retreatLost[side]), standing = r(t.ranks);
    // whatever is left over is the scattered: running or off the field, but alive (rounding lands here too)
    return { took, killed, retreat, standing, scattered: Math.max(0, took - killed - retreat - standing) };
  }

  private finish(winner: Side, withdrew: boolean) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    // the pursuit: the beaten side's routing men are cut down as they run
    const loser: Side = winner === 'ottoman' ? 'enemy' : 'ottoman';
    for (const u of this.units) {
      if (u.side !== loser || u.state === 'destroyed') continue;
      const share = withdrew ? (u.state === 'routing' ? 0.1 : 0.02) : u.state === 'routing' ? 0.12 : u.state === 'fled' ? 0.05 : 0.06;
      const l = u.men * share;
      u.men -= l; this.dead[loser] += l; this.retreatLost[loser] += l;
    }
    const sultan = this.sultan;
    const sultanFell = !!sultan && sultan.state === 'destroyed' && this.rng.chance(0.6);
    const ourLoss = this.dead.ottoman / Math.max(1, this.men0.ottoman);
    const theirLoss = this.dead.enemy / Math.max(1, this.men0.enemy);
    const won = winner === 'ottoman';
    this.result = {
      winner, withdrew, sultanFell,
      ourLoss: Math.min(1, ourLoss), theirLoss: Math.min(1, theirLoss),
      ourDead: Math.round(this.dead.ottoman), theirDead: Math.round(this.dead.enemy),
      ourMen: this.men0.ottoman, theirMen: this.men0.enemy,
      ours: this.ledger('ottoman'), theirs: this.ledger('enemy'),
      summary: won ? `The ${this.setup.enemyName} army is broken and the field is ours.` : withdrew ? 'The Sultan orders the retreat; the army leaves the field in order.' : `The army is beaten and streams from the field.`,
    };
    this.emit({ kind: 'end' });
  }
}
