import type { Engine, GameNote } from '../game/engine';
import type { InputSource } from '../input/bus';
import { diatonic, noteName, type Naming } from '../music/theory';
import { BAD_COLOR, HAND_COLORS, OK_COLOR, drawKeyboard, layoutKeys, roundRect, type KeyPaint, type KeyRect } from './keyboard';
import { clefFor, drawAccidental, drawClefs, drawHead, drawLedgers, drawStaffLines, drawStem, flagsFor, isDotted, staffGeometry, yOf, type Clef } from './staff';

export interface SceneOpts {
  naming: Naming;
  showNoteNames: boolean;
  showFingers: boolean;
  range: [number, number];
  view: 'falling' | 'staff';
}

export function keyPainter(engine: Engine, held: Map<number, InputSource>): (m: number) => KeyPaint {
  const g = engine.currentGroup;
  const hintR = new Set<number>();
  const hintL = new Set<number>();
  if (g && engine.waiting) {
    for (const n of g.notes) (n.hand === 'R' ? hintR : hintL).add(n.midi);
  } else if (engine.opts.mode === 'play') {
    const w = 0.12 * engine.bps;
    for (const n of engine.notes) {
      if (n.time > engine.beat + w) break;
      if (n.active && n.state === 'pending' && engine.beat - n.time < w) (n.hand === 'R' ? hintR : hintL).add(n.midi);
    }
  }
  return (m) => {
    if (held.has(m)) {
      const j = engine.keyJudge.get(m);
      if (j === 'ok') return { fill: OK_COLOR, glow: OK_COLOR };
      if (j === 'wrong') return { fill: BAD_COLOR, glow: BAD_COLOR };
      return { fill: '#8f9bb8' };
    }
    const a = engine.autoHeld.get(m);
    if (a) return { fill: HAND_COLORS[a.hand].main };
    if (hintR.has(m)) return { fill: HAND_COLORS.R.light, glow: HAND_COLORS.R.main };
    if (hintL.has(m)) return { fill: HAND_COLORS.L.light, glow: HAND_COLORS.L.main };
    return null;
  };
}

export function render(ctx: CanvasRenderingContext2D, w: number, h: number, engine: Engine, held: Map<number, InputSource>, o: SceneOpts, now: number) {
  ctx.clearRect(0, 0, w, h);
  const kbH = Math.round(Math.max(64, Math.min(150, h * (o.view === 'staff' ? 0.2 : 0.22), (w / 52) * 5.2 + 40)));
  const kbY = h - kbH;
  const keys = layoutKeys(o.range[0], o.range[1], 0, w);
  if (o.view === 'falling') renderFalling(ctx, w, kbY, engine, keys, o, now);
  else renderStaff(ctx, w, kbY, engine, o, now);
  drawKeyboard(ctx, keys, kbY, kbH, keyPainter(engine, held), { naming: o.naming, labels: 'c' });
  return { keys, kbY, kbH };
}

function noteFill(n: GameNote, engine: Engine, now: number): { fill: string | CanvasGradient; stroke: string; alpha: number } {
  const c = HAND_COLORS[n.hand];
  if (!n.active) return { fill: c.main, stroke: c.dark, alpha: engine.opts.mode === 'listen' ? 0.85 : 0.28 };
  if (n.state === 'perfect' || n.state === 'good') return { fill: OK_COLOR, stroke: '#159a72', alpha: 0.9 };
  if (n.state === 'missed') return { fill: BAD_COLOR, stroke: '#b8323f', alpha: 0.55 };
  const g = engine.currentGroup;
  if (g && engine.waiting && g.notes.includes(n)) {
    const pulse = 0.75 + 0.25 * Math.sin(now / 130);
    return { fill: c.main, stroke: '#ffffff', alpha: pulse };
  }
  return { fill: c.main, stroke: c.dark, alpha: 1 };
}

