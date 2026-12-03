import { LOOKAHEAD, LOOKBEHIND, NB, OnsetDetector, SR, Tuner, features, noveltyRatio, predict } from './noteNet';

export interface NoteEventOut {
  type: 'on' | 'off';
  midi: number;
  /** horodatage (ms, même base que les blocs fournis) du début réel de la note */
  time: number;
  velocity: number;
  prob?: number;
}

const RING = 1 << 16; // ≈ 1,4 s à 48 kHz
const ON_N = 1024;
const ON_HOP = 256;
const TU_N = 16384;
const TU_HOP = 4800;
const OFF_HOP = 2048;
const DEDUP_MS = 80;

interface Active {
  midi: number;
  onAbs: number;
  ref: number;
  checks: number;
}

/**
 * Transcription en flux continu : on pousse des blocs audio (n'importe quelle fréquence
 * d'échantillonnage, rééchantillonnés en interne à 48 kHz), on récupère des événements de notes.
 */
export class MicTranscriber {
  readonly inRate: number;
  private ring = new Float32Array(RING);
  private pos = 0; // nombre total d'échantillons (48 kHz) écrits
  private lastMs = 0; // horodatage du dernier échantillon
  private frac = 0; // position fractionnaire du rééchantillonneur
  private prev = 0;
  private onset = new OnsetDetector();
  readonly tuner = new Tuner();
  private sinceOn = 0;
  private sinceTu = 0;
  private sinceOff = 0;
  private pending: number[] = []; // positions absolues des attaques à analyser
  private lastOn = new Map<number, number>();
  private active = new Map<number, Active>();
  private expected = new Set<number>();
  private tmpOn = new Float32Array(ON_N);
  private tmpTu = new Float32Array(TU_N);
  /** seuil de probabilité (notes non attendues) */
  threshold = 0.77;
  /** facteur appliqué au seuil pour les notes attendues par l'exercice */
  expectedFactor = 0.55;
  level = 0;
  /** dernières probabilités calculées (pour l'affichage de diagnostic) */
  lastProbs: Float32Array | null = null;
  analyses = 0;

  constructor(inRate = SR) {
    this.inRate = inRate;
  }

  setSensitivity(s: number) {
    this.threshold = Math.max(0.3, Math.min(0.97, 0.95 - 0.3 * s));
  }

  setExpected(notes: Iterable<number>) {
    this.expected = new Set(notes);
  }

  get tuningCents() {
    return this.tuner.cents;
  }

  get activeNotes(): number[] {
    return [...this.active.keys()].sort((a, b) => a - b);
  }

  private timeOf(abs: number) {
    return this.lastMs - ((this.pos - 1 - abs) / SR) * 1000;
  }

  private copy(fromAbs: number, out: Float32Array) {
    for (let i = 0; i < out.length; i++) {
      const a = fromAbs + i;
      out[i] = a >= 0 && a < this.pos && a > this.pos - RING ? this.ring[a & (RING - 1)] : 0;
    }
  }

  /** @param endMs horodatage du dernier échantillon du bloc */
  push(block: Float32Array, endMs: number): NoteEventOut[] {
    const out: NoteEventOut[] = [];
    let e = 0;
    for (const v of block) e += v * v;
    this.level = this.level * 0.6 + Math.sqrt(e / Math.max(1, block.length)) * 0.4;

    // rééchantillonnage linéaire vers 48 kHz
    const ratio = this.inRate / SR;
    const blockStartMs = endMs - ((block.length - 1) / this.inRate) * 1000;
    if (ratio === 1) {
      for (let i = 0; i < block.length; i++) this.write(block[i], blockStartMs + (i / SR) * 1000, out);
    } else {
      let p = this.frac;
      while (p < block.length) {
        const k = Math.floor(p);
        const f = p - k;
        const a = k === 0 ? (f >= 0 ? block[0] : this.prev) : block[k - 1 + (f > 0 ? 1 : 0)];
        const v = k + 1 < block.length ? block[k] * (1 - f) + block[k + 1] * f : block[k] * (1 - f) + a * 0;
        this.write(v, blockStartMs + (p / this.inRate) * 1000, out);
        p += ratio;
      }
      this.frac = p - block.length;
      this.prev = block[block.length - 1];
    }
    return out;
  }

  private write(v: number, ms: number, out: NoteEventOut[]) {
    this.ring[this.pos & (RING - 1)] = v;
    this.pos++;
    this.lastMs = ms;
    if (++this.sinceOn >= ON_HOP && this.pos >= ON_N) {
      this.sinceOn = 0;
      this.copy(this.pos - ON_N, this.tmpOn);
      const t = this.onset.process(this.tmpOn);
      if (t >= 0) {
        // trame t : fin de fenêtre à (t*hop + N) échantillons depuis le début de l'analyse
        const abs = Math.round(OnsetDetector.frameTime(t) * SR) + this.onsetBase;
        this.pending.push(abs);
      }
    }
    if (++this.sinceTu >= TU_HOP && this.pos >= TU_N) {
      this.sinceTu = 0;
      this.copy(this.pos - TU_N, this.tmpTu);
      this.tuner.update(this.tmpTu);
    }
    while (this.pending.length && this.pos >= this.pending[0] + LOOKAHEAD) {
      this.analyse(this.pending.shift()!, out);
    }
    if (this.held.length) this.flush(out, false);
    if (++this.sinceOff >= OFF_HOP) {
      this.sinceOff = 0;
      this.checkReleases(out);
    }
  }

