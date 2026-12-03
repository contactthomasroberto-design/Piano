export type InputSource = 'midi' | 'mic' | 'keyboard' | 'screen';

export interface NoteEvent {
  type: 'on' | 'off';
  midi: number;
  velocity: number;
  source: InputSource;
  /** horodatage (ms, base performance.now) du début réel de la note */
  time: number;
}

type Listener = (e: NoteEvent) => void;

/** Point d'entrée unique pour toutes les sources (MIDI, micro, clavier d'ordinateur, écran tactile). */
class InputBus {
  private listeners = new Set<Listener>();
  readonly held = new Map<number, InputSource>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  emit(e: NoteEvent) {
    if (e.type === 'on') this.held.set(e.midi, e.source);
    else {
      if (this.held.get(e.midi) !== e.source) return;
      this.held.delete(e.midi);
    }
    for (const l of this.listeners) l(e);
  }

  releaseAll(source?: InputSource) {
    for (const [midi, src] of [...this.held]) {
      if (!source || src === source) this.emit({ type: 'off', midi, velocity: 0, source: src, time: performance.now() });
    }
  }
}

export const inputBus = new InputBus();
