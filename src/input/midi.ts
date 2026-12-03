import { inputBus } from './bus';

export interface MidiDevice {
  id: string;
  name: string;
}

type Listener = (devices: MidiDevice[], status: MidiStatus) => void;
export type MidiStatus = 'unsupported' | 'idle' | 'denied' | 'ready';

class MidiManager {
  private access: MIDIAccess | null = null;
  status: MidiStatus = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator ? 'idle' : 'unsupported';
  devices: MidiDevice[] = [];
  /** id du périphérique choisi ; null = tous */
  selected: string | null = null;
  sustain = false;
  private listeners = new Set<Listener>();

  onChange(fn: Listener) {
    this.listeners.add(fn);
    fn(this.devices, this.status);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify() {
    for (const l of this.listeners) l(this.devices, this.status);
  }

  async enable(): Promise<MidiStatus> {
    if (this.status === 'unsupported') return this.status;
    if (this.access) return this.status;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.refresh();
      this.status = 'ready';
      this.refresh();
    } catch {
      this.status = 'denied';
      this.notify();
    }
    return this.status;
  }

  select(id: string | null) {
    this.selected = id;
    this.refresh();
  }

  private refresh() {
    if (!this.access) return;
    const list: MidiDevice[] = [];
    this.access.inputs.forEach((input) => {
      list.push({ id: input.id, name: input.name || 'Périphérique MIDI' });
      const active = this.selected === null || this.selected === input.id;
      input.onmidimessage = active ? (ev) => this.handle(ev) : null;
    });
    this.devices = list;
    this.notify();
  }

  private handle(ev: MIDIMessageEvent) {
    const d = ev.data;
    if (!d || d.length < 2) return;
    const cmd = d[0] & 0xf0;
    const t = ev.timeStamp || performance.now();
    if (cmd === 0x90 && d[2] > 0) {
      inputBus.emit({ type: 'on', midi: d[1], velocity: d[2], source: 'midi', time: t });
    } else if (cmd === 0x80 || (cmd === 0x90 && d[2] === 0)) {
      inputBus.emit({ type: 'off', midi: d[1], velocity: 0, source: 'midi', time: t });
    } else if (cmd === 0xb0 && d[1] === 64) {
      this.sustain = d[2] >= 64;
    }
  }
}

export const midiManager = new MidiManager();
