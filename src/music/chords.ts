import { noteName, type Naming } from './theory';

const SHAPES: [string, number[]][] = [
  ['', [0, 4, 7]],
  ['m', [0, 3, 7]],
  ['7', [0, 4, 7, 10]],
  ['maj7', [0, 4, 7, 11]],
  ['m7', [0, 3, 7, 10]],
  ['m7♭5', [0, 3, 6, 10]],
  ['dim7', [0, 3, 6, 9]],
  ['dim', [0, 3, 6]],
  ['aug', [0, 4, 8]],
  ['sus2', [0, 2, 7]],
  ['sus4', [0, 5, 7]],
  ['6', [0, 4, 7, 9]],
  ['m6', [0, 3, 7, 9]],
  ['add9', [0, 2, 4, 7]],
  ['7 (sans quinte)', [0, 4, 10]],
  ['5', [0, 7]],
];

/** Nom d'accord à partir des notes tenues (ex. « Do », « Lam/Do », « Sol7 »). */
export function chordName(midis: number[], naming: Naming = 'fr'): string | null {
  if (midis.length < 2) return null;
  const sorted = [...midis].sort((a, b) => a - b);
  const pcs = [...new Set(sorted.map((m) => m % 12))];
  if (pcs.length < 2) return null;
  const bass = sorted[0] % 12;
  for (const [suffix, shape] of SHAPES) {
    if (shape.length !== pcs.length) continue;
    for (const root of pcs) {
      const rel = pcs.map((p) => (p - root + 12) % 12).sort((a, b) => a - b);
      if (rel.every((r, i) => r === shape[i])) {
        const rn = noteName(root, naming);
        const minor = suffix.startsWith('m') && !suffix.startsWith('maj');
        const label = naming === 'fr' && minor ? `${rn}m${suffix.slice(1)}` : `${rn}${suffix}`;
        return bass !== root ? `${label}/${noteName(bass, naming)}` : label;
      }
    }
  }
  return null;
}
