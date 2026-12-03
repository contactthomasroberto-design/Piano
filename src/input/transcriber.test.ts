import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { features, NB, OnsetDetector, predict } from './noteNet';
import { MicTranscriber, type NoteEventOut } from './transcriber';

const SR = 48000;

/** son de piano simplifié (partiels inharmoniques qui décroissent) — sert de contrôle de généralisation */
function synth(events: { midi: number; start: number; dur: number; amp?: number }[], total: number, noise = 0.002) {
  const out = new Float32Array(Math.round(total * SR));
  let r = 1;
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let i = 0; i < out.length; i++) out[i] = rnd() * noise;
  for (const ev of events) {
    const f0 = 440 * Math.pow(2, (ev.midi - 69) / 12);
    const s0 = Math.round(ev.start * SR);
    const s1 = Math.min(out.length, Math.round((ev.start + ev.dur + 0.3) * SR));
    for (let h = 1; h <= 16; h++) {
      const fh = h * f0 * Math.sqrt(1 + 0.0004 * h * h);
      if (fh > 7000) break;
      const a = (ev.amp ?? 0.2) / Math.pow(h, 1.1);
      for (let s = s0; s < s1; s++) {
        const t = (s - s0) / SR;
        const env = Math.min(1, t / 0.003) * Math.exp(-(1 + 0.5 * h) * t) * (t > ev.dur ? Math.exp(-(t - ev.dur) * 25) : 1);
        out[s] += a * env * Math.sin(2 * Math.PI * fh * t);
      }
    }
  }
  return out;
}

function transcribe(sig: Float32Array, rate = SR, expected: number[] = []) {
  const tr = new MicTranscriber(rate);
  tr.setExpected(expected);
  const evs: NoteEventOut[] = [];
  const B = 512;
  for (let i = 0; i < sig.length; i += B) {
    const blk = sig.subarray(i, Math.min(sig.length, i + B));
    evs.push(...tr.push(blk, ((i + blk.length - 1) / rate) * 1000));
  }
  return evs.filter((e) => e.type === 'on');
}

describe('réseau de reconnaissance', () => {
  it('produit 88 probabilités entre 0 et 1', () => {
    const x = synth([{ midi: 60, start: 0.3, dur: 0.5 }], 1);
    const p = predict(features(x, Math.round(0.3 * SR), 0));
    expect(p.length).toBe(88);
    for (const v of p) expect(v).toBeGreaterThanOrEqual(0);
    expect(NB).toBe(295);
  });

  it('détecte les attaques au bon endroit', () => {
    const x = synth([0.4, 0.9, 1.3].map((s, i) => ({ midi: 60 + i * 4, start: s, dur: 0.3 })), 2);
    const od = new OnsetDetector();
    const hits: number[] = [];
    for (let e = 1024; e <= x.length; e += 256) {
      const t = od.process(x.subarray(e - 1024, e));
      if (t >= 0) hits.push(OnsetDetector.frameTime(t));
    }
    for (const s of [0.4, 0.9, 1.3]) expect(hits.some((h) => Math.abs(h - s) < 0.02)).toBe(true);
  });
});

describe('MicTranscriber (piano synthétique)', () => {
  it('reconnaît une mélodie', () => {
    const mel = [60, 62, 64, 65, 67, 69, 71, 72];
    const evs = transcribe(synth(mel.map((m, i) => ({ midi: m, start: 0.4 + i * 0.4, dur: 0.35 })), 4));
    expect(evs.map((e) => e.midi)).toEqual(mel);
    evs.forEach((e, i) => expect(Math.abs(e.time - (400 + i * 400))).toBeLessThan(30));
  });

  it('reconnaît un accord', () => {
    const evs = transcribe(synth([48, 55, 64, 67].map((m) => ({ midi: m, start: 0.5, dur: 0.8, amp: 0.15 })), 1.8), SR, [48, 55, 64, 67]);
    expect(evs.map((e) => e.midi).sort((a, b) => a - b)).toEqual([48, 55, 64, 67]);
  });

  it('fonctionne aussi à 44,1 kHz', () => {
    const mel = [57, 64, 69, 72];
    const s48 = synth(mel.map((m, i) => ({ midi: m, start: 0.4 + i * 0.45, dur: 0.4 })), 2.6);
    // rééchantillonnage grossier 48 → 44,1 kHz
    const n = Math.floor((s48.length * 44100) / SR);
    const s44 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = (i * SR) / 44100;
      const k = Math.floor(p);
      s44[i] = s48[k] * (1 - (p - k)) + (s48[k + 1] ?? 0) * (p - k);
    }
    const evs = transcribe(s44, 44100);
    expect(evs.map((e) => e.midi)).toEqual(mel);
  });

  it('reste muet sur du bruit et des clics', () => {
    const x = synth([], 3, 0.01);
    for (let c = 0; c < 6; c++) {
      const i0 = Math.round((0.3 + c * 0.4) * SR);
      for (let k = 0; k < 200; k++) x[i0 + k] += (Math.random() * 2 - 1) * 0.3 * Math.exp(-k / 40);
    }
    expect(transcribe(x).length).toBe(0);
  });
});

// Avec de vrais échantillons de piano (si bench/fetch-samples.sh a été lancé)
const SAMPLES = join(__dirname, '../../bench/samples/Salamander');
describe.skipIf(!existsSync(SAMPLES))('MicTranscriber (vrai piano : Salamander)', () => {
  const load = (m: number) => {
    const b = readFileSync(join(SAMPLES, `${m}.f32`));
    return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  };
  it('reconnaît les notes isolées de do2 à la6', () => {
    const notes = [36, 45, 48, 57, 60, 69, 72, 81, 84, 93];
    const x = new Float32Array(Math.round((notes.length * 0.8 + 1) * SR));
    notes.forEach((m, i) => {
      const s = load(m);
      const at = Math.round((0.4 + i * 0.8) * SR);
      const hold = 0.6 * SR;
      // étouffoir : extinction progressive après 0,6 s
      for (let k = 0; k < Math.min(s.length, 1.2 * SR) && at + k < x.length; k++) x[at + k] += s[k] * (k > hold ? Math.exp(-(k - hold) / (0.1 * SR)) : 1);
    });
    const evs = transcribe(x);
    // toutes les notes, au bon moment ; au plus une détection en trop (battement des cordes d'une note tenue)
    for (const [i, m] of notes.entries()) expect(evs.some((e) => e.midi === m && Math.abs(e.time - (400 + i * 800)) < 40), `note ${m}`).toBe(true);
    expect(evs.length).toBeLessThanOrEqual(notes.length + 1);
  });
});
