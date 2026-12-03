import { pitch, seq, transpose } from './theory';
import type { Note, Song } from './types';

/** Doigté automatique pour un morceau qui tient dans une position de 5 notes blanches. */
function fiveFinger(notes: Note[], hand: 'L' | 'R', base: string): Note[] {
  const whites = [0, 2, 4, 5, 7, 9, 11];
  const b = pitch(base);
  const idx = (m: number) => {
    const oct = Math.floor(m / 12) - Math.floor(b / 12);
    const wi = whites.indexOf(((m % 12) + 12) % 12);
    const bi = whites.indexOf(b % 12);
    if (wi < 0) return -1;
    return oct * 7 + wi - bi;
  };
  return notes.map((n) => {
    if (n.hand !== hand || n.finger) return n;
    const i = idx(n.midi);
    if (i < 0 || i > 4) return n;
    return { ...n, finger: hand === 'R' ? i + 1 : 5 - i };
  });
}

const S = (meta: Omit<Song, 'notes'>, ...parts: Note[][]): Song => ({
  ...meta,
  notes: parts.flat().sort((a, b) => a.time - b.time || a.midi - b.midi),
});

// ---------------------------------------------------------------------------
// Morceaux du domaine public / traditionnels
// ---------------------------------------------------------------------------

const odeRH = `
E4/q E4/q F4/q G4/q | G4/q F4/q E4/q D4/q | C4/q C4/q D4/q E4/q | E4/q. D4/e D4/h |
E4/q E4/q F4/q G4/q | G4/q F4/q E4/q D4/q | C4/q C4/q D4/q E4/q | D4/q. C4/e C4/h |
D4/q D4/q E4/q C4/q | D4/q E4/e F4/e E4/q C4/q | D4/q E4/e F4/e E4/q D4/q | C4/q D4/q G3/h |
E4/q E4/q F4/q G4/q | G4/q F4/q E4/q D4/q | C4/q C4/q D4/q E4/q | D4/q. C4/e C4/h`;
const odeLH = `
C3/w | G2/w | C3/w | G2/w | C3/w | G2/w | C3/w | G2/h C3/h |
G2/h C3/h | G2/h C3/h | G2/w | C3/h G2/h |
C3/w | G2/w | C3/w | G2/h C3/h`;

const clairRH = `
C4/q C4/q C4/q D4/q | E4/h D4/h | C4/q E4/q D4/q D4/q | C4/w |
C4/q C4/q C4/q D4/q | E4/h D4/h | C4/q E4/q D4/q D4/q | C4/w |
D4/q D4/q D4/q D4/q | A3/h A3/h | D4/q C4/q B3/q A3/q | G3/w |
C4/q C4/q C4/q D4/q | E4/h D4/h | C4/q E4/q D4/q D4/q | C4/w`;
const clairLH = `
C3/w | C3/h G2/h | C3/h G2/h | C3/w |
C3/w | C3/h G2/h | C3/h G2/h | C3/w |
G2/w | D3/w | D3/w | G2/w |
C3/w | C3/h G2/h | C3/h G2/h | C3/w`;

const jacquesRH = `
C4/q D4/q E4/q C4/q | C4/q D4/q E4/q C4/q | E4/q F4/q G4/h | E4/q F4/q G4/h |
G4/e A4/e G4/e F4/e E4/q C4/q | G4/e A4/e G4/e F4/e E4/q C4/q | C4/q G3/q C4/h | C4/q G3/q C4/h`;
const jacquesLH = `C3/w | C3/w | C3/w | C3/w | C3/w | C3/w | C3/q G2/q C3/h | C3/q G2/q C3/h`;

const twinkleRH = `
C4/q C4/q G4/q G4/q | A4/q A4/q G4/h | F4/q F4/q E4/q E4/q | D4/q D4/q C4/h |
G4/q G4/q F4/q F4/q | E4/q E4/q D4/h | G4/q G4/q F4/q F4/q | E4/q E4/q D4/h |
C4/q C4/q G4/q G4/q | A4/q A4/q G4/h | F4/q F4/q E4/q E4/q | D4/q D4/q C4/h`;
const twinkleLH = `
C3/w | F3/h C3/h | F3/h C3/h | G2/h C3/h |
C3/h G2/h | C3/h G2/h | C3/h G2/h | C3/h G2/h |
C3/w | F3/h C3/h | F3/h C3/h | G2/h C3/h`;

