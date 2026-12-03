/* Rendu audio réaliste à partir d'échantillons de vrais pianos. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SR = 48000;

export interface TruthNote {
  midi: number;
  start: number; // s
  dur: number; // s (durée d'appui)
  vel: number; // 0..1
}

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    // xorshift32
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number) {
    return Math.floor(this.range(a, b + 1));
  }
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  gauss() {
    const u = Math.max(1e-9, this.next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
}

const SAMPLES_DIR = join(import.meta.dirname, 'samples');

export class SampleSet {
  readonly name: string;
  private notes = new Map<number, Float32Array>();
  constructor(name: string) {
    this.name = name;
    const raw = new Map<number, Float32Array>();
    for (let m = 21; m <= 108; m++) {
      const p = join(SAMPLES_DIR, name, `${m}.f32`);
      if (!existsSync(p)) continue;
      const b = readFileSync(p);
      const x = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
      raw.set(m, trimAndNormalize(x));
    }
    if (raw.size === 0) throw new Error(`Pas d'échantillons pour ${name} : lancer bench/fetch-samples.sh`);
    for (let m = 21; m <= 108; m++) {
      if (raw.has(m)) {
        this.notes.set(m, raw.get(m)!);
        continue;
      }
      // note manquante : transposition de l'échantillon le plus proche (≤ 2 demi-tons)
      let best = -1;
      for (let d = 1; d <= 2 && best < 0; d++) {
        if (raw.has(m - d)) best = m - d;
        else if (raw.has(m + d)) best = m + d;
      }
      if (best >= 0) this.notes.set(m, resample(raw.get(best)!, Math.pow(2, (m - best) / 12)));
    }
  }
  get(m: number) {
    return this.notes.get(m);
  }
}

/** recale l'attaque au début et normalise le niveau (RMS des 300 premières ms) */
function trimAndNormalize(x: Float32Array): Float32Array {
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  let i0 = 0;
  while (i0 < x.length && Math.abs(x[i0]) < pk * 0.03) i0++;
  i0 = Math.max(0, i0 - 24);
  const y = x.slice(i0);
  const n = Math.min(y.length, Math.round(0.3 * SR));
  let e = 0;
  for (let i = 0; i < n; i++) e += y[i] * y[i];
  const rms = Math.sqrt(e / n) || 1;
  const g = 0.1 / rms;
  for (let i = 0; i < y.length; i++) y[i] *= g;
  return y;
}

/** rééchantillonnage linéaire : ratio > 1 = plus aigu */
export function resample(x: Float32Array, ratio: number): Float32Array {
  const n = Math.floor(x.length / ratio);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const k = Math.floor(p);
    const f = p - k;
    y[i] = (x[k] ?? 0) * (1 - f) + (x[k + 1] ?? 0) * f;
  }
  return y;
}

export interface RenderOpts {
  /** désaccord global du piano en cents */
  tuneCents?: number;
  /** désaccord aléatoire par note (écart-type en cents) */
  noteSpreadCents?: number;
  /** temps d'extinction des étouffoirs (s) */
  damp?: number;
  reverb?: { rt60: number; wet: number };
  /** bruit ambiant : rapport signal/bruit en dB (par rapport au niveau moyen de jeu) */
  snrDb?: number;
  /** filtre de micro de téléphone */
  phoneMic?: boolean;
  gain?: number;
  /** pente spectrale aléatoire (dB) : >0 = plus brillant, <0 = plus sourd */
  tiltDb?: number;
  /** bruits parasites impulsionnels (clics, chocs) par seconde */
  clicksPerSec?: number;
  seed?: number;
}

