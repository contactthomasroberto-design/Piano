import { inputBus } from './bus';
import { NoteTracker, PolyPitchDetector, type FrameResult } from './pitchDetector';

export type MicStatus = 'off' | 'starting' | 'on' | 'denied' | 'unsupported' | 'error';

type Listener = (s: MicStatus) => void;
type FrameListener = (f: FrameResult & { minMidi: number }) => void;

/**
 * Capture micro + détection polyphonique. L'analyse tourne toutes les ~16 ms
 * sur les derniers échantillons fournis par un AnalyserNode.
 */
class MicInput {
  status: MicStatus = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'off' : 'unsupported';
  detector: PolyPitchDetector | null = null;
  private tracker = new NoteTracker(70);
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private timer: number | null = null;
  private data: Float32Array<ArrayBuffer> | null = null;
  private listeners = new Set<Listener>();
  private frameListeners = new Set<FrameListener>();
  private expected: number[] = [];
  /** ignorer les notes que l'application joue elle-même (accompagnement) */
  private suppressed = new Map<number, number>();
  sensitivity = 0.6;
  deviceId: string | null = null;
  level = 0;

  onStatus(fn: Listener) {
    this.listeners.add(fn);
    fn(this.status);
    return () => {
      this.listeners.delete(fn);
    };
  }

  onFrame(fn: FrameListener) {
    this.frameListeners.add(fn);
    return () => {
      this.frameListeners.delete(fn);
    };
  }

  private set(s: MicStatus) {
    this.status = s;
    this.listeners.forEach((l) => l(s));
  }

  async listDevices(): Promise<MediaDeviceInfo[]> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'audioinput');
    } catch {
      return [];
    }
  }

  async start(deviceId?: string | null) {
    if (this.status === 'unsupported') return;
    if (deviceId !== undefined) this.deviceId = deviceId;
    this.stop();
    this.set('starting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: this.deviceId ? { exact: this.deviceId } : undefined,
          // indispensable : sinon le navigateur « nettoie » le son du piano
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.detector = new PolyPitchDetector({ sampleRate: this.ctx.sampleRate, sensitivity: this.sensitivity });
      const saved = loadNoise(this.ctx.sampleRate);
      if (saved) this.detector.setNoiseProfile(saved.profile, saved.rms);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = Math.min(32768, this.detector.windowSize);
      this.analyser.smoothingTimeConstant = 0;
      src.connect(this.analyser);
      this.data = new Float32Array(this.analyser.fftSize);
      this.detector.setExpected(this.expected);
      this.tracker = new NoteTracker(Math.round((this.detector.windowSize / this.ctx.sampleRate) * 1000 * 0.4));
      this.tracker.setExpected(this.expected);
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.timer = window.setInterval(() => this.tick(), 16);
      this.set('on');
    } catch (err) {
      const name = (err as DOMException)?.name;
      this.set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error');
      this.stop(false);
    }
  }

  stop(updateStatus = true) {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.analyser = null;
    for (const e of this.tracker.reset(performance.now())) inputBus.emit({ ...e, source: 'mic' });
    if (updateStatus && this.status !== 'unsupported') this.set('off');
  }

  setSensitivity(v: number) {
    this.sensitivity = v;
    if (this.detector) this.detector.sensitivity = v;
  }

  setExpected(notes: number[]) {
    this.expected = notes;
    this.detector?.setExpected(notes);
    this.tracker.setExpected(notes);
  }

  /** Les notes jouées par l'app pendant `ms` ne doivent pas être comptées comme jouées par l'élève. */
  suppress(midi: number, ms: number) {
    this.suppressed.set(midi, performance.now() + ms);
  }

  calibrate(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.detector || !this.ctx) return resolve();
      this.detector.startCalibration(Math.round(1500 / 16));
      const sr = this.ctx.sampleRate;
      const check = window.setInterval(() => {
        if (!this.detector?.isCalibrating) {
          clearInterval(check);
          if (this.detector) saveNoise(sr, this.detector.getNoiseProfile(), this.detector.noiseRms);
          resolve();
        }
      }, 100);
    });
  }

  private tick() {
    if (!this.analyser || !this.data || !this.detector) return;
    this.analyser.getFloatTimeDomainData(this.data);
    const now = performance.now();
    const frame = this.detector.process(this.data);
    this.level = this.level * 0.7 + frame.rms * 0.3;
    this.frameListeners.forEach((l) => l({ ...frame, minMidi: this.detector!.minMidi }));
    const events = this.tracker.update(frame, now, this.detector.minMidi);
    for (const e of events) {
      const until = this.suppressed.get(e.midi);
      if (e.type === 'on' && until && until > now) continue;
      inputBus.emit({ ...e, source: 'mic' });
    }
  }
}

const NOISE_KEY = 'piano.micNoise.v1';
function saveNoise(sr: number, profile: number[], rms: number) {
  try {
    localStorage.setItem(NOISE_KEY, JSON.stringify({ sr, profile, rms }));
  } catch {
    /* ignore */
  }
}
function loadNoise(sr: number): { profile: number[]; rms: number } | null {
  try {
    const raw = localStorage.getItem(NOISE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d.sr === sr ? d : null;
  } catch {
    return null;
  }
}

export const micInput = new MicInput();
