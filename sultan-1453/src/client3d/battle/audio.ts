// Battle sound, synthesised (no files): the mehter's kettle drums, matchlock volleys, cannon, and the clash
// of steel while regiments are locked together. Off until the first click (browsers require a gesture).
import type { BattleEvent, BattleSim } from './sim';

export class BattleAudio {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private drumT = 0;
  private beat = 0;
  private clashT = 0;
  private timer = 0;

  constructor() {
    try { this.enabled = localStorage.getItem('sultan1453.battleSound') !== 'off'; } catch { /* storage unavailable */ }
  }

  start() {
    if (this.ctx || !this.enabled) return;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.timer = window.setInterval(() => this.tick(), 50);
    } catch { this.ctx = null; }
  }

  toggle() {
    this.enabled = !this.enabled;
    try { localStorage.setItem('sultan1453.battleSound', this.enabled ? 'on' : 'off'); } catch { /* storage unavailable */ }
    if (this.master) this.master.gain.value = this.enabled ? 0.5 : 0;
    if (this.enabled) this.start();
  }

  stop() {
    clearInterval(this.timer);
    void this.ctx?.close();
    this.ctx = null;
  }

  private fighting = 0;
  private live = false;

  consume(evs: BattleEvent[], sim: BattleSim) {
    this.live = sim.phase === 'battle';
    this.fighting = sim.units.filter((u) => u.contacts.length && u.side === 'ottoman').length;
    if (!this.ctx || !this.enabled) return;
    let shots = 0, guns = 0;
    for (const e of evs) if (e.kind === 'volley') { if (e.guns) guns++; else shots++; }
    if (guns) this.boom();
    for (let i = 0; i < Math.min(2, shots); i++) setTimeout(() => this.crackle(), i * 120);
  }

  end(win: boolean) {
    if (!this.ctx || !this.enabled) return;
    // three slow beats for the end of the day; a higher pipe line for a victory
    for (let i = 0; i < 3; i++) setTimeout(() => this.drum(i === 2 ? 1 : 0.7, 58), i * 650);
    if (win) setTimeout(() => this.zurna(), 300);
  }

  private tick() {
    if (!this.ctx || !this.enabled || !this.live) return;
    const now = this.ctx.currentTime;
    // the mehter: a slow march rhythm on the kös and davul
    if (now >= this.drumT) {
      const pattern = [1, 0, 0.6, 0.6, 1, 0, 0.6, 0];
      const v = pattern[this.beat % pattern.length];
      if (v) this.drum(v * 0.55, v === 1 ? 55 : 80);
      this.beat++;
      this.drumT = now + 0.34;
    }
    if (this.fighting && now >= this.clashT) {
      this.clash(Math.min(1, 0.25 + this.fighting * 0.15));
      this.clashT = now + 0.09 + Math.random() * 0.25 / Math.max(1, this.fighting);
    }
  }

  private src(dur: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!;
    s.loop = true;
    s.loopStart = Math.random();
    const g = this.ctx!.createGain();
    s.connect(g);
    return { s, g, end: (t: number) => s.stop(t + dur) };
  }

  private drum(vol: number, freq: number) {
    const c = this.ctx!, t = c.currentTime;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(freq * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + 0.55);
    const n = this.src(0.08);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    n.g.gain.setValueAtTime(vol * 0.35, t); n.g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.g.connect(f).connect(this.master!);
    n.s.start(t); n.end(t);
  }

  private crackle() {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = t0 + Math.random() * 0.35;
      const n = this.src(0.12);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 900; f.Q.value = 0.7;
      n.g.gain.setValueAtTime(0.0001, t); n.g.gain.exponentialRampToValueAtTime(0.18, t + 0.005); n.g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      n.g.connect(f).connect(this.master!);
      n.s.start(t); n.end(t);
    }
  }

  private boom() {
    const c = this.ctx!, t = c.currentTime;
    const n = this.src(1.6);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(80, t + 1.2);
    n.g.gain.setValueAtTime(0.9, t); n.g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    n.g.connect(f).connect(this.master!);
    n.s.start(t); n.end(t);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.8);
    const g = c.createGain(); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + 1);
  }

  private clash(vol: number) {
    const c = this.ctx!, t = c.currentTime;
    const n = this.src(0.07);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500 + Math.random() * 2500; f.Q.value = 6;
    n.g.gain.setValueAtTime(vol * 0.12, t); n.g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    n.g.connect(f).connect(this.master!);
    n.s.start(t); n.end(t);
  }

  private zurna() {
    const c = this.ctx!, t0 = c.currentTime;
    const notes = [440, 494, 523, 494, 440, 392, 440];
    notes.forEach((hz, i) => {
      const t = t0 + i * 0.28;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
      o.connect(f).connect(g).connect(this.master!);
      o.start(t); o.stop(t + 0.3);
    });
  }
}
