import * as Tone from 'tone';

let ctx: AudioContext | null = null;

/**
 * Un seul contexte audio pour toute l'app (son du piano ET micro). Sur iPhone, deux contextes
 * simultanés — dont un qui enregistre — donnent souvent un son haché ou transposé.
 */
export function sharedAudioContext(): AudioContext {
  if (ctx) return ctx;
  ctx = new AudioContext({ latencyHint: 'interactive' });
  Tone.setContext(new Tone.Context(ctx));
  return ctx;
}
