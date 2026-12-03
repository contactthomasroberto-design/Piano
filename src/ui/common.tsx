import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { midiManager, type MidiDevice, type MidiStatus } from '../input/midi';
import { micInput, type MicStatus } from '../input/mic';

// ---------------------------------------------------------------- routage
export interface Route {
  path: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [p, q] = h.split('?');
  return { path: p.split('/').filter(Boolean), query: new URLSearchParams(q ?? '') };
}

let current = parse();
const routeListeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse();
  routeListeners.forEach((l) => l());
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      routeListeners.add(l);
      return () => {
        routeListeners.delete(l);
      };
    },
    () => current,
  );
}

export function go(path: string) {
  window.location.hash = path;
}

// ---------------------------------------------------------------- entrées
export function useMidi(): { devices: MidiDevice[]; status: MidiStatus } {
  const [s, setS] = useState({ devices: midiManager.devices, status: midiManager.status });
  useEffect(() => midiManager.onChange((devices, status) => setS({ devices: [...devices], status })), []);
  return s;
}

export function useMic(): MicStatus {
  const [s, setS] = useState(micInput.status);
  useEffect(() => micInput.onStatus(setS), []);
  return s;
}

// ---------------------------------------------------------------- composants
export function Stars({ n, max = 3, size = 16 }: { n: number; max?: number; size?: number }) {
  return (
    <span className="stars" style={{ fontSize: size }} aria-label={`${n} étoile(s) sur ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`s ${i < n ? 'on' : ''}`}>
          ★
        </span>
      ))}
    </span>
  );
}

export function Level({ n }: { n: number }) {
  return (
    <span className="level" title={`Niveau ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function Modal({ children, onClose, width }: { children: ReactNode; onClose?: () => void; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        {children}
      </div>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)} role="radio" aria-checked={v === value}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="switch">
      <span>
        {label}
        {hint && <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{hint}</div>}
      </span>
      <input type="checkbox" className="toggle" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function InputChip({ onClick }: { onClick?: () => void }) {
  const midi = useMidi();
  const mic = useMic();
  let text = 'Clavier de l’ordinateur';
  let cls = 'chip warn';
  if (midi.status === 'ready' && midi.devices.length > 0) {
    text = midi.devices.length === 1 ? midi.devices[0].name : `${midi.devices.length} claviers MIDI`;
    cls = 'chip on';
  } else if (mic === 'on') {
    text = 'Micro actif';
    cls = 'chip on';
  }
  return (
    <button className={cls} onClick={onClick} title="Choisir l’entrée">
      <span className="dot" />
      {text}
    </button>
  );
}
