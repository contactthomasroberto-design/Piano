import { inputBus } from './bus';

/**
 * Clavier d'ordinateur : deux rangées façon piano (disposition QWERTY/AZERTY via event.code).
 * Rangée du bas : Z S X D C V G B H N J M , = do à do ; rangée du haut : Q 2 W 3 E R 5 T 6 Y 7 U I.
 * Flèches gauche/droite : changer d'octave.
 */
const LOWER: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12,
};
const UPPER: Record<string, number> = {
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24,
};

let base = 48; // do3 sur la rangée du bas
let enabled = true;
const down = new Map<string, number>();
const octaveListeners = new Set<(b: number) => void>();

export function keyboardBase() {
  return base;
}
export function onKeyboardOctave(fn: (b: number) => void) {
  octaveListeners.add(fn);
  return () => {
      octaveListeners.delete(fn);
    };
}
export function setKeyboardEnabled(v: boolean) {
  enabled = v;
  if (!v) inputBus.releaseAll('keyboard');
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function installKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (!enabled || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      if (e.repeat) return;
      base = Math.max(24, Math.min(84, base + (e.code === 'ArrowLeft' ? -12 : 12)));
      octaveListeners.forEach((l) => l(base));
      e.preventDefault();
      return;
    }
    const off = LOWER[e.code] ?? UPPER[e.code];
    if (off === undefined || e.repeat || down.has(e.code)) return;
    const midi = base + off;
    down.set(e.code, midi);
    inputBus.emit({ type: 'on', midi, velocity: 90, source: 'keyboard', time: performance.now() });
  });
  window.addEventListener('keyup', (e) => {
    const midi = down.get(e.code);
    if (midi === undefined) return;
    down.delete(e.code);
    inputBus.emit({ type: 'off', midi, velocity: 0, source: 'keyboard', time: performance.now() });
  });
  window.addEventListener('blur', () => {
    down.clear();
    inputBus.releaseAll('keyboard');
  });
}
