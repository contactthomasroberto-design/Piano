/// <reference lib="webworker" />
/**
 * Worker d'analyse : reçoit l'audio du micro (depuis l'AudioWorklet, via un MessagePort)
 * et renvoie les notes reconnues au thread principal. Toute l'analyse se fait ici pour ne
 * jamais ralentir l'affichage.
 */
import { MicTranscriber } from './transcriber';

let tr: MicTranscriber | null = null;
let audioPort: MessagePort | null = null;
let lastStatus = 0;

function onAudio(samples: Float32Array, endMs: number) {
  if (!tr) return;
  const events = tr.push(samples, endMs);
  if (events.length) postMessage({ type: 'events', events });
  if (endMs - lastStatus > 60) {
    lastStatus = endMs;
    postMessage({ type: 'status', level: tr.level, tuning: tr.tuningCents, confidence: tr.tuner.confidence, active: tr.activeNotes });
  }
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    tr = new MicTranscriber(m.sampleRate);
    tr.setSensitivity(m.sensitivity ?? 0.6);
    if (m.port) {
      audioPort = m.port as MessagePort;
      audioPort.onmessage = (ev) => onAudio(ev.data.samples, ev.data.endMs);
    }
  } else if (m.type === 'audio') {
    onAudio(m.samples, m.endMs);
  } else if (m.type === 'expected') {
    tr?.setExpected(m.notes);
  } else if (m.type === 'sensitivity') {
    tr?.setSensitivity(m.value);
  } else if (m.type === 'stop') {
    if (tr) postMessage({ type: 'events', events: tr.reset() });
    tr = null;
    audioPort?.close();
    audioPort = null;
  }
};
