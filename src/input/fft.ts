/** FFT radix-2 itérative en place (réelle via tableau complexe). Tables pré-calculées. */
export class FFT {
  readonly size: number;
  private rev: Uint32Array;
  private cos: Float32Array;
  private sin: Float32Array;
  private re: Float32Array;
  private im: Float32Array;

  constructor(size: number) {
    if ((size & (size - 1)) !== 0) throw new Error('FFT size must be a power of 2');
    this.size = size;
    const bits = Math.log2(size);
    this.rev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / size);
    }
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
  }

  /** Spectre d'amplitude de `input` (zéro-paddé à `size`). Écrit size/2 valeurs dans `out`. */
  magnitude(input: Float32Array, out: Float32Array) {
    const { size, rev, re, im } = this;
    re.fill(0);
    im.fill(0);
    const n = Math.min(input.length, size);
    for (let i = 0; i < n; i++) re[rev[i]] = input[i];
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const wr = this.cos[k];
          const wi = this.sin[k];
          const a = i + j;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    for (let i = 0; i < size / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  }
}
