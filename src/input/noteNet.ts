/**
 * Reconnaissance des notes de piano au micro — version 2.
 *
 * Chaîne de traitement (identique au code d'entraînement Python, voir bench/nn/) :
 *  1. Détecteur d'attaques très sensible (flux spectral logarithmique, fenêtre 1024, pas 256).
 *     Il ne rate presque aucune attaque mais propose aussi beaucoup de faux candidats.
 *  2. Pour chaque attaque candidate : spectres « avant » et « après » l'attaque, sur deux
 *     résolutions (4096 et 8192 échantillons), projetés sur une échelle logarithmique
 *     (3 cases par demi-ton) recalée sur l'accord réel du piano (estimé en continu).
 *     La différence après − avant isole les notes nouvellement frappées, même si d'autres
 *     résonnent encore (pédale, accords tenus).
 *  3. Un petit réseau convolutif (≈ 30 000 paramètres) entraîné sur des heures de musique
 *     synthétisée à partir d'échantillons de vrais pianos (avec réverbération, bruit,
 *     micro de téléphone, désaccord…) décide quelles notes viennent d'être jouées.
 *     L'empilement harmonique en entrée lui permet de raisonner sur les harmoniques
 *     (octaves, quintes) au lieu de les confondre avec de vraies notes.
 */
import { FFT } from './fft';
import { NET } from './noteNetWeights';

export const SR = 48000;
const BPS = 3;
const MIDI0 = 20;
const FMAX = 7600;
const A_DELAY = Math.round(0.01 * SR);
const B_GAP = Math.round(0.005 * SR);
const HARM = [0.5, 1, 2, 3, 4, 5, 6, 7, 8];
const HOFF = HARM.map((h) => Math.round(BPS * 12 * Math.log2(h)));

const midi2f = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function hann(n: number) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

export const NB = (() => {
  let k = 0;
  while (midi2f(MIDI0 + k / BPS) < FMAX) k++;
  return k;
})();

// ------------------------------------------------------------------ détecteur d'attaques
const ON_N = 1024;
const ON_HOP = 256;
const ON_K1 = Math.floor((8000 * ON_N) / SR); // bins 1..ON_K1-1

export class OnsetDetector {
  kappa = 1.1;
  delta = 0.003;
  alpha = 0.04;
  minGap = 0.03;
  private fft = new FFT(ON_N);
  private win = hann(ON_N);
  private mag = new Float32Array(ON_N / 2);
  private buf = new Float32Array(ON_N);
  private L: Float32Array[] = []; // 3 dernières trames log
  private P: Float32Array[] = []; // références filtrées
  private d: number[] = [];
  private mu = 0;
  private last = -1e9;
  private frame = 0;

  /** `frame` : les ON_N derniers échantillons ; renvoie l'index de trame d'une attaque validée (t-1) ou -1 */
  process(samples: Float32Array): number {
    for (let i = 0; i < ON_N; i++) this.buf[i] = samples[i] * this.win[i];
    this.fft.magnitude(this.buf, this.mag);
    const nb = ON_K1 - 1;
    const L = new Float32Array(nb);
    for (let k = 0; k < nb; k++) L[k] = Math.log1p((1e3 * this.mag[k + 1]) / (ON_N / 4));
    const P = new Float32Array(nb);
    for (let k = 0; k < nb; k++) {
      const a = L[(k - 1 + nb) % nb];
      const b = L[(k + 1) % nb];
      P[k] = Math.max(a, L[k], b);
    }
    let dt = 0;
    if (this.P.length >= 2) {
      const ref = this.P[this.P.length - 2];
      let s = 0;
      for (let k = 0; k < nb; k++) s += Math.max(0, L[k] - ref[k]);
      dt = s / nb;
    }
    this.L.push(L);
    this.P.push(P);
    if (this.P.length > 3) {
      this.L.shift();
      this.P.shift();
    }
    this.d.push(dt);
    if (this.d.length > 3) this.d.shift();
    const t = this.frame - 1; // trame évaluée (une trame d'anticipation)
    let hit = -1;
    if (this.frame >= 3) {
      const [dPrev, dCur, dNext] = this.d;
      if (dCur > dPrev && dCur >= dNext && dCur > this.mu * this.kappa + this.delta) {
        const tt = (t * ON_HOP + ON_N / 2) / SR - 0.006;
        if (tt - this.last >= this.minGap) {
          this.last = tt;
          hit = t;
        }
      }
      const cap = this.mu * 4 + this.delta * 2;
      this.mu = dCur < cap ? this.mu + (dCur - this.mu) * this.alpha : this.mu + (cap - this.mu) * this.alpha;
    }
    this.frame++;
    return hit;
  }

