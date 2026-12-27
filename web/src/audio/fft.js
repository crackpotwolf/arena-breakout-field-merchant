/** Быстрое преобразование Фурье для комплексных данных. Размер — степень двойки. */
export class FFT {
  constructor(size) {
    this.size = size;
    this.swaps = FFT.#bitReversal(size);
    this.stages = [];
    // Множители каждого шага лежат подряд: процессор читает их без прыжков по памяти.
    for (let half = 2; half < size; half *= 2) {
      const cos = new Float64Array(half);
      const sin = new Float64Array(half);
      for (let k = 0; k < half; k++) {
        cos[k] = Math.cos(Math.PI * k / half);
        sin[k] = Math.sin(Math.PI * k / half);
      }
      this.stages.push({ half, cos, sin });
    }
  }

  static #bitReversal(size) {
    const bits = Math.log2(size);
    const swaps = [];
    for (let i = 0; i < size; i++) {
      let reversed = 0;
      for (let bit = 0; bit < bits; bit++) if (i & (1 << bit)) reversed |= 1 << (bits - 1 - bit);
      if (reversed > i) swaps.push(i, reversed);
    }
    return Uint32Array.from(swaps);
  }

  /** Преобразует re и im на месте. Обратное преобразование не делит на размер. */
  run(re, im, inverse = false) {
    const { size, swaps, stages } = this;
    for (let n = 0; n < swaps.length; n += 2) {
      const i = swaps[n];
      const j = swaps[n + 1];
      const r = re[i]; re[i] = re[j]; re[j] = r;
      const m = im[i]; im[i] = im[j]; im[j] = m;
    }
    // Первый шаг без умножений.
    for (let a = 0; a < size; a += 2) {
      const r = re[a + 1];
      const m = im[a + 1];
      re[a + 1] = re[a] - r; im[a + 1] = im[a] - m;
      re[a] += r; im[a] += m;
    }
    const sign = inverse ? 1 : -1;
    for (const { half, cos, sin } of stages) {
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const a = start + k;
          const b = a + half;
          const c = cos[k];
          const s = sign * sin[k];
          const r = re[b] * c - im[b] * s;
          const m = re[b] * s + im[b] * c;
          re[b] = re[a] - r; im[b] = im[a] - m;
          re[a] += r; im[a] += m;
        }
      }
    }
  }
}
