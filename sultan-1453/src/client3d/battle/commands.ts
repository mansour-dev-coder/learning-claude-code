// Orders in words. The Sultan says what he wants ("sipahis of Rumelia, ride round their left and fall on the
// knights; Janissaries hold behind the guns"); Claude (or, offline, a plain keyword reader) turns that into
// commands for named units, which the battlefield then carries out by courier.
import { STATS, type BattleSim, type Kind, type Order, type Unit } from './sim';

export type Verb = 'attack' | 'charge' | 'advance' | 'hold' | 'fallBack' | 'skirmish' | 'flank' | 'move' | 'fireAtWill' | 'holdFire' | 'support' | 'protect';

/** A command as Claude (or the keyword reader) proposes it. Units and targets are ids or plain selectors. */
export interface RawCommand {
  units: string[];
  do: Verb;
  /** an enemy unit id, or a selector: "cavalry", "guns", "general", "left", "right", "centre", "nearest", "weakest"… */
  target?: string;
  /** for flank: which way round, as the Sultan sees the field */
  side?: 'left' | 'right';
  /** for move / support / protect: a friendly unit id or selector, or "forward" | "back" | "left" | "right" */
  place?: string;
}

export interface Parsed { commands: RawCommand[]; reply: string }

// ── what the Sultan's words can name ──
const OUR_WORDS: [RegExp, (u: Unit) => boolean][] = [
  [/\bjanissar/i, (u) => u.style === 'janissary'],
  [/\b(guns?|cannon|artillery|batter)/i, (u) => u.kind === 'guns'],
  [/\b(porte|kap[ıi]kulu|household|palace)\b/i, (u) => u.style === 'kapikulu'],
  [/\b(rumelia|rumelian|european)/i, (u) => u.style === 'sipahiR'],
  [/\b(anatolia|anatolian|asian)/i, (u) => u.style === 'sipahiA'],
  [/\bak[ıi]nc/i, (u) => u.style === 'akinci'],
  [/\b(solak|guard|bodyguard|myself|me\b|i will|my own)/i, (u) => u.general],
  [/\bsipahis?\b/i, (u) => u.style === 'sipahiR' || u.style === 'sipahiA' || u.style === 'kapikulu'],
  [/\b(horse|cavalry|riders)\b/i, (u) => STATS[u.kind].cav && !u.general],
  [/\b(foot|infantry)\b/i, (u) => !STATS[u.kind].cav && u.kind !== 'guns'],
  [/\b(left wing|our left|the left)\b/i, (u) => u.wing === 'left'],
  [/\b(right wing|our right|the right)\b/i, (u) => u.wing === 'right'],
  [/\b(centre|center)\b/i, (u) => u.wing === 'centre' && !u.general],
  [/\breserve/i, (u) => u.wing === 'reserve'],
  [/\b(everyone|all|whole army|the army|every)\b/i, (u) => !u.general],
];

const ENEMY_KIND: [RegExp, (u: Unit) => boolean][] = [
  [/\b(knights?|men-at-arms|heavy|cuirass|kataphrakt|mamluk horse|beylik horse)/i, (u) => u.kind === 'heavyCav'],
  [/\b(hussars?|light horse|stradiots?|boyar)/i, (u) => u.kind === 'lightCav'],
  [/\b(horse archers?|mounted archers?|turkmen horse)/i, (u) => u.kind === 'horseArcher'],
  [/\b(cavalry|horse|riders)\b/i, (u) => STATS[u.kind].cav && !u.general],
  [/\b(guns?|cannon|artillery|batter)/i, (u) => u.kind === 'guns'],
  [/\b(handgunners?|crossbow\w*|archers?|bowmen|shot|arquebus\w*|missile)/i, (u) => u.kind === 'shot'],
  [/\b(levy|peasants?|rabble|host|militia)\b/i, (u) => u.kind === 'levy'],
  [/\b(foot|spearmen|pike\w*|halberd\w*|highlanders|guardsmen)\b/i, (u) => u.kind === 'foot'],
  [/\b(infantry|footmen|foot soldiers)\b/i, (u) => !STATS[u.kind].cav && u.kind !== 'guns'],
  [/\b(general|king|commander|banner|leader|bey|voivode|hunyadi|skanderbeg|their lord)\b/i, (u) => u.general],
];

