import { inputBus } from './bus';
import { sharedAudioContext } from '../audio/context';
import type { NoteEventOut } from './transcriber';

export type MicStatus = 'off' | 'starting' | 'on' | 'denied' | 'unsupported' | 'error';

export interface MicAnalysis {
  level: number;
  /** accord du piano estimé, en cents par rapport au la 440 */
  tuning: number;
  confidence: number;
  active: number[];
  measuredRate?: number;
  usedRate?: number;
  gaps?: number;
}

export interface MicDiag {
  ua: string;
  ios: boolean;
  path: 'worklet' | 'script';
  contextRate: number;
  trackSettings: Record<string, unknown>;
}

/** iPhone / iPad (y compris iPadOS qui se présente comme un Mac) */
export const isIOS =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1));

export interface MicDump {
  samples: Float32Array;
  rate: number;
  events: { type: string; midi: number; time: number; prob?: number }[];
  lastEndMs: number;
  measuredRate: number;
  usedRate: number;
  gaps: number;
  diag: MicDiag | null;
}

type Listener = (s: MicStatus) => void;
type AnalysisListener = (a: MicAnalysis) => void;

// Processeur AudioWorklet : regroupe les échantillons par blocs de 1024 et les envoie
// directement au worker d'analyse, avec l'horodatage du dernier échantillon (temps du contexte audio).
const WORKLET = `
class PianoCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1024);
    this.n = 0;
    this.out = null;
    this.port.onmessage = (e) => { if (e.data && e.data.port) this.out = e.data.port; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && this.out) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) {
          const endMs = (currentTime + i / sampleRate) * 1000;
          this.out.postMessage({ samples: this.buf, endMs }, [this.buf.buffer]);
          this.buf = new Float32Array(1024);
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('piano-capture', PianoCapture);
`;

const workletLoaded = new WeakSet<BaseAudioContext>();

/**
 * Micro → AudioWorklet → Worker (reconnaissance des notes) → bus d'entrées.
 */
class MicInput {
  status: MicStatus = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'off' : 'unsupported';
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private nodes: AudioNode[] = [];
  private listeners = new Set<Listener>();
  private analysisListeners = new Set<AnalysisListener>();
  private expected: number[] = [];
  /** notes que l'application joue elle-même (accompagnement), à ne pas attribuer à l'élève */
  private suppressed = new Map<number, number>();
  sensitivity = 0.6;
  deviceId: string | null = null;
  analysis: MicAnalysis = { level: 0, tuning: 0, confidence: 0, active: [] };
  diag: MicDiag | null = null;
  private dumpResolve: ((d: MicDump) => void) | null = null;

  get level() {
    return this.analysis.level;
  }

  onStatus(fn: Listener) {
    this.listeners.add(fn);
    fn(this.status);
    return () => {
      this.listeners.delete(fn);
    };
  }

