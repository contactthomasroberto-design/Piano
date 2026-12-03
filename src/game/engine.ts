import { piano } from '../audio/piano';
import type { NoteEvent } from '../input/bus';
import { micInput } from '../input/mic';
import type { Hand, HandsChoice, Note, Song } from '../music/types';

export type PlayMode = 'wait' | 'play' | 'listen';
export type NoteState = 'pending' | 'perfect' | 'good' | 'missed' | 'auto';

export interface GameNote extends Note {
  idx: number;
  active: boolean;
  state: NoteState;
  /** écart de timing en ms (mode Jouer) */
  delta?: number;
}

export interface Stats {
  perfect: number;
  good: number;
  missed: number;
  wrong: number;
  total: number;
  combo: number;
  maxCombo: number;
  early: number;
  late: number;
}

export interface Result extends Stats {
  accuracy: number; // 0..100
  stars: number;
  mode: PlayMode;
  durationSec: number;
}

export interface EngineOptions {
  hands: HandsChoice;
  mode: PlayMode;
  tempo: number; // 1 = tempo du morceau
  section?: [number, number]; // en temps (noires)
  loop?: boolean;
  metronome?: boolean;
  /** jouer la main non travaillée */
  accompaniment?: boolean;
  latencyMs?: number;
  micMode?: boolean;
}

interface Group {
  time: number;
  notes: GameNote[];
  midis: Set<number>;
  done: boolean;
}

export interface HitFx {
  midi: number;
  at: number;
  kind: 'perfect' | 'good' | 'wrong';
}

const EPS = 1e-6;

export function starsFor(acc: number) {
  return acc >= 95 ? 3 : acc >= 80 ? 2 : acc >= 60 ? 1 : 0;
}

export class Engine {
  readonly song: Song;
  readonly opts: Required<EngineOptions>;
  notes: GameNote[];
  /** position courante en noires */
  beat: number;
  playing = false;
  finished = false;
  waiting = false;
  stats: Stats;
  readonly barBeats: number;
  readonly tickBeats: number;
  readonly pickup: number;
  readonly start: number;
  readonly end: number;
  fx: HitFx[] = [];
  /** touches actuellement jouées par l'app (accompagnement / démo) */
  autoHeld = new Map<number, { hand: Hand; until: number }>();
  /** couleur des touches de l'élève */
  keyJudge = new Map<number, 'ok' | 'wrong'>();
  onFinish?: (r: Result) => void;
  onChange?: () => void;

  private groups: Group[] = [];
  private gi = 0;
  private pressedSinceArm = new Set<number>();
  private wrongInGroup = false;
  private lastFrame = 0;
  private scheduledTo: number;
  private nextTick: number;
  private startedAt = 0;
  private passes = 0;

  constructor(song: Song, opts: EngineOptions) {
    this.song = song;
    this.opts = {
      ...opts,
      section: opts.section ?? [0, Infinity],
      loop: opts.loop ?? false,
      metronome: opts.metronome ?? false,
      accompaniment: opts.accompaniment ?? true,
      latencyMs: opts.latencyMs ?? 0,
      micMode: opts.micMode ?? false,
    };
    const [num, den] = song.timeSig;
    this.barBeats = (num * 4) / den;
    this.tickBeats = 4 / den;
    this.pickup = song.pickup ?? 0;
    const songEnd = song.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
    const [s0, s1] = this.opts.section;
    this.start = Math.max(0, s0);
    this.end = Math.min(songEnd, s1);
    this.notes = [];
    this.stats = this.emptyStats();
    this.beat = 0;
    this.scheduledTo = 0;
    this.nextTick = 0;
    this.reset();
  }

  private emptyStats(): Stats {
    return { perfect: 0, good: 0, missed: 0, wrong: 0, total: 0, combo: 0, maxCombo: 0, early: 0, late: 0 };
  }

  get bps() {
    return (this.song.bpm * this.opts.tempo) / 60;
  }

  isActiveHand(h: Hand) {
    if (this.opts.mode === 'listen') return false;
    return this.opts.hands === 'both' || this.opts.hands === h;
  }