const maryRH = `
E4/q D4/q C4/q D4/q | E4/q E4/q E4/h | D4/q D4/q D4/h | E4/q G4/q G4/h |
E4/q D4/q C4/q D4/q | E4/q E4/q E4/q E4/q | D4/q D4/q E4/q D4/q | C4/w`;
const maryLH = `C3/w | C3/w | G2/w | C3/w | C3/w | C3/w | G2/w | C3/w`;

const jingleRH = `
E4/q E4/q E4/h | E4/q E4/q E4/h | E4/q G4/q C4/q D4/q | E4/w |
F4/q F4/q F4/q F4/q | F4/q E4/q E4/q E4/e E4/e | E4/q D4/q D4/q E4/q | D4/h G4/h |
E4/q E4/q E4/h | E4/q E4/q E4/h | E4/q G4/q C4/q D4/q | E4/w |
F4/q F4/q F4/q F4/q | F4/q E4/q E4/q E4/e E4/e | G4/q G4/q F4/q D4/q | C4/w`;
const jingleLH = `
C3/w | C3/w | C3/h G2/h | C3/w | F3/w | F3/h C3/h | D3/h G2/h | G2/w |
C3/w | C3/w | C3/h G2/h | C3/w | F3/w | F3/h C3/h | G2/w | C3/w`;

const birthdayRH = `
G3/e. G3/s | A3/q G3/q C4/q | B3/h G3/e. G3/s | A3/q G3/q D4/q | C4/h G3/e. G3/s |
G4/q E4/q C4/q | B3/q A3/q F4/e. F4/s | E4/q C4/q D4/q | C4/h.`;
const birthdayLH = `r/q | C3/h. | G2/h. | G2/h. | C3/h. | C3/h. | F2/h. | C3/h G2/q | C3/h.`;

const minuetRH = `
D5/q G4/e A4/e B4/e C5/e | D5/q G4/q G4/q | E5/q C5/e D5/e E5/e F#5/e | G5/q G4/q G4/q |
C5/q D5/e C5/e B4/e A4/e | B4/q C5/e B4/e A4/e G4/e | F#4/q G4/e A4/e B4/e G4/e | A4/h. |
D5/q G4/e A4/e B4/e C5/e | D5/q G4/q G4/q | E5/q C5/e D5/e E5/e F#5/e | G5/q G4/q G4/q |
C5/q D5/e C5/e B4/e A4/e | B4/q C5/e B4/e A4/e G4/e | A4/q B4/e A4/e G4/e F#4/e | G4/h.`;
const minuetLH = `
G3+B3/h. | B3/h. | C4/h. | B3/h. | A3/h. | G3/h. | D4/q B3/q G3/q | D3/h. |
G3+B3/h. | B3/h. | C4/h. | B3/h. | A3/h. | G3/h. | C4/q D4/q D3/q | G3/h.`;

const greenRH = `
A4/q | C5/h D5/q | E5/q. F5/e E5/q | D5/h B4/q | G4/q. A4/e B4/q |
C5/h A4/q | A4/q. G#4/e A4/q | B4/h G#4/q | E4/h A4/q |
C5/h D5/q | E5/q. F5/e E5/q | D5/h B4/q | G4/q. A4/e B4/q |
C5/q. B4/e A4/q | G#4/q. F#4/e G#4/q | A4/h.`;
const greenLH = `
r/q | A2+E3/h. | C3+G3/h. | G2+D3/h. | E2+B2/h. |
A2+E3/h. | A2+E3/h. | E2+B2/h. | E2+B2/h. |
A2+E3/h. | C3+G3/h. | G2+D3/h. | E2+B2/h. |
A2+E3/h. | E2+B2/h. | A2+E3/h.`;

const eliseRH = `
E5/s D#5/s | E5/s D#5/s E5/s B4/s D5/s C5/s | A4/e r/s C4/s E4/s A4/s | B4/e r/s E4/s G#4/s B4/s |
C5/e r/s E4/s E5/s D#5/s | E5/s D#5/s E5/s B4/s D5/s C5/s | A4/e r/s C4/s E4/s A4/s | B4/e r/s E4/s C5/s B4/s | A4/q.`;
const eliseLH = `
r/e | r/e. r/e. | A2/s E3/s A3/s r/e. | E2/s E3/s G#3/s r/e. |
A2/s E3/s A3/s r/e. | r/e. r/e. | A2/s E3/s A3/s r/e. | E2/s E3/s G#3/s r/e. | A2/s E3/s A3/q`;

