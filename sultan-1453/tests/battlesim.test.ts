import { describe, expect, it } from 'vitest';
import { BattleSim } from '../src/client3d/battle/sim';
import { execute, parseLocally } from '../src/client3d/battle/commands';

const ours = { infantry: 4250, cavalry: 2000, levy: 16000, guns: 6, quality: 1, leadership: 6, morale: 70 };
const theirs = { infantry: 6000, cavalry: 4000, levy: 10000, guns: 10, quality: 0.85, leadership: 8, morale: 65 };
const setup = (seed: number) => ({ title: 'Test', enemy: 'hungary' as const, enemyName: 'Hungarian', enemyRuler: 'Hunyadi', sultanName: 'Mehmed', ours, theirs, seed });

describe('battlefield', () => {
  it('always ends, with losses as shares and a winner', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const sim = new BattleSim(setup(seed));
      sim.begin();
      for (let i = 0; i < 4000 && sim.phase === 'battle'; i++) sim.update(0.5);
      expect(sim.phase).toBe('over');
      const r = sim.result!;
      expect(['ottoman', 'enemy']).toContain(r.winner);
      expect(r.ourLoss).toBeGreaterThanOrEqual(0);
      expect(r.ourLoss).toBeLessThanOrEqual(1);
      expect(r.theirLoss).toBeGreaterThan(0);
    }
  });

  it('withdrawing ends the battle as a retreat', () => {
    const sim = new BattleSim(setup(2));
    sim.begin();
    sim.update(20);
    sim.withdraw();
    expect(sim.result?.withdrew).toBe(true);
    expect(sim.result?.winner).toBe('enemy');
  });

  it('reads plain orders into commands for the right regiments', () => {
    const sim = new BattleSim(setup(3));
    const p = parseLocally(sim, 'Rumelian sipahis, charge their knights. Janissaries hold your ground; the guns open fire', []);
    const verbs = p.commands.map((c) => c.do);
    expect(verbs).toEqual(['charge', 'hold', 'fireAtWill']);
    const rum = p.commands[0].units.map((id) => sim.byId.get(id)!);
    expect(rum.every((u) => u.style === 'sipahiR')).toBe(true);
    expect(sim.byId.get(p.commands[0].target!)!.kind).toBe('heavyCav');
    expect(p.commands[1].units.every((id) => sim.byId.get(id)!.style === 'janissary')).toBe(true);
    // orders go by courier: they take effect after a delay
    sim.begin();
    const lines = execute(sim, p.commands, []);
    expect(lines.length).toBe(3);
    expect(rum[0].courier).not.toBeNull();
    sim.update(10);
    expect(rum[0].order.type).toBe('attack');
  });

  it('understands flanking and the selected regiments', () => {
    const sim = new BattleSim(setup(4));
    const sel = sim.units.filter((u) => u.style === 'kapikulu');
    const p = parseLocally(sim, 'go round their right and fall on the guns', sel);
    expect(p.commands[0].do).toBe('flank');
    expect(p.commands[0].side).toBe('right');
    expect(p.commands[0].units).toEqual(sel.map((u) => u.id));
  });
});
