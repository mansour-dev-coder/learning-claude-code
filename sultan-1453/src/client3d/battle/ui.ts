// The battle screen: deployment, the regiments' cards, order buttons, the Sultan's spoken orders and his
// aide's replies, the dispatches from the field, speed and camera controls, and the outcome.
import { BattleSim, RALLY_CLEAR, RALLY_MORALE, STATS, type BattleResult, type BattleSetup, type Ledger, type Order, type Unit } from './sim';
import { BattleView } from './view';
import { battleBrief, execute, parseLocally, sanitize, type RawCommand, type Verb } from './commands';
import { BattleAudio } from './audio';
import { createActor, hasCourtRig, setCourtRig } from '../palace/actors';
import { loadCourt } from '../assets';

export interface BattleOracle {
  readonly online: boolean;
  /** Claude reads the field and the Sultan's words; returns raw JSON ({commands, reply}) or null */
  battle?(brief: string, text: string): Promise<unknown | null>;
}

export interface BattleOpts {
  setup: BattleSetup;
  oracle?: BattleOracle;
  practice?: boolean;
  /** null: the Sultan left the battle to his pashas before it began */
  onDone(result: BattleResult | null): void;
}

const CSS = `
.bt { position: absolute; inset: 0; z-index: 60; background: #0d1014; color: #f1ead8; font: 15px/1.35 var(--body, "Alegreya Sans", system-ui, sans-serif); overflow: hidden; user-select: none; }
.bt button { font: inherit; color: #f1ead8; background: rgba(28,34,46,0.92); border: 1px solid rgba(233,196,106,0.35); border-radius: 8px; padding: 6px 11px; cursor: pointer; }
.bt button:hover { border-color: #e9c46a; }
.bt button.on { background: #7a5a14; border-color: #e9c46a; }
.bt button.primary { background: #8c1d22; border-color: #e9c46a; font-weight: 700; }
.bt button:disabled { opacity: 0.45; cursor: default; }
.bt .panel { position: absolute; background: rgba(14,18,26,0.86); border: 1px solid rgba(233,196,106,0.28); border-radius: 12px; backdrop-filter: blur(4px); }
.bt-top { left: 10px; right: 10px; top: 10px; display: flex; align-items: center; gap: 10px; padding: 7px 10px; flex-wrap: wrap; }
.bt-top h2 { font: 700 18px var(--display, Georgia, serif); color: #e9c46a; margin: 0 6px 0 2px; letter-spacing: 0.02em; }
.bt-top .clock { color: #cfc6b2; min-width: 54px; }
.bt-bal { flex: 1; min-width: 160px; display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: #cfc6b2; }
.bt-bar { height: 8px; border-radius: 4px; background: #5a1d1d; overflow: hidden; }
.bt-bar i { display: block; height: 100%; background: linear-gradient(90deg, #1d6b3a, #4caf50); }
.bt-top .grp { display: flex; gap: 4px; }
.bt-dock { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; flex-direction: column; gap: 6px; pointer-events: none; max-height: calc(100% - 80px); }
.bt-dock > * { pointer-events: auto; }
.bt-dock .panel { position: static; }
.bt-mid { display: flex; align-items: flex-end; gap: 8px; pointer-events: none; min-height: 0; }
.bt-mid > * { pointer-events: auto; }
.bt-ordcol { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; pointer-events: none; }
.bt-ordcol > * { pointer-events: auto; max-width: 100%; }
.bt-cards { display: flex; gap: 6px; padding: 6px; overflow-x: auto; scrollbar-width: thin; flex: none; }
.bt-card { flex: 0 0 auto; width: 136px; padding: 6px 8px; border-radius: 9px; background: rgba(36,44,58,0.9); border: 1px solid transparent; cursor: pointer; font-size: 12.5px; line-height: 1.25; position: relative; }
.bt-card b { display: block; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-card .m { height: 5px; background: rgba(255,255,255,0.15); border-radius: 3px; margin-top: 4px; overflow: hidden; }
.bt-card .m i { display: block; height: 100%; }
.bt-card.sel { border-color: #e9c46a; background: rgba(90,70,20,0.85); }
.bt-card.rout { background: rgba(110,24,20,0.9); }
.bt-card.dead { opacity: 0.35; }
.bt-card .n { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-card .st { color: #cfc6b2; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.5em; }
.bt-card .st .eta { color: #e9c46a; }
.bt-orders { display: flex; gap: 5px; padding: 6px; flex-wrap: wrap; }
.bt-orders .who { align-self: center; color: #e9c46a; font-weight: 700; margin: 0 6px 0 4px; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-talk { flex: 0 0 370px; display: flex; flex-direction: column; max-height: min(44vh, 380px); min-height: 0; }
.bt-talk .th { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 4px 10px; border-bottom: 1px solid rgba(233,196,106,0.2); font-size: 12.5px; color: #cfc6b2; }
.bt-talk .th button { padding: 2px 9px; font-size: 12px; }
.bt-log { overflow-y: auto; padding: 8px 10px; font-size: 13.5px; display: flex; flex-direction: column; gap: 4px; min-height: 48px; flex: 1 1 auto; }
.bt-log p { margin: 0; }
.bt-log .good { color: #8fd18f; } .bt-log .bad { color: #ff8a7a; } .bt-log .me { color: #e9c46a; font-style: italic; } .bt-log .aide { color: #f1ead8; } .bt-log .info { color: #cfc6b2; } .bt-log .dis { color: #9fb4c8; font-size: 12.5px; }
.bt-talk form { display: flex; gap: 6px; padding: 8px; border-top: 1px solid rgba(233,196,106,0.2); flex: none; }
.bt-talk input { flex: 1; min-width: 0; font: inherit; color: #f1ead8; background: rgba(0,0,0,0.35); border: 1px solid rgba(233,196,106,0.35); border-radius: 8px; padding: 7px 9px; }
.bt-talk .hint { padding: 0 10px 8px; font-size: 12px; color: #a59d8a; flex: none; }
.bt-talk.min .bt-log, .bt-talk.min .hint { display: none; }
.bt-mode { padding: 6px 12px; color: #e9c46a; font-weight: 700; }
.bt-deploy { padding: 10px 14px; max-width: 560px; }
.bt-deploy p { margin: 0 0 8px; }
.bt-deploy .row { display: flex; gap: 8px; flex-wrap: wrap; }
.bt-over { inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(5,6,8,0.55); border: 0; border-radius: 0; }
.bt-over .box { background: rgba(16,20,28,0.96); border: 1px solid rgba(233,196,106,0.5); border-radius: 14px; padding: 20px 24px; max-width: min(560px, calc(100% - 30px)); max-height: calc(100% - 40px); overflow: auto; }
.bt-over h2 { font: 700 30px var(--display, Georgia, serif); margin: 0 0 6px; }
.bt-over h2.win { color: #e9c46a; } .bt-over h2.loss { color: #ff8a7a; }
.bt-over table { border-collapse: collapse; margin: 12px 0; width: 100%; }
.bt-over td, .bt-over th { padding: 4px 10px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: right; } .bt-over td:first-child, .bt-over th:first-child { text-align: left; }
.bt-over .note { color: #cfc6b2; font-size: 13.5px; }
.bt-dh { position: sticky; top: -20px; display: flex; justify-content: space-between; align-items: center; gap: 10px; background: rgba(16,20,28,0.98); margin: -20px -24px 6px; padding: 14px 24px 8px; z-index: 1; }
.bt-dh h2 { margin: 0; }
.bt-over .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.bt-help ul { padding-left: 18px; margin: 6px 0; } .bt-help li { margin: 3px 0; } .bt-help code { color: #e9c46a; }
@media (max-width: 820px), (max-height: 560px) {
  .bt-top h2 { font-size: 15px; }
  .bt-top { gap: 6px; padding: 6px 8px; }
  .bt-top button { padding: 5px 8px; font-size: 13px; }
  .bt-mid { flex-direction: column; align-items: stretch; }
  .bt-talk { flex: 0 1 auto; max-height: 34vh; }
  .bt-talk .hint { display: none; }
  .bt-card { width: 116px; padding: 5px 7px; font-size: 12px; }
}
@media (max-width: 820px) { .bt-top h2 { width: 100%; } }
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function openBattle(root: HTMLElement, opts: BattleOpts) {
  const sim = new BattleSim(opts.setup);
  const el = document.createElement('div');
  el.className = 'bt';
  el.innerHTML = `<style>${CSS}</style>
