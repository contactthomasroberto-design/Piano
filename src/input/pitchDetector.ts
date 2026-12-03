import { FFT } from './fft';

/**
 * Détection polyphonique de notes de piano à partir du micro.
 *
 * Principe (inspiré de Klapuri, 2006) :
 *  1. Spectre d'amplitude sur une fenêtre longue (≈170 ms, zéro-paddée) pour séparer les demi-tons graves.
 *  2. « Blanchiment » spectral : on retire l'enveloppe lissée pour ne garder que les pics.
 *  3. Saillance de chaque note = somme pondérée des pics trouvés à ses harmoniques
 *     (avec l'inharmonicité propre aux cordes de piano).
 *  4. Estimation itérative : on prend la note la plus saillante, on retire ses harmoniques
 *     du spectre (avec un critère de lissage pour ne pas effacer une octave jouée en même temps),
 *     et on recommence.
 *  5. Les notes attendues par l'exercice reçoivent un léger bonus (comme Simply Piano, qui sait
 *     ce que l'élève est censé jouer).
 *  6. Un détecteur d'attaques sur fenêtre courte date précisément le début de chaque note et
 *     permet de repérer les notes répétées.
 */

export interface DetectorOptions {
  sampleRate: number;
  windowSize?: number; // nombre d'échantillons analysés
  minMidi?: number;
  maxMidi?: number;
  maxPolyphony?: number;
  /** 0..1 — plus haut = plus sensible */
  sensitivity?: number;
}

export interface FrameResult {
  detected: number[];
  salience: Float32Array; // par note (index midi - minMidi), après itérations (valeur initiale)
  rms: number;
  onset: boolean;
}

const INHARMONICITY = 0.0004;
const INIT_FRAMES = 12;

export class PolyPitchDetector {
  readonly sampleRate: number;
  readonly windowSize: number;
  readonly minMidi: number;
  readonly maxMidi: number;
  maxPolyphony: number;
  sensitivity: number;

  private fft: FFT;
  private fftSize: number;
  private win: Float32Array;
  private buf: Float32Array;
  private mag: Float32Array;
  private white: Float32Array;
  private prefix: Float64Array;
  private noise: Float32Array; // niveau de bruit de saillance par note
  private noiseInit = 0;
  private calibrating = 0;
  private calibAcc: Float32Array | null = null;
  private calibFrames = 0;
  private calibRms = 0;
  private sal: Float32Array;
  private partials: Float32Array; // [note][h]
  private H = 10;
  private expected = new Set<number>();

  // attaques
  private rmsHist: number[] = [];
  private wasRising = false;
  private recent: Float32Array = new Float32Array(0);
  noiseRms = 1e-5;

  constructor(opts: DetectorOptions) {
    this.sampleRate = opts.sampleRate;
    this.windowSize = opts.windowSize ?? (opts.sampleRate > 50000 ? 16384 : 8192);
    this.minMidi = opts.minMidi ?? 36;
    this.maxMidi = opts.maxMidi ?? 96;
    this.maxPolyphony = opts.maxPolyphony ?? 6;
    this.sensitivity = opts.sensitivity ?? 0.6;
    this.fftSize = this.windowSize * 2;
    this.fft = new FFT(this.fftSize);
    this.win = new Float32Array(this.windowSize);
    for (let i = 0; i < this.windowSize; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (this.windowSize - 1));
    this.buf = new Float32Array(this.windowSize);
    this.mag = new Float32Array(this.fftSize / 2);
    this.white = new Float32Array(this.fftSize / 2);
    this.prefix = new Float64Array(this.fftSize / 2 + 1);
    const n = this.maxMidi - this.minMidi + 1;
    this.noise = new Float32Array(n);
    this.sal = new Float32Array(n);
    this.partials = new Float32Array(n * this.H);
    this.recent = new Float32Array(n);
  }

  setExpected(notes: Iterable<number>) {
    this.expected = new Set(notes);
  }