  reset() {
    const { start, end } = this;
    this.notes = this.song.notes
      .filter((n) => n.time >= start - EPS && n.time < end - EPS)
      .map((n, idx) => {
        const active = this.isActiveHand(n.hand);
        return { ...n, idx, active, state: active ? 'pending' : 'auto' } as GameNote;
      });
    // groupes d'accords (mode Apprendre)
    this.groups = [];
    for (const n of this.notes) {
      if (!n.active) continue;
      const g = this.groups[this.groups.length - 1];
      if (g && Math.abs(g.time - n.time) < 0.02) {
        g.notes.push(n);
        g.midis.add(n.midi);
      } else this.groups.push({ time: n.time, notes: [n], midis: new Set([n.midi]), done: false });
    }
    this.gi = 0;
    this.pressedSinceArm.clear();
    this.wrongInGroup = false;
    this.stats = this.emptyStats();
    this.stats.total = this.notes.filter((n) => n.active).length;
    // décompte : une mesure en mode Jouer / Écouter, deux temps en mode Apprendre
    const lead = this.opts.mode === 'wait' ? 2 : this.barBeats;
    this.beat = this.start - lead;
    this.scheduledTo = this.beat;
    // premier clic aligné sur la grille de la mesure
    const rel = this.beat - this.pickup;
    this.nextTick = this.pickup + Math.ceil(rel / this.tickBeats - EPS) * this.tickBeats;
    this.finished = false;
    this.waiting = false;
    this.fx = [];
    this.autoHeld.clear();
    this.keyJudge.clear();
    this.updateExpected();
  }

  play(now = performance.now()) {
    if (this.finished) this.reset();
    this.playing = true;
    this.lastFrame = now;
    if (!this.startedAt) this.startedAt = now;
    this.onChange?.();
  }

  pause() {
    this.playing = false;
    piano.allOff();
    this.autoHeld.clear();
    this.scheduledTo = this.beat;
    this.onChange?.();
  }

  restart(now = performance.now()) {
    piano.allOff();
    this.reset();
    this.startedAt = now;
    this.play(now);
  }

  /** déplacement manuel (glisser sur la frise) */
  seek(beat: number) {
    piano.allOff();
    this.autoHeld.clear();
    this.beat = Math.max(this.start - this.barBeats, Math.min(this.end, beat));
    this.scheduledTo = this.beat;
    const rel = this.beat - this.pickup;
    this.nextTick = this.pickup + Math.ceil(rel / this.tickBeats - EPS) * this.tickBeats;
    // remet en attente les notes à venir
    for (const n of this.notes) if (n.active && n.time >= this.beat - EPS) { n.state = 'pending'; n.delta = undefined; }
    this.gi = this.groups.findIndex((g) => g.time >= this.beat - EPS);
    if (this.gi < 0) this.gi = this.groups.length;
    for (let i = this.gi; i < this.groups.length; i++) this.groups[i].done = false;
    this.pressedSinceArm.clear();
    this.updateExpected();
    this.onChange?.();
  }

  get currentGroup(): Group | undefined {
    return this.opts.mode === 'wait' ? this.groups[this.gi] : undefined;
  }

  get progress() {
    return Math.max(0, Math.min(1, (this.beat - this.start) / Math.max(1e-3, this.end - this.start)));
  }

  /** notes que l'élève doit jouer maintenant (surbrillance + aide à la détection micro) */
  expectedNow(): number[] {
    if (this.opts.mode === 'wait') {
      const g = this.groups[this.gi];
      const next = this.groups[this.gi + 1];
      return [...(g?.midis ?? []), ...(next && g && next.time - g.time < 1 ? next.midis : [])];
    }
    if (this.opts.mode === 'listen') return [];
    const win = 0.6 * this.bps;
    return this.notes.filter((n) => n.active && n.state === 'pending' && Math.abs(n.time - this.beat) < win).map((n) => n.midi);
  }

  private updateExpected() {
    if (this.opts.micMode) micInput.setExpected(this.expectedNow());
  }

  /** au micro, une « fausse note » à l'octave / à la douzième d'une note attendue ou qui sonne est
   * presque toujours un harmonique mal interprété : on ne la compte pas comme une erreur */
  private likelyHarmonic(midi: number): boolean {
    const near = new Set<number>(this.expectedNow());
    for (const [m] of this.keyJudge) near.add(m);
    for (const m of this.autoHeld.keys()) near.add(m);
    for (const n of near) {
      const d = midi - n;
      if (d === 12 || d === 19 || d === 24 || d === -12) return true;
    }
    return false;
  }

