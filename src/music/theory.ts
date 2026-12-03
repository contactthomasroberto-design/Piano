import type { Hand, Note } from './types';

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" -> 60, "F#5" -> 78, "Bb3" -> 58 */
export function pitch(name: string): number {
  const m = /^([A-G])(#|b|x)?(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`Note invalide: ${name}`);
  let pc = LETTER_PC[m[1]];
  if (m[2] === '#') pc += 1;
  else if (m[2] === 'b') pc -= 1;
  else if (m[2] === 'x') pc += 2;
  return (parseInt(m[3], 10) + 1) * 12 + pc;
}

const DUR: Record<string, number> = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25, t: 0.125 };

function parseDur(code: string): number {
  // ex: "q", "q.", "h.", "e3" (triolet de croches)
  const m = /^([whqest])(\.{0,2})(3)?$/.exec(code);
  if (!m) throw new Error(`Durée invalide: ${code}`);
  let d = DUR[m[1]];
  if (m[2] === '.') d *= 1.5;
  if (m[2] === '..') d *= 1.75;
  if (m[3]) d = (d * 2) / 3;
  return d;
}

/**
 * Mini-langage de saisie :
 *   "E4/q C4+E4+G4/h r/e D#5/e.@3 |"
 * - pitch(es) séparées par "+", "/" + durée, "@" + doigté optionnel (un par note, ex @135)
 * - "r" = silence ; "|" = barre de mesure (ignorée, juste pour la lisibilité)
 */
export function seq(src: string, hand: Hand, start = 0): Note[] {
  const out: Note[] = [];
  let t = start;
  for (const raw of src.split(/\s+/)) {
    const tok = raw.trim();
    if (!tok || tok === '|') continue;
    const [body, fingers] = tok.split('@');
    const slash = body.lastIndexOf('/');
    if (slash < 0) throw new Error(`Token sans durée: ${tok}`);
    const pitches = body.slice(0, slash);
    const d = parseDur(body.slice(slash + 1));
    if (pitches !== 'r') {
      pitches.split('+').forEach((p, i) => {
        const f = fingers ? parseInt(fingers[i] ?? fingers[0], 10) : undefined;
        out.push({ midi: pitch(p), time: t, dur: d, hand, finger: Number.isNaN(f) ? undefined : f });
      });
    }
    t += d;
  }
  return out;
}

export function transpose(notes: Note[], semis: number, hand?: Hand): Note[] {
  return notes.map((n) => ({ ...n, midi: n.midi + semis, hand: hand ?? n.hand, finger: hand ? undefined : n.finger }));
}

export function shift(notes: Note[], beats: number): Note[] {
  return notes.map((n) => ({ ...n, time: n.time + beats }));
}

export function seqEnd(notes: Note[]): number {
  return notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
}

export const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);

const NAMES_EN_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const NAMES_EN_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const NAMES_FR_SHARP = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const NAMES_FR_FLAT = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

export type Naming = 'fr' | 'en';

export function noteName(midi: number, naming: Naming = 'fr', flats = false, withOctave = false): string {
  const pc = ((midi % 12) + 12) % 12;
  const table = naming === 'fr' ? (flats ? NAMES_FR_FLAT : NAMES_FR_SHARP) : flats ? NAMES_EN_FLAT : NAMES_EN_SHARP;
  // Convention française : Do3 = C4 (do central)
  const oct = Math.floor(midi / 12) - 1 - (naming === 'fr' ? 1 : 0);
  return withOctave ? `${table[pc]}${oct}` : table[pc];
}

export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Position diatonique (pas de portée) d'une note : C4 = 28 (index diatonique absolu),
 * avec l'altération à afficher.
 */
export function diatonic(midi: number, flats = false): { step: number; acc: '' | '♯' | '♭' } {
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  const sharpMap: [number, '' | '♯'][] = [
    [0, ''], [0, '♯'], [1, ''], [1, '♯'], [2, ''], [3, ''], [3, '♯'], [4, ''], [4, '♯'], [5, ''], [5, '♯'], [6, ''],
  ];
  const flatMap: [number, '' | '♭'][] = [
    [0, ''], [1, '♭'], [1, ''], [2, '♭'], [2, ''], [3, ''], [4, '♭'], [4, ''], [5, '♭'], [5, ''], [6, '♭'], [6, ''],
  ];
  const [s, acc] = flats ? flatMap[pc] : sharpMap[pc];
  return { step: oct * 7 + s, acc };
}
