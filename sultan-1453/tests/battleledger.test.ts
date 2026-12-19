import { describe, expect, it } from 'vitest';
import { BattleSim, RALLY_CLEAR, type Ledger } from '../src/client3d/battle/sim';

// the practice army and Hunyadi's practice host
const ours = { infantry: 4250, cavalry: 2000, levy: 16000, guns: 6, quality: 1, leadership: 6, morale: 72 };
const theirs = { infantry: 7000, cavalry: 5000, levy: 12000, guns: 10, quality: 0.85, leadership: 8, morale: 68 };
const setup = (seed: number) => ({ title: 'Test', enemy: 'hungary' as const, enemyName: 'Hungarian', enemyRuler: 'Hunyadi', sultanName: 'Mehmed', ours, theirs, seed });
const sum = (l: Ledger) => l.killed + l.retreat + l.scattered + l.standing;

describe('battle accounting', () => {
  it('accounts for every man: killed + retreat + scattered + standing = took the field', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = new BattleSim(setup(seed));
      sim.begin();
      for (let i = 0; i < 4000 && sim.phase === 'battle'; i++) sim.update(0.5);
      const r = sim.result!;
      for (const l of [r.ours, r.theirs]) {
        expect(Math.abs(sum(l) - l.took)).toBeLessThanOrEqual(2);
        expect(Math.min(l.killed, l.retreat, l.scattered, l.standing)).toBeGreaterThanOrEqual(0);
      }
      // only the killed and the retreat losses reach the campaign
      expect(Math.abs(r.ourDead - (r.ours.killed + r.ours.retreat))).toBeLessThanOrEqual(1);
      expect(r.ourLoss).toBeCloseTo(r.ourDead / r.ourMen, 2);
    }
  });

  it('a withdrawal costs exactly what the confirm button estimated, on top of the fighting', () => {
    for (const seed of [2, 5, 9]) {
      const sim = new BattleSim(setup(seed));
      sim.begin();
      sim.update(90);
      const before = sim.tally('ottoman');
      const estimate = sim.withdrawCost();
      sim.withdraw();
      const r = sim.result!;
      expect(Math.abs(r.ours.retreat - estimate)).toBeLessThanOrEqual(1);
      // the report's dead = the live "fallen" at the moment of the order + the withdrawal's cost
      expect(Math.abs(r.ourDead - (before.dead + estimate))).toBeLessThanOrEqual(1);
      // and the live count in the field (ranks + running) is what was took minus fallen minus scattered
      expect(Math.abs(before.ranks + before.running + before.gone + before.dead - r.ours.took)).toBeLessThanOrEqual(1);
    }
  });

  it('announces each courier on arrival, and a courier to a running regiment is lost', () => {
    const sim = new BattleSim(setup(4));
    sim.begin();
    const far = sim.units.filter((u) => u.side === 'ottoman' && !u.general).sort((a, b) => Math.hypot(b.x - sim.sultan.x, b.z - sim.sultan.z) - Math.hypot(a.x - sim.sultan.x, a.z - sim.sultan.z))[0];
    sim.command(far, { type: 'hold' });
    const wait = far.courier!.at - sim.t;
    expect(wait).toBeGreaterThan(1);
    sim.events.length = 0;
    sim.update(wait + 0.3);
    expect(sim.events.some((e) => e.kind === 'courier' && e.unit === far.id && !e.lost)).toBe(true);

    const other = sim.units.find((u) => u.side === 'ottoman' && !u.general && u !== far)!;
    sim.command(other, { type: 'fallBack' });
    other.state = 'routing'; other.morale = 2; // too shaken to re-form before the courier arrives
    sim.events.length = 0;
    sim.update(other.courier!.at - sim.t + 0.3);
    expect(sim.events.some((e) => e.kind === 'courier' && e.unit === other.id && e.lost)).toBe(true);
    expect(other.order.type).not.toBe('fallBack');
  });

  it('explains whether a running regiment can rally', () => {
    const sim = new BattleSim(setup(6));
    const u = sim.units.find((x) => x.side === 'ottoman' && x.kind === 'lightCav')!;
    u.state = 'routing'; u.morale = 20;
    // in the Ottoman deployment zone the enemy is far away: it re-forms by itself
    expect(sim.rallyInfo(u).can).toBe(true);
    expect(sim.rallyInfo(u).why).toMatch(/morale 20 of 45/);
    // pursued
    const e = sim.units.find((x) => x.side === 'enemy')!;
    e.x = u.x; e.z = u.z + RALLY_CLEAR / 2;
    expect(sim.rallyInfo(u).why).toMatch(/pursued/);
    // too few men
    u.men = u.men0 * 0.3;
    expect(sim.rallyInfo(u)).toEqual({ can: false, why: 'too few men left to re-form' });
    expect(sim.rallyInfo(sim.sultan).can).toBe(false);
  });
});