  static frameTime(t: number) {
    return (t * ON_HOP + ON_N / 2) / SR - 0.006;
  }
}

// ------------------------------------------------------------------ accordage
const TU_N = 16384;
export class Tuner {
  cents = 0;
  confidence = 0;
  private re = 0;
  private im = 0;
  private k = 0;
  private fft = new FFT(TU_N);
  private win = hann(TU_N);
  private mag = new Float32Array(TU_N / 2);
  private buf = new Float32Array(TU_N);

  update(seg: Float32Array) {
    for (let i = 0; i < TU_N; i++) this.buf[i] = seg[i] * this.win[i];
    this.fft.magnitude(this.buf, this.mag);
    const k0 = Math.floor((80 * TU_N) / SR);
    const k1 = Math.floor((1500 * TU_N) / SR);
    let mx = 0;
    for (let k = k0; k < k1; k++) if (this.mag[k] > mx) mx = this.mag[k];
    if (mx < (1e-4 * TU_N) / 4) return;
    const thr = mx * 0.1;
    let sum = 0;
    const peaks: [number, number][] = [];
    for (let k = k0 + 1; k < k1 - 1; k++) {
      const m = this.mag[k];
      if (m > this.mag[k - 1] && m >= this.mag[k + 1] && m > thr) {
        const la = Math.log(this.mag[k - 1] + 1e-12);
        const lb = Math.log(m + 1e-12);
        const lc = Math.log(this.mag[k + 1] + 1e-12);
        const den = la - 2 * lb + lc;
        const off = Math.abs(den) > 1e-12 ? (0.5 * (la - lc)) / den : 0;
        peaks.push([((k + off) * SR) / TU_N, m]);
        sum += m;
      }
    }
    if (!peaks.length) return;
    let re = 0;
    let im = 0;
    for (const [f, m] of peaks) {
      const dev = ((((1200 * Math.log2(f / 440) + 50) % 100) + 100) % 100) - 50;
      const ang = (2 * Math.PI * dev) / 100;
      re += (m / sum) * Math.cos(ang);
      im += (m / sum) * Math.sin(ang);
    }
    this.k++;
    const a = Math.max(0.04, 1 / (1 + this.k));
    this.re = (1 - a) * this.re + a * re;
    this.im = (1 - a) * this.im + a * im;
    this.confidence = Math.hypot(this.re, this.im);
    if (this.confidence > 0.2) this.cents = (Math.atan2(this.im, this.re) * 100) / (2 * Math.PI);
  }
}

// ------------------------------------------------------------------ spectres log
type Proj = { start: Int32Array; len: Int32Array; w: Float32Array; off: Int32Array };
const projCache = new Map<string, Proj>();

function projection(n: number, cents: number): Proj {
  const q = Math.round(cents / 5) * 5;
  const key = `${n}|${q}`;
  const hit = projCache.get(key);
  if (hit) return hit;
  const nf = n / 2 + 1;
  const df = SR / n;
  const start = new Int32Array(NB);
  const len = new Int32Array(NB);
  const off = new Int32Array(NB);
  const ws: number[] = [];
  for (let i = 0; i < NB; i++) {
    const c = midi2f(MIDI0 + i / BPS) * Math.pow(2, q / 1200);
    let lo = c * Math.pow(2, -1 / (12 * BPS));
    let hi = c * Math.pow(2, 1 / (12 * BPS));
    lo = Math.min(lo, c - df);
    hi = Math.max(hi, c + df);
    const k0 = Math.max(0, Math.floor(lo / df) - 1);
    const k1 = Math.min(nf - 1, Math.ceil(hi / df) + 1);
    off[i] = ws.length;
    start[i] = -1;
    let cnt = 0;
    for (let k = k0; k <= k1; k++) {
      const f = k * df;
      if (!(f > lo && f < hi)) continue;
      if (start[i] < 0) start[i] = k;
      ws.push(f < c ? (f - lo) / (c - lo) : (hi - f) / (hi - c));
      cnt++;
    }
    if (start[i] < 0) start[i] = 0;
    len[i] = cnt;
  }
  const p = { start, len, w: Float32Array.from(ws), off };
  projCache.set(key, p);
  return p;
}

const ffts = new Map<number, { fft: FFT; win: Float32Array; buf: Float32Array; mag: Float32Array }>();
function logSpec(x: Float32Array, s0: number, n: number, cents: number, out: Float32Array) {
  let f = ffts.get(n);
  if (!f) {
    f = { fft: new FFT(n), win: hann(n), buf: new Float32Array(n), mag: new Float32Array(n / 2 + 1) };
    ffts.set(n, f);
  }
  for (let i = 0; i < n; i++) {
    const k = s0 + i;
    f.buf[i] = k >= 0 && k < x.length ? x[k] * f.win[i] : 0;
  }
  f.fft.magnitude(f.buf, f.mag);
  const p = projection(n, cents);
  const norm = n / 4;
  for (let i = 0; i < NB; i++) {
    let s = 0;
    let k = p.start[i];
    for (let j = 0; j < p.len[i]; j++) {
      s += (f.mag[k] ?? 0) * p.w[p.off[i] + j];
      k++;
    }
    out[i] = s / norm;
  }
}

