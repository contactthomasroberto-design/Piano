/* Génère de l'audio d'entraînement varié (musique aléatoire réaliste + augmentations). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Rng, SampleSet, render, type RenderOpts, type TruthNote } from './render';
import { SONGS } from '../src/music/songs';
import { EXERCISES } from '../src/music/exercises';

const [out = '/tmp/train', setsArg = 'FluidR3_GM,FatBoy,MusyngKite', chunksArg = '20', seedArg = '100'] = process.argv.slice(2);
const sets = setsArg.split(',');
const CHUNK = 60;
mkdirSync(out, { recursive: true });

function pitchIn(rng: Rng, lo = 33, hi = 100) {
  // privilégie le registre central
  const c = 60 + rng.gauss() * 13;
  return Math.max(lo, Math.min(hi, Math.round(rng.next() < 0.85 ? c : rng.range(21, 108))));
}

function randomMusic(rng: Rng, total: number): TruthNote[] {
  const notes: TruthNote[] = [];
  let t = 0.3;
  while (t < total - 1.5) {
    const kind = rng.next();
    const vel = () => Math.min(1, Math.max(0.15, rng.range(0.25, 0.95)));
    if (kind < 0.25) {
      // accord (1 à 6 sons), étalé de 0 à 30 ms
      const k = rng.int(1, 6);
      const root = pitchIn(rng, 28, 84);
      const ivs = [0, ...[3, 4, 5, 7, 8, 9, 10, 12, 14, 15, 16, 19, 24].sort(() => rng.next() - 0.5).slice(0, k - 1)];
      const spread = rng.range(0, 0.03);
      const dur = rng.range(0.15, 2.5);
      const v = vel();
      for (const iv of ivs) notes.push({ midi: Math.min(108, root + iv), start: t + rng.range(0, spread), dur, vel: v * rng.range(0.8, 1.1) });
      t += rng.range(0.12, 1.4);
    } else if (kind < 0.5) {
      // mélodie (avec ou sans pédale)
      const n = rng.int(4, 16);
      let m = pitchIn(rng, 48, 96);
      const step = rng.range(0.07, 0.5);
      const pedal = rng.next() < 0.3;
      const t0 = t;
      for (let i = 0; i < n; i++) {
        m = Math.max(36, Math.min(100, m + rng.pick([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, -7, 12, -12])));
        notes.push({ midi: m, start: t + rng.gauss() * 0.01, dur: pedal ? t0 + n * step + 0.5 - t : step * rng.range(0.5, 1.1), vel: vel() });
        t += step * rng.range(0.9, 1.1);
      }
    } else if (kind < 0.65) {
      // notes répétées
      const m = pitchIn(rng);
      const n = rng.int(2, 6);
      const gap = rng.range(0.1, 0.45);
      for (let i = 0; i < n; i++) {
        notes.push({ midi: m, start: t, dur: gap * rng.range(0.4, 0.95), vel: vel() });
        t += gap;
      }
    } else if (kind < 0.8) {
      // accompagnement main gauche + mélodie main droite
      const bass = pitchIn(rng, 28, 55);
      const beat = rng.range(0.2, 0.6);
      for (let b = 0; b < 4; b++) {
        const tt = t + b * beat;
        if (b % 2 === 0) for (const iv of rng.pick([[0], [0, 7], [0, 4, 7], [0, 12], [0, 3, 7]])) notes.push({ midi: bass + iv, start: tt, dur: beat * 2, vel: vel() * 0.8 });
        notes.push({ midi: pitchIn(rng, 60, 96), start: tt + rng.gauss() * 0.012, dur: beat * 0.9, vel: vel() });
        if (rng.next() < 0.5) notes.push({ midi: pitchIn(rng, 60, 96), start: tt + beat / 2, dur: beat * 0.45, vel: vel() });
      }
      t += 4 * beat;
    } else if (kind < 0.92) {
      // extrait d'un morceau de la bibliothèque, transposé
      const s = rng.pick([...SONGS, ...EXERCISES]);
      const spb = 60 / (s.bpm * rng.range(0.6, 1.2));
      const tr = rng.int(-5, 5);
      const from = rng.range(0, Math.max(0, s.notes[s.notes.length - 1].time - 8));
      const seg = s.notes.filter((n) => n.time >= from && n.time < from + 8);
      for (const n of seg) notes.push({ midi: Math.max(21, Math.min(108, n.midi + tr)), start: t + (n.time - from) * spb + rng.gauss() * 0.01, dur: n.dur * spb * rng.range(0.6, 1), vel: vel() });
      t += 8 * spb;
    } else {
      // silence
      t += rng.range(0.3, 1.5);
    }
  }
  return notes.filter((n) => n.start < total - 1);
}

let k = 0;
const rng = new Rng(+seedArg);
for (const s of sets) {
  const set = new SampleSet(s);
  for (let c = 0; c < +chunksArg; c++) {
    const notes = randomMusic(rng, CHUNK);
    const opts: RenderOpts = {
      tuneCents: rng.next() < 0.5 ? 0 : Math.max(-50, Math.min(50, rng.gauss() * 22)),
      noteSpreadCents: rng.range(0, 8),
      damp: rng.range(0.06, 0.25),
      reverb: rng.next() < 0.8 ? { rt60: rng.range(0.15, 1.1), wet: rng.range(0.05, 0.45) } : undefined,
      snrDb: rng.range(12, 50),
      phoneMic: rng.next() < 0.4,
      tiltDb: rng.next() < 0.5 ? rng.range(-9, 6) : 0,
      clicksPerSec: rng.next() < 0.3 ? rng.range(0.1, 1) : 0,
      gain: Math.exp(rng.range(Math.log(0.05), Math.log(2))),
      seed: rng.int(1, 1e9),
    };
    const sig = render(set, notes, CHUNK, opts);
    const base = join(out, `${String(k++).padStart(4, '0')}_${s}`);
    writeFileSync(`${base}.f32`, Buffer.from(sig.buffer));
    writeFileSync(`${base}.json`, JSON.stringify(notes));
  }
  console.log('ok', s);
}
