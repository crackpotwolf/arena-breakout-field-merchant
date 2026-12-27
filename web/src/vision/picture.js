/** Картинка для разбора: цвет и яркость одной области экрана. */
export class Picture {
  /** @param reuse прошлая картинка: её память используется повторно, если размер тот же */
  constructor({ data, width, height }, reuse = null) {
    this.width = width;
    this.height = height;
    this.rgba = data;
    this.gray = reuse?.gray.length === width * height ? reuse.gray : new Uint8Array(width * height);
    for (let i = 0, p = 0; i < this.gray.length; i++, p += 4) {
      this.gray[i] = (77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2]) >> 8;
    }
  }

  /** Яркость точки с дробными координатами: ближайшая. За краем — белое. */
  near(x, y) {
    return this.gray[Math.round(y) * this.width + Math.round(x)] ?? 255;
  }

  /** Яркость точки с дробными координатами: плавная. */
  smooth(x, y) {
    const { gray, width } = this;
    const left = Math.floor(x);
    const top = Math.floor(y);
    const fx = x - left;
    const fy = y - top;
    const i = top * width + left;
    return (gray[i] * (1 - fx) + gray[i + 1] * fx) * (1 - fy)
      + (gray[i + width] * (1 - fx) + gray[i + width + 1] * fx) * fy;
  }

  color(x, y) {
    const i = (Math.round(y) * this.width + Math.round(x)) * 4;
    return [this.rgba[i], this.rgba[i + 1], this.rgba[i + 2]];
  }

  /** Насколько линия у точки светлее того, что по обе стороны. */
  acrossColumn(x, y, reach) { return this.#ridge(y * this.width + x, 1, reach); }
  acrossRow(x, y, reach) { return this.#ridge(y * this.width + x, this.width, reach); }

  #ridge(index, step, reach) {
    const { gray } = this;
    const line = Math.max(gray[index - step], gray[index], gray[index + step]);
    return line - Math.max(gray[index - reach * step], gray[index + reach * step]);
  }

  /** Доля точек столбца x, где видна вертикальная линия. */
  columnShare(x, from, to, reach, minimum) {
    let hits = 0;
    let total = 0;
    for (let y = from; y < to; y += 2, total++) if (this.acrossColumn(x, y, reach) >= minimum) hits++;
    return total ? hits / total : 0;
  }
}

/** Похожесть двух картинок: 1 — одинаковые, 0 — ничего общего. */
export function likeness(a, b) {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb + 1);
}

export const median = values => values.sort((a, b) => a - b)[values.length >> 1];
