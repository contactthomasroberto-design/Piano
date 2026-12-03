/*
 * Banc d'essai de la reconnaissance des notes au micro.
 *   npx tsx bench/run.ts [--sets FluidR3_GM,MusyngKite] [--only chords,fast] [--expected] [--verbose]
 * Mesure précision / rappel / F1 au niveau des notes (même hauteur, attaque à ±TOL ms),
 * la latence de détection et classe les erreurs.
 */
import { MicTranscriber } from '../src/input/transcriber';
import { SR, SampleSet, render, type TruthNote } from './render';
import { scenarios } from './scenarios';

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const flag = (k: string) => args.includes(`--${k}`);

const SETS = opt('sets', 'FluidR3_GM,MusyngKite,FatBoy,Salamander').split(',');
const ONLY = opt('only', '').split(',').filter(Boolean);
const EXPECTED = flag('expected');
const VERBOSE = flag('verbose');
const TOL = +opt('tol', '80');
const BLOCK = 128 * 4;
const SENS = +opt('sens', '0.6');

interface Det {
  midi: number;
  time: number;
  at: number; // instant d'émission
}

export interface Score {
  tp: number;
  fp: number;
  fn: number;
  lat: number[];
  terr: number[];
  fpKinds: Record<string, number>;
  fnByRange: Record<string, number>;
}

function classify(fp: Det, truth: TruthNote[]): string {
  const near = truth.filter((n) => Math.abs(n.start * 1000 - fp.time) < 400 || (fp.time > n.start * 1000 && fp.time < (n.start + n.dur) * 1000 + 300));
  if (near.some((n) => n.midi === fp.midi)) return 'doublon/retard';
  const iv = near.map((n) => fp.midi - n.midi);
  if (iv.some((d) => d === 12 || d === 24 || d === 19 || d === 28 || d === 31)) return 'harmonique';
  if (iv.some((d) => d === -12 || d === -24 || d === -19)) return 'sous-octave';
  if (iv.some((d) => Math.abs(d) === 1)) return 'demi-ton';
  if (near.length === 0) return 'fantôme';
  return 'autre';
}

function evaluate(truth: TruthNote[], dets: Det[]): Score {
  const s: Score = { tp: 0, fp: 0, fn: 0, lat: [], terr: [], fpKinds: {}, fnByRange: {} };
  const used = new Set<number>();
  const sorted = [...truth].sort((a, b) => a.start - b.start);
  for (const n of sorted) {
    let best = -1;
    let bd = Infinity;
    dets.forEach((d, i) => {
      if (used.has(i) || d.midi !== n.midi) return;
      const dt = Math.abs(d.time - n.start * 1000);
      if (dt <= TOL && dt < bd) {
        bd = dt;
        best = i;
      }
    });
    if (best >= 0) {
      used.add(best);
      s.tp++;
      s.lat.push(dets[best].at - n.start * 1000);
      s.terr.push(dets[best].time - n.start * 1000);
    } else {
      s.fn++;
      const r = n.midi < 36 ? '<C2' : n.midi < 48 ? 'C2-B2' : n.midi < 84 ? 'C3-B5' : '>=C6';
      s.fnByRange[r] = (s.fnByRange[r] ?? 0) + 1;
    }
  }
  dets.forEach((d, i) => {
    if (used.has(i)) return;
    s.fp++;
    const k = classify(d, truth);
    s.fpKinds[k] = (s.fpKinds[k] ?? 0) + 1;
  });
  return s;
}