<div class="panel bt-top">
  <h2>${esc(opts.setup.title)}</h2>
  <span class="clock" id="bt-clock">Deploying</span>
  <div class="bt-bal"><span id="bt-bal-t"></span><div class="bt-bar"><i id="bt-bal"></i></div></div>
  <div class="grp"><button id="bt-pause" title="Pause (Space)">⏸</button><button id="bt-s1" class="on">1×</button><button id="bt-s2">2×</button><button id="bt-s3">3×</button></div>
  <button id="bt-eye" title="See the field through the Sultan's eyes">Sultan's eye</button>
  <button id="bt-lab" class="on" title="Show regiment labels">Labels</button>
  <button id="bt-snd" title="Sound">♪</button>
  <button id="bt-help-b" title="How to command">?</button>
  <button id="bt-wd">Withdraw</button>
</div>
<div class="bt-dock" id="bt-dock">
  <div class="bt-mid">
    <div class="bt-ordcol">
      <div class="panel bt-deploy" id="bt-deploy">
        <p><b>Deploy your army.</b> Select a regiment (tap its banner or card), then tap the ground inside the gold line to place it. Or keep the traditional order of battle.</p>
        <div class="row"><button class="primary" id="bt-begin">Sound the advance</button>${opts.practice ? '' : '<button id="bt-pashas">Leave it to the pashas</button>'}</div>
      </div>
      <div class="panel bt-mode" id="bt-mode" role="status" hidden></div>
      <div class="panel bt-orders" id="bt-orders" hidden></div>
    </div>
    <div class="panel bt-talk" id="bt-talk">
      <div class="th"><span>Dispatches and orders</span><button type="button" id="bt-talk-t" aria-expanded="true" title="Fold the dispatches; the order box stays">Fold</button></div>
      <div class="bt-log" id="bt-log" aria-live="polite"></div>
      <form id="bt-form"><input id="bt-in" placeholder="Give your orders, my Sultan…" autocomplete="off" enterkeyhint="send" aria-label="Written orders"><button class="primary">Send</button></form>
      <div class="hint">e.g. “Rumelian sipahis, ride round their left and charge the knights” · “Janissaries hold; guns fire on their foot”</div>
    </div>
  </div>
  <div class="panel bt-cards" id="bt-cards"></div>
