import { diatonic } from '../music/theory';

export interface StaffGeo {
  sp: number; // interligne
  yTrebleTop: number;
  yTB: number; // ligne du bas (mi4) de la clé de sol
  yBT: number; // ligne du haut (la3) de la clé de fa
  left: number;
  right: number;
  clefW: number;
}

export function staffGeometry(top: number, height: number, left: number, right: number): StaffGeo {
  const sp = Math.max(7, Math.min(16, height / 18));
  const used = sp * 18;
  const y0 = top + (height - used) / 2 + 3 * sp;
  const yTB = y0 + 4 * sp;
  return { sp, yTrebleTop: y0, yTB, yBT: yTB + 4 * sp, left, right, clefW: sp * 4.2 };
}

export type Clef = 'treble' | 'bass';

export function yOf(g: StaffGeo, clef: Clef, step: number) {
  return clef === 'treble' ? g.yTB - ((step - 30) * g.sp) / 2 : g.yBT - ((step - 26) * g.sp) / 2;
}

export function clefFor(midi: number, hand: 'L' | 'R' | undefined, flats = false): Clef {
  const { step } = diatonic(midi, flats);
  if (hand === 'R') return step < 21 ? 'bass' : 'treble';
  if (hand === 'L') return step > 34 ? 'treble' : 'bass';
  return midi >= 60 ? 'treble' : 'bass';
}

export function drawStaffLines(ctx: CanvasRenderingContext2D, g: StaffGeo, ink = '#2b2f3a') {
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.75;
  for (let i = 0; i < 5; i++) {
    const yt = g.yTrebleTop + i * g.sp;
    const yb = g.yBT + i * g.sp;
    for (const y of [yt, yb]) {
      ctx.beginPath();
      ctx.moveTo(g.left, Math.round(y) + 0.5);
      ctx.lineTo(g.right, Math.round(y) + 0.5);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

export function drawClefs(ctx: CanvasRenderingContext2D, g: StaffGeo, bg: string, ink = '#1f2330') {
  // bandeau opaque pour que les notes défilent « sous » les clés
  ctx.fillStyle = bg;
  ctx.fillRect(0, g.yTrebleTop - g.sp * 3, g.left + g.clefW, g.yBT + g.sp * 7 - (g.yTrebleTop - g.sp * 3));
  drawStaffLinesSegment(ctx, g, 0, g.left + g.clefW, ink);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${g.sp * 6.2}px "Noto Music", "Bravura", "Apple Symbols", "Segoe UI Symbol", serif`;
  ctx.fillText('𝄞', g.left + g.sp * 0.4, g.yTB + g.sp * 1.05);
  ctx.font = `${g.sp * 3.9}px "Noto Music", "Bravura", "Apple Symbols", "Segoe UI Symbol", serif`;
  ctx.fillText('𝄢', g.left + g.sp * 0.5, g.yBT + g.sp * 2.95);
  // accolade + barre initiale
  ctx.fillRect(g.left, g.yTrebleTop, 2, g.yBT + 4 * g.sp - g.yTrebleTop);
  ctx.lineWidth = 3;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  const top = g.yTrebleTop;
  const bot = g.yBT + 4 * g.sp;
  const mid = (top + bot) / 2;
  const bx = g.left - 6;
  ctx.moveTo(bx, top);
  ctx.quadraticCurveTo(bx - 8, top + (mid - top) * 0.5, bx - 2, mid - 4);
  ctx.quadraticCurveTo(bx - 9, mid, bx - 2, mid + 4);
  ctx.quadraticCurveTo(bx - 8, mid + (bot - mid) * 0.5, bx, bot);
  ctx.stroke();
}

function drawStaffLinesSegment(ctx: CanvasRenderingContext2D, g: StaffGeo, x0: number, x1: number, ink: string) {
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.75;
  for (let i = 0; i < 5; i++) {
    for (const y of [g.yTrebleTop + i * g.sp, g.yBT + i * g.sp]) {
      ctx.beginPath();
      ctx.moveTo(Math.max(x0, g.left), Math.round(y) + 0.5);
      ctx.lineTo(x1, Math.round(y) + 0.5);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

export function drawLedgers(ctx: CanvasRenderingContext2D, g: StaffGeo, clef: Clef, step: number, x: number, color: string) {
  const hw = g.sp * 1.05;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  const lines: number[] = [];
  if (clef === 'treble') {
    for (let s = 28; s >= step; s -= 2) lines.push(s);
    for (let s = 40; s <= step; s += 2) lines.push(s);
  } else {
    for (let s = 16; s >= step; s -= 2) lines.push(s);
    for (let s = 28; s <= step; s += 2) lines.push(s);
  }
  for (const s of lines) {
    const y = Math.round(yOf(g, clef, s)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x + hw, y);
    ctx.stroke();
  }
}

export function drawHead(ctx: CanvasRenderingContext2D, g: StaffGeo, x: number, y: number, hollow: boolean, color: string) {
  const rx = g.sp * 0.64;
  const ry = g.sp * 0.46;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.33);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  if (hollow) {
    // tête évidée : anneau (règle pair-impair)
    ctx.ellipse(0, 0, rx * 0.6, ry * 0.42, -0.25, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill('evenodd');
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

export function drawAccidental(ctx: CanvasRenderingContext2D, g: StaffGeo, x: number, y: number, acc: string, color: string) {
  if (!acc) return;
  ctx.fillStyle = color;
  ctx.font = `${g.sp * 2}px "Noto Music", "Apple Symbols", "Segoe UI Symbol", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(acc, x - g.sp * 1.55, y + (acc === '♭' ? -g.sp * 0.3 : 0));
}

/** hampe + crochets pour un accord (une seule hampe) */
export function drawStem(ctx: CanvasRenderingContext2D, g: StaffGeo, x: number, yLow: number, yHigh: number, up: boolean, flags: number, color: string) {
  const rx = g.sp * 0.6;
  const len = g.sp * 3.4;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (up) {
    const sx = x + rx - 0.5;
    ctx.moveTo(sx, yLow - 1);
    ctx.lineTo(sx, yHigh - len);
    ctx.stroke();
    for (let f = 0; f < flags; f++) {
      const fy = yHigh - len + f * g.sp * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, fy);
      ctx.bezierCurveTo(sx + g.sp * 0.2, fy + g.sp * 1.0, sx + g.sp * 1.3, fy + g.sp * 1.2, sx + g.sp * 0.7, fy + g.sp * 2.4);
      ctx.stroke();
    }
  } else {
    const sx = x - rx + 0.5;
    ctx.moveTo(sx, yHigh + 1);
    ctx.lineTo(sx, yLow + len);
    ctx.stroke();
    for (let f = 0; f < flags; f++) {
      const fy = yLow + len - f * g.sp * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, fy);
      ctx.bezierCurveTo(sx + g.sp * 0.2, fy - g.sp * 1.0, sx + g.sp * 1.3, fy - g.sp * 1.2, sx + g.sp * 0.7, fy - g.sp * 2.4);
      ctx.stroke();
    }
  }
}

export function flagsFor(dur: number) {
  if (dur <= 0.1875 + 1e-6) return 3;
  if (dur <= 0.375 + 1e-6) return 2;
  if (dur <= 0.75 + 1e-6) return 1;
  return 0;
}
export function isDotted(dur: number) {
  return [0.375, 0.75, 1.5, 3, 6].some((d) => Math.abs(d - dur) < 1e-3);
}