  private eventBeat(e: NoteEvent, now: number) {
    if (!this.playing || this.waiting) return this.beat;
    const t = e.time - (this.opts.latencyMs ?? 0);
    return this.beat - ((now - t) / 1000) * this.bps;
  }

  handleInput(e: NoteEvent, now = performance.now()) {
    if (e.type === 'off') {
      this.keyJudge.delete(e.midi);
      return;
    }
    if (this.finished || this.opts.mode === 'listen') return;
    if (this.opts.mode === 'wait') return this.handleWait(e);
    if (!this.playing) return;
    const b = this.eventBeat(e, now);
    const winSec = this.opts.micMode ? 0.22 : 0.18;
    const perfSec = this.opts.micMode ? 0.09 : 0.07;
    let best: GameNote | null = null;
    let bestD = Infinity;
    for (const n of this.notes) {
      if (!n.active || n.state !== 'pending' || n.midi !== e.midi) continue;
      const d = (b - n.time) / this.bps;
      if (Math.abs(d) <= winSec && Math.abs(d) < Math.abs(bestD)) {
        best = n;
        bestD = d;
      }
      if (n.time > b + 2 * this.bps) break;
    }
    if (best) {
      best.delta = Math.round(bestD * 1000);
      const perfect = Math.abs(bestD) <= perfSec;
      best.state = perfect ? 'perfect' : 'good';
      if (perfect) this.stats.perfect++;
      else {
        this.stats.good++;
        if (bestD < 0) this.stats.early++;
        else this.stats.late++;
      }
      this.stats.combo++;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.stats.combo);
      this.keyJudge.set(e.midi, 'ok');
      this.fx.push({ midi: e.midi, at: now, kind: perfect ? 'perfect' : 'good' });
    } else {
      // micro : note jouée par l'accompagnement, ou probable harmonique d'une note juste → on l'ignore
      if (this.opts.micMode && (this.autoHeld.has(e.midi) || this.likelyHarmonic(e.midi))) return;
      this.stats.wrong++;
      this.stats.combo = 0;
      this.keyJudge.set(e.midi, 'wrong');
      this.fx.push({ midi: e.midi, at: now, kind: 'wrong' });
    }
    this.updateExpected();
    this.onChange?.();
  }

  private handleWait(e: NoteEvent) {
    const g = this.groups[this.gi];
    if (!g) return;
    if (g.midis.has(e.midi)) {
      this.pressedSinceArm.add(e.midi);
      this.keyJudge.set(e.midi, 'ok');
      this.fx.push({ midi: e.midi, at: performance.now(), kind: 'perfect' });
      if ([...g.midis].every((m) => this.pressedSinceArm.has(m))) this.completeGroup();
    } else {
      if (this.opts.micMode && (this.autoHeld.has(e.midi) || this.likelyHarmonic(e.midi))) return;
      // note de l'accord suivant jouée un peu tôt : tolérée
      const next = this.groups[this.gi + 1];
      if (next && next.midis.has(e.midi) && next.time - g.time <= 0.5) return;
      this.stats.wrong++;
      this.stats.combo = 0;
      this.wrongInGroup = true;
      this.keyJudge.set(e.midi, 'wrong');
      this.fx.push({ midi: e.midi, at: performance.now(), kind: 'wrong' });
      this.onChange?.();
    }
  }

  private completeGroup() {
    const g = this.groups[this.gi];
    g.done = true;
    const st: NoteState = this.wrongInGroup ? 'good' : 'perfect';
    for (const n of g.notes) {
      n.state = st;
      if (st === 'perfect') this.stats.perfect++;
      else this.stats.good++;
    }
    if (st === 'perfect') {
      this.stats.combo += g.notes.length;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.stats.combo);
    }
    this.gi++;
    this.pressedSinceArm.clear();
    this.wrongInGroup = false;
    if (this.waiting) {
      this.waiting = false;
      this.lastFrame = performance.now();
    }
    this.updateExpected();
    this.onChange?.();
  }

  update(now: number) {
    if (!this.playing || this.finished) {
      this.lastFrame = now;
      this.expireFx(now);
      return;
    }
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    let target = this.beat + dt * this.bps;

    // mode Apprendre : on s'arrête sur l'accord attendu
    const g = this.currentGroup;
    if (g && target >= g.time) {
      target = g.time;
      if (!this.waiting) {
        this.waiting = true;
        this.onChange?.();
      }
    }
    this.schedule(target, now);
    this.beat = target;

    // mode Jouer : notes manquées
    if (this.opts.mode === 'play') {
      const winBeats = (this.opts.micMode ? 0.22 : 0.18) * this.bps;
      let changed = false;
      for (const n of this.notes) {
        if (n.time > this.beat) break;
        if (n.active && n.state === 'pending' && this.beat - n.time > winBeats) {
          n.state = 'missed';
          this.stats.missed++;
          this.stats.combo = 0;
          changed = true;
        }
      }
      if (changed) this.onChange?.();
      this.updateExpected();
    }

    // notes auto terminées
    for (const [m, a] of this.autoHeld) if (a.until <= this.beat) this.autoHeld.delete(m);
    this.expireFx(now);

    if (this.beat >= this.end + 0.5 && (!g || this.gi >= this.groups.length)) this.finish(now);
  }

  private expireFx(now: number) {
    if (this.fx.length && now - this.fx[0].at > 600) this.fx = this.fx.filter((f) => now - f.at < 600);
  }

  /** programme les sons (accompagnement, métronome) avec un peu d'avance pour la régularité */
  private schedule(target: number, _now: number) {
    const look = Math.min(target + 0.08 * this.bps, this.currentGroup ? this.currentGroup.time - EPS : Infinity);
    const from = this.scheduledTo;
    if (look <= from) return;
    const bps = this.bps;
    for (const n of this.notes) {
      if (n.time < from - EPS) continue;
      if (n.time >= look) break;
      const delay = (n.time - this.beat) / bps;
      if (!n.active && (this.opts.accompaniment || this.opts.mode === 'listen')) {
        const durSec = n.dur / bps;
        piano.play(n.midi, durSec * 0.95, 75, delay);
        this.autoHeld.set(n.midi, { hand: n.hand, until: n.time + n.dur });
        if (this.opts.micMode) micInput.suppress(n.midi, (delay + durSec) * 1000 + 300);
      }
    }
    if (this.opts.metronome || this.beat < this.start) {
      while (this.nextTick < look) {
        if (this.nextTick >= from - EPS && this.nextTick <= this.end) {
          const rel = this.nextTick - this.pickup;
          const accent = Math.abs(rel / this.barBeats - Math.round(rel / this.barBeats)) < 1e-3;
          if (this.opts.metronome || (this.opts.mode !== 'wait' && this.nextTick < this.start)) piano.tick(accent, (this.nextTick - this.beat) / bps);
        }
        this.nextTick += this.tickBeats;
      }
    } else {
      while (this.nextTick < look) this.nextTick += this.tickBeats;
    }
    this.scheduledTo = look;
  }

  private finish(now: number) {
    if (this.opts.loop && this.opts.mode !== 'listen') {
      this.passes++;
      this.reset();
      this.lastFrame = now;
      this.onChange?.();
      return;
    }
    this.finished = true;
    this.playing = false;
    this.waiting = false;
    const r = this.result(now);
    this.onChange?.();
    this.onFinish?.(r);
  }

  accuracy(): number {
    const s = this.stats;
    // en cours de partie : sur les notes déjà jouées ; à la fin : sur tout le morceau
    const denom = this.finished ? s.total : s.perfect + s.good + s.missed;
    if (denom === 0) return s.wrong > 0 ? 0 : 100;
    const wrongW = this.opts.micMode ? 0.1 : 0.25;
    const raw = (s.perfect + (this.opts.mode === 'wait' ? 0.7 : 0.75) * s.good - wrongW * s.wrong) / denom;
    return Math.max(0, Math.min(100, Math.round(raw * 100)));
  }

  result(now = performance.now()): Result {
    const accuracy = this.accuracy();
    return {
      ...this.stats,
      accuracy,
      stars: this.opts.mode === 'listen' ? 0 : starsFor(accuracy),
      mode: this.opts.mode,
      durationSec: Math.round((now - this.startedAt) / 1000),
    };
  }

  /** mesures pour l'affichage (barres) */
  barLines(from: number, to: number): number[] {
    const out: number[] = [];
    const k0 = Math.ceil((from - this.pickup) / this.barBeats);
    for (let k = k0; ; k++) {
      const b = this.pickup + k * this.barBeats;
      if (b > to) break;
      if (b >= 0) out.push(b);
    }
    return out;
  }

  measureOf(beat: number) {
    return Math.floor((beat - this.pickup) / this.barBeats + EPS) + (this.pickup > 0 ? 2 : 1);
  }
}