</div>
<div class="panel bt-over bt-help" id="bt-help" role="dialog" aria-modal="true" aria-labelledby="bt-help-h" hidden><div class="box">
  <div class="bt-dh"><h2 class="win" id="bt-help-h">Commanding the army</h2><button id="bt-help-close" aria-label="Close help and return to the field (Esc)">✕ Close</button></div>
  <p class="note">The battle is paused while you read.</p>
  <ul>
    <li><b>Select</b> a regiment: tap its banner, its label or its card below. Shift-click or Ctrl-click to add more.</li>
    <li><b>Move</b>: with regiments selected, tap the ground. <b>Attack</b>: tap an enemy regiment. Right-click works too.</li>
    <li><b>Orders bar</b>: Hold, Advance, Charge, Go round (flank), Harass (horse archers), Fall back, Fire at will.</li>
    <li><b>In words</b>: type what you want in the box. Name regiments (“the Anatolian sipahis”, “the Janissaries”, “the guns”, “the left wing”) and the enemy (“their knights”, “the guns on their right”, “their general”). Claude reads your words when available; otherwise a simpler reader does.</li>
    <li><b>Couriers</b>: orders ride from the Sultan to each regiment, about 1 second plus 1 second per 70 paces of distance (battle time; faster at 2× and 3×). A card shows ✉, the order, its target and the seconds left; the dispatches note when it arrives.</li>
    <li><b>Morale</b> is the green bar. Flank and rear attacks, cannon fire, heavy losses and nearby routs shake men; the Sultan's presence steadies them.</li>
    <li><b>Routs and rallies</b>: a regiment that breaks runs for the edge of the field and takes no orders (a courier who reaches it is wasted). It re-forms by itself once no enemy is within ${RALLY_CLEAR} paces and its morale climbs back to ${RALLY_MORALE}, twice as fast within 85 paces of the Sultan's guard, but only if more than 40% of its men remain; it comes back with a lower ceiling of morale. A regiment that reaches the edge has left the battle: its men are not dead and rejoin after it. The Sultan's guard does not re-form.</li>
    <li><b>Counting</b>: the top bar counts men <i>in ranks</i>, <i>running</i>, and <i>fallen</i>. The final report also counts the men cut down in a withdrawal or the pursuit, and the <i>scattered</i>, who are alive and rejoin. Only the fallen are carried to the campaign.</li>
    <li><b>The Sultan</b> stands with his guard. If the guard is overrun he may fall, with all that follows. “Sultan's eye” shows the field from where he stands.</li>
    <li><b>Camera</b>: drag to pan, right-drag (or Alt-drag) to turn, wheel or pinch to zoom, WASD/arrows, Q/E to rotate. Space pauses.</li>
  </ul>
  <p class="note">Left and right are as you see the field from your own lines.</p>
  <button class="primary" id="bt-help-x">To the field</button>