/** Entrée du réseau pour une attaque à l'échantillon s0 de `x` (tableau de canaux NB). */
export function features(x: Float32Array, s0: number, cents: number, refs?: number[]): Float32Array[] {
  const chans: Float32Array[] = [];
  for (const n of [4096, 8192]) {
    const A = new Float32Array(NB);
    const B = new Float32Array(NB);
    logSpec(x, s0 + A_DELAY, n, cents, A);
    logSpec(x, s0 - B_GAP - n, n, cents, B);
    let ref = 0;
    for (const v of A) ref += v;
    ref = ref / NB + 1e-9;
    refs?.push(ref);
    const D = new Float32Array(NB);
    const a = new Float32Array(NB);
    const b = new Float32Array(NB);
    for (let i = 0; i < NB; i++) {
      D[i] = Math.log1p((10 * Math.max(0, A[i] - B[i])) / ref);
      a[i] = Math.log1p((10 * A[i]) / ref);
      b[i] = Math.log1p((10 * B[i]) / ref);
    }
    chans.push(D, a, b);
  }
  return chans;
}

/** échantillons nécessaires après l'attaque avant de pouvoir analyser */
export const LOOKAHEAD = A_DELAY + 8192;
/** échantillons nécessaires avant l'attaque */
export const LOOKBEHIND = B_GAP + 8192;

// ------------------------------------------------------------------ réseau
interface Layer {
  cin: number;
  cout: number;
  k: number;
  dil: number;
  w: Float32Array; // [cout][cin][k]
  b: Float32Array;
}

function decode(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

let layers: Layer[] | null = null;
function getLayers(): Layer[] {
  if (layers) return layers;
  layers = NET.layers.map((l) => ({ ...l, w: decode(l.w), b: decode(l.b) }));
  return layers;
}

function conv(x: Float32Array, cin: number, L: Layer, relu: boolean): Float32Array {
  const n = NB;
  const out = new Float32Array(L.cout * n);
  const pad = (L.dil * (L.k - 1)) / 2;
  for (let o = 0; o < L.cout; o++) {
    const ob = o * n;
    out.fill(L.b[o], ob, ob + n);
    for (let c = 0; c < cin; c++) {
      const xb = c * n;
      for (let j = 0; j < L.k; j++) {
        const wv = L.w[(o * cin + c) * L.k + j];
        if (wv === 0) continue;
        const sh = j * L.dil - pad;
        const i0 = Math.max(0, -sh);
        const i1 = Math.min(n, n - sh);
        for (let i = i0; i < i1; i++) out[ob + i] += wv * x[xb + i + sh];
      }
    }
    if (relu) for (let i = ob; i < ob + n; i++) if (out[i] < 0) out[i] = 0;
  }
  return out;
}

/** part d'énergie « nouvelle » (canal différence / canal après, résolution 4096) */
export function noveltyRatio(chans: Float32Array[]): number {
  let d = 0;
  let a = 0;
  for (let i = 0; i < NB; i++) {
    d += Math.expm1(chans[0][i]);
    a += Math.expm1(chans[1][i]);
  }
  return a > 0 ? d / a : 0;
}

/** probabilités (88 notes, la0 → do8) */
export function predict(chans: Float32Array[]): Float32Array {
  const C = chans.length;
  const cin = C * HOFF.length + 1;
  const x = new Float32Array(cin * NB);
  HOFF.forEach((o, hi) => {
    for (let c = 0; c < C; c++) {
      const dst = (hi * C + c) * NB;
      const src = chans[c];
      for (let i = 0; i < NB; i++) {
        const k = i + o;
        x[dst + i] = k >= 0 && k < NB ? src[k] : 0;
      }
    }
  });
  const posBase = (cin - 1) * NB;
  for (let i = 0; i < NB; i++) x[posBase + i] = i / NB;
  const ls = getLayers();
  let z: Float32Array = x;
  let zc = cin;
  ls.forEach((L, li) => {
    z = conv(z, zc, L, li < ls.length - 1);
    zc = L.cout;
  });
  const p = new Float32Array(88);
  for (let m = 0; m < 88; m++) {
    const c = 3 * (m + 21 - MIDI0);
    const v = Math.max(z[c - 1], z[c], z[c + 1]);
    p[m] = 1 / (1 + Math.exp(-v));
  }
  return p;
}
