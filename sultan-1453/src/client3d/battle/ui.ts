// The battle screen: deployment, the regiments' cards, order buttons, the Sultan's spoken orders and his
// aide's replies, the dispatches from the field, speed and camera controls, and the outcome.
import { BattleSim, STATS, type BattleResult, type BattleSetup, type Unit } from './sim';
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
.bt-deploy { left: 50%; transform: translateX(-50%); top: 74px; padding: 10px 14px; max-width: min(640px, calc(100% - 20px)); text-align: center; }
.bt-deploy p { margin: 0 0 8px; }
.bt-deploy .row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.bt-cards { left: 10px; right: 10px; bottom: 10px; display: flex; gap: 6px; padding: 6px; overflow-x: auto; }
.bt-card { flex: 0 0 auto; width: 128px; padding: 6px 8px; border-radius: 9px; background: rgba(36,44,58,0.9); border: 1px solid transparent; cursor: pointer; font-size: 12.5px; line-height: 1.25; position: relative; }
.bt-card b { display: block; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-card .m { height: 5px; background: rgba(255,255,255,0.15); border-radius: 3px; margin-top: 4px; overflow: hidden; }
.bt-card .m i { display: block; height: 100%; }
.bt-card.sel { border-color: #e9c46a; background: rgba(90,70,20,0.85); }
.bt-card.rout { background: rgba(110,24,20,0.9); }
.bt-card.dead { opacity: 0.35; }
.bt-card .st { color: #cfc6b2; }
.bt-orders { left: 10px; bottom: 96px; display: flex; gap: 5px; padding: 6px; flex-wrap: wrap; max-width: calc(100% - 400px); }
.bt-orders .who { align-self: center; color: #e9c46a; font-weight: 700; margin: 0 6px 0 4px; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-talk { right: 10px; bottom: 96px; width: 370px; display: flex; flex-direction: column; max-height: calc(100% - 190px); }
.bt-log { overflow-y: auto; padding: 8px 10px; font-size: 13.5px; display: flex; flex-direction: column; gap: 4px; min-height: 60px; max-height: 260px; }
.bt-log p { margin: 0; }
.bt-log .good { color: #8fd18f; } .bt-log .bad { color: #ff8a7a; } .bt-log .me { color: #e9c46a; font-style: italic; } .bt-log .aide { color: #f1ead8; } .bt-log .info { color: #cfc6b2; } .bt-log .dis { color: #9fb4c8; font-size: 12.5px; }
.bt-talk form { display: flex; gap: 6px; padding: 8px; border-top: 1px solid rgba(233,196,106,0.2); }
.bt-talk input { flex: 1; min-width: 0; font: inherit; color: #f1ead8; background: rgba(0,0,0,0.35); border: 1px solid rgba(233,196,106,0.35); border-radius: 8px; padding: 7px 9px; }
.bt-talk .hint { padding: 0 10px 8px; font-size: 12px; color: #a59d8a; }
.bt-mode { left: 50%; transform: translateX(-50%); top: 74px; padding: 6px 12px; color: #e9c46a; font-weight: 700; }
.bt-over { inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(5,6,8,0.55); border: 0; border-radius: 0; }
.bt-over .box { background: rgba(16,20,28,0.96); border: 1px solid rgba(233,196,106,0.5); border-radius: 14px; padding: 20px 24px; max-width: min(560px, calc(100% - 30px)); max-height: calc(100% - 40px); overflow: auto; }
.bt-over h2 { font: 700 30px var(--display, Georgia, serif); margin: 0 0 6px; }
.bt-over h2.win { color: #e9c46a; } .bt-over h2.loss { color: #ff8a7a; }
.bt-over table { border-collapse: collapse; margin: 12px 0; width: 100%; }
.bt-over td, .bt-over th { padding: 4px 10px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: right; } .bt-over td:first-child, .bt-over th:first-child { text-align: left; }
.bt-over .note { color: #cfc6b2; font-size: 13.5px; }
.bt-help ul { padding-left: 18px; margin: 6px 0; } .bt-help li { margin: 3px 0; } .bt-help code { color: #e9c46a; }
@media (max-width: 820px) {
  .bt-top h2 { font-size: 15px; width: 100%; }
  .bt-top { gap: 6px; padding: 6px 8px; }
  .bt-top button { padding: 5px 8px; font-size: 13px; }
  .bt-talk { left: 10px; right: 10px; width: auto; bottom: 88px; max-height: 40%; }
  .bt-talk.min .bt-log, .bt-talk.min .hint { display: none; }
  .bt-orders { max-width: none; right: 10px; bottom: auto; top: 118px; }
  .bt-card { width: 108px; }
  .bt-deploy { top: 118px; }
}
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
<div class="panel bt-deploy" id="bt-deploy">
  <p><b>Deploy your army.</b> Select a regiment (tap its banner or card), then tap the ground inside the gold line to place it. Or keep the traditional order of battle.</p>
  <div class="row"><button class="primary" id="bt-begin">Sound the advance</button>${opts.practice ? '' : '<button id="bt-pashas">Leave it to the pashas</button>'}</div>
</div>
<div class="panel bt-mode" id="bt-mode" hidden></div>
<div class="panel bt-orders" id="bt-orders" hidden></div>
<div class="panel bt-talk" id="bt-talk">
  <div class="bt-log" id="bt-log"></div>
  <form id="bt-form"><input id="bt-in" placeholder="Give your orders, my Sultan…" autocomplete="off" enterkeyhint="send"><button class="primary">Send</button></form>
  <div class="hint">e.g. “Rumelian sipahis, ride round their left and charge the knights” · “Janissaries hold; guns fire on their foot”</div>
</div>
<div class="panel bt-cards" id="bt-cards"></div>
<div class="panel bt-over bt-help" id="bt-help" hidden><div class="box">
  <h2 class="win">Commanding the army</h2>
  <ul>
    <li><b>Select</b> a regiment: tap its banner, its label or its card below. Shift-click or Ctrl-click to add more.</li>
    <li><b>Move</b>: with regiments selected, tap the ground. <b>Attack</b>: tap an enemy regiment. Right-click works too.</li>
    <li><b>Orders bar</b>: Hold, Advance, Charge, Go round (flank), Harass (horse archers), Fall back, Fire at will.</li>
    <li><b>In words</b>: type what you want in the box. Name regiments (“the Anatolian sipahis”, “the Janissaries”, “the guns”, “the left wing”) and the enemy (“their knights”, “the guns on their right”, “their general”). Claude reads your words when available; otherwise a simpler reader does.</li>
    <li><b>Couriers</b>: orders ride from the Sultan to each regiment. The farther away, the longer they take (✉ on a label means an order is on its way).</li>
    <li><b>Morale</b> is the green bar. Flank and rear attacks, cannon fire, heavy losses and nearby routs shake men; the Sultan's presence steadies them. Regiments that break run; some rally.</li>
    <li><b>The Sultan</b> stands with his guard. If the guard is overrun he may fall, with all that follows. “Sultan's eye” shows the field from where he stands.</li>
    <li><b>Camera</b>: drag to pan, right-drag (or Alt-drag) to turn, wheel or pinch to zoom, WASD/arrows, Q/E to rotate. Space pauses.</li>
  </ul>
  <p class="note">Left and right are as you see the field from your own lines.</p>
  <button class="primary" id="bt-help-x">To the field</button>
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
  const renderCards = () => {
    for (const [u, c] of cards) {
      const m = Math.max(0, Math.min(1, u.morale / 100));
      const st = u.state === 'routing' ? 'running' : u.state === 'destroyed' ? 'destroyed' : u.state === 'fled' ? 'fled' : u.courier ? '✉ order on its way' : u.contacts.length ? '⚔ fighting' : u.order.type === 'hold' ? (u.initiative && STATS[u.kind].cav ? 'pasha’s discretion' : 'holding') : u.order.type === 'move' ? 'marching' : u.order.type === 'fallBack' ? 'falling back' : u.order.type === 'skirmish' ? 'harassing' : u.order.type === 'flank' ? 'going round' : 'attacking';
      c.className = `bt-card${selected.has(u) ? ' sel' : ''}${u.state === 'routing' ? ' rout' : ''}${!sim.alive(u) ? ' dead' : ''}`;
      c.innerHTML = `<b>${esc(u.name)}</b>${Math.round(u.men).toLocaleString()} ${u.kind === 'guns' ? `· ${u.guns} guns` : 'men'}<div class="st">${KIND_NAME[u.kind]} · ${st}</div><div class="m"><i style="width:${m * 100}%;background:${m > 0.55 ? '#5cb85c' : m > 0.3 ? '#e9c46a' : '#e05050'}"></i></div>`;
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
    renderOrders();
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
    if (sim.phase !== 'deploy') log(`→ ${us.length > 2 ? `${us.length} regiments` : us.map((u) => u.name).join(' and ')}: take position${button === 2 ? '' : ''}.`, 'dis');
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
  $('bt-help-b').onclick = () => { $('bt-help').hidden = false; };
  $('bt-help-x').onclick = () => { $('bt-help').hidden = true; };
  let wdArmed = 0;
  $('bt-wd').onclick = () => {
    if (sim.phase === 'deploy' && !opts.practice) { close(null); return; }
    if (performance.now() - wdArmed < 3000) { sim.withdraw(); return; }
    wdArmed = performance.now();
    $('bt-wd').textContent = 'Confirm withdrawal';
    setTimeout(() => { $('bt-wd').textContent = sim.phase === 'deploy' ? (opts.practice ? 'Leave' : 'Withdraw') : 'Withdraw'; }, 3000);
  };
  $('bt-begin').onclick = () => {
    audio.start();
    sim.begin();
    $('bt-deploy').hidden = true;
    $('bt-clock').textContent = '0:00';
    log('The mehter strikes up; the army advances under its standards.', 'info');
  };
  $('bt-pashas')?.addEventListener('click', () => close(null));
  const onKey = (e: KeyboardEvent) => {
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
  let lastLog = 0;
  view.onFrame = (dt) => {
    if (!paused) sim.update(dt * speed);
    // dispatches from the field
    const evs = sim.events.splice(0);
    view.consume(evs);
    audio.consume(evs, sim);
    for (const e of evs) {
      const u = 'unit' in e ? sim.byId.get(e.unit) : undefined;
      const mine = u?.side === 'ottoman';
      if (e.kind === 'msg') log(e.text, e.tone);
      else if (e.kind === 'rout' && u) log(mine ? `The ${u.name} break and run!` : `The ${u.name} break and run.`, mine ? 'bad' : 'good');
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
      const so = sim.strength('ottoman'), se = sim.strength('enemy');
      ($('bt-bal') as HTMLElement).style.width = `${(so / Math.max(1, so + se)) * 100}%`;
      $('bt-bal-t').textContent = `Ours ${Math.round(so).toLocaleString()} · theirs ${Math.round(se).toLocaleString()}`;
      if (sim.phase === 'battle') { const m = Math.floor(sim.t / 60), s = Math.floor(sim.t % 60); $('bt-clock').textContent = `${m}:${String(s).padStart(2, '0')}${paused ? ' ⏸' : ''}`; }
      if (pendingVerb && !sel().length) { pendingVerb = null; renderOrders(); }
    }
  };
  renderOrders();
  // the Sultan's guard starts selected so the first order has someone to go to
  setTimeout(() => { if (!selected.size && sim.phase === 'deploy') { $('bt-help').hidden = !!localStorage.getItem?.('sultan1453.battleHelp'); try { localStorage.setItem('sultan1453.battleHelp', '1'); } catch { /* storage unavailable */ } } }, 300);

  function showResult() {
    const r = sim.result!;
    const win = r.winner === 'ottoman';
    audio.end(win);
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    $('bt-over-box').innerHTML = `<h2 class="${win ? 'win' : 'loss'}">${win ? 'Victory' : r.withdrew ? 'Withdrawal' : 'Defeat'}</h2>
      <p>${esc(r.summary)}${r.sultanFell ? ' <b>The Sultan has fallen.</b>' : ''}</p>
      <table><tr><th></th><th>Took the field</th><th>Fell</th><th>Share</th></tr>
      <tr><td>Our army</td><td>${Math.round(r.ourMen).toLocaleString()}</td><td>${r.ourDead.toLocaleString()}</td><td>${pct(r.ourLoss)}</td></tr>
      <tr><td>${esc(opts.setup.enemyName)}</td><td>${Math.round(r.theirMen).toLocaleString()}</td><td>${r.theirDead.toLocaleString()}</td><td>${pct(r.theirLoss)}</td></tr></table>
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
