import { useSyncExternalStore } from 'react';
import type { Naming } from '../music/theory';

export type View = 'falling' | 'staff';

export interface Settings {
  naming: Naming;
  showNoteNames: boolean;
  showFingers: boolean;
  view: View;
  /** jouer le son de l'app quand l'élève appuie (clavier MIDI muet, clavier d'ordinateur, écran) */
  soundOnInput: boolean;
  metronome: boolean;
  volume: number; // dB
  micSensitivity: number; // 0..1
  /** décalage de calibrage (ms) appliqué aux attaques détectées */
  latencyMs: number;
  midiDevice: string | null;
  micDevice: string | null;
  preferredInput: 'midi' | 'mic' | 'keyboard';
  fullKeyboard: boolean;
  dailyGoalMin: number;
  onboarded: boolean;
}

export interface Score {
  best: number; // 0..100
  stars: number;
  plays: number;
  last: number; // timestamp
}

export interface Progress {
  /** clé : songId|hands|mode */
  scores: Record<string, Score>;
  /** étapes de leçon réussies : lessonId#index -> étoiles */
  steps: Record<string, number>;
  /** secondes pratiquées par jour (AAAA-MM-JJ) */
  practice: Record<string, number>;
  notesPlayed: number;
}

const SKEY = 'piano.settings.v1';
const PKEY = 'piano.progress.v1';

const defaultSettings: Settings = {
  naming: 'fr',
  showNoteNames: true,
  showFingers: true,
  view: 'falling',
  soundOnInput: true,
  metronome: false,
  volume: -4,
  micSensitivity: 0.6,
  latencyMs: 0,
  midiDevice: null,
  micDevice: null,
  preferredInput: 'midi',
  fullKeyboard: false,
  dailyGoalMin: 10,
  onboarded: false,
};

const defaultProgress: Progress = { scores: {}, steps: {}, practice: {}, notesPlayed: 0 };

function load<T>(key: string, def: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...def, ...JSON.parse(raw) } : def;
  } catch {
    return def;
  }
}

function createStore<T>(key: string, def: T) {
  let state = load(key, def);
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch {
        /* ignore */
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    reset() {
      state = def;
      localStorage.removeItem(key);
      listeners.forEach((l) => l());
    },
  };
}

export const settingsStore = createStore<Settings>(SKEY, defaultSettings);
export const progressStore = createStore<Progress>(PKEY, defaultProgress);

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
}
export function useProgress(): Progress {
  return useSyncExternalStore(progressStore.subscribe, progressStore.get);
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function addPractice(sec: number) {
  if (sec <= 0) return;
  progressStore.set((p) => ({ practice: { ...p.practice, [today()]: (p.practice[today()] ?? 0) + sec } }));
}

export function recordScore(key: string, accuracy: number, stars: number) {
  progressStore.set((p) => {
    const prev = p.scores[key];
    return {
      scores: {
        ...p.scores,
        [key]: {
          best: Math.max(prev?.best ?? 0, accuracy),
          stars: Math.max(prev?.stars ?? 0, stars),
          plays: (prev?.plays ?? 0) + 1,
          last: Date.now(),
        },
      },
    };
  });
}

export function recordStep(stepKey: string, stars: number) {
  progressStore.set((p) => ({ steps: { ...p.steps, [stepKey]: Math.max(p.steps[stepKey] ?? 0, stars) } }));
}

export function streak(p: Progress): number {
  let n = 0;
  const d = new Date();
  // la série continue si on a joué aujourd'hui ou hier
  if (!p.practice[today()]) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if ((p.practice[k] ?? 0) >= 30) {
      n++;
      d.setDate(d.getDate() - 1);
    } else break;
  }
  return n;
}
