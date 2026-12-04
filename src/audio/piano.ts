import * as Tone from 'tone';
import { sharedAudioContext } from './context';

/** Piano échantillonné (Salamander Grand Piano, licence libre) + métronome. */
class PianoSound {
  private sampler: Tone.Sampler | null = null;
  private synth: Tone.PolySynth | null = null;
  private click: Tone.MembraneSynth | null = null;
  private clickHi: Tone.MetalSynth | null = null;
  private vol!: Tone.Volume;
  private volDb = -4;
  ready = false;
  loading: Promise<void> | null = null;
  private held = new Set<number>();

  async start() {
    sharedAudioContext();
    await Tone.start();
    if (!this.loading) this.loading = this.load();
    return this.loading;
  }

  private load(): Promise<void> {
    const urls: Record<string, string> = {};
    const names = ['C', 'Ds', 'Fs', 'A'];
    for (let o = 1; o <= 7; o++) for (const n of names) urls[`${n.replace('s', '#')}${o}`] = `${n}${o}.mp3`;
    urls['A0'] = 'A0.mp3';
    urls['C8'] = 'C8.mp3';
    this.vol = new Tone.Volume(this.volDb).toDestination();
    this.click = new Tone.MembraneSynth({ pitchDecay: 0.008, octaves: 2, envelope: { attack: 0.001, decay: 0.08, sustain: 0 } }).connect(this.vol);
    this.click.volume.value = -10;
    this.clickHi = new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.05, release: 0.01 }, harmonicity: 5.1, modulationIndex: 16, resonance: 3000, octaves: 1 }).connect(this.vol);
    this.clickHi.volume.value = -22;
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.useSynth();
        resolve();
      }, 15000);
      try {
        this.sampler = new Tone.Sampler({
          urls,
          baseUrl: 'https://tonejs.github.io/audio/salamander/',
          release: 1.2,
          onload: () => {
            clearTimeout(timeout);
            this.ready = true;
            resolve();
          },
          onerror: () => {
            clearTimeout(timeout);
            this.useSynth();
            resolve();
          },
        }).connect(this.vol);
      } catch {
        clearTimeout(timeout);
        this.useSynth();
        resolve();
      }
    });
  }

  private useSynth() {
    if (this.synth) return;
    this.sampler = null;
    this.synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle8' },
      envelope: { attack: 0.005, decay: 0.6, sustain: 0.25, release: 0.8 },
    }).connect(this.vol);
    this.synth.maxPolyphony = 64;
    this.ready = true;
  }

  get usingSamples() {
    return !!this.sampler && this.ready;
  }

  setVolume(db: number) {
    this.volDb = db;
    if (this.vol) this.vol.volume.value = db;
  }

  private get inst() {
    return this.sampler ?? this.synth;
  }

  noteOn(midi: number, velocity = 90) {
    const i = this.inst;
    if (!i || !this.ready) return;
    const f = Tone.Frequency(midi, 'midi').toNote();
    if (this.held.has(midi)) i.triggerRelease(f);
    i.triggerAttack(f, Tone.now(), velocity / 127);
    this.held.add(midi);
  }

  noteOff(midi: number) {
    const i = this.inst;
    if (!i || !this.held.has(midi)) return;
    i.triggerRelease(Tone.Frequency(midi, 'midi').toNote(), Tone.now() + 0.02);
    this.held.delete(midi);
  }

  /** joue une note de durée fixe (secondes), éventuellement après `delay` secondes */
  play(midi: number, dur: number, velocity = 80, delay = 0) {
    const i = this.inst;
    if (!i || !this.ready) return;
    i.triggerAttackRelease(Tone.Frequency(midi, 'midi').toNote(), Math.max(0.05, dur), Tone.now() + Math.max(0, delay), velocity / 127);
  }

  tick(accent: boolean, delay = 0) {
    const t = Tone.now() + Math.max(0, delay);
    if (accent) this.clickHi?.triggerAttackRelease('C6', 0.03, t, 0.9);
    else this.click?.triggerAttackRelease('C5', 0.03, t, 0.6);
  }

  allOff() {
    this.sampler?.releaseAll();
    this.synth?.releaseAll();
    this.held.clear();
  }
}

export const piano = new PianoSound();
