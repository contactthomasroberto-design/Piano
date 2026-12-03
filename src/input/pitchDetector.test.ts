import { describe, expect, it } from 'vitest';
import { NoteTracker, PolyPitchDetector, type TrackerEvent } from './pitchDetector';

const SR = 48000;

/** Son de piano synthétique : partiels inharmoniques, décroissance, attaque, bruit. */
function render(events: { midi: number; start: number; dur: number; amp?: number }[], total: number, noise = 0.003, seed = 1) {
  const out = new Float32Array(Math.round(total * SR));
  let r = seed;
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let i = 0; i < out.length; i++) out[i] = rnd() * noise;
  for (const ev of events) {
    const f0 = 440 * Math.pow(2, (ev.midi - 69) / 12);
    const B = 0.0004;
    const amp = ev.amp ?? 0.2;
    const s0 = Math.round(ev.start * SR);
    const s1 = Math.min(out.length, Math.round((ev.start + ev.dur + 0.15) * SR));
    for (let h = 1; h <= 14; h++) {
      const fh = h * f0 * Math.sqrt(1 + B * h * h);
      if (fh > 8000) break;
      // graves : fondamental plus faible que les 2e/3e partiels (comme un vrai piano)
      const shape = ev.midi < 48 ? [0.5, 1, 0.8, 0.6][h - 1] ?? 0.5 / h : 1 / Math.pow(h, 1.1);
      const a = amp * shape;
      const decay = 1.2 + 0.4 * h;
      const ph = rnd() * Math.PI;
      for (let s = s0; s < s1; s++) {
        const t = (s - s0) / SR;
        const env = Math.min(1, t / 0.004) * Math.exp(-decay * t) * (t > ev.dur ? Math.exp(-(t - ev.dur) * 30) : 1);
        out[s] += a * env * Math.sin(2 * Math.PI * fh * t + ph);
      }
    }
  }
  return out;
}

function run(signal: Float32Array, expected: number[] = []) {
  const det = new PolyPitchDetector({ sampleRate: SR, sensitivity: 0.6 });
  det.setExpected(expected);
  const tr = new NoteTracker(80);
  tr.setExpected(expected);
  const hop = Math.round(SR * 0.016);
  const evs: TrackerEvent[] = [];
  const N = det.windowSize;
  for (let end = N; end <= signal.length; end += hop) {
    const frame = det.process(signal.subarray(end - N, end));
    if (process.env.DBG && frame.detected.length) console.log(((end / SR) * 1000).toFixed(0), frame.detected.join(','), frame.rms.toFixed(3), frame.onset);
    evs.push(...tr.update(frame, (end / SR) * 1000, det.minMidi));
  }
  return evs;
}

const ons = (evs: TrackerEvent[]) => evs.filter((e) => e.type === 'on');

describe('PolyPitchDetector', () => {
  it('détecte une note seule (do central) avec un horodatage précis', () => {
    const evs = ons(run(render([{ midi: 60, start: 0.5, dur: 0.6 }], 1.6)));
    expect(evs.map((e) => e.midi)).toEqual([60]);
    expect(Math.abs(evs[0].time - 500)).toBeLessThan(40);
  });

  it.each([36, 43, 48, 55, 67, 72, 79, 84, 91])('détecte la note isolée %i', (m) => {
    const evs = ons(run(render([{ midi: m, start: 0.4, dur: 0.6 }], 1.4)));
    expect(evs.map((e) => e.midi)).toEqual([m]);
  });

  it('détecte un accord de do majeur', () => {
    const evs = ons(run(render([60, 64, 67].map((m) => ({ midi: m, start: 0.4, dur: 0.8, amp: 0.15 })), 1.6)));
    expect([...new Set(evs.map((e) => e.midi))].sort()).toEqual([60, 64, 67]);
  });

  it('détecte un accord de 4 sons à la main gauche + mélodie', () => {
    const notes = [48, 55, 64, 72];
    const evs = ons(run(render(notes.map((m) => ({ midi: m, start: 0.4, dur: 0.8, amp: 0.13 })), 1.6), notes));
    expect([...new Set(evs.map((e) => e.midi))].sort()).toEqual(notes);
  });

  it('distingue une octave (do3 + do4)', () => {
    const evs = ons(run(render([{ midi: 60, start: 0.4, dur: 0.8 }, { midi: 72, start: 0.4, dur: 0.8, amp: 0.15 }], 1.6), [60, 72]));
    expect([...new Set(evs.map((e) => e.midi))].sort()).toEqual([60, 72]);
  });

  it('ne déclenche pas de fausse octave sur une note seule', () => {
    const evs = ons(run(render([{ midi: 57, start: 0.4, dur: 0.8, amp: 0.3 }], 1.6)));
    expect(evs.map((e) => e.midi)).toEqual([57]);
  });

  it('compte les notes répétées', () => {
    const seq = [0, 1, 2, 3].map((i) => ({ midi: 64, start: 0.4 + i * 0.5, dur: 0.45 }));
    const evs = ons(run(render(seq, 2.8), [64]));
    expect(evs.filter((e) => e.midi === 64).length).toBe(4);
  });

  it('suit une mélodie (Hymne à la joie, début)', () => {
    const mel = [64, 64, 65, 67, 67, 65, 64, 62];
    const seq = mel.map((m, i) => ({ midi: m, start: 0.3 + i * 0.45, dur: 0.4 }));
    const evs = ons(run(render(seq, 4.2)));
    expect(evs.map((e) => e.midi)).toEqual(mel);
  });

  it('reste muet sur du bruit', () => {
    const evs = run(render([], 2, 0.01));
    expect(evs.length).toBe(0);
  });

  it('suit des doubles croches (Lettre à Élise, ~170 ms par note)', () => {
    const mel = [76, 75, 76, 75, 76, 71, 74, 72, 69];
    const seq = mel.map((m, i) => ({ midi: m, start: 0.3 + i * 0.17, dur: 0.16 }));
    const evs = ons(run(render(seq, 2.2), []));
    expect(evs.map((e) => e.midi)).toEqual(mel);
  });

  it('enchaîne des accords Do – Fa – Sol – Do (notes attendues)', () => {
    const chords = [[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]];
    const seq = chords.flatMap((c, i) => c.map((m) => ({ midi: m, start: 0.3 + i * 0.8, dur: 0.7, amp: 0.14 })));
    const evs = ons(run(render(seq, 3.6), chords.flat()));
    const groups = chords.map((_, i) => evs.filter((e) => e.time > 250 + i * 800 && e.time < 250 + (i + 1) * 800).map((e) => e.midi).sort());
    expect(groups).toEqual(chords.map((c) => [...c].sort()));
  });

  it('reconnaît une fausse note (ré joué au lieu du do attendu)', () => {
    const evs = ons(run(render([{ midi: 62, start: 0.4, dur: 0.6 }], 1.4), [60]));
    expect(evs.map((e) => e.midi)).toEqual([62]);
  });

  it('fonctionne avec un micro bruyant et un jeu doux', () => {
    const mel = [60, 62, 64, 65, 67];
    const seq = mel.map((m, i) => ({ midi: m, start: 0.4 + i * 0.5, dur: 0.45, amp: 0.06 }));
    const evs = ons(run(render(seq, 3.2, 0.012), mel));
    expect(evs.map((e) => e.midi)).toEqual(mel);
  });
});