function bachPrelude(): Note[] {
  // Prélude en Do majeur BWV 846 — 11 premières mesures + accord final
  const bars: string[][] = [
    ['C4', 'E4', 'G4', 'C5', 'E5'],
    ['C4', 'D4', 'A4', 'D5', 'F5'],
    ['B3', 'D4', 'G4', 'D5', 'F5'],
    ['C4', 'E4', 'G4', 'C5', 'E5'],
    ['C4', 'E4', 'A4', 'E5', 'A5'],
    ['C4', 'D4', 'F#4', 'A4', 'D5'],
    ['B3', 'D4', 'G4', 'D5', 'G5'],
    ['B3', 'C4', 'E4', 'G4', 'C5'],
    ['A3', 'C4', 'E4', 'G4', 'C5'],
    ['D3', 'A3', 'D4', 'F#4', 'C5'],
    ['G3', 'B3', 'D4', 'G4', 'B4'],
  ];
  const out: Note[] = [];
  bars.forEach((b, i) => {
    const [n1, n2, n3, n4, n5] = b.map(pitch);
    for (let half = 0; half < 2; half++) {
      const t = i * 4 + half * 2;
      out.push({ midi: n1, time: t, dur: 2, hand: 'L', finger: 5 });
      out.push({ midi: n2, time: t + 0.25, dur: 1.75, hand: 'L', finger: 3 });
      [n3, n4, n5, n3, n4, n5].forEach((m, k) =>
        out.push({ midi: m, time: t + 0.5 + k * 0.25, dur: 0.25, hand: 'R', finger: [1, 3, 5, 1, 3, 5][k] }),
      );
    }
  });
  out.push({ midi: pitch('C3'), time: 44, dur: 4, hand: 'L' });
  out.push({ midi: pitch('G3'), time: 44, dur: 4, hand: 'L' });
  out.push({ midi: pitch('E4'), time: 44, dur: 4, hand: 'R' });
  out.push({ midi: pitch('C5'), time: 44, dur: 4, hand: 'R' });
  return out;
}

const canonRH = `
F#5/h E5/h | D5/h C#5/h | B4/h A4/h | B4/h C#5/h |
D5/h C#5/h | B4/h A4/h | G4/h F#4/h | G4/h E4/h |
D4/q F#4/q A4/q G4/q | F#4/q D4/q F#4/q E4/q | D4/q B3/q D4/q A4/q | G4/q B4/q A4/q G4/q |
F#4+A4+D5/w`;
const canonBass = `D3/h A2/h | B2/h F#2/h | G2/h D2/h | G2/h A2/h`;
const canonLH = `${canonBass} | ${canonBass} | ${canonBass} | D2+D3/w`;

const kingRH = `
A3/e B3/e C4/e D4/e E4/e C4/e E4/q | D#4/e B3/e D#4/q D4/e Bb3/e D4/q |
A3/e B3/e C4/e D4/e E4/e C4/e E4/e A4/e | G4/e E4/e C4/e E4/e G4/h |
A3/e B3/e C4/e D4/e E4/e C4/e E4/q | D#4/e B3/e D#4/q D4/e Bb3/e D4/q |
A3/e B3/e C4/e D4/e E4/e C4/e E4/e A4/e | G4/e E4/e C4/e E4/e G4/h`;

const turcaRH = `
B4/s A4/s G#4/s A4/s | C5/e r/e D5/s C5/s B4/s C5/s | E5/e r/e F5/s E5/s D#5/s E5/s |
B5/s A5/s G#5/s A5/s B5/s A5/s G#5/s A5/s | C6/q A5/e C6/e | B5/e A5/e G5/e A5/e |
B5/e A5/e G5/e A5/e | B5/e A5/e G5/e F#5/e | E5/q`;
const turcaLH = `
r/q | A3+C4+E4/e r/e A3+C4+E4/e r/e | A3+C4+E4/e r/e A3+C4+E4/e r/e |
A3+C4+E4/e A3+C4+E4/e A3+C4+E4/e A3+C4+E4/e | A3+C4+E4/e r/e A3+C4+E4/e r/e | E3+G3+B3/e r/e E3+G3+B3/e r/e |
A3+C4+E4/e r/e A3+C4+E4/e r/e | E3+G3+B3/e r/e E3+B3/e r/e | E3+G#3+B3/q`;

const kingLowered = seq(kingRH, 'R');