  /** Mesure le bruit ambiant pendant ~`frames` trames (à appeler en silence). */
  startCalibration(frames = 90) {
    this.calibrating = frames;
    this.calibFrames = 0;
    this.calibRms = 0;
    this.calibAcc = new Float32Array(this.noise.length);
  }

  get isCalibrating() {
    return this.calibrating > 0;
  }

  getNoiseProfile(): number[] {
    return Array.from(this.noise);
  }

  setNoiseProfile(p: number[] | undefined, rms?: number) {
    if (!p || p.length !== this.noise.length) return;
    this.noise.set(p);
    this.noiseInit = 999;
    if (rms) this.noiseRms = rms;
  }

  private binOf(f: number) {
    return (f * this.fftSize) / this.sampleRate;
  }

  /** valeur max du spectre blanchi autour de la fréquence f (tolérance relative tol) */
  private peak(spec: Float32Array, f: number, tol: number): number {
    const lo = Math.max(1, Math.floor(this.binOf(f * (1 - tol))));
    const hi = Math.min(spec.length - 2, Math.ceil(this.binOf(f * (1 + tol))));
    let m = 0;
    for (let b = lo; b <= hi; b++) if (spec[b] > m) m = spec[b];
    return m;
  }

  private computeSalience(spec: Float32Array, exclude: Set<number>) {
    const { H } = this;
    const nyq = Math.min(this.sampleRate / 2 - 200, 7000);
    for (let i = 0; i < this.sal.length; i++) {
      const midi = this.minMidi + i;
      if (exclude.has(midi)) {
        this.sal[i] = 0;
        continue;
      }
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      let s = 0;
      for (let h = 1; h <= H; h++) {
        const fh = h * f0 * Math.sqrt(1 + INHARMONICITY * h * h);
        if (fh > nyq) {
          this.partials[i * H + h - 1] = 0;
          continue;
        }
        // tolérance : ±0.35 demi-ton au fondamental, un peu plus haut dans le spectre
        const tol = 0.02 + 0.002 * h;
        const p = this.peak(spec, fh, tol);
        this.partials[i * H + h - 1] = p;
        const w = (f0 + 52) / (h * f0 + 320);
        s += w * p;
      }
      this.sal[i] = s;
    }
  }

  private subtract(spec: Float32Array, i: number) {
    const { H } = this;
    const midi = this.minMidi + i;
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    for (let h = 1; h <= H; h++) {
      const p = this.partials[i * H + h - 1];
      if (p <= 0) continue;
      const prev = h > 1 ? this.partials[i * H + h - 2] : p;
      const next = h < H ? this.partials[i * H + h] : p;
      // lissage spectral : un partiel anormalement fort appartient sans doute aussi à une autre note
      const smooth = (prev + p + next) / 3;
      const amount = Math.min(p, Math.max(smooth, p * (h === 1 ? 1 : 0)));
      const fh = h * f0 * Math.sqrt(1 + INHARMONICITY * h * h);
      const tol = 0.025 + 0.002 * h;
      const lo = Math.max(1, Math.floor(this.binOf(fh * (1 - tol))));
      const hi = Math.min(spec.length - 2, Math.ceil(this.binOf(fh * (1 + tol))));
      for (let b = lo; b <= hi; b++) spec[b] = Math.max(0, spec[b] - amount);
    }
  }