  /** position absolue correspondant à la trame 0 du détecteur d'attaques */
  private onsetBase = 0;

  private seg: Float32Array | null = null;
  /** décisions en attente : une attaque voisine (< 80 ms) peut encore donner une meilleure date */
  private held: { abs: number; notes: { midi: number; prob: number; nov: number }[] }[] = [];

  private analyse(abs: number, out: NoteEventOut[]) {
    const len = LOOKBEHIND + LOOKAHEAD;
    if (!this.seg) this.seg = new Float32Array(len);
    this.copy(abs - LOOKBEHIND, this.seg);
    const refs: number[] = [];
    const chans = features(this.seg, LOOKBEHIND, this.tuner.cents, refs);
    // attaque sans énergie nouvelle (battement, bruit) : inutile de solliciter le réseau
    if (noveltyRatio(chans) < 0.012) {
      this.held.push({ abs, notes: [] });
      this.flush(out, false);
      return;
    }
    const p = predict(chans);
    this.lastProbs = p;
    this.analyses++;
    const notes: { midi: number; prob: number; nov: number }[] = [];
    for (let m = 0; m < 88; m++) {
      const midi = m + 21;
      const thr = this.expected.has(midi) ? this.threshold * this.expectedFactor : this.threshold;
      if (p[m] < thr) continue;
      // « nouveauté » : énergie réellement apparue autour de la note (canal différence, non normalisé)
      const c = 3 * (midi - 20);
      let nov = 0;
      [0, 3].forEach((k, r) => {
        const v = Math.max(chans[k][c - 1] ?? 0, chans[k][c] ?? 0, chans[k][c + 1] ?? 0);
        nov += (Math.expm1(v) * refs[r]) / 10;
      });
      notes.push({ midi, prob: p[m], nov });
    }
    this.held.push({ abs, notes });
    this.flush(out, false);
  }

  /** publie les décisions dont aucune attaque voisine ne peut plus être meilleure */
  private flush(out: NoteEventOut[], force: boolean) {
    const win = Math.round((DEDUP_MS / 1000) * SR);
    while (this.held.length) {
      const h = this.held[0];
      // les attaques proches sont détectées bien avant la fin de l'analyse (≈ 180 ms) :
      // si aucune n'attend d'être analysée, la décision est définitive
      const nextPending = this.pending.length ? this.pending[0] : Infinity;
      const ready = force || nextPending > h.abs + win;
      if (!ready) return;
      this.held.shift();
      for (const n of h.notes) {
        // une attaque voisine déjà analysée voit-elle mieux cette note ?
        const rival = this.held.find((o) => o.abs - h.abs <= win && o.notes.some((x) => x.midi === n.midi && x.nov > n.nov));
        if (rival) continue;
        for (const o of this.held) if (o.abs - h.abs <= win) o.notes = o.notes.filter((x) => x.midi !== n.midi);
        this.emitOn(n.midi, h.abs, n.prob, n.nov, out);
      }
    }
  }

  private emitOn(midi: number, abs: number, prob: number, nov: number, out: NoteEventOut[]) {
    const t = this.timeOf(abs);
    const last = this.lastOn.get(midi);
    if (last !== undefined && t - last < DEDUP_MS) return;
    this.lastOn.set(midi, t);
    if (this.active.has(midi)) out.push({ type: 'off', midi, time: t - 1, velocity: 0 });
    out.push({ type: 'on', midi, time: t, velocity: Math.max(30, Math.min(127, Math.round(60 + 12 * Math.log10(nov + 1e-6)))), prob });
    this.active.set(midi, { midi, onAbs: abs, ref: 0, checks: 0 });
  }

  private relSpec = new Float32Array(4096);
  private relWin: Float32Array | null = null;
  private checkReleases(out: NoteEventOut[]) {
    if (this.active.size === 0) return;
    // énergie autour du fondamental et des 2 premiers harmoniques de chaque note tenue
    const n = 4096;
    if (!this.relWin) {
      this.relWin = new Float32Array(n);
      for (let i = 0; i < n; i++) this.relWin[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    }
    this.copy(this.pos - n, this.relSpec);
    for (const [midi, a] of this.active) {
      const age = (this.pos - a.onAbs) / SR;
      if (age < 0.12) continue;
      const f0 = 440 * Math.pow(2, (midi - 69 + this.tuner.cents / 100) / 12);
      let e = 0;
      for (const h of [1, 2, 3]) e += goertzel(this.relSpec, this.relWin, (h * f0) / SR) / h;
      a.checks++;
      if (a.checks === 1) a.ref = e;
      else a.ref = Math.max(a.ref, e);
      if (e < a.ref * 0.12 || age > 8) {
        this.active.delete(midi);
        out.push({ type: 'off', midi, time: this.timeOf(this.pos - 1), velocity: 0 });
      }
    }
  }

  reset(): NoteEventOut[] {
    const out = [...this.active.keys()].map((midi) => ({ type: 'off' as const, midi, time: this.lastMs, velocity: 0 }));
    this.active.clear();
    return out;
  }
}

/** amplitude d'une fréquence (algorithme de Goertzel) sur un bloc fenêtré */
function goertzel(x: Float32Array, w: Float32Array, fNorm: number) {
  const coeff = 2 * Math.cos(2 * Math.PI * fNorm);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const s = x[i] * w[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2));
}

export { NB };
