/// <reference lib="webworker" />
/**
 * Worker d'analyse : reçoit l'audio du micro (AudioWorklet via MessagePort, ou ScriptProcessor
 * via le thread principal) et renvoie les notes reconnues. Toute l'analyse se fait ici pour ne
 * jamais ralentir l'affichage.
 *
 * Il garde aussi les 30 dernières secondes d'audio brut pour l'enregistrement de diagnostic,
 * et vérifie la cadence réelle des échantillons (certains iPhone annoncent 48 kHz mais livrent
 * autre chose).
 */
import { MicTranscriber } from './transcriber';

let tr: MicTranscriber | null = null;
let audioPort: MessagePort | null = null;
let lastStatus = 0;
let sensitivity = 0.6;
let expected: number[] = [];

// diagnostic
let nominalRate = 48000;
let usedRate = 48000;
let rec: Float32Array | null = null;
let recPos = 0;
let recCount = 0;
let firstWall = -1;
let received = 0;
let measuredRate = 0;
let gaps = 0;
let lastEndMs = -1;
const logEvents: { type: string; midi: number; time: number; prob?: number }[] = [];

function makeTranscriber(rate: number) {
  usedRate = rate;
  tr = new MicTranscriber(rate);
  tr.setSensitivity(sensitivity);
  tr.setExpected(expected);
}

const STANDARD = [8000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000];

function onAudio(samples: Float32Array, endMs: number) {
  if (!tr) return;
  const wall = performance.now();
  if (firstWall < 0) firstWall = wall;
  received += samples.length;
  // trous dans le flux (horodatages discontinus)
  if (lastEndMs >= 0) {
    const expectedStep = (samples.length / nominalRate) * 1000;
    if (endMs - lastEndMs > expectedStep * 1.8) gaps++;
  }
  lastEndMs = endMs;
  // cadence réelle (mesurée sur plus de 3 s)
  const el = (wall - firstWall) / 1000;
  if (el > 3) {
    measuredRate = received / el;
    const dev = Math.abs(measuredRate - nominalRate) / nominalRate;
    if (dev > 0.04 && usedRate === nominalRate) {
      const near = STANDARD.reduce((b, r) => (Math.abs(r - measuredRate) < Math.abs(b - measuredRate) ? r : b), STANDARD[0]);
      if (Math.abs(near - measuredRate) / near < 0.03) makeTranscriber(near);
    }
  }
  // enregistrement circulaire
  if (rec) {
    for (let i = 0; i < samples.length; i++) {
      rec[recPos] = samples[i];
      recPos = (recPos + 1) % rec.length;
    }
    recCount = Math.min(rec.length, recCount + samples.length);
  }
  const events = tr.push(samples, endMs);
  if (events.length) {
    for (const e of events) {
      logEvents.push({ type: e.type, midi: e.midi, time: Math.round(e.time), prob: e.prob });
      if (logEvents.length > 3000) logEvents.shift();
    }
    postMessage({ type: 'events', events });
  }
  if (endMs - lastStatus > 60) {
    lastStatus = endMs;
    postMessage({
      type: 'status',
      level: tr.level,
      tuning: tr.tuningCents,
      confidence: tr.tuner.confidence,
      active: tr.activeNotes,
      measuredRate: Math.round(measuredRate),
      usedRate,
      gaps,
    });
  }
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    nominalRate = m.sampleRate;
    sensitivity = m.sensitivity ?? 0.6;
    makeTranscriber(m.sampleRate);
    rec = new Float32Array(Math.round(m.sampleRate * 30));
    recPos = 0;
    recCount = 0;
    firstWall = -1;
    received = 0;
    gaps = 0;
    lastEndMs = -1;
    logEvents.length = 0;
    if (m.port) {
      audioPort = m.port as MessagePort;
      audioPort.onmessage = (ev) => onAudio(ev.data.samples, ev.data.endMs);
    }
  } else if (m.type === 'audio') {
    onAudio(m.samples, m.endMs);
  } else if (m.type === 'expected') {
    expected = m.notes;
    tr?.setExpected(m.notes);
  } else if (m.type === 'sensitivity') {
    sensitivity = m.value;
    tr?.setSensitivity(m.value);
  } else if (m.type === 'dump') {
    // renvoie les `seconds` dernières secondes d'audio brut + les notes reconnues
    const n = Math.min(recCount, Math.round(nominalRate * (m.seconds ?? 30)));
    const out = new Float32Array(n);
    if (rec) for (let i = 0; i < n; i++) out[i] = rec[(recPos - n + i + rec.length) % rec.length];
    postMessage({ type: 'dump', samples: out, rate: nominalRate, events: logEvents.slice(), lastEndMs, measuredRate, usedRate, gaps }, [out.buffer]);
  } else if (m.type === 'stop') {
    if (tr) postMessage({ type: 'events', events: tr.reset() });
    tr = null;
    audioPort?.close();
    audioPort = null;
  }
};