</div></div>
<div class="panel bt-over" id="bt-wdc" role="dialog" aria-modal="true" aria-labelledby="bt-wdc-h" hidden><div class="box">
  <h2 class="loss" id="bt-wdc-h">Withdraw from the field?</h2>
  <p class="note">The battle is paused while you decide; this is the cost you will pay.</p>
  <div id="bt-wdc-body"></div>
  <div class="row"><button class="primary" id="bt-wdc-go">Withdraw</button><button id="bt-wdc-no">Fight on (Esc)</button></div>
</div></div>
<div class="panel bt-over" id="bt-over" hidden><div class="box" id="bt-over-box"></div></div>`;
  root.append(el);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;

  const view = new BattleView(el, sim);
  el.prepend(view.renderer.domElement);
  const audio = new BattleAudio();
  const placeSultan = () => view.placeSultan(createActor('sultan'));
  if (hasCourtRig()) placeSultan(); else void loadCourt().then((r) => { if (r) { setCourtRig(r); placeSultan(); } });

  let speed = 1;
  let paused = false;
  /** open dialogs that hold the battle still (help, the withdrawal decision) */
  const holds = new Set<string>();
  let pendingVerb: Verb | null = null;
  const selected = view.selected;
  let closed = false;

  // ── the log ──
  const log = (text: string, cls = 'info') => {
    const box = $('bt-log');
    const p = document.createElement('p');
    p.className = cls;
    p.textContent = text;
    box.append(p);
    while (box.children.length > 60) box.firstChild!.remove();
    box.scrollTop = box.scrollHeight;
  };
  log(`${opts.setup.sultanName} takes the field against ${opts.setup.enemyRuler}. ${Math.round(sim.men0.ottoman).toLocaleString()} men of ours against ${Math.round(sim.men0.enemy).toLocaleString()}.`, 'info');
  log(sim.stance === 'attack' ? 'Scouts report the enemy means to attack.' : 'Scouts report the enemy will wait for us in his lines.', 'info');

  // ── cards ──
  const ours = sim.units.filter((u) => u.side === 'ottoman');
  const cards = new Map<Unit, HTMLElement>();
  for (const u of ours) {
    const c = document.createElement('div');
    c.className = 'bt-card';
    c.onclick = (e) => { select(u, e.shiftKey || e.ctrlKey || e.metaKey); };
    c.ondblclick = () => view.focus(u);
    $('bt-cards').append(c);
    cards.set(u, c);
  }
  const KIND_NAME: Record<string, string> = { shot: 'musket foot', foot: 'foot', levy: 'levy', heavyCav: 'heavy horse', lightCav: 'horse', horseArcher: 'horse archers', guns: 'artillery', general: 'the Sultan' };
  /** An order in a few words, with its target ("charge → Hungarian knights"). */
  const orderWords = (o: Order) => {
    const t = 'target' in o && o.target ? sim.byId.get(o.target)?.name : undefined;
    const to = t ? ` → ${t}` : '';
    switch (o.type) {
      case 'hold': return 'hold';
      case 'move': return 'take position';
      case 'attack': return `${o.charge ? 'charge' : 'attack'}${to}`;
      case 'flank': return `go round${to}`;
      case 'skirmish': return `harass${to}`;
      case 'fallBack': return 'fall back';
    }
  };
  const eta = (u: Unit) => (u.courier ? Math.max(0, Math.ceil(u.courier.at - sim.t)) : 0);
  const statusOf = (u: Unit) => {
    if (u.state === 'routing') { const r = sim.rallyInfo(u); return `running · ${r.can ? r.why : `cannot rally: ${r.why}`}`; }
    if (u.state === 'destroyed') return 'destroyed';
    if (u.state === 'fled') return 'left the field (alive; rejoins after the battle)';
    if (u.courier) return `✉ ${esc(orderWords(u.courier.order))} <span class="eta">· ${sim.phase === 'deploy' ? 'rides at the advance' : `${eta(u)} s`}</span>`;
    const fighting = u.contacts.length ? '⚔ fighting' : '';
    const o = u.order;
    if (o.type === 'hold') return fighting || (u.initiative && STATS[u.kind].cav ? 'pasha’s discretion' : 'holding');
    if (o.type === 'move') return fighting || 'marching';
    if (o.type === 'fallBack') return 'falling back';
    const what = esc(orderWords(o)).replace(/^charge/, 'charging').replace(/^attack/, 'attacking').replace(/^go round/, 'going round').replace(/^harass/, 'harassing');
    return fighting ? `${fighting} · ${what}` : what;
  };
  const renderCards = () => {
    for (const [u, c] of cards) {
      const m = Math.max(0, Math.min(1, u.morale / 100));
      c.className = `bt-card${selected.has(u) ? ' sel' : ''}${u.state === 'routing' ? ' rout' : ''}${!sim.alive(u) ? ' dead' : ''}`;
      c.title = `${u.name}: ${Math.round(u.men).toLocaleString()} of ${Math.round(u.men0).toLocaleString()} men · morale ${Math.round(u.morale)}`;
      c.innerHTML = `<b>${esc(u.name)}</b><span class="n">${Math.round(u.men).toLocaleString()} ${u.kind === 'guns' ? `· ${u.guns} guns` : 'men'} · ${KIND_NAME[u.kind]}</span><div class="st">${statusOf(u)}</div><div class="m"><i style="width:${m * 100}%;background:${m > 0.55 ? '#5cb85c' : m > 0.3 ? '#e9c46a' : '#e05050'}"></i></div>`;
    }
  };

  // ── selection and orders ──
  const select = (u: Unit, add: boolean) => {
    if (!sim.alive(u)) return;
    if (!add) { const only = selected.size === 1 && selected.has(u); selected.clear(); if (!only) selected.add(u); }
    else if (selected.has(u)) selected.delete(u); else selected.add(u);
    pendingVerb = null;
    renderOrders();
  };
  const sel = () => [...selected].filter((u) => sim.fighting(u));
  const run = (cmds: RawCommand[]) => {
    const lines = execute(sim, cmds, sel());
    for (const l of lines) log(`→ ${l}`, 'dis');
    logCouriers();
    renderOrders();
  };
  /** One line naming each courier just sent and when it arrives. */
  const logCouriers = () => {
    const away = ours.filter((u) => u.courier && u.courier.sent === sim.t && u.courier.at > sim.t);
    if (!away.length) return;
    if (sim.phase === 'deploy') { log(`✉ The orders go out as the army advances.`, 'dis'); return; }
    log(`✉ Couriers ride: ${away.map((u) => `${u.name} (${orderWords(u.courier!.order)}) in ${eta(u)} s`).join('; ')}.`, 'dis');
  };
  const ORDER_BTNS: [Verb | 'fire', string, string, (us: Unit[]) => boolean][] = [
    ['hold', 'Hold', 'H', () => true],
    ['advance', 'Advance', '', (us) => us.some((u) => u.kind !== 'guns')],
    ['charge', 'Charge…', 'C', (us) => us.some((u) => u.kind !== 'guns')],
    ['attack', 'Attack…', '', () => true],
    ['flank', 'Go round…', '', (us) => us.some((u) => STATS[u.kind].cav)],
    ['skirmish', 'Harass…', '', (us) => us.some((u) => u.kind === 'horseArcher' || u.kind === 'lightCav')],
    ['fallBack', 'Fall back', '', (us) => us.some((u) => u.kind !== 'guns')],
    ['fire', 'Fire at will', 'F', (us) => us.some((u) => STATS[u.kind].range > 0)],
  ];
  const renderOrders = () => {
    const us = sel();
    const box = $('bt-orders');
    box.hidden = !us.length;
    $('bt-mode').hidden = !pendingVerb;
    if (pendingVerb) $('bt-mode').textContent = `Choose the enemy regiment to ${pendingVerb === 'flank' ? 'go round and attack' : pendingVerb === 'skirmish' ? 'harass' : pendingVerb} (Esc to cancel)`;
    if (!us.length) { renderCards(); return; }
    box.innerHTML = `<span class="who">${esc(us.length > 2 ? `${us.length} regiments` : us.map((u) => u.name).join(' & '))}</span>`;
    for (const [v, label, key, ok] of ORDER_BTNS) {
      if (!ok(us)) continue;
      const b = document.createElement('button');
      const fireOn = v === 'fire' && us.every((u) => u.fireAtWill);
      b.textContent = v === 'fire' ? (fireOn ? 'Hold fire' : 'Fire at will') : label;
      if (key) b.title = `Key: ${key}`;
      if (pendingVerb === v) b.className = 'on';
      b.onclick = () => order(v);
      box.append(b);
    }
    renderCards();
  };
  const order = (v: Verb | 'fire') => {
    const us = sel();
    if (!us.length) return;
    if (v === 'fire') { const on = !us.every((u) => u.fireAtWill); run([{ units: us.map((u) => u.id), do: on ? 'fireAtWill' : 'holdFire' }]); return; }
    if (v === 'charge' || v === 'attack' || v === 'flank' || v === 'skirmish') { pendingVerb = pendingVerb === v ? null : v; renderOrders(); return; }
    run([{ units: us.map((u) => u.id), do: v }]);
  };

  view.onPick = ({ unit, x, z, button, shift }) => {
    audio.start();
    if (unit && unit.side === 'ottoman' && !pendingVerb) { select(unit, shift); return; }
    const us = sel();
    if (!us.length) { if (unit) view.focus(unit); return; }
    if (unit && unit.side === 'enemy') {
      const verb: Verb = pendingVerb ?? (us.every((u) => STATS[u.kind].range && !STATS[u.kind].cav) ? 'attack' : 'charge');
      pendingVerb = null;
      run([{ units: us.map((u) => u.id), do: verb, target: unit.id }]);
      return;
    }
    if (pendingVerb) { pendingVerb = null; renderOrders(); return; }
    if (unit && unit.side === 'ottoman') { select(unit, shift); return; }
    // move, keeping the regiments' places relative to one another
    const cx = us.reduce((a, u) => a + u.x, 0) / us.length, cz = us.reduce((a, u) => a + u.z, 0) / us.length;
    for (const u of us) sim.command(u, { type: 'move', x: x + (u.x - cx), z: z + (u.z - cz), face: Math.PI });
    if (sim.phase !== 'deploy') { log(`→ ${us.length > 2 ? `${us.length} regiments` : us.map((u) => u.name).join(' and ')}: take position${button === 2 ? '' : ''}.`, 'dis'); logCouriers(); }
    renderOrders();
  };

  // ── words ──
  const form = $('bt-form') as HTMLFormElement;
  form.onsubmit = async (e) => {
    e.preventDefault();
    audio.start();
    const input = $<HTMLInputElement>('bt-in');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    log(`“${text}”`, 'me');
    const oracle = opts.oracle;
    let reply = '';
    let cmds: RawCommand[] = [];
    if (oracle?.online && oracle.battle) {
      const wait = document.createElement('p');
      wait.className = 'info'; wait.textContent = 'The çavuşbaşı listens…';
      $('bt-log').append(wait);
      const raw = await oracle.battle(battleBrief(sim, sel()), text).catch(() => null);
      wait.remove();
      if (raw) { const p = sanitize(raw); cmds = p.commands; reply = p.reply; }
    }
    if (!cmds.length && !reply) {
      const p = parseLocally(sim, text, sel());
      cmds = p.commands;
      if (!cmds.length) reply = 'I did not catch your meaning, my Sultan. Name a regiment and what it should do — “Anatolian sipahis, charge their light horse.”';
    }
    if (reply) log(`Çavuşbaşı: ${reply}`, 'aide');
    if (cmds.length) run(cmds);
  };

  // ── controls ──
  const setSpeed = (s: number) => { speed = s; paused = false; for (const k of [1, 2, 3]) $(`bt-s${k}`).classList.toggle('on', k === s); $('bt-pause').classList.remove('on'); $('bt-pause').textContent = '⏸'; };
  const togglePause = () => { paused = !paused; $('bt-pause').classList.toggle('on', paused); $('bt-pause').textContent = paused ? '▶' : '⏸'; };
  $('bt-pause').onclick = togglePause;
  for (const k of [1, 2, 3]) $(`bt-s${k}`).onclick = () => setSpeed(k);
  $('bt-eye').onclick = () => { const m = view.mode === 'commander' ? 'sultan' : 'commander'; view.setMode(m); $('bt-eye').classList.toggle('on', m === 'sultan'); };
  $('bt-lab').onclick = () => { view.showLabels = !view.showLabels; $('bt-lab').classList.toggle('on', view.showLabels); };
  const sndBtn = $('bt-snd');
  const showSnd = () => { sndBtn.classList.toggle('on', audio.enabled); sndBtn.textContent = audio.enabled ? '♪' : '♪̸'; };
  sndBtn.onclick = () => { audio.toggle(); showSnd(); };
  showSnd();
  $('bt-talk-t').onclick = () => { const t = $('bt-talk'); const min = t.classList.toggle('min'); $('bt-talk-t').textContent = min ? 'Unfold' : 'Fold'; $('bt-talk-t').setAttribute('aria-expanded', String(!min)); };
  // Dialogs freeze the battle without touching the player's own pause and speed: closing one resumes
  // exactly as before (paused stays paused, 3× stays 3×).
  let opener: HTMLElement | null = null;
  const openDialog = (id: 'bt-help' | 'bt-wdc', focus: string) => {
    opener = document.activeElement as HTMLElement | null;
    holds.add(id); $(id).hidden = false; $(focus).focus();
  };
  const closeDialog = (id: 'bt-help' | 'bt-wdc') => {
    if ($(id).hidden) return;
    $(id).hidden = true; holds.delete(id);
    opener?.focus?.(); opener = null;
  };
  const openHelp = () => openDialog('bt-help', 'bt-help-close');
  $('bt-help-b').onclick = openHelp;
  $('bt-help-x').onclick = () => closeDialog('bt-help');
  $('bt-help-close').onclick = () => closeDialog('bt-help');
  $('bt-wd').onclick = () => {
    // before the first move nothing has happened: leaving costs nothing (campaign: the pashas fight it)
    if (sim.phase === 'deploy') { close(null); return; }
    if (sim.phase !== 'battle') return;
    // the battle is frozen from here, so the cost shown is the cost paid
    const c = sim.withdrawSplit();
    const n = (x: number) => x.toLocaleString();
    $('bt-wdc-body').innerHTML = `<table>
      <tr><td>Rearguard${c.engaged ? ` (a quarter of the ${c.engaged} regiment${c.engaged > 1 ? 's' : ''} locked in combat)` : ' (no regiment is in combat)'}</td><td>${n(c.rear)}</td></tr>
      <tr><td>Pursuit (2% of the rest; 10% of regiments already running)</td><td>${n(c.pursuit)}</td></tr>
      <tr><th>Men lost by withdrawing now</th><th>${n(c.total)}</th></tr></table>
      <p class="note">${c.engaged ? 'Breaking contact first (Fall back, then withdraw) lowers the rearguard\'s cost.' : 'With no regiment in contact, only the pursuit costs men.'}</p>`;
    openDialog('bt-wdc', 'bt-wdc-no');
  };
  $('bt-wdc-no').onclick = () => closeDialog('bt-wdc');
  $('bt-wdc-go').onclick = () => { $('bt-wdc').hidden = true; holds.delete('bt-wdc'); sim.withdraw(); };
  $('bt-begin').onclick = () => {
    audio.start();
    sim.begin();
    $('bt-deploy').hidden = true;
    $('bt-clock').textContent = '0:00';
    log('The mehter strikes up; the army advances under its standards.', 'info');
  };
  $('bt-pashas')?.addEventListener('click', () => close(null));
  const onKey = (e: KeyboardEvent) => {
    // an open dialog takes Escape first, and keeps the battle's keys from firing behind it
    if (!$('bt-wdc').hidden || !$('bt-help').hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeDialog(!$('bt-wdc').hidden ? 'bt-wdc' : 'bt-help'); }
      return;
    }
    if ((e.target as HTMLElement)?.tagName === 'INPUT') { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return; }
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); togglePause(); }
    else if (k === 'escape') { if (pendingVerb) pendingVerb = null; else selected.clear(); renderOrders(); }
    else if (k === 'h') order('hold');
    else if (k === 'c') order('charge');
    else if (k === 'f') order('fire');
    else if (k === 'enter') $<HTMLInputElement>('bt-in').focus();
  };
  window.addEventListener('keydown', onKey);

  // ── the clock ──
  let cardT = 0;
  let rallyHinted = false;
  let lastLog = 0;
  view.onFrame = (dt) => {
    if (!paused && !holds.size) sim.update(dt * speed);
    // dispatches from the field
    const evs = sim.events.splice(0);
    view.consume(evs);
    audio.consume(evs, sim);
    for (const e of evs) {
      const u = 'unit' in e ? sim.byId.get(e.unit) : undefined;
      const mine = u?.side === 'ottoman';
      if (e.kind === 'msg') log(e.text, e.tone);
      else if (e.kind === 'courier' && u) {
        if (e.lost) log(`✉ The courier finds the ${u.name} running; the order is lost until they rally.`, 'bad');
        else log(`✓ ${u.name}: order received (${orderWords(u.order)}).`, 'dis');
      }
      else if (e.kind === 'rout' && u) {
        log(mine ? `The ${u.name} break and run!` : `The ${u.name} break and run.`, mine ? 'bad' : 'good');
        if (mine && !rallyHinted) {
          rallyHinted = true;
          const r = sim.rallyInfo(u);
          log(r.can ? `They take no orders while running. They re-form by themselves once no enemy is within ${RALLY_CLEAR} paces and their morale recovers to ${RALLY_MORALE}, twice as fast if the Sultan's guard comes within 85 paces.` : `They will not re-form: ${r.why}.`, 'info');
        }
      }
      else if (e.kind === 'rally' && u) log(mine ? `The ${u.name} rally.` : `The ${u.name} rally and come on again.`, mine ? 'good' : 'bad');
      else if (e.kind === 'destroyed' && u) log(mine ? `The ${u.name} are cut to pieces.` : `The ${u.name} are destroyed.`, mine ? 'bad' : 'good');
      else if (e.kind === 'charge' && u && performance.now() - lastLog > 1500) {
        const t = sim.byId.get(e.target);
        if (t && (mine || t.side === 'ottoman')) { lastLog = performance.now(); log(`${u.name} charge ${t.side === 'ottoman' ? 'our' : 'the'} ${t.name}!`, mine ? 'good' : 'bad'); }
      }
      else if (e.kind === 'end') showResult();
    }
    cardT -= dt;
    if (cardT <= 0) {
      cardT = 0.4;
      renderCards();
      const to = sim.tally('ottoman'), te = sim.tally('enemy');
      ($('bt-bal') as HTMLElement).style.width = `${(to.ranks / Math.max(1, to.ranks + te.ranks)) * 100}%`;
      const n = (x: number) => Math.round(x).toLocaleString();
      const side = (t: typeof to) => `${n(t.ranks)}${t.running >= 1 ? ` (+${n(t.running)} running)` : ''}, ${n(t.dead)} fallen`;
      $('bt-bal-t').textContent = `Ours ${side(to)} · theirs ${side(te)}`;
      $('bt-bal-t').parentElement!.title = `In ranks / running / off the field or broken up (alive) / fallen\nOurs: ${n(to.ranks)} / ${n(to.running)} / ${n(to.gone)} / ${n(to.dead)} of ${n(sim.men0.ottoman)}\nTheirs: ${n(te.ranks)} / ${n(te.running)} / ${n(te.gone)} / ${n(te.dead)} of ${n(sim.men0.enemy)}`;
      if (sim.phase === 'battle') { const m = Math.floor(sim.t / 60), s = Math.floor(sim.t % 60); $('bt-clock').textContent = `${m}:${String(s).padStart(2, '0')}${paused || holds.size ? ' ⏸' : ''}`; }
      if (pendingVerb && !sel().length) { pendingVerb = null; renderOrders(); }
    }
  };
  renderOrders();
  // the Sultan's guard starts selected so the first order has someone to go to
  setTimeout(() => { if (!selected.size && sim.phase === 'deploy') { let seen = false; try { seen = !!localStorage.getItem('sultan1453.battleHelp'); } catch { /* storage unavailable */ } if (!seen) openHelp(); try { localStorage.setItem('sultan1453.battleHelp', '1'); } catch { /* storage unavailable */ } } }, 300);

  function showResult() {
    const r = sim.result!;
    const win = r.winner === 'ottoman';
    audio.end(win);
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const n = (x: number) => Math.round(x).toLocaleString();
    const row = (label: string, k: keyof Ledger, note = '') => `<tr><td>${label}${note ? `<br><small class="note">${note}</small>` : ''}</td><td>${n(r.ours[k])}</td><td>${n(r.theirs[k])}</td></tr>`;
    $('bt-over-box').innerHTML = `<h2 class="${win ? 'win' : 'loss'}">${win ? 'Victory' : r.withdrew ? 'Withdrawal' : 'Defeat'}</h2>
      <p>${esc(r.summary)}${r.sultanFell ? ' <b>The Sultan has fallen.</b>' : ''}</p>
      <table><tr><th></th><th>Ours</th><th>${esc(opts.setup.enemyName)}</th></tr>
      ${row('Took the field', 'took')}
      ${row('Killed in the fighting', 'killed')}
      ${row(r.withdrew ? 'Lost covering the withdrawal' : 'Cut down in the pursuit', 'retreat', r.withdrew ? 'the rearguard, then stragglers' : 'the beaten side, as it runs')}
      ${row('Scattered', 'scattered', 'ran or were broken up; alive, and rejoin after the battle')}
      ${row('Still in the ranks', 'standing')}
      <tr><th>Lost to the campaign</th><th>${n(r.ourDead)} (${pct(r.ourLoss)})</th><th>${n(r.theirDead)} (${pct(r.theirLoss)})</th></tr></table>
      <p class="note">The bar at the top counts only men still with their regiments, including those running. A regiment that leaves the field drops out of that count without being dead. ${r.withdrew ? 'Withdrawing costs the men lost covering the retreat, which is why the losses jump at the moment of the order.' : ''}</p>
      <p class="note">${opts.practice ? 'A practice battle: nothing in your realm changes.' : 'The outcome is entered among this month’s orders. Its consequences — losses, the war, the mood of the Janissaries and the beys — follow when you end the month.'}</p>
      <button class="primary" id="bt-leave">Leave the field</button>`;
    $('bt-over').hidden = false;
    $('bt-leave').onclick = () => close(r);
  }

  function close(r: BattleResult | null) {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    audio.stop();
    view.dispose();
    el.remove();
    opts.onDone(r);
  }
  return { sim, view, close: () => close(sim.result) };
}

export type { RawCommand };
