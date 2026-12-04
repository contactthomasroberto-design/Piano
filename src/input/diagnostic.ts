import { micInput } from './mic';

/**
 * Enregistrement de diagnostic : l'audio exact reçu par la reconnaissance (WAV 16 bits)
 * + un bloc JSON (appareil, fréquences, notes reconnues, contexte du morceau) caché
 * dans un segment « json » du fichier, ignoré par les lecteurs audio.
 */
export async function captureDiagnostic(seconds: number, context: Record<string, unknown> = {}): Promise<File | null> {
  const d = await micInput.dump(seconds);
  if (!d || d.samples.length === 0) return null;
  const meta = {
    version: 1,
    date: new Date().toISOString(),
    rate: d.rate,
    measuredRate: d.measuredRate,
    usedRate: d.usedRate,
    gaps: d.gaps,
    lastEndMs: d.lastEndMs,
    diag: d.diag,
    tuning: micInput.analysis.tuning,
    sensitivity: micInput.sensitivity,
    events: d.events,
    context,
  };
  const wav = encodeWav(d.samples, d.rate, JSON.stringify(meta));
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return new File([wav], `diagnostic-micro-${stamp}.wav`, { type: 'audio/wav' });
}

export async function shareOrDownload(file: File) {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title: 'Diagnostic micro — Piano' });
      return;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function encodeWav(x: Float32Array, rate: number, json: string): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(json);
  const jsonPad = jsonBytes.length + (jsonBytes.length % 2);
  const dataBytes = x.length * 2;
  const size = 12 + 24 + 8 + dataBytes + 8 + jsonPad;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  let o = 0;
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o++, s.charCodeAt(i));
  };
  str('RIFF');
  v.setUint32(o, size - 8, true);
  o += 4;
  str('WAVE');
  str('fmt ');
  v.setUint32(o, 16, true);
  v.setUint16(o + 4, 1, true); // PCM
  v.setUint16(o + 6, 1, true); // mono
  v.setUint32(o + 8, rate, true);
  v.setUint32(o + 12, rate * 2, true);
  v.setUint16(o + 16, 2, true);
  v.setUint16(o + 18, 16, true);
  o += 20;
  str('data');
  v.setUint32(o, dataBytes, true);
  o += 4;
  for (let i = 0; i < x.length; i++, o += 2) v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), true);
  str('json');
  v.setUint32(o, jsonBytes.length, true);
  o += 4;
  new Uint8Array(buf, o, jsonBytes.length).set(jsonBytes);
  return buf;
}