const VERBS: [RegExp, Verb][] = [
  [/\b(hold fire|cease fire|stop firing|hold your fire)\b/i, 'holdFire'],
  [/\b(fire at will|open fire|fire on|shoot|bombard|volley|pound)\b/i, 'fireAtWill'],
  [/\b(go round|ride round|around|outflank|flank|envelop|turn their|take them in the (side|rear))\b/i, 'flank'],
  [/\b(harass|skirmish|pepper|screen|feign)\b/i, 'skirmish'],
  [/\b(fall back|retreat|pull back|withdraw|give ground|back up)\b/i, 'fallBack'],
  [/\b(support|help|reinforce|aid|relieve)\b/i, 'support'],
  [/\b(protect|guard|cover|defend|shield)\b/i, 'protect'],
  [/\b(charge|fall on|smash|crush|ride down|ride at|ride into)\b/i, 'charge'],
  [/\b(attack|engage|assault|strike|hit|take|destroy|break|rout)\b/i, 'attack'],
  [/\b(advance|forward|march|press|close with|move up)\b/i, 'advance'],
  [/\b(hold|stand|stay|wait|keep (your|their) (ground|position)|remain)\b/i, 'hold'],
  [/\b(move|go|shift|take position|redeploy)\b/i, 'move'],
];

function ours(sim: BattleSim) { return sim.units.filter((u) => u.side === 'ottoman' && sim.fighting(u)); }
function theirs(sim: BattleSim) { return sim.units.filter((u) => u.side === 'enemy' && sim.fighting(u)); }

/** Which of our units a phrase names (empty = none named). */
export function ourUnits(sim: BattleSim, text: string): Unit[] {
  const list = ours(sim);
  // exact names first ("Janissaries II")
  const exact = list.filter((u) => text.toLowerCase().includes(u.name.toLowerCase()));
  if (exact.length) return exact;
  for (const [re, fn] of OUR_WORDS) if (re.test(text)) { const hit = list.filter(fn); if (hit.length) return hit; }
  return [];
}

/** Resolve an enemy selector to one target near the given units. */
export function enemyTarget(sim: BattleSim, text: string | undefined, from: Unit[]): Unit | null {
  const list = theirs(sim);
  if (!list.length) return null;
  const cx = from.reduce((a, u) => a + u.x, 0) / Math.max(1, from.length);
  const cz = from.reduce((a, u) => a + u.z, 0) / Math.max(1, from.length);
  const byDist = (a: Unit, b: Unit) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz);
  if (!text) return [...list].sort(byDist)[0];
  const id = list.find((u) => u.id === text);
  if (id) return id;
  const t = text.toLowerCase();
  const named = list.find((u) => t.includes(u.name.toLowerCase()));
  if (named) return named;
  let pool = list;
  for (const [re, fn] of ENEMY_KIND) if (re.test(t)) { const hit = list.filter(fn); if (hit.length) { pool = hit; break; } }
  // left / right / centre as the Sultan sees the field (his left is -x)
  if (/\bleft\b/.test(t)) pool = [...pool].sort((a, b) => a.x - b.x).slice(0, Math.max(1, Math.ceil(pool.length / 3)));
  else if (/\bright\b/.test(t)) pool = [...pool].sort((a, b) => b.x - a.x).slice(0, Math.max(1, Math.ceil(pool.length / 3)));
  else if (/\b(centre|center|middle)\b/.test(t)) pool = [...pool].sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).slice(0, Math.max(1, Math.ceil(pool.length / 3)));
  if (/\b(weak|weakest|wavering|shaken)/.test(t)) return [...pool].sort((a, b) => a.morale - b.morale)[0];
  return [...pool].sort(byDist)[0];
}

