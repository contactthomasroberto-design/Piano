/* Scénarios de test : ce qu'un élève joue réellement. */
import { SONGS } from '../src/music/songs';
import { EXERCISES } from '../src/music/exercises';
import { Rng, type RenderOpts, type TruthNote } from './render';

export interface Scenario {
  name: string;
  notes: TruthNote[];
  total: number;
  render: RenderOpts;
}

const humanize = (rng: Rng, t: number, ms = 15) => t + (rng.gauss() * ms) / 1000;

function songNotes(id: string, tempo: number, rng: Rng, legato = 0.9): TruthNote[] {
  const s = [...SONGS, ...EXERCISES].find((x) => x.id === id)!;
  const spb = 60 / (s.bpm * tempo);
  return s.notes.map((n) => ({
    midi: n.midi,
    start: 0.6 + humanize(rng, n.time * spb),
    dur: Math.max(0.06, n.dur * spb * legato),
    vel: Math.min(1, Math.max(0.25, (n.hand === 'R' ? 0.75 : 0.6) + rng.gauss() * 0.1)),
  }));
}

const end = (ns: TruthNote[]) => ns.reduce((m, n) => Math.max(m, n.start + n.dur), 0) + 1.2;

export function scenarios(seed = 1): Scenario[] {
  const rng = new Rng(seed);
  const list: Scenario[] = [];

  // 1. morceaux de la bibliothèque, deux mains, au tempo
  for (const id of ['ode', 'twinkle', 'jingle', 'birthday', 'minuet', 'greensleeves', 'elise', 'prelude', 'king', 'canon', 'turca', 'ex-chords-lh', 'ex-scale-c-both', 'ex-arpeggio']) {
    const notes = songNotes(id, id === 'turca' ? 0.8 : 1, rng);
    list.push({ name: `song:${id}`, notes, total: end(notes), render: { reverb: { rt60: 0.5, wet: 0.25 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 2. accords aléatoires (2 à 5 sons) sur tout le clavier utile
  {
    const notes: TruthNote[] = [];
    let t = 0.6;
    for (let i = 0; i < 40; i++) {
      const k = rng.int(2, 5);
      const root = rng.int(36, 72);
      const shape = rng.pick([[0, 4, 7], [0, 3, 7], [0, 4, 7, 12], [0, 7, 12, 16], [0, 4, 7, 10], [0, 3, 7, 10], [0, 5, 9], [0, 12], [0, 7], [0, 4, 7, 11, 14]]);
      const chord = shape.slice(0, Math.max(2, Math.min(k, shape.length))).map((x) => root + x);
      const sv = rng.range(0.5, 0.9);
      for (const m of chord) notes.push({ midi: m, start: humanize(rng, t, 8), dur: 0.7, vel: sv + rng.gauss() * 0.05 });
      t += rng.range(0.8, 1.2);
    }
    list.push({ name: 'chords', notes, total: t + 1, render: { reverb: { rt60: 0.4, wet: 0.2 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 3. mélodie rapide (doubles croches à ~120)
  {
    const notes: TruthNote[] = [];
    let t = 0.6;
    let m = 67;
    for (let i = 0; i < 96; i++) {
      m = Math.max(55, Math.min(86, m + rng.pick([-2, -1, 1, 2, 3, -3, 0, 4, -4])));
      notes.push({ midi: m, start: humanize(rng, t, 6), dur: 0.12, vel: rng.range(0.5, 0.85) });
      t += 0.13;
    }
    list.push({ name: 'fast', notes, total: t + 1, render: { reverb: { rt60: 0.4, wet: 0.2 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 4. notes répétées
  {
    const notes: TruthNote[] = [];
    let t = 0.6;
    for (let g = 0; g < 14; g++) {
      const m = rng.int(43, 84);
      const n = rng.int(3, 6);
      const gap = rng.range(0.18, 0.4);
      for (let i = 0; i < n; i++) {
        notes.push({ midi: m, start: humanize(rng, t, 8), dur: gap * 0.8, vel: rng.range(0.5, 0.85) });
        t += gap;
      }
      t += 0.6;
    }
    list.push({ name: 'repeated', notes, total: t + 1, render: { reverb: { rt60: 0.4, wet: 0.2 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 5. pédale : arpèges qui se superposent
  {
    const notes: TruthNote[] = [];
    let t = 0.6;
    for (let b = 0; b < 10; b++) {
      const root = rng.int(40, 55);
      const pat = [0, 7, 12, 16, 19, 24, 19, 16].map((x) => root + x);
      const bar = t;
      for (const m of pat) {
        notes.push({ midi: m, start: humanize(rng, t, 8), dur: Math.max(0.2, bar + 2.0 - t), vel: rng.range(0.45, 0.8) });
        t += 0.25;
      }
    }
    list.push({ name: 'pedal', notes, total: t + 2.5, render: { reverb: { rt60: 0.6, wet: 0.3 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 6. graves et aigus extrêmes, notes isolées
  {
    const notes: TruthNote[] = [];
    let t = 0.6;
    for (const m of [21, 24, 26, 28, 29, 31, 33, 35, 36, 38, 40, 41, 43, 45, 47, 84, 86, 88, 89, 91, 93, 95, 96, 98, 100, 103, 105, 108]) {
      notes.push({ midi: m, start: t, dur: 0.6, vel: rng.range(0.6, 0.9) });
      t += 0.9;
    }
    list.push({ name: 'extremes', notes, total: t + 1, render: { reverb: { rt60: 0.4, wet: 0.2 }, snrDb: 35, seed: rng.int(1, 1e6) } });
  }

  // 7. conditions difficiles : téléphone, pièce bruyante, jeu doux, piano désaccordé
  {
    const base = songNotes('minuet', 1, rng);
    list.push({ name: 'phone+noise', notes: base, total: end(base), render: { phoneMic: true, snrDb: 18, reverb: { rt60: 0.7, wet: 0.35 }, seed: rng.int(1, 1e6) } });
    const soft = songNotes('ode', 1, rng).map((n) => ({ ...n, vel: n.vel * 0.45 }));
    list.push({ name: 'soft', notes: soft, total: end(soft), render: { snrDb: 22, reverb: { rt60: 0.5, wet: 0.25 }, seed: rng.int(1, 1e6) } });
    const det = songNotes('greensleeves', 1, rng);
    list.push({ name: 'detuned-35c', notes: det, total: end(det), render: { tuneCents: -35, noteSpreadCents: 6, snrDb: 30, reverb: { rt60: 0.5, wet: 0.25 }, seed: rng.int(1, 1e6) } });
    const det2 = songNotes('ex-melody-chords', 1, rng);
    list.push({ name: 'detuned+25c', notes: det2, total: end(det2), render: { tuneCents: 25, noteSpreadCents: 8, snrDb: 30, phoneMic: true, seed: rng.int(1, 1e6) } });
  }
  return list;
}
