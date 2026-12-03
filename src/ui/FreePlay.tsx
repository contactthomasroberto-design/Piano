import { useEffect, useRef, useState } from 'react';
import { piano } from '../audio/piano';
import { inputBus } from '../input/bus';
import { keyboardBase, onKeyboardOctave } from '../input/keyboard';
import { micInput } from '../input/mic';
import { chordName } from '../music/chords';
import { diatonic, noteName } from '../music/theory';
import { OK_COLOR, drawKeyboard, layoutKeys, type KeyRect } from '../render/keyboard';
import { clefFor, drawAccidental, drawClefs, drawHead, drawLedgers, drawStaffLines, staffGeometry, yOf } from '../render/staff';
import { useSettings } from '../store/store';
import { InputChip, useMic } from './common';
import { InputSetup } from './InputSetup';

const PAPER = '#fbf9f4';

export function FreePlay() {
  const s = useSettings();
  const mic = useMic();
  const [held, setHeld] = useState<number[]>([]);
  const [history, setHistory] = useState<{ midis: number[]; t: number }[]>([]);
  const [showInput, setShowInput] = useState(false);
  const [kbBase, setKbBase] = useState(keyboardBase());
  const [micLive, setMicLive] = useState<number[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({ held, history, s });
  stateRef.current = { held, history, s };
  const keysRef = useRef<{ keys: Map<number, KeyRect>; kbY: number } | null>(null);

  useEffect(() => onKeyboardOctave(setKbBase), []);
  useEffect(() => micInput.onAnalysis((a) => setMicLive(a.active)), []);
  useEffect(
    () =>
      inputBus.subscribe((e) => {
        setHeld([...inputBus.held.keys()].sort((a, b) => a - b));
        if (e.type === 'on') {
          setHistory((h) => {
            const last = h[h.length - 1];
            // notes jouées ensemble (< 60 ms) = un accord
            if (last && e.time - last.t < 60) return [...h.slice(0, -1), { midis: [...new Set([...last.midis, e.midi])], t: last.t }];
            return [...h.slice(-15), { midis: [e.midi], t: e.time }];
          });
        }
      }),
    [],
  );

  useEffect(() => {
    const cv = canvasRef.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;
    const frame = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { history: hist, s: st } = stateRef.current;
      const heldNow = [...inputBus.held.keys()];
      ctx.clearRect(0, 0, w, h);
      const kbH = Math.max(80, Math.min(170, h * 0.32));
      const kbY = h - kbH;
      // portée
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, w, kbY);
      const g = staffGeometry(6, kbY - 12, 18, w);
      drawStaffLines(ctx, g);
      const x0 = g.left + g.clefW + 30;
      const step = Math.max(g.sp * 3.2, Math.min(70, (w - x0 - 80) / 16));
      hist.forEach((ev, i) => {
        const x = x0 + i * step;
        const alpha = 0.35 + (0.65 * (i + 1)) / hist.length;
        ctx.globalAlpha = alpha;
        for (const m of ev.midis) {
          const clef = clefFor(m, undefined);
          const { step: stp, acc } = diatonic(m);
          const y = yOf(g, clef, stp);
          drawLedgers(ctx, g, clef, stp, x, '#1f2330');
          drawHead(ctx, g, x, y, false, '#1f2330');
          drawAccidental(ctx, g, x, y, acc, '#1f2330');
        }
        ctx.globalAlpha = 1;
      });
      drawClefs(ctx, g, PAPER);

      const lo = st.fullKeyboard || w > 1100 ? 21 : w > 700 ? 36 : 48;
      const hi = st.fullKeyboard || w > 1100 ? 108 : w > 700 ? 96 : 84;
      const keys = layoutKeys(lo, hi, 0, w);
      keysRef.current = { keys, kbY };
      const heldSet = new Set(heldNow);
      drawKeyboard(ctx, keys, kbY, kbH, (m) => (heldSet.has(m) ? { fill: OK_COLOR, glow: OK_COLOR } : null), { naming: st.naming, labels: 'c' });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const pointers = useRef(new Map<number, number>());
  const keyAt = (x: number, y: number) => {
    const k = keysRef.current;
    if (!k || y < k.kbY) return null;
    const bh = (canvasRef.current!.clientHeight - k.kbY) * 0.62;
    let hit: number | null = null;
    for (const r of k.keys.values()) {
      if (r.black && y < k.kbY + bh && x >= r.x && x <= r.x + r.w) return r.midi;
      if (!r.black && x >= r.x && x < r.x + r.w) hit = r.midi;
    }
    return hit;
  };

  const chord = chordName(held, s.naming);
  return (
    <div className="page" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', height: 'calc(100vh - 56px)', paddingBottom: 12 }}>
      <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <h1>Jeu libre</h1>
          <div className="muted" style={{ fontSize: 14 }}>
            Clavier d’ordinateur : <kbd>Z</kbd>…<kbd>M</kbd> et <kbd>Q</kbd>…<kbd>I</kbd> à partir de {noteName(kbBase, s.naming, false, true)} (<kbd>←</kbd> <kbd>→</kbd> pour changer d’octave)
          </div>
        </div>
        <div className="row">
          {history.length > 0 && <button className="btn small ghost" onClick={() => setHistory([])}>Effacer</button>}
          <InputChip onClick={() => setShowInput(true)} />
        </div>
      </div>
      <div className="row" style={{ gap: 20, minHeight: 70, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <div className="notes-big">{held.map((m) => noteName(m, s.naming, false, true)).join(' ') || <span className="muted" style={{ fontSize: 20 }}>Joue quelque chose…</span>}</div>
        {chord && <div style={{ fontSize: 28, fontWeight: 900, color: 'var(--accent)' }}>{chord}</div>}
        {mic === 'on' && <div className="muted" style={{ fontSize: 13 }}>Micro : {micLive.map((m) => noteName(m, s.naming, false, true)).join(' + ') || '—'}</div>}
      </div>
      <div style={{ position: 'relative', flex: 1, minHeight: 260, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--line)' }}>
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
          onPointerDown={(ev) => {
            piano.start();
            const r = canvasRef.current!.getBoundingClientRect();
            const m = keyAt(ev.clientX - r.left, ev.clientY - r.top);
            if (m === null) return;
            (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
            pointers.current.set(ev.pointerId, m);
            inputBus.emit({ type: 'on', midi: m, velocity: 90, source: 'screen', time: performance.now() });
          }}
          onPointerUp={(ev) => {
            const m = pointers.current.get(ev.pointerId);
            if (m === undefined) return;
            pointers.current.delete(ev.pointerId);
            inputBus.emit({ type: 'off', midi: m, velocity: 0, source: 'screen', time: performance.now() });
          }}
          onPointerCancel={(ev) => {
            const m = pointers.current.get(ev.pointerId);
            if (m === undefined) return;
            pointers.current.delete(ev.pointerId);
            inputBus.emit({ type: 'off', midi: m, velocity: 0, source: 'screen', time: performance.now() });
          }}
        />
      </div>
      {showInput && <InputSetup onClose={() => setShowInput(false)} />}
    </div>
  );
}
