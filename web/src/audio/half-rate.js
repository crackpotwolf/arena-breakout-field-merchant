const TAPS = lowPass(63, 0.46);

/** Коэффициенты фильтра нижних частот: sinc с окном Хэмминга. */
function lowPass(length, cutoff) {
  const middle = (length - 1) / 2;
  const taps = Float64Array.from({ length }, (_, i) => {
    const x = i - middle;
    const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
    return sinc * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (length - 1)));
  });
  const sum = taps.reduce((total, tap) => total + tap, 0);
  return taps.map(tap => tap / sum);
}

/** Прореживает поток вдвое. Эталоны и звук игры проходят один и тот же фильтр. */
export class HalfRate {
  #tail = new Float32Array(TAPS.length - 1);
  #skip = 0;

  run(input) {
    const joined = new Float32Array(this.#tail.length + input.length);
    joined.set(this.#tail);
    joined.set(input, this.#tail.length);

    const output = new Float32Array(Math.max(0, Math.ceil((input.length - this.#skip) / 2)));
    let read = this.#skip;
    for (let n = 0; n < output.length; n++, read += 2) {
      let sum = 0;
      for (let k = 0; k < TAPS.length; k++) sum += TAPS[k] * joined[read + k];
      output[n] = sum;
    }
    this.#skip = read - input.length;
    this.#tail = joined.slice(input.length);
    return output;
  }
}
