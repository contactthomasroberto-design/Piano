/* Rejoue un fichier de diagnostic micro (WAV + bloc json) dans la reconnaissance et compare.
 *   npx tsx bench/analyze-diag.ts diagnostic-micro-….wav [--sens 0.6] */
import { readFileSync } from 'node:fs';
import { MicTranscriber } from '../src/input/transcriber';
import { noteName } from '../src/music/theory';

const file = process.argv[2];
const si = process.argv.indexOf('--sens');
const sens = si > 0 ? +process.argv[si + 1] : 0.6;
const b = readFileSync(file);
let o = 12;
let rate = 48000;
let samples: Float32Array | null = null;
let meta: Record<string, any> = {};
while (o + 8 <= b.length) {
  const id = b.toString('ascii', o, o + 4);
  const n = b.readUInt32LE(o + 4);
  const body = b.subarray(o + 8, o + 8 + n);
  if (id === 'fmt ') rate = body.readUInt32LE(4);
  if (id === 'data') {
    samples = new Float32Array(n / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = body.readInt16LE(i * 2) / 32768;
  }
  if (id === 'json') meta = JSON.parse(body.toString('utf8'));
  o += 8 + n + (n % 2);
}
if (!samples) throw new Error('pas de données audio');
const { events: _e, context, ...rest } = meta;
console.log('méta :', JSON.stringify(rest, null, 1).slice(0, 1500));
if (context) console.log('contexte :', JSON.stringify({ ...context, timeline: undefined }));
let pk = 0;
let e = 0;
for (const v of samples) {
  pk = Math.max(pk, Math.abs(v));
  e += v * v;
}
console.log(`durée ${(samples.length / rate).toFixed(1)} s, ${rate} Hz, crête ${pk.toFixed(3)}, RMS ${Math.sqrt(e / samples.length).toFixed(4)}`);
const tr = new MicTranscriber(meta.usedRate || rate);
tr.setSensitivity(sens);
const out: string[] = [];
const B = 1024;
for (let i = 0; i < samples.length; i += B) {
  const blk = samples.subarray(i, i + B);
  for (const ev of tr.push(blk, ((i + blk.length - 1) / rate) * 1000)) {
    if (ev.type === 'on') out.push(`${(ev.time / 1000).toFixed(2)}s ${noteName(ev.midi, 'fr', false, true)} (${ev.prob?.toFixed(2)})`);
  }
}
console.log(`accord estimé ${tr.tuningCents.toFixed(0)} cents (confiance ${tr.tuner.confidence.toFixed(2)})`);
console.log('notes reconnues (rejeu) :\n' + out.join('\n'));