export function runOne(sig: Float32Array, truth: TruthNote[], expected: boolean): Det[] {
  const dets: Det[] = [];
  const sortedTruth = [...truth].sort((a, b) => a.start - b.start);
  const tr = new MicTranscriber(SR);
  tr.setSensitivity(SENS);
  for (let i = 0; i < sig.length; i += BLOCK) {
    const blk = sig.subarray(i, Math.min(sig.length, i + BLOCK));
    const tEnd = ((i + blk.length - 1) / SR) * 1000;
    if (expected) {
      // comme dans le jeu : notes attendues dans une fenêtre autour de l'instant courant
      const tn = tEnd / 1000;
      const exp = sortedTruth.filter((n) => n.start > tn - 0.4 && n.start < tn + 0.5).map((n) => n.midi);
      tr.setExpected(exp);
    }
    const evs = tr.push(blk, tEnd);
    for (const e of evs) if (e.type === 'on') dets.push({ midi: e.midi, time: e.time, at: tEnd });
  }
  return dets;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}`.padStart(5);
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);

function main() {
  const all = scenarios(1).filter((s) => !ONLY.length || ONLY.some((o) => s.name.startsWith(o)));
  const grand: Score = { tp: 0, fp: 0, fn: 0, lat: [], terr: [], fpKinds: {}, fnByRange: {} };
  const perScen = new Map<string, Score>();
  const t0 = Date.now();
  let audioSec = 0;
  for (const setName of SETS) {
    const set = new SampleSet(setName);
    for (const sc of all) {
      const sig = render(set, sc.notes, sc.total, sc.render);
      audioSec += sc.total;
      const dets = runOne(sig, sc.notes, EXPECTED);
      const s = evaluate(sc.notes, dets);
      const acc = perScen.get(sc.name) ?? { tp: 0, fp: 0, fn: 0, lat: [], terr: [], fpKinds: {}, fnByRange: {} };
      for (const x of [acc, grand]) {
        x.tp += s.tp;
        x.fp += s.fp;
        x.fn += s.fn;
        x.lat.push(...s.lat);
        x.terr.push(...s.terr);
        for (const [k, v] of Object.entries(s.fpKinds)) x.fpKinds[k] = (x.fpKinds[k] ?? 0) + v;
        for (const [k, v] of Object.entries(s.fnByRange)) x.fnByRange[k] = (x.fnByRange[k] ?? 0) + v;
      }
      perScen.set(sc.name, acc);
      if (VERBOSE) {
        const p = s.tp / Math.max(1, s.tp + s.fp);
        const r = s.tp / Math.max(1, s.tp + s.fn);
        console.log(`${setName.padEnd(12)} ${sc.name.padEnd(22)} P ${pct(p)} R ${pct(r)}  fp ${JSON.stringify(s.fpKinds)} fn ${JSON.stringify(s.fnByRange)}`);
      }
    }
  }
  console.log(`\nscénario               précision rappel   F1   (jeux : ${SETS.join(', ')}${EXPECTED ? ', notes attendues' : ''})`);
  for (const [name, s] of perScen) {
    const p = s.tp / Math.max(1, s.tp + s.fp);
    const r = s.tp / Math.max(1, s.tp + s.fn);
    console.log(`${name.padEnd(22)} ${pct(p)}   ${pct(r)}  ${pct((2 * p * r) / Math.max(1e-9, p + r))}`);
  }
  const p = grand.tp / Math.max(1, grand.tp + grand.fp);
  const r = grand.tp / Math.max(1, grand.tp + grand.fn);
  console.log(`${'TOTAL'.padEnd(22)} ${pct(p)}   ${pct(r)}  ${pct((2 * p * r) / (p + r))}   (${grand.tp + grand.fn} notes)`);
  console.log(`latence de détection médiane ${med(grand.lat).toFixed(0)} ms · erreur d'horodatage médiane ${med(grand.terr.map(Math.abs)).toFixed(0)} ms`);
  console.log(`faux positifs : ${JSON.stringify(grand.fpKinds)}`);
  console.log(`notes manquées : ${JSON.stringify(grand.fnByRange)}`);
  console.log(`temps de calcul : ${((Date.now() - t0) / 1000).toFixed(0)} s pour ${audioSec.toFixed(0)} s d'audio`);
}

main();