  onAnalysis(fn: AnalysisListener) {
    this.analysisListeners.add(fn);
    return () => {
      this.analysisListeners.delete(fn);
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

  /** conversion temps du contexte audio (ms) → performance.now() */
  private ctxToPerf(ms: number) {
    const ctx = this.ctx;
    if (!ctx) return performance.now();
    const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
    if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
      return ms - ts.contextTime * 1000 + ts.performanceTime;
    }
    return ms - ctx.currentTime * 1000 + performance.now();
  }

  async start(deviceId?: string | null) {
    if (this.status === 'unsupported') return;
    if (deviceId !== undefined) this.deviceId = deviceId;
    this.stop(false);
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
      const track = this.stream.getAudioTracks()[0];
      const settings = (track?.getSettings?.() ?? {}) as MediaTrackSettings & Record<string, unknown>;
      // contexte partagé avec le son de l'app (un seul contexte : plus fiable sur iPhone)
      const ctx = sharedAudioContext();
      this.ctx = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      const src = ctx.createMediaStreamSource(this.stream);
      const worker = new Worker(new URL('./micWorker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.onmessage = (e) => this.onWorker(e.data);
      const sink = ctx.createGain();
      sink.gain.value = 0;
      sink.connect(ctx.destination);

      // L'enregistrement par AudioWorklet perd des échantillons sur certains iPhone (bug WebKit) :
      // on y utilise le ScriptProcessor, plus ancien mais fiable.
      const forceScript = typeof location !== 'undefined' && location.search.includes('capture=script');
      const useWorklet = !isIOS && !forceScript && !!ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined';
      if (useWorklet) {
        if (!workletLoaded.has(ctx)) {
          const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
          await ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          workletLoaded.add(ctx);
        }
        const node = new AudioWorkletNode(ctx, 'piano-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
        const ch = new MessageChannel();
        node.port.postMessage({ port: ch.port1 }, [ch.port1]);
        worker.postMessage({ type: 'init', sampleRate: ctx.sampleRate, sensitivity: this.sensitivity, port: ch.port2 }, [ch.port2]);
        src.connect(node);
        node.connect(sink);
        this.nodes = [src, node, sink];
      } else {
        const sp = ctx.createScriptProcessor(2048, 1, 1);
        worker.postMessage({ type: 'init', sampleRate: ctx.sampleRate, sensitivity: this.sensitivity });
        let t = -1;
        sp.onaudioprocess = (ev) => {
          const data = new Float32Array(ev.inputBuffer.getChannelData(0));
          // horloge continue basée sur le nombre d'échantillons (playbackTime n'est pas fiable partout)
          const now = ctx.currentTime * 1000;
          const step = (data.length / ctx.sampleRate) * 1000;
          t = t < 0 || Math.abs(now - (t + step)) > 250 ? now : t + step;
          worker.postMessage({ type: 'audio', samples: data, endMs: t }, [data.buffer]);
        };
        src.connect(sp);
        sp.connect(sink);
        this.nodes = [src, sp, sink];
      }
      this.diag = {
        ua: navigator.userAgent,
        ios: isIOS,
        path: useWorklet ? 'worklet' : 'script',
        contextRate: ctx.sampleRate,
        trackSettings: { ...settings },
      };
      worker.postMessage({ type: 'expected', notes: this.expected });
      this.set('on');
    } catch (err) {
      const name = (err as DOMException)?.name;
      this.set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error');
      this.stop(false);
    }
  }

  private onWorker(m: { type: string; events?: NoteEventOut[] } & Partial<MicAnalysis>) {
    if (m.type === 'events' && m.events) {
      const now = performance.now();
      for (const e of m.events) {
        const time = this.ctxToPerf(e.time);
        if (e.type === 'on') {
          const until = this.suppressed.get(e.midi);
          if (until && until > now) continue;
        }
        inputBus.emit({ type: e.type, midi: e.midi, velocity: e.velocity, source: 'mic', time });
      }
    } else if (m.type === 'status') {
      this.analysis = {
        level: m.level ?? 0,
        tuning: m.tuning ?? 0,
        confidence: m.confidence ?? 0,
        active: m.active ?? [],
        measuredRate: m.measuredRate,
        usedRate: m.usedRate,
        gaps: m.gaps,
      };
      this.analysisListeners.forEach((l) => l(this.analysis));
    } else if (m.type === 'dump' && this.dumpResolve) {
      const d = m as unknown as MicDump;
      this.dumpResolve({ ...d, diag: this.diag });
      this.dumpResolve = null;
    }
  }

  stop(updateStatus = true) {
    this.worker?.postMessage({ type: 'stop' });
    const w = this.worker;
    if (w) setTimeout(() => w.terminate(), 200);
    this.worker = null;
    this.nodes.forEach((n) => n.disconnect());
    this.nodes = [];
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx = null;
    inputBus.releaseAll('mic');
    this.analysis = { level: 0, tuning: 0, confidence: 0, active: [] };
    if (updateStatus && this.status !== 'unsupported') this.set('off');
  }

  setSensitivity(v: number) {
    this.sensitivity = v;
    this.worker?.postMessage({ type: 'sensitivity', value: v });
  }

  setExpected(notes: number[]) {
    if (notes.length === this.expected.length && notes.every((n, i) => n === this.expected[i])) return;
    this.expected = notes;
    this.worker?.postMessage({ type: 'expected', notes });
  }

  /** Les notes jouées par l'app pendant `ms` (et leurs harmoniques) ne doivent pas être comptées comme jouées par l'élève. */
  suppress(midi: number, ms: number) {
    const until = performance.now() + ms;
    for (const d of [0, 12, 19, 24, -12]) this.suppressed.set(midi + d, Math.max(this.suppressed.get(midi + d) ?? 0, until));
  }

  /** Récupère les dernières secondes d'audio brut reçues par l'analyse (diagnostic). */
  dump(seconds = 30): Promise<MicDump | null> {
    if (!this.worker) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.dumpResolve = resolve;
      this.worker!.postMessage({ type: 'dump', seconds });
      setTimeout(() => {
        if (this.dumpResolve === resolve) {
          this.dumpResolve = null;
          resolve(null);
        }
      }, 3000);
    });
  }
}

export const micInput = new MicInput();