  /** `samples` : au moins windowSize échantillons, les plus récents à la fin. */
  process(samples: Float32Array): FrameResult {
    const N = this.windowSize;
    const off = samples.length - N;
    for (let i = 0; i < N; i++) this.buf[i] = (samples[off + i] ?? 0) * this.win[i];

    // --- énergie courte pour les attaques (≈10 ms)
    const shortN = Math.round(this.sampleRate * 0.012);
    let e = 0;
    for (let i = samples.length - shortN; i < samples.length; i++) e += samples[i] * samples[i];
    const rms = Math.sqrt(e / shortN);
    this.rmsHist.push(rms);
    if (this.rmsHist.length > 8) this.rmsHist.shift();
    const prev = this.rmsHist.slice(0, -1);
    const recentMin = Math.min(...prev, Infinity);
    const recentMax = Math.max(...prev.slice(-4), 0);
    // vraie attaque : l'énergie dépasse nettement tout ce qui précède (pas un simple battement)
    const rising = this.rmsHist.length > 2 && rms > recentMin * 1.6 && rms > recentMax * 1.25 && rms > this.noiseRms * 5;
    // front montant uniquement (une attaque = un seul événement)
    const onset = rising && !this.wasRising;
    this.wasRising = rising;

    // --- spectre
    this.fft.magnitude(this.buf, this.mag);
    const mag = this.mag;
    const M = mag.length;
    // blanchiment : enveloppe = moyenne glissante (fenêtre proportionnelle à la fréquence)
    this.prefix[0] = 0;
    for (let k = 0; k < M; k++) this.prefix[k + 1] = this.prefix[k] + mag[k];
    for (let k = 0; k < M; k++) {
      const w = Math.max(8, Math.round(k * 0.06));
      const lo = Math.max(0, k - w);
      const hi = Math.min(M, k + w + 1);
      const mean = (this.prefix[hi] - this.prefix[lo]) / (hi - lo);
      this.white[k] = Math.max(0, mag[k] - 1.4 * mean);
    }

    const spec = this.white;
    const exclude = new Set<number>();
    this.computeSalience(spec, exclude);
    const initial = Float32Array.from(this.sal);

    // silence numérique (flux pas encore démarré, micro coupé) : rien à analyser
    if (rms < 1e-6) return { detected: [], salience: initial, rms, onset: false };

    // --- calibrage : moyenne du bruit ambiant
    if (this.calibrating > 0 && this.calibAcc) {
      for (let i = 0; i < initial.length; i++) this.calibAcc[i] += initial[i];
      this.calibFrames++;
      this.calibrating--;
      this.calibRms += rms;
      if (this.calibrating === 0) {
        for (let i = 0; i < initial.length; i++) this.noise[i] = Math.max(this.calibAcc[i] / this.calibFrames, 1e-4);
        this.noiseRms = Math.max(this.calibRms / this.calibFrames, 1e-5);
        this.noiseInit = 999;
      }
      return { detected: [], salience: initial, rms, onset: false };
    }
    // --- premières trames : moyenne rapide du bruit, sans détection
    // (on s'arrête dès qu'une attaque survient pour ne pas apprendre une note comme du bruit)
    if (this.noiseInit < INIT_FRAMES && !(this.noiseInit > 3 && onset)) {
      const a = 1 / (this.noiseInit + 1);
      for (let i = 0; i < initial.length; i++) this.noise[i] = Math.max(1e-4, this.noise[i] * (1 - a) + initial[i] * a);
      this.noiseRms = Math.max(1e-5, this.noiseRms * (1 - a) + rms * a);
      this.noiseInit++;
      return { detected: [], salience: initial, rms, onset: false };
    }
    if (this.noiseInit < INIT_FRAMES) this.noiseInit = INIT_FRAMES;

    // seuils
    const sensFactor = 2.5 + (1 - this.sensitivity) * 8; // 2.5 (très sensible) .. 10.5 × bruit moyen
    const thr = (i: number) => Math.max(this.noise[i] * sensFactor, 1e-3);

    // --- estimation itérative
    const detected: number[] = [];
    const detSal: number[] = [];
    let firstS = 0;
    const residual = spec;
    let rejected = 0;
    // porte de bruit : rien à chercher si le signal n'émerge pas du bruit ambiant
    const gate = rms > this.noiseRms * 2.5;
    for (let it = 0; gate && it < this.maxPolyphony + 4 && detected.length < this.maxPolyphony; it++) {
      if (it > 0) this.computeSalience(residual, exclude);
      let best = -1;
      let bestScore = 0;
      for (let i = 0; i < this.sal.length; i++) {
        const boost = this.expected.has(this.minMidi + i) ? 1.35 : 1;
        const sc = this.sal[i] * boost;
        if (sc > bestScore) {
          bestScore = sc;
          best = i;
        }
      }
      if (best < 0) break;
      const midi = this.minMidi + best;
      const s = this.sal[best];
      const isExp = this.expected.has(midi);
      if (detected.length === 0) firstS = s;
      const relMin = isExp ? 0.08 : 0.16;
      if (s < thr(best) * (isExp ? 0.6 : 1) || s < firstS * relMin) break;

      // le fondamental (ou l'octave pour les graves) doit exister
      const H = this.H;
      let pmax = 0;
      for (let h = 0; h < H; h++) pmax = Math.max(pmax, this.partials[best * H + h]);
      const p1 = this.partials[best * H];
      const p2 = this.partials[best * H + 1];
      const okFund = midi < 48 ? Math.max(p1, p2) >= 0.15 * pmax : p1 >= 0.12 * pmax;
      // et au moins deux partiels significatifs (un pic isolé est rarement une note de piano)
      let count = 0;
      for (let h = 0; h < H; h++) if (this.partials[best * H + h] > 0.08 * pmax) count++;
      if (!okFund || (count < 2 && midi < 84)) {
        exclude.add(midi);
        if (++rejected > 6) break;
        continue;
      }
      // harmonique résiduelle d'une note déjà trouvée (octave, quinte+octave…) ou bavure d'un demi-ton voisin ?
      let shadow = false;
      for (let k = 0; k < detected.length; k++) {
        const d = detected[k];
        const iv = midi - d;
        const ratio = s / detSal[k];
        if ((iv === 12 || iv === 24 || iv === 36) && ratio < (isExp ? 0.12 : 0.35)) shadow = true;
        if ((iv === 19 || iv === 28 || iv === 31 || iv === 34) && ratio < (isExp ? 0.15 : 0.45)) shadow = true;
        if (Math.abs(iv) === 1 && ratio < (isExp ? 0.15 : 0.3)) shadow = true;
      }
      // idem vis-à-vis des notes qui résonnaient juste avant (queue de son)
      for (let k = 0; k < this.recent.length && !shadow; k++) {
        const r = this.recent[k];
        if (r <= 0) continue;
        const d = this.minMidi + k;
        const iv = midi - d;
        if ([12, 19, 24, 28, 31].includes(iv) && !isExp && s < r * 0.35) shadow = true;
      }
      if (shadow) {
        exclude.add(midi);
        if (++rejected > 6) break;
        continue;
      }
      detected.push(midi);
      detSal.push(s);
      exclude.add(midi);
      this.subtract(residual, best);
    }

    for (let i = 0; i < this.recent.length; i++) this.recent[i] *= 0.9;
    detected.forEach((m, k) => {
      const i = m - this.minMidi;
      this.recent[i] = Math.max(this.recent[i], detSal[k]);
    });

    // suivi lent du bruit ambiant : pendant les silences, ou quand rien n'est reconnu
    const rate = !gate ? 0.03 : detected.length === 0 && !onset ? 0.004 : 0;
    if (rate > 0) {
      for (let i = 0; i < initial.length; i++) this.noise[i] = Math.max(1e-4, this.noise[i] * (1 - rate) + initial[i] * rate);
      this.noiseRms = Math.max(1e-5, this.noiseRms * (1 - rate) + rms * rate);
    }

    return { detected: detected.sort((a, b) => a - b), salience: initial, rms, onset };
  }
}

