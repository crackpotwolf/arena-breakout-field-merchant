import { detailScale, tileBox } from './screen-layout.js';

const WIDTH = 84;
const HEIGHT = 42;
const EDGE = 3; // поля, на которые можно сдвигать образец
const SHIFT = 2;
/** «Редкий» и «Необычный» отличаются только первой строкой, поэтому она должна совпасть отдельно. */
const FIRST_LINE = 25;
const INK = 95; // значок ящика темнее подписи

const MIN_SCORE = 0.62;
const MIN_LEAD = 0.08;

/** На записях разные подписи похожи не больше чем на 0,57, одинаковые — почти всегда от 0,73. */
const SAME_LABEL = 0.66;

/**
 * Узнаёт тип ящика по началу подписи.
 *
 * Знакомые подписи сравнивает с образцами. Незнакомые — редкие или на другом языке — собирает
 * в группы и учит по цене: если такая надпись стоила 6 000, а это бывает только у медицины,
 * значит, вся группа — медицина.
 */
export class LabelReader {
  #samples;
  #groups = []; // { label, strip, places, types }
  #known = new Map(); // место → { strip, found }: пока картинка та же, заново не читаем

  /** @param samples [{ type, strip }], strip — яркость точек в base64 */
  constructor(samples) {
    this.#samples = samples.map(({ type, strip }) => ({ type, strip: Uint8Array.from(atob(strip), char => char.charCodeAt(0)) }));
  }

  /**
   * Возвращает { type, label }. type — тип ящика или null. label отличает одну надпись от
   * другой, даже если тип ещё неизвестен; null — надпись видна плохо.
   */
  read(picture, shop, tile) {
    const strip = cutLabel(picture, shop, tile);
    const place = `${tile.x}:${tile.y}`;
    const known = this.#known.get(place);
    const found = known && isSame(known.strip, strip) ? known.found : this.#recognise(strip, place);
    this.#known.set(place, { strip, found });
    if (typeof found === 'string') return { type: found, label: found };
    const { types, places, label } = found;
    // Подсказка поверх ящика тоже похожа на надпись, но на другом месте она не повторится.
    return { type: types?.length === 1 ? types[0] : null, label: places.size > 1 ? label : null };
  }

  /** Учит незнакомую подпись: types — какие ящики бывают с такой ценой. */
  learn(tile, types) {
    const found = this.#known.get(`${tile.x}:${tile.y}`)?.found;
    if (!found || typeof found === 'string') return;
    const common = found.types?.filter(type => types.includes(type)) ?? types;
    if (common.length) found.types = common;
  }

  /** Тип строкой, если подошёл образец, иначе группа похожих надписей. */
  #recognise(strip, place) {
    const scores = new Map();
    for (const sample of this.#samples) {
      scores.set(sample.type, Math.max(scores.get(sample.type) ?? 0, compare(sample.strip, strip)));
    }
    const [best, other] = [...scores].sort((a, b) => b[1] - a[1]);
    if (best?.[1] >= MIN_SCORE && best[1] - (other?.[1] ?? 0) >= MIN_LEAD) return best[0];

    const closest = this.#groups.map(known => ({ known, score: compare(known.strip, strip) })).sort((a, b) => b.score - a.score)[0];
    let group = closest?.score >= SAME_LABEL ? closest.known : null;
    if (!group) {
      group = { label: `#${this.#groups.length + 1}`, strip, places: new Set(), types: null };
      this.#groups.push(group);
    }
    group.places.add(place);
    return group;
  }
}

/** Вырезает начало подписи и приводит к одному размеру. */
function cutLabel(picture, shop, tile) {
  const { x, y } = tileBox(shop, tile);
  const step = detailScale(shop);
  const strip = new Float32Array(WIDTH * HEIGHT);
  for (let row = 0, i = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++, i++) {
      strip[i] = Math.max(0, picture.smooth(x + (col + 1) * step, y + (row + 2) * step) - INK);
    }
  }
  return strip;
}

function isSame(a, b) {
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference += Math.abs(a[i] - b[i]);
  return difference < a.length; // в среднем меньше единицы яркости на точку
}

/** Лучшая похожесть при небольших сдвигах. Первая строка и вся подпись проверяются обе. */
function compare(sample, strip) {
  let best = 0;
  for (let dy = -SHIFT; dy <= SHIFT; dy++) {
    for (let dx = -SHIFT; dx <= SHIFT; dx++) {
      const line = shiftedLikeness(sample, strip, dx, dy, FIRST_LINE);
      if (line > best) best = Math.max(best, Math.min(line, shiftedLikeness(sample, strip, dx, dy, HEIGHT)));
    }
  }
  return best;
}

function shiftedLikeness(a, b, dx, dy, height) {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let y = EDGE; y < height - EDGE; y++) {
    const rowA = y * WIDTH;
    const rowB = (y + dy) * WIDTH + dx;
    for (let x = EDGE; x < WIDTH - EDGE; x++) {
      const p = a[rowA + x];
      const q = b[rowB + x];
      ab += p * q;
      aa += p * p;
      bb += q * q;
    }
  }
  return ab / Math.sqrt(aa * bb + 1);
}
