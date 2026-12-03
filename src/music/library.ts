import { Midi } from '@tonejs/midi';
import { EXERCISES } from './exercises';
import { SONGS } from './songs';
import type { Note, Song } from './types';

const IMPORT_KEY = 'piano.imports.v1';

function loadImports(): Song[] {
  try {
    const raw = localStorage.getItem(IMPORT_KEY);
    return raw ? (JSON.parse(raw) as Song[]) : [];
  } catch {
    return [];
  }
}

let imported: Song[] = loadImports();

export function allSongs(): Song[] {
  return [...SONGS, ...imported];
}

export function allExercises(): Song[] {
  return EXERCISES;
}

export function getSong(id: string): Song | undefined {
  return SONGS.find((s) => s.id === id) ?? EXERCISES.find((s) => s.id === id) ?? imported.find((s) => s.id === id);
}

function saveImports() {
  try {
    localStorage.setItem(IMPORT_KEY, JSON.stringify(imported));
  } catch {
    // quota dépassé : on garde en mémoire pour la session
  }
}

export function deleteImported(id: string) {
  imported = imported.filter((s) => s.id !== id);
  saveImports();
}

/** Convertit un fichier MIDI standard en morceau jouable. */
export function songFromMidi(buf: ArrayBuffer, fileName: string, splitPoint = 60): Song {
  const midi = new Midi(buf);
  const ppq = midi.header.ppq || 480;
  const tracks = midi.tracks
    .filter((t) => t.notes.length > 0 && t.channel !== 9) // canal 10 = batterie
    .map((t) => ({ t, avg: t.notes.reduce((s, n) => s + n.midi, 0) / t.notes.length }));
  if (tracks.length === 0) throw new Error('Aucune note trouvée dans ce fichier MIDI.');

  const notes: Note[] = [];
  const useTracks = tracks.length >= 2 && tracks.length <= 4;
  const sorted = [...tracks].sort((a, b) => b.avg - a.avg);
  for (const { t } of tracks) {
    const isRightTrack = useTracks ? t === sorted[0].t : null;
    for (const n of t.notes) {
      const hand = isRightTrack === null ? (n.midi >= splitPoint ? 'R' : 'L') : isRightTrack ? 'R' : 'L';
      if (n.midi < 21 || n.midi > 108) continue;
      notes.push({
        midi: n.midi,
        time: Math.round((n.ticks / ppq) * 1000) / 1000,
        dur: Math.max(0.1, Math.round((n.durationTicks / ppq) * 1000) / 1000),
        hand,
      });
    }
  }
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  // supprime le silence initial éventuel (en gardant l'alignement sur la mesure)
  const ts = midi.header.timeSignatures[0]?.timeSignature ?? [4, 4];
  const barBeats = (ts[0] * 4) / ts[1];
  const first = notes[0]?.time ?? 0;
  const trim = Math.floor(first / barBeats) * barBeats;
  for (const n of notes) n.time -= trim;

  const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 120);
  const title = (midi.name || fileName.replace(/\.(mid|midi)$/i, '')).trim() || 'Morceau importé';
  return {
    id: `imp-${Date.now().toString(36)}`,
    title,
    composer: 'Import MIDI',
    bpm,
    timeSig: [ts[0], ts[1]],
    level: 3,
    tags: ['importé'],
    notes,
    imported: true,
  };
}

export function addImported(song: Song) {
  imported = [...imported, song];
  saveImports();
}