export interface TrackerEvent {
  type: 'on' | 'off';
  midi: number;
  /** horodatage estimé du début réel de la note (ms) */
  time: number;
  velocity: number;
}

/**
 * Transforme les détections trame par trame en événements note-on / note-off
 * (hystérésis, confirmation sur deux trames, détection des notes répétées).
 */
export class NoteTracker {
  private state = new Map<number, { on: boolean; seen: number; miss: number; onsetTime: number; lastSal: number; baseSal: number; peakSal: number; retrigWindow: number; offTime: number; offSal: number; lastDetSal: number }>();
  private lastOnset = -1e9;
  private expected = new Set<number>();
  /** latence d'analyse approximative (moitié de la fenêtre) en ms */
  latencyMs: number;
  /** délai après une attaque avant de valider de nouvelles notes (le transitoire contient surtout des harmoniques) */
  settleMs: number;

  constructor(latencyMs = 60, settleMs = 55) {
    this.latencyMs = latencyMs;
    this.settleMs = settleMs;
  }

  setExpected(notes: Iterable<number>) {
    this.expected = new Set(notes);
  }

  update(frame: FrameResult, now: number, minMidi: number): TrackerEvent[] {
    const out: TrackerEvent[] = [];
    if (frame.onset) this.lastOnset = now - 6;
    const det = new Set(frame.detected);
    const all = new Set<number>([...det, ...this.state.keys()]);
    for (const midi of all) {
      let s = this.state.get(midi);
      if (!s) {
        s = { on: false, seen: 0, miss: 0, onsetTime: 0, lastSal: 0, baseSal: 0, peakSal: 0, retrigWindow: 0, offTime: -1e9, offSal: 0, lastDetSal: 0 };
        this.state.set(midi, s);
      }
      const sal = frame.salience[midi - minMidi] ?? 0;
      const vel = Math.max(20, Math.min(127, Math.round(40 + frame.rms * 600)));
      if (det.has(midi)) {
        s.lastDetSal = sal;
        s.miss = 0;
        s.seen++;
        if (!s.on) {
          const need = this.expected.has(midi) ? 1 : 2;
          const settled = now - this.lastOnset >= this.settleMs;
          if (!settled) s.seen = 0;
          // une note qui vient de s'éteindre ne se rallume que si elle est vraiment rejouée
          const echo = now - s.offTime < 500 && sal < s.offSal * 2;
          if (settled && s.seen >= need && !echo) {
            s.on = true;
            const t = now - this.lastOnset < 300 ? this.lastOnset : now - this.latencyMs;
            s.onsetTime = t;
            s.baseSal = sal;
            s.peakSal = sal;
            s.retrigWindow = 0;
            out.push({ type: 'on', midi, time: t, velocity: vel });
          }
        } else {
          // note répétée : nouvelle attaque + forte hausse de saillance
          if (frame.onset && now - s.onsetTime > 90) {
            s.retrigWindow = now + 180;
            s.baseSal = Math.min(s.lastSal, sal);
          }
          s.peakSal = Math.max(s.peakSal, sal);
          if (s.retrigWindow > now && this.lastOnset > s.onsetTime + 60 && sal > s.baseSal * 1.5 && sal > s.peakSal * 0.4) {
            s.retrigWindow = 0;
            out.push({ type: 'off', midi, time: this.lastOnset - 1, velocity: 0 });
            out.push({ type: 'on', midi, time: this.lastOnset, velocity: vel });
            s.onsetTime = this.lastOnset;
            s.peakSal = sal;
          }
        }
      } else {
        s.seen = 0;
        s.miss++;
        if (s.on && s.miss >= 3) {
          s.on = false;
          s.offTime = now;
          s.offSal = s.lastDetSal;
          out.push({ type: 'off', midi, time: now, velocity: 0 });
        }
        if (!s.on && s.miss > 40) this.state.delete(midi);
      }
      s.lastSal = sal;
    }
    return out;
  }

  reset(now: number): TrackerEvent[] {
    const out: TrackerEvent[] = [];
    for (const [midi, s] of this.state) if (s.on) out.push({ type: 'off', midi, time: now, velocity: 0 });
    this.state.clear();
    return out;
  }
}
