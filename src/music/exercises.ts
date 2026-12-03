import { seq, shift, seqEnd } from './theory';
import type { Note, Song } from './types';

const E = (
  id: string,
  title: string,
  bpm: number,
  level: Song['level'],
  notes: Note[],
  extra: Partial<Song> = {},
): Song => ({
  id,
  title,
  composer: 'Exercice',
  bpm,
  timeSig: [4, 4],
  level,
  tags: ['exercice'],
  notes: notes.sort((a, b) => a.time - b.time || a.midi - b.midi),
  ...extra,
});

/** concatène plusieurs séquences d'une même main l'une après l'autre */
function chain(...parts: Note[][]): Note[] {
  const out: Note[] = [];
  let t = 0;
  for (const p of parts) {
    out.push(...shift(p, t));
    t = seqEnd(out);
  }
  return out;
}

export const EXERCISES: Song[] = [
  E('ex-do', 'Trouver le Do central', 70, 1,
    seq('C4/q@1 C4/q@1 C4/q@1 C4/q@1 | C4/h@1 C4/h@1 | C4/q@1 C4/q@1 C4/h@1 | C4/w@1', 'R'),
    { note: 'Le do central est la touche blanche juste à gauche du groupe de deux touches noires, au milieu du clavier.' }),
  E('ex-cde', 'Do, Ré, Mi', 76, 1,
    seq('C4/q@1 D4/q@2 E4/h@3 | E4/q@3 D4/q@2 C4/h@1 | C4/q@1 E4/q@3 D4/q@2 C4/q@1 | D4/q@2 E4/q@3 C4/h@1 | E4/q@3 E4/q@3 D4/q@2 D4/q@2 | C4/w@1', 'R')),
  E('ex-rh5', 'Position de Do — main droite', 80, 1,
    seq('C4/q@1 D4/q@2 E4/q@3 F4/q@4 | G4/w@5 | G4/q@5 F4/q@4 E4/q@3 D4/q@2 | C4/w@1 | C4/q@1 E4/q@3 G4/h@5 | G4/q@5 E4/q@3 C4/h@1 | D4/q@2 F4/q@4 E4/q@3 D4/q@2 | C4/w@1', 'R')),
  E('ex-lh5', 'Position de Do — main gauche', 76, 1,
    seq('C3/q@5 D3/q@4 E3/q@3 F3/q@2 | G3/w@1 | G3/q@1 F3/q@2 E3/q@3 D3/q@4 | C3/w@5 | C3/q@5 E3/q@3 G3/h@1 | G3/q@1 E3/q@3 C3/h@5 | D3/q@4 F3/q@2 E3/q@3 D3/q@4 | C3/w@5', 'L')),
  E('ex-bass', 'Basses Do et Sol', 72, 1,
    seq('C3/h@1 G2/h@5 | C3/h@1 G2/h@5 | C3/q@1 C3/q@1 G2/h@5 | C3/w@1 | G2/h@5 C3/h@1 | G2/q@5 G2/q@5 C3/h@1 | G2/h@5 G2/h@5 | C3/w@1', 'L')),
  E('ex-both-parallel', 'Deux mains — mouvement parallèle', 66, 2, [
    ...seq('C4/q@1 D4/q@2 E4/q@3 F4/q@4 | G4/h@5 r/h | G4/q@5 F4/q@4 E4/q@3 D4/q@2 | C4/w@1', 'R'),
    ...seq('C3/q@5 D3/q@4 E3/q@3 F3/q@2 | G3/h@1 r/h | G3/q@1 F3/q@2 E3/q@3 D3/q@4 | C3/w@5', 'L'),
  ]),
  E('ex-both-contrary', 'Deux mains — mouvement contraire', 66, 2, [
    ...seq('C4/q@1 D4/q@2 E4/q@3 F4/q@4 | G4/w@5 | G4/q@5 F4/q@4 E4/q@3 D4/q@2 | C4/w@1', 'R'),
    ...seq('C3/q@1 B2/q@2 A2/q@3 G2/q@4 | F2/w@5 | F2/q@5 G2/q@4 A2/q@3 B2/q@2 | C3/w@1', 'L'),
  ]),
  E('ex-both-alternate', 'Deux mains — question / réponse', 80, 2, [
    ...seq('C4/q@1 E4/q@3 G4/h@5 | r/w | E4/q@3 D4/q@2 C4/h@1 | r/w | G4/q@5 F4/q@4 E4/q@3 D4/q@2 | r/w | C4/w@1 | r/w', 'R'),
    ...seq('r/w | C3/q@5 E3/q@3 G3/h@1 | r/w | E3/q@3 D3/q@4 C3/h@5 | r/w | G3/q@1 F3/q@2 E3/q@3 D3/q@4 | r/w | C3/w@5', 'L'),
  ]),
  E('ex-rhythm', 'Rythme : rondes, blanches, noires, croches', 72, 2,
    seq('C4/w@1 | E4/h@3 E4/h@3 | G4/q@5 G4/q@5 G4/q@5 G4/q@5 | E4/e@3 E4/e@3 E4/e@3 E4/e@3 E4/h@3 | D4/q.@2 D4/e@2 D4/h@2 | C4/e@1 D4/e@2 E4/e@3 F4/e@4 G4/h@5 | E4/q.@3 D4/e@2 C4/h@1 | C4/w@1', 'R')),
  E('ex-chords-rh', 'Accords Do, Fa, Sol — main droite', 66, 2, chain(
    seq('C4+E4+G4/h@135 C4+E4+G4/h@135 | C4+F4+A4/h@135 C4+F4+A4/h@135 | B3+D4+G4/h@125 B3+D4+G4/h@125 | C4+E4+G4/w@135', 'R'),
    seq('C4+E4+G4/q@135 C4+E4+G4/q@135 C4+F4+A4/q@135 C4+F4+A4/q@135 | B3+D4+G4/q@125 B3+D4+G4/q@125 C4+E4+G4/h@135', 'R'),
  )),
  E('ex-chords-lh', 'Accords à la main gauche', 66, 2,
    seq('C3+E3+G3/w@531 | F2+A2+C3/w@531 | G2+B2+D3/w@531 | C3+E3+G3/w@531 | C3+E3+G3/h@531 F2+A2+C3/h@531 | G2+B2+D3/h@531 C3+E3+G3/h@531', 'L')),
  E('ex-melody-chords', 'Mélodie et accords', 72, 3, [
    ...seq('E4/q@3 D4/q@2 C4/q@1 D4/q@2 | E4/q@3 E4/q@3 E4/h@3 | D4/q@2 D4/q@2 D4/h@2 | E4/q@3 G4/q@5 G4/h@5 | E4/q@3 D4/q@2 C4/q@1 D4/q@2 | E4/q@3 E4/q@3 E4/q@3 E4/q@3 | D4/q@2 D4/q@2 E4/q@3 D4/q@2 | C4/w@1', 'R'),
    ...seq('C3+E3+G3/w@531 | C3+E3+G3/w@531 | B2+D3+G3/w@531 | C3+E3+G3/w@531 | C3+E3+G3/w@531 | C3+E3+G3/w@531 | B2+D3+G3/w@531 | C3+E3+G3/w@531', 'L'),
  ], { title: 'Mélodie et accords (Marie avait un petit agneau)' }),
  E('ex-scale-c-rh', 'Gamme de Do — main droite', 72, 3,
    seq('C4/q@1 D4/q@2 E4/q@3 F4/q@1 | G4/q@2 A4/q@3 B4/q@4 C5/q@5 | B4/q@4 A4/q@3 G4/q@2 F4/q@1 | E4/q@3 D4/q@2 C4/h@1', 'R'),
    { note: 'Passage du pouce sous le 3e doigt après le Mi.' }),
  E('ex-scale-c-lh', 'Gamme de Do — main gauche', 72, 3,
    seq('C3/q@5 D3/q@4 E3/q@3 F3/q@2 | G3/q@1 A3/q@3 B3/q@2 C4/q@1 | B3/q@2 A3/q@3 G3/q@1 F3/q@2 | E3/q@3 D3/q@4 C3/h@5', 'L'),
    { note: 'Le 3e doigt passe par-dessus le pouce après le Sol.' }),
  E('ex-scale-c-both', 'Gamme de Do — deux mains', 66, 3, [
    ...seq('C4/q@1 D4/q@2 E4/q@3 F4/q@1 | G4/q@2 A4/q@3 B4/q@4 C5/q@5 | B4/q@4 A4/q@3 G4/q@2 F4/q@1 | E4/q@3 D4/q@2 C4/h@1', 'R'),
    ...seq('C3/q@5 D3/q@4 E3/q@3 F3/q@2 | G3/q@1 A3/q@3 B3/q@2 C4/q@1 | B3/q@2 A3/q@3 G3/q@1 F3/q@2 | E3/q@3 D3/q@4 C3/h@5', 'L'),
  ]),
  E('ex-scale-g-rh', 'Gamme de Sol — main droite (Fa♯)', 72, 3,
    seq('G4/q@1 A4/q@2 B4/q@3 C5/q@1 | D5/q@2 E5/q@3 F#5/q@4 G5/q@5 | F#5/q@4 E5/q@3 D5/q@2 C5/q@1 | B4/q@3 A4/q@2 G4/h@1', 'R')),
  E('ex-black', 'Les touches noires', 76, 2,
    seq('F#4/q@2 G#4/q@3 A#4/h@4 | A#4/q@4 G#4/q@3 F#4/h@2 | C#5/q@2 D#5/q@3 C#5/q@2 A#4/q@1 | G#4/q@3 F#4/q@2 G#4/h@3 | F#4/q@2 G#4/q@3 A#4/q@4 C#5/q@5 | D#5/h@5 C#5/h@4 | A#4/q@3 G#4/q@2 F#4/h@1', 'R'),
    { note: 'Gamme pentatonique sur les touches noires.' }),
  E('ex-arpeggio', 'Arpèges Do – La m – Fa – Sol', 80, 4, [
    ...seq('C4/e@1 E4/e@2 G4/e@3 C5/e@5 G4/e@3 E4/e@2 C4/q@1 | A3/e@1 C4/e@2 E4/e@3 A4/e@5 E4/e@3 C4/e@2 A3/q@1 | F3/e@1 A3/e@2 C4/e@3 F4/e@5 C4/e@3 A3/e@2 F3/q@1 | G3/e@1 B3/e@2 D4/e@3 G4/e@5 D4/e@3 B3/e@2 G3/q@1 | C4+E4+G4/w@135', 'R'),
    ...seq('C3/w@5 | A2/w@5 | F2/w@5 | G2/w@5 | C3/w@5', 'L'),
  ]),
];
