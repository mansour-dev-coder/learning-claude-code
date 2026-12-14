import { describe, expect, it } from 'vitest';
import { createGame, resolveTurn } from '../src/engine';
import { declareWar, fightCampaignBattle, startCampaign } from '../src/engine/war';
import { Rng } from '../src/engine/rng';
import type { TurnCtx } from '../src/engine/state';

function atWar(tactical: boolean, ledBySultan = true) {
  const s = createGame({ scenario: 'mehmed1451', seed: 7 });
  s.flags.tacticalBattles = tactical;
  const ctx: TurnCtx = { s, rng: new Rng(9), facts: [] };
  declareWar(ctx, 'albania', 'test', true);
  startCampaign(ctx, { target: 'kruje', ledBySultan });
  return { s, ctx };
}

describe('battles the Sultan fights in person', () => {
  it('without tactical battles the dice decide at once', () => {
    const { s, ctx } = atWar(false);
    expect(typeof fightCampaignBattle(ctx, 'albania', 4000, 'Test battle', 'field')).toBe('boolean');
    expect(s.pendingBattle ?? null).toBeNull();
  });

  it('a campaign led by a pasha never waits for the Sultan', () => {
    const { s, ctx } = atWar(true, false);
    expect(typeof fightCampaignBattle(ctx, 'albania', 4000, 'Test battle', 'field')).toBe('boolean');
    expect(s.pendingBattle ?? null).toBeNull();
  });

  it('with the Sultan in the field the battle waits, then the fought result is applied', () => {
    const { s, ctx } = atWar(true);
    expect(fightCampaignBattle(ctx, 'albania', 4000, 'Battle before Kruje', 'field')).toBeNull();
    const pb = s.pendingBattle!;
    expect(pb.ours.infantry).toBeGreaterThan(0);
    expect(pb.theirs.infantry).toBeGreaterThan(0);
    const before = s.campaign!.janissaries;
    const enemyBefore = s.neighbours.albania.fieldArmy;
    const { state } = resolveTurn(s, [{ type: 'fightBattle', battleId: pb.id, outcome: { winner: 'ottoman', ourLoss: 0.1, theirLoss: 0.5 } }]);
    expect(state.pendingBattle ?? null).toBeNull();
    expect(state.log.some((l) => l.text.includes('The Sultan commanded on the field'))).toBe(true);
    expect(state.campaign?.janissaries ?? 0).toBeLessThan(before);
    expect(state.neighbours.albania.fieldArmy).toBeLessThan(enemyBefore);
    // victory before the walls opens the siege
    expect(state.sieges.some((x) => x.province === 'kruje' && x.attacker === 'ottoman')).toBe(true);
  });

  it('a battle left to the pashas is rolled at month end', () => {
    const { s, ctx } = atWar(true);
    fightCampaignBattle(ctx, 'albania', 4000, 'Battle before Kruje', 'field');
    const { state } = resolveTurn(s, []);
    expect(state.pendingBattle ?? null).toBeNull();
    expect(state.log.some((l) => l.text.includes('leaves the conduct of the battle to his pashas'))).toBe(true);
  });

  it('rejects an outcome for a battle that is not waiting, and records a fallen Sultan', () => {
    const { s, ctx } = atWar(true);
    fightCampaignBattle(ctx, 'albania', 4000, 'Battle before Kruje', 'field');
    const id = s.pendingBattle!.id;
    const r1 = resolveTurn(s, [{ type: 'fightBattle', battleId: 'nope', outcome: { winner: 'ottoman', ourLoss: 0, theirLoss: 1 } }]);
    expect(r1.report.actionsRejected.length).toBe(1);
    const r2 = resolveTurn(s, [{ type: 'fightBattle', battleId: id, outcome: { winner: 'enemy', ourLoss: 0.4, theirLoss: 0.1, sultanFell: true } }]);
    expect(r2.state.log.some((l) => l.text.includes('did not come back from the field'))).toBe(true);
  });
});