export const SONGS: Song[] = [
  S(
    { id: 'mary', title: 'Marie avait un petit agneau', composer: 'Traditionnel', bpm: 90, timeSig: [4, 4], level: 1, tags: ['comptine', 'débutant'] },
    fiveFinger(seq(maryRH, 'R'), 'R', 'C4'),
    fiveFinger(seq(maryLH, 'L'), 'L', 'C3'),
  ),
  S(
    { id: 'clair', title: 'Au clair de la lune', composer: 'Traditionnel', bpm: 90, timeSig: [4, 4], level: 1, tags: ['comptine', 'débutant'] },
    fiveFinger(seq(clairRH, 'R'), 'R', 'C4'),
    seq(clairLH, 'L'),
  ),
  S(
    { id: 'jacques', title: 'Frère Jacques', composer: 'Traditionnel', bpm: 100, timeSig: [4, 4], level: 1, tags: ['comptine', 'débutant'] },
    fiveFinger(seq(jacquesRH, 'R'), 'R', 'C4'),
    seq(jacquesLH, 'L'),
  ),
  S(
    { id: 'twinkle', title: 'Ah ! vous dirai-je, maman', composer: 'Traditionnel', bpm: 96, timeSig: [4, 4], level: 1, tags: ['comptine', 'débutant'] },
    fiveFinger(seq(twinkleRH, 'R'), 'R', 'C4'),
    seq(twinkleLH, 'L'),
  ),
  S(
    { id: 'ode', title: 'Hymne à la joie', composer: 'L. van Beethoven', bpm: 100, timeSig: [4, 4], level: 2, tags: ['classique', 'débutant'] },
    fiveFinger(seq(odeRH, 'R'), 'R', 'C4'),
    seq(odeLH, 'L'),
  ),
  S(
    { id: 'jingle', title: 'Vive le vent (Jingle Bells)', composer: 'J. L. Pierpont', bpm: 112, timeSig: [4, 4], level: 2, tags: ['noël'] },
    fiveFinger(seq(jingleRH, 'R'), 'R', 'C4'),
    seq(jingleLH, 'L'),
  ),
  S(
    { id: 'birthday', title: 'Joyeux anniversaire', composer: 'M. & P. Hill', bpm: 100, timeSig: [3, 4], pickup: 1, level: 2, tags: ['fête'] },
    seq(birthdayRH, 'R'),
    seq(birthdayLH, 'L'),
  ),
  S(
    { id: 'king', title: "Dans l'antre du roi de la montagne", composer: 'E. Grieg', bpm: 104, timeSig: [4, 4], flats: false, level: 2, tags: ['classique'], note: 'Transposé en la mineur, main gauche à l’octave.' },
    kingLowered,
    transpose(kingLowered, -12, 'L'),
  ),
  S(
    { id: 'greensleeves', title: 'Greensleeves', composer: 'Traditionnel anglais', bpm: 100, timeSig: [3, 4], pickup: 1, level: 3, tags: ['traditionnel'] },
    seq(greenRH, 'R'),
    seq(greenLH, 'L'),
  ),
  S(
    { id: 'minuet', title: 'Menuet en sol majeur', composer: 'C. Petzold (attr. J. S. Bach)', bpm: 108, timeSig: [3, 4], level: 3, tags: ['classique', 'baroque'], note: 'Main gauche simplifiée.' },
    seq(minuetRH, 'R'),
    seq(minuetLH, 'L'),
  ),
  S(
    { id: 'canon', title: 'Canon en ré (simplifié)', composer: 'J. Pachelbel', bpm: 66, timeSig: [4, 4], level: 3, tags: ['classique', 'baroque'] },
    seq(canonRH, 'R'),
    seq(canonLH, 'L'),
  ),
  S(
    { id: 'elise', title: 'Lettre à Élise (thème)', composer: 'L. van Beethoven', bpm: 66, timeSig: [3, 8], pickup: 0.5, level: 4, tags: ['classique', 'romantique'] },
    seq(eliseRH, 'R'),
    seq(eliseLH, 'L'),
  ),
  S(
    { id: 'prelude', title: 'Prélude en do majeur, BWV 846', composer: 'J. S. Bach', bpm: 60, timeSig: [4, 4], level: 4, tags: ['classique', 'baroque'], note: 'Mesures 1 à 11.' },
    bachPrelude(),
  ),
  S(
    { id: 'turca', title: 'Marche turque (thème)', composer: 'W. A. Mozart', bpm: 100, timeSig: [2, 4], pickup: 1, level: 5, tags: ['classique'], note: 'Accompagnement simplifié.' },
    seq(turcaRH, 'R'),
    seq(turcaLH, 'L'),
  ),
];