/** The keyword reader: good enough for plain orders when Claude is not available. */
export function parseLocally(sim: BattleSim, text: string, selected: Unit[]): Parsed {
  const clauses = text.split(/[.;!\n]+|,?\s+(?:then|while|and then)\s+|,\s*(?=[a-zA-Z' ]{0,40}\b(?:hold|charge|attack|advance|fall back|flank|fire|skirmish|move|support|protect|harass)\b)/i).map((c) => c.trim()).filter(Boolean);
  const commands: RawCommand[] = [];
  let last: Unit[] = selected;
  for (const c of clauses) {
    const verb = VERBS.find(([re]) => re.test(c))?.[1];
    if (!verb) { const who = ourUnits(sim, c); if (who.length) last = who; continue; } // "Rumelian sipahis, …"

    // split the clause at the verb: who comes before it, whom after
    const at = c.search(VERBS.find(([re]) => re.test(c))![0]);
    const before = c.slice(0, Math.max(0, at)), after = c.slice(at);
    let who = ourUnits(sim, before);
    if (!who.length) who = ourUnits(sim, after.replace(/\b(their|the enemy'?s?|enemy)\b.*$/i, ''));
    if (!who.length) who = last;
    if (!who.length) continue;
    last = who;
    const enemyPart = /\b(their|the enemy|enemy|them|those)\b/i.test(after) ? after : after.replace(/^\S+\s*/, '');
    const cmd: RawCommand = { units: who.map((u) => u.id), do: verb };
    if (verb === 'flank') cmd.side = /\bright\b/i.test(after) ? 'right' : /\bleft\b/i.test(after) ? 'left' : undefined;
    if (['attack', 'charge', 'flank', 'skirmish', 'fireAtWill'].includes(verb)) {
      const t = enemyTarget(sim, enemyPart, who);
      if (t && (verb !== 'fireAtWill' || ENEMY_KIND.some(([re]) => re.test(enemyPart)))) cmd.target = t.id;
    }
    if (verb === 'support' || verb === 'protect' || verb === 'move') {
      const friend = ourUnits(sim, after.replace(/^\S+\s*/, '')).filter((u) => !who.includes(u));
      if (friend.length) cmd.place = friend[0].id;
      else if (/\b(forward|ahead)\b/i.test(after)) cmd.place = 'forward';
      else if (/\bback\b/i.test(after)) cmd.place = 'back';
      else if (/\bleft\b/i.test(after)) cmd.place = 'left';
      else if (/\bright\b/i.test(after)) cmd.place = 'right';
    }
    commands.push(cmd);
  }
  return { commands, reply: '' };
}

/** Carry out commands: each becomes an order sent by courier. Returns a line per command for the log. */
export function execute(sim: BattleSim, cmds: RawCommand[], selected: Unit[]): string[] {
  const out: string[] = [];
  for (const c of cmds) {
    const who = resolveUnits(sim, c.units, selected);
    if (!who.length) continue;
    const names = who.length > 2 ? `${who.length} regiments` : who.map((u) => u.name).join(' and ');
    switch (c.do) {
      case 'hold': for (const u of who) sim.command(u, { type: 'hold' }); out.push(`${names}: hold your ground.`); break;
      case 'fireAtWill': {
        const t = c.target ? enemyTarget(sim, c.target, who) : null;
        for (const u of who) { if (t && STATS[u.kind].range) sim.command(u, { type: 'attack', target: t.id }, { fireAtWill: true }); else sim.command(u, { type: 'hold' }, { fireAtWill: true, initiative: true }); }
        out.push(`${names}: open fire${t ? ` on the ${t.name}` : ''}.`);
        break;
      }
      case 'holdFire': for (const u of who) sim.command(u, { type: 'hold' }, { fireAtWill: false }); out.push(`${names}: hold your fire.`); break;
      case 'fallBack': for (const u of who) sim.command(u, { type: 'fallBack' }); out.push(`${names}: fall back.`); break;
      case 'advance': {
        for (const u of who) {
          const t = sim.nearestEnemy(u);
          const dz = t ? Math.min(60, Math.max(20, Math.abs(t.z - u.z) - 70)) : 50;
          sim.command(u, { type: 'move', x: u.x, z: u.z - dz, face: Math.PI });
        }
        out.push(`${names}: advance.`);
        break;
      }
      case 'attack': case 'charge': case 'skirmish': case 'flank': {
        const t = enemyTarget(sim, c.target, who);
        if (!t) break;
        for (const u of who) {
          let o: Order;
          if (c.do === 'skirmish' || (u.kind === 'horseArcher' && c.do === 'attack')) o = { type: 'skirmish', target: t.id };
          else if (c.do === 'flank') o = { type: 'flank', target: t.id, dir: (c.side ?? (u.x < t.x ? 'left' : 'right')) === 'left' ? -1 : 1, stage: 0 };
          else o = { type: 'attack', target: t.id, charge: c.do === 'charge' || !STATS[u.kind].range };
          if (u.kind === 'guns') { sim.command(u, { type: 'attack', target: t.id }, { fireAtWill: true }); continue; }
          sim.command(u, o);
        }
        out.push(`${names}: ${c.do === 'flank' ? 'go round and take' : c.do === 'skirmish' ? 'harass' : c.do} the ${t.name}.`);
        break;
      }
      case 'move': case 'support': case 'protect': {
        const friend = c.place ? sim.byId.get(c.place) ?? ourUnits(sim, c.place)[0] : undefined;
        for (const u of who) {
          if (friend && friend !== u) {
            const foe = friend.contacts.map((id) => sim.byId.get(id)!).find(Boolean);
            if (c.do === 'support' && foe) { sim.command(u, { type: 'flank', target: foe.id, dir: u.x < foe.x ? -1 : 1, stage: 0 }); continue; }
            const side = u.x < friend.x ? -1 : 1;
            sim.command(u, { type: 'move', x: friend.x + side * 40, z: friend.z + (c.do === 'protect' ? 10 : -5), face: Math.PI });
          } else {
            const p = c.place ?? 'forward';
            const dx = p === 'left' ? -60 : p === 'right' ? 60 : 0, dz = p === 'forward' ? -50 : p === 'back' ? 50 : 0;
            sim.command(u, { type: 'move', x: u.x + dx, z: u.z + dz, face: Math.PI });
          }
        }
        out.push(`${names}: ${c.do === 'move' ? 'take position' : `${c.do} ${friend ? `the ${friend.name}` : ''}`}.`);
        break;
      }
    }
  }
  return out;
}

function resolveUnits(sim: BattleSim, refs: string[], selected: Unit[]): Unit[] {
  const set = new Set<Unit>();
  for (const r of refs ?? []) {
    const u = sim.byId.get(r);
    if (u && u.side === 'ottoman' && sim.fighting(u)) { set.add(u); continue; }
    if (/^selected$/i.test(r)) { selected.forEach((x) => set.add(x)); continue; }
    ourUnits(sim, r).forEach((x) => set.add(x));
  }
  if (!set.size) selected.filter((u) => sim.fighting(u)).forEach((x) => set.add(x));
  return [...set];
}

// ── for Claude ──
const KIND_WORD: Record<Kind, string> = { shot: 'missile foot', foot: 'melee foot', levy: 'levy foot', heavyCav: 'heavy cavalry', lightCav: 'cavalry', horseArcher: 'horse archers', guns: 'artillery', general: 'commander and guard' };

function where(u: Unit) {
  const side = u.x < -60 ? 'left' : u.x > 60 ? 'right' : 'centre';
  return `${side} (x ${Math.round(u.x)}, depth ${Math.round(u.z)})`;
}

/** The field as the Sultan's aide sees it: every unit with id, kind, men, morale and position. */
export function battleBrief(sim: BattleSim, selected: Unit[]) {
  const line = (u: Unit) => `- ${u.id}: ${u.name} — ${KIND_WORD[u.kind]}${u.guns ? ` (${u.guns} guns)` : ''}, ${Math.round(u.men).toLocaleString()} men, morale ${Math.round(u.morale)}/100, ${u.state}${u.contacts.length ? ' (in melee)' : ''}, ${where(u)}`;
  return [
    `BATTLE: ${sim.setup.title}. Time ${Math.floor(sim.t / 60)} min. Our army faces north (towards smaller depth); the enemy faces south. "Left" and "right" are as the Sultan sees the field from his own lines (left = negative x).`,
    'OUR REGIMENTS:',
    ...sim.units.filter((u) => u.side === 'ottoman' && sim.alive(u)).map(line),
    'THE ENEMY:',
    ...sim.units.filter((u) => u.side === 'enemy' && sim.alive(u)).map(line),
    selected.length ? `CURRENTLY SELECTED: ${selected.map((u) => u.id).join(', ')}` : '',
  ].filter(Boolean).join('\n');
}

export function battlePrompt(brief: string, text: string) {
  return `You are the Sultan's çavuşbaşı, the officer at his side on the battlefield who turns his words into orders and sends the couriers. Read the battlefield and the Sultan's words, and reply with ONLY a JSON object:
{"commands": [{"units": ["<our unit ids>"], "do": "<verb>", "target": "<enemy unit id, optional>", "side": "left|right (flank only, optional)", "place": "<our unit id, or forward|back|left|right (move/support/protect only, optional)>"}], "reply": "<one short line in your own voice to the Sultan: what you have ordered, or a question if his words were unclear>"}

Verbs: attack (shot units stand and shoot; others close to melee), charge (close to melee at speed), advance (move forward towards the enemy), hold, fallBack, skirmish (horse archers/light horse: shoot and keep away), flank (ride round the target's side, then fall on it), move (to a place), support (go to the aid of a friendly unit; if it is in melee, take its attacker in the flank), protect (stand beside a friendly unit), fireAtWill, holdFire.

Rules: use only ids from the lists. Choose sensible targets when the Sultan names only a kind or a side. If he names no unit, use the currently selected units. Cavalry against guns or engaged infantry is good; cavalry into the front of spears is costly — you may say so in your reply, but obey him. Keep the reply under 30 words, plain and respectful ("At once, my Sultan: ...").

${brief}

THE SULTAN SAYS:
"""${text.slice(0, 1500)}"""`;
}

/** Validate Claude's JSON: keep only well-formed commands. */
export function sanitize(raw: unknown): Parsed {
  const r = (raw ?? {}) as { commands?: unknown; reply?: unknown };
  const verbs = new Set<Verb>(['attack', 'charge', 'advance', 'hold', 'fallBack', 'skirmish', 'flank', 'move', 'fireAtWill', 'holdFire', 'support', 'protect']);
  const commands: RawCommand[] = [];
  for (const c of Array.isArray(r.commands) ? r.commands : []) {
    const x = c as Record<string, unknown>;
    if (!verbs.has(x.do as Verb)) continue;
    commands.push({
      units: Array.isArray(x.units) ? x.units.map(String).slice(0, 20) : [],
      do: x.do as Verb,
      target: typeof x.target === 'string' ? x.target : undefined,
      side: x.side === 'left' || x.side === 'right' ? x.side : undefined,
      place: typeof x.place === 'string' ? x.place : undefined,
    });
  }
  return { commands, reply: typeof r.reply === 'string' ? r.reply.slice(0, 300) : '' };
}