function renderFalling(ctx: CanvasRenderingContext2D, w: number, hitY: number, engine: Engine, keys: Map<number, KeyRect>, o: SceneOpts, now: number) {
  // fond
  const bg = ctx.createLinearGradient(0, 0, 0, hitY);
  bg.addColorStop(0, '#0d0f1a');
  bg.addColorStop(1, '#1b1f33');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, hitY);
  // couloirs des touches noires + séparateurs d'octave
  for (const k of keys.values()) {
    if (k.black) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(k.x, 0, k.w, hitY);
    } else if (k.midi % 12 === 0 || k.midi % 12 === 5) {
      ctx.fillStyle = k.midi % 12 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
      ctx.fillRect(Math.round(k.x), 0, 1, hitY);
    }
  }

  const pxPerSec = Math.max(120, hitY / 2.6);
  const ppb = pxPerSec / engine.bps;
  const beat = engine.beat;
  const top = beat + hitY / ppb;

  // barres de mesure
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const b of engine.barLines(beat - 1, top)) {
    const y = Math.round(hitY - (b - beat) * ppb) + 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillText(String(engine.measureOf(b + 1e-3)), 6, y - 3);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, hitY);
  ctx.clip();
  // notes (les blanches d'abord, les noires par-dessus)
  for (const pass of [false, true]) {
    for (const n of engine.notes) {
      if (n.time > top) break;
      if (n.time + n.dur < beat - 0.5) continue;
      const k = keys.get(n.midi);
      if (!k || k.black !== pass) continue;
      const yb = hitY - (n.time - beat) * ppb;
      const yt = hitY - (n.time + n.dur - beat) * ppb;
      const hgt = Math.max(8, yb - yt - 2);
      const x = k.x + (k.black ? 0 : 2);
      const nw = k.w - (k.black ? 0 : 4);
      const st = noteFill(n, engine, now);
      ctx.globalAlpha = st.alpha;
      const grd = ctx.createLinearGradient(x, 0, x + nw, 0);
      grd.addColorStop(0, st.fill as string);
      grd.addColorStop(1, shade(st.fill as string, -18));
      ctx.fillStyle = grd;
      roundRect(ctx, x, yb - hgt, nw, hgt, Math.min(6, nw / 3));
      ctx.fill();
      ctx.strokeStyle = st.stroke;
      ctx.lineWidth = n.active && engine.waiting && engine.currentGroup?.notes.includes(n) ? 2 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (!n.active) continue;
      // doigté / nom
      let ly = yb - 4;
      if (o.showFingers && n.finger && nw >= 11 && hgt >= 16) {
        const r = Math.min(nw * 0.38, 8.5);
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(x + nw / 2, ly - r, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = HAND_COLORS[n.hand].dark;
        ctx.font = `700 ${r * 1.4}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(n.finger), x + nw / 2, ly - r + 0.5);
        ly -= r * 2 + 3;
      }
      if (o.showNoteNames && nw >= 13 && hgt >= 30) {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.font = `700 ${Math.min(11, nw * 0.42)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(noteName(n.midi, o.naming, engine.song.flats), x + nw / 2, ly);
      }
    }
  }
  ctx.restore();

  // ligne de frappe
  const lg = ctx.createLinearGradient(0, hitY - 14, 0, hitY);
  lg.addColorStop(0, 'rgba(120,170,255,0)');
  lg.addColorStop(1, 'rgba(120,170,255,0.28)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, hitY - 14, w, 14);
  ctx.fillStyle = 'rgba(160,200,255,0.9)';
  ctx.fillRect(0, hitY - 2, w, 2);

  // effets
  for (const f of engine.fx) {
    const k = keys.get(f.midi);
    if (!k) continue;
    const t = (now - f.at) / 600;
    if (t < 0 || t > 1) continue;
    const cx = k.x + k.w / 2;
    const color = f.kind === 'wrong' ? BAD_COLOR : OK_COLOR;
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * (1 - t) + 1;
    ctx.beginPath();
    ctx.arc(cx, hitY - 2, 6 + t * 26, Math.PI, 2 * Math.PI);
    ctx.stroke();
    if (f.kind !== 'wrong') {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI + (i + 0.5) * (Math.PI / 6);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (10 + t * 40), hitY - 2 + Math.sin(a) * (10 + t * 40), 2.2 * (1 - t) + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

const PAPER = '#fbf9f4';
const INK = '#1f2330';

function renderStaff(ctx: CanvasRenderingContext2D, w: number, areaH: number, engine: Engine, o: SceneOpts, now: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, areaH);
  const g = staffGeometry(8, areaH - 16, 18, w);
  const minDur = engine.notes.reduce((m, n) => Math.min(m, n.dur), 1);
  const ppb = Math.max(g.sp * 6, Math.min(g.sp * 15, (g.sp * 4.2) / Math.max(0.25, minDur)));
  const playX = g.left + g.clefW + Math.max(40, w * 0.12);
  const beat = engine.beat;
  const xOf = (b: number) => playX + (b - beat) * ppb;

  // bande de lecture
  ctx.fillStyle = engine.waiting ? 'rgba(79,140,255,0.16)' : 'rgba(79,140,255,0.09)';
  ctx.fillRect(playX - g.sp * 1.4, g.yTrebleTop - g.sp * 3, g.sp * 2.8, g.yBT + g.sp * 7 - g.yTrebleTop);

  drawStaffLines(ctx, g, INK);

  // barres de mesure
  const visFrom = beat - (playX - g.left) / ppb;
  const visTo = beat + (w - playX) / ppb;
  ctx.fillStyle = INK;
  for (const b of engine.barLines(visFrom, visTo)) {
    if (b <= engine.start + 1e-6 && b < (engine.song.pickup ?? 0) + 1e-6) continue;
    const x = Math.round(xOf(b) - g.sp * 1.6) + 0.5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, g.yTrebleTop);
    ctx.lineTo(x, g.yBT + 4 * g.sp);
    ctx.stroke();
    ctx.font = `italic ${Math.max(10, g.sp * 0.95)}px Georgia, serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(31,35,48,0.55)';
    ctx.fillText(String(engine.measureOf(b + 1e-3)), x + 2, g.yTrebleTop - 4);
  }
  if (engine.end >= visFrom && engine.end <= visTo) {
    const x = xOf(engine.end) - g.sp * 1.6;
    ctx.fillStyle = INK;
    ctx.fillRect(x, g.yTrebleTop, 1.5, g.yBT + 4 * g.sp - g.yTrebleTop);
    ctx.fillRect(x + 4, g.yTrebleTop, 4, g.yBT + 4 * g.sp - g.yTrebleTop);
  }

  // regroupement des notes par instant et par portée
  type Item = { n: GameNote; clef: Clef; step: number; acc: string; y: number };
  const groups = new Map<string, Item[]>();
  const flats = !!engine.song.flats;
  for (const n of engine.notes) {
    if (n.time < visFrom - 1) continue;
    if (n.time > visTo + 1) break;
    const clef = clefFor(n.midi, n.hand, flats);
    const { step, acc } = diatonic(n.midi, flats);
    const key = `${n.time.toFixed(3)}|${clef}`;
    const it: Item = { n, clef, step, acc, y: yOf(g, clef, step) };
    const arr = groups.get(key);
    if (arr) arr.push(it);
    else groups.set(key, [it]);
  }

  for (const items of groups.values()) {
    const { n: first, clef } = items[0];
    const x = xOf(first.time);
    const mid = clef === 'treble' ? 34 : 22;
    const avg = items.reduce((s, i) => s + i.step, 0) / items.length;
    const up = avg < mid;
    const minDur = Math.min(...items.map((i) => i.n.dur));
    const allInactive = items.every((i) => !i.n.active);
    const colorOf = (n: GameNote) => {
      if (!n.active) return engine.opts.mode === 'listen' ? (engine.autoHeld.has(n.midi) && n.time <= beat + 1e-3 ? HAND_COLORS[n.hand].main : INK) : '#a3abbd';
      if (n.state === 'perfect' || n.state === 'good') return '#13a87a';
      if (n.state === 'missed') return '#e0475a';
      const cg = engine.currentGroup;
      if (cg && cg.notes.includes(n)) return HAND_COLORS[n.hand].main;
      if (engine.opts.mode === 'play' && Math.abs(n.time - beat) < 0.15 * engine.bps) return HAND_COLORS[n.hand].main;
      return INK;
    };
    const stemColor = allInactive && engine.opts.mode !== 'listen' ? '#a3abbd' : colorOf(items[0].n);
    // demi-tons adjacents : décaler la tête
    const sorted = [...items].sort((a, b) => a.step - b.step);
    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      const c = colorOf(it.n);
      const shiftX = i > 0 && sorted[i].step - sorted[i - 1].step === 1 && !(sorted[i - 1] as Item & { shifted?: boolean }).shifted ? (up ? g.sp * 1.15 : -g.sp * 1.15) : 0;
      if (shiftX) (it as Item & { shifted?: boolean }).shifted = true;
      drawLedgers(ctx, g, clef, it.step, x + shiftX, c);
      drawHead(ctx, g, x + shiftX, it.y, it.n.dur >= 2 - 1e-6, c);
      drawAccidental(ctx, g, x, it.y, it.acc, c);
      if (isDotted(it.n.dur)) {
        ctx.fillStyle = c;
        ctx.beginPath();
        const dy = it.step % 2 === (clef === 'treble' ? 30 : 26) % 2 ? -g.sp / 2 : 0;
        ctx.arc(x + g.sp * 1.15 + Math.max(0, shiftX), it.y + dy, g.sp * 0.17, 0, Math.PI * 2);
        ctx.fill();
      }
      if (it.n.active && o.showFingers && it.n.finger) {
        ctx.fillStyle = HAND_COLORS[it.n.hand].dark;
        ctx.font = `700 ${Math.max(10, g.sp * 0.95)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fy = clef === 'treble' ? Math.min(g.yTrebleTop - g.sp * 1.2, it.y - g.sp * 1.4) : Math.max(g.yBT + g.sp * 5.2, it.y + g.sp * 1.4);
        if (items.length === 1) ctx.fillText(String(it.n.finger), x, fy);
      }
      if (it.n.active && o.showNoteNames) {
        ctx.font = `600 ${Math.max(9, g.sp * 0.8)}px system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = c === INK ? 'rgba(31,35,48,0.6)' : c;
        ctx.fillText(noteName(it.n.midi, o.naming, flats), x + g.sp * 1.0 + Math.max(0, shiftX), it.y + (up ? g.sp * 0.55 : -g.sp * 0.55));
      }
    }
    if (minDur < 4 - 1e-6) {
      const yLow = Math.max(...items.map((i) => i.y));
      const yHigh = Math.min(...items.map((i) => i.y));
      drawStem(ctx, g, x, yLow, yHigh, up, flagsFor(minDur), stemColor);
    }
  }

  // doigté des accords : liste verticale
  drawClefs(ctx, g, PAPER, INK);
  // tête de lecture
  ctx.strokeStyle = engine.waiting ? 'rgba(79,140,255,0.9)' : 'rgba(79,140,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(playX, g.yTrebleTop - g.sp * 2.5);
  ctx.lineTo(playX, g.yBT + g.sp * 6.5);
  ctx.stroke();

  // effets de réussite
  for (const f of engine.fx) {
    const t = (now - f.at) / 600;
    if (t < 0 || t > 1) continue;
    const clef = clefFor(f.midi, f.midi >= 60 ? 'R' : 'L');
    const y = yOf(g, clef, diatonic(f.midi, flats).step);
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = f.kind === 'wrong' ? BAD_COLOR : OK_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(playX, y, g.sp * (0.8 + t * 1.8), 0, Math.PI * 2);
    ctx.stroke();
    if (f.kind === 'wrong') {
      // note fausse : affichée en rouge sur la portée
      drawLedgers(ctx, g, clef, diatonic(f.midi, flats).step, playX, BAD_COLOR);
      drawHead(ctx, g, playX, y, false, BAD_COLOR);
    }
    ctx.globalAlpha = 1;
  }
}

function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const r = Math.max(0, Math.min(255, (v >> 16) + amt));
  const gg = Math.max(0, Math.min(255, ((v >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (v & 255) + amt));
  return `#${((r << 16) | (gg << 8) | b).toString(16).padStart(6, '0')}`;
}
