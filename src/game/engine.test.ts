import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio/piano', () => ({ piano: { play: vi.fn(), tick: vi.fn(), allOff: vi.fn(), noteOn: vi.fn(), noteOff: vi.fn() } }));
vi.mock('../input/mic', () => ({ micInput: { setExpected: vi.fn(), suppress: vi.fn() } }));

import { Engine } from './engine';
import { SONGS } from '../music/songs';
import { EXERCISES } from '../music/exercises';
import type { NoteEvent } from '../input/bus';

const mary = SONGS.find((s) => s.id === 'mary')!;
const on = (midi: number, time: number): NoteEvent => ({ type: 'on', midi, velocity: 90, source: 'midi', time });
const off = (midi: number, time: number): NoteEvent => ({ type: 'off', midi, velocity: 0, source: 'midi', time });

describe('songs', () => {
  it('ont des mesures complètes et des notes valides', () => {
    for (const s of [...SONGS, ...EXERCISES]) {
      const bar = (s.timeSig[0] * 4) / s.timeSig[1];
      const end = s.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
      const pickup = s.pickup ?? 0;
      // la fin tombe sur une barre de mesure
      const rem = (((end - pickup) % bar) + bar) % bar;
      expect(rem < 1e-6 || Math.abs(rem - bar) < 1e-6 || Math.abs(rem - (bar - pickup)) < 1e-6, `${s.id} se termine au milieu d'une mesure (${end})`).toBe(true);
      for (const n of s.notes) {
        expect(n.midi).toBeGreaterThanOrEqual(21);
        expect(n.midi).toBeLessThanOrEqual(108);
        if (n.finger !== undefined) expect([1, 2, 3, 4, 5]).toContain(n.finger);
      }
      // les deux mains se terminent ensemble
      const ends = (['L', 'R'] as const).map((h) => s.notes.filter((n) => n.hand === h).reduce((m, n) => Math.max(m, n.time + n.dur), 0)).filter((x) => x > 0);
      if (ends.length === 2 && !s.id.startsWith('ex-')) expect(Math.abs(ends[0] - ends[1]), `${s.id}: mains désynchronisées`).toBeLessThan(1e-6);
    }
  });
});

describe('Engine', () => {
  it('mode Apprendre : attend les bonnes notes puis termine', () => {
    const e = new Engine(mary, { hands: 'R', mode: 'wait', tempo: 1 });
    let finished = false;
    e.onFinish = () => (finished = true);
    let t = 0;
    e.play(t);
    const rh = mary.notes.filter((n) => n.hand === 'R');
    // avance jusqu'au premier groupe
    for (let i = 0; i < 200; i++) e.update((t += 16));
    expect(e.waiting).toBe(true);
    expect(e.beat).toBeCloseTo(0);
    e.handleInput(on(62, t)); // fausse note
    expect(e.stats.wrong).toBe(1);
    for (const n of rh) {
      for (let i = 0; i < 300 && !(e.waiting && Math.abs(e.beat - n.time) < 1e-6); i++) e.update((t += 16));
      e.handleInput(on(n.midi, t));
      e.handleInput(off(n.midi, t + 5));
    }
    for (let i = 0; i < 400; i++) e.update((t += 16));
    expect(finished).toBe(true);
    expect(e.stats.perfect + e.stats.good).toBe(rh.length);
    expect(e.stats.good).toBe(1);
  });

  it('mode Jouer : note parfaite, en retard, manquée, fausse', () => {
    const e = new Engine(mary, { hands: 'R', mode: 'play', tempo: 1 });
    let t = 1000;
    e.play(t);
    const bps = e.bps;
    const rh = mary.notes.filter((n) => n.hand === 'R');
    const startBeat = e.beat;
    const timeOf = (beat: number) => 1000 + ((beat - startBeat) / bps) * 1000;
    const played = new Map<number, number>([
      [0, 0], // parfait
      [1, 120], // en retard (bon)
      [3, -40], // parfait
    ]);
    let i = 0;
    while (!e.finished && i++ < 5000) {
      t += 16;
      for (const [k, off] of [...played]) {
        const target = timeOf(rh[k].time) + off;
        if (t >= target) {
          e.handleInput(on(rh[k].midi, target), t);
          played.delete(k);
        }
      }
      e.update(t);
    }
    expect(e.finished).toBe(true);
    expect(e.stats.perfect).toBe(2);
    expect(e.stats.good).toBe(1);
    expect(e.stats.late).toBe(1);
    expect(e.stats.missed).toBe(rh.length - 3);
  });
});