export function render(set: SampleSet, notes: TruthNote[], total: number, o: RenderOpts = {}): Float32Array {
  const rng = new Rng(o.seed ?? 7);
  const out = new Float32Array(Math.ceil(total * SR));
  const damp = o.damp ?? 0.12;
  const detuneCache = new Map<number, number>();
  for (const n of notes) {
    let s = set.get(n.midi);
    if (!s) continue;
    if (o.tuneCents || o.noteSpreadCents) {
      if (!detuneCache.has(n.midi)) detuneCache.set(n.midi, (o.tuneCents ?? 0) + (o.noteSpreadCents ?? 0) * rng.gauss());
      s = resample(s, Math.pow(2, detuneCache.get(n.midi)! / 1200));
    }
    const g = Math.pow(n.vel, 1.6);
    const i0 = Math.round(n.start * SR);
    const holdN = Math.round(n.dur * SR);
    const relN = Math.round(damp * 6 * SR);
    for (let k = 0; k < holdN + relN && k < s.length && i0 + k < out.length; k++) {
      const env = k < holdN ? 1 : Math.exp(-(k - holdN) / (damp * SR));
      out[i0 + k] += s[k] * g * env;
    }
  }
  let y = out;
  if (o.reverb) y = addReverb(y, o.reverb.rt60, o.reverb.wet, rng);
  if (o.phoneMic) y = phoneFilter(y);
  if (o.tiltDb) y = tilt(y, o.tiltDb);
  if (o.clicksPerSec) {
    const n = Math.round((o.clicksPerSec * y.length) / SR);
    for (let c = 0; c < n; c++) {
      const i0 = Math.floor(rng.next() * y.length);
      const len = Math.round(rng.range(0.002, 0.03) * SR);
      const a = rng.range(0.02, 0.3);
      let lp = 0;
      for (let k = 0; k < len && i0 + k < y.length; k++) {
        lp += 0.3 * (rng.gauss() - lp);
        y[i0 + k] += lp * a * Math.exp((-5 * k) / len);
      }
    }
  }
  if (o.snrDb !== undefined) {
    // bruit de pièce (rose approx.) au niveau voulu par rapport au niveau RMS de jeu
    let e = 0;
    let c = 0;
    for (const v of y) if (Math.abs(v) > 1e-4) {
      e += v * v;
      c++;
    }
    const sig = Math.sqrt(e / Math.max(1, c));
    const nl = sig * Math.pow(10, -o.snrDb / 20);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < y.length; i++) {
      const w = rng.gauss();
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      y[i] += ((b0 + b1 + b2 + w * 0.1848) / 3.5) * nl;
    }
  }
  const gain = o.gain ?? 1;
  if (gain !== 1) for (let i = 0; i < y.length; i++) y[i] *= gain;
  return y;
}

function fftInPlace(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] /= n;
  }
}

function addReverb(x: Float32Array, rt60: number, wet: number, rng: Rng): Float32Array {
  // réponse impulsionnelle : quelques réflexions précoces + queue de bruit à décroissance exponentielle
  const irN = Math.round(rt60 * SR);
  const ir = new Float64Array(irN);
  for (let i = 0; i < irN; i++) ir[i] = rng.gauss() * Math.exp((-6.9 * i) / irN);
  for (let k = 0; k < 6; k++) ir[Math.round(rng.range(0.003, 0.03) * SR)] += rng.range(2, 6) * (rng.next() < 0.5 ? -1 : 1);
  let e = 0;
  for (const v of ir) e += v * v;
  const norm = 1 / Math.sqrt(e);
  const B = 1 << 15;
  let F = 1;
  while (F < B + irN) F <<= 1;
  const hr = new Float64Array(F);
  const hi = new Float64Array(F);
  for (let i = 0; i < irN; i++) hr[i] = ir[i] * norm;
  fftInPlace(hr, hi);
  const y = new Float64Array(x.length + irN);
  for (let s0 = 0; s0 < x.length; s0 += B) {
    const re = new Float64Array(F);
    const im = new Float64Array(F);
    for (let i = 0; i < B && s0 + i < x.length; i++) re[i] = x[s0 + i];
    fftInPlace(re, im);
    for (let k = 0; k < F; k++) {
      const a = re[k] * hr[k] - im[k] * hi[k];
      const b = re[k] * hi[k] + im[k] * hr[k];
      re[k] = a;
      im[k] = b;
    }
    fftInPlace(re, im, true);
    for (let i = 0; i < F && s0 + i < y.length; i++) y[s0 + i] += re[i];
  }
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * (1 - wet) + y[i] * wet;
  return out;
}

/** égalisation en plateau : mélange signal / passe-haut pour incliner le spectre */
function tilt(x: Float32Array, db: number): Float32Array {
  const y = new Float32Array(x.length);
  const a = Math.exp((-2 * Math.PI * 800) / SR);
  let lp = 0;
  const g = Math.pow(10, db / 20);
  for (let i = 0; i < x.length; i++) {
    lp = (1 - a) * x[i] + a * lp;
    const hp = x[i] - lp;
    y[i] = db >= 0 ? lp + hp * g : lp + hp * g;
  }
  return y;
}

function phoneFilter(x: Float32Array): Float32Array {
  // passe-haut ~150 Hz (2 pôles) + passe-bas ~7 kHz : réponse typique d'un micro de smartphone
  const y = new Float32Array(x.length);
  const hp = (f: number) => {
    const rc = 1 / (2 * Math.PI * f);
    const dt = 1 / SR;
    return rc / (rc + dt);
  };
  const a = hp(150);
  let px = 0, py = 0, px2 = 0, py2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = a * (py + x[i] - px);
    px = x[i];
    py = v;
    const v2 = a * (py2 + v - px2);
    px2 = v;
    py2 = v2;
    y[i] = v2;
  }
  const lpA = 1 - Math.exp((-2 * Math.PI * 7000) / SR);
  let l = 0;
  for (let i = 0; i < y.length; i++) {
    l += lpA * (y[i] - l);
    y[i] = l;
  }
  return y;
}
