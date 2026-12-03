import { isBlack, noteName, type Naming } from '../music/theory';

export interface KeyRect {
  midi: number;
  x: number;
  w: number;
  black: boolean;
}

export const HAND_COLORS = {
  R: { main: '#4f8cff', light: '#a9c6ff', dark: '#2f62c9' },
  L: { main: '#ff9a3c', light: '#ffd0a3', dark: '#cc6d17' },
};
export const OK_COLOR = '#2fd3a0';
export const BAD_COLOR = '#ff5a6a';

/** plage de clavier adaptée au morceau (au moins 2 octaves, bornée par des do) */
export function rangeFor(midis: number[], full = false, minOctaves = 2): [number, number] {
  if (full || midis.length === 0) return full ? [21, 108] : [48, 84];
  let lo = Math.min(...midis);
  let hi = Math.max(...midis);
  lo = Math.floor(lo / 12) * 12; // do inférieur
  hi = Math.ceil((hi + 1) / 12) * 12; // do supérieur
  while (hi - lo < minOctaves * 12) {
    if (lo > 36) lo -= 12;
    else hi += 12;
  }
  return [Math.max(21, lo), Math.min(108, hi)];
}

export function layoutKeys(lo: number, hi: number, x0: number, width: number): Map<number, KeyRect> {
  const map = new Map<number, KeyRect>();
  let whites = 0;
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites++;
  const ww = width / whites;
  const bw = ww * 0.62;
  // léger décalage des touches noires comme sur un vrai clavier
  const offs: Record<number, number> = { 1: -0.12, 3: 0.12, 6: -0.15, 8: 0, 10: 0.15 };
  let wi = 0;
  for (let m = lo; m <= hi; m++) {
    if (!isBlack(m)) {
      map.set(m, { midi: m, x: x0 + wi * ww, w: ww, black: false });
      wi++;
    } else {
      const pc = m % 12;
      const cx = x0 + wi * ww + (offs[pc] ?? 0) * bw;
      map.set(m, { midi: m, x: cx - bw / 2, w: bw, black: true });
    }
  }
  return map;
}

export type KeyPaint = { fill: string; glow?: string } | null;

export function drawKeyboard(
  ctx: CanvasRenderingContext2D,
  keys: Map<number, KeyRect>,
  y: number,
  h: number,
  paint: (midi: number) => KeyPaint,
  opts: { naming: Naming; labels: 'c' | 'all' | 'none' },
) {
  const bh = h * 0.62;
  // ombre supérieure
  const grad = ctx.createLinearGradient(0, y - 6, 0, y + 4);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y - 6, ctx.canvas.width, 10);

  for (const k of keys.values()) {
    if (k.black) continue;
    const p = paint(k.midi);
    ctx.fillStyle = p?.fill ?? '#fbfbfd';
    roundRect(ctx, k.x + 0.5, y, k.w - 1, h, [0, 0, 5, 5]);
    ctx.fill();
    if (!p) {
      const g = ctx.createLinearGradient(0, y + h - 14, 0, y + h);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.08)');
      ctx.fillStyle = g;
      ctx.fillRect(k.x + 0.5, y + h - 14, k.w - 1, 14);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const showLabel = opts.labels === 'all' || (opts.labels === 'c' && k.midi % 12 === 0);
    if (showLabel && k.w > 13) {
      ctx.fillStyle = p ? 'rgba(255,255,255,0.95)' : 'rgba(40,44,60,0.55)';
      ctx.font = `600 ${Math.min(12, k.w * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const label = opts.labels === 'c' ? noteName(k.midi, opts.naming, false, true) : noteName(k.midi, opts.naming);
      ctx.fillText(label, k.x + k.w / 2, y + h - 5);
    }
  }
  for (const k of keys.values()) {
    if (!k.black) continue;
    const p = paint(k.midi);
    ctx.fillStyle = p?.fill ?? '#1d1f2b';
    roundRect(ctx, k.x, y - 1, k.w, bh, [0, 0, 3, 3]);
    ctx.fill();
    if (!p) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(k.x + k.w * 0.18, y + bh - 9, k.w * 0.64, 5);
    }
  }
  // glows
  for (const k of keys.values()) {
    const p = paint(k.midi);
    if (!p?.glow) continue;
    ctx.save();
    ctx.shadowColor = p.glow;
    ctx.shadowBlur = 18;
    ctx.fillStyle = p.glow;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(k.x + 2, y - 3, k.w - 4, 3);
    ctx.restore();
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
  } else {
    ctx.rect(x, y, w, h);
  }
}
