import { likeness } from './picture.js';
import { detailScale, tileBox } from './screen-layout.js';

const DIGIT_WIDTH = 8;
const DIGIT_HEIGHT = 12;
const MIN_SCORE = 0.72;

const PANEL = 32; // фон подсказки темнее
const CORNER = 120; // её уголки светлее

/** Читает цену ящика из подсказки, которая появляется у курсора. */
export class PriceReader {
  #digits;
  #prices;

  /**
   * @param digits образцы цифр [{ digit, ratio, shape }]
   * @param prices все цены, которые бывают в игре: по ним проверяем прочитанное
   */
  constructor(digits, prices) {
    this.#digits = digits.map(({ digit, ratio, shape }) => ({ digit, ratio, shape: centered(shape) }));
    this.#prices = new Set(prices);
  }

  /** Цена ящика под курсором или null. */
  read(picture, shop, tile) {
    const tip = findTip(picture, shop, tile);
    if (!tip) return null;
    const k = detailScale(shop);
    const area = {
      left: Math.round(tip.x + 49 * k),
      right: Math.min(picture.width, Math.round(tip.x + 150 * k)),
      top: Math.round(tip.y + 45 * k),
      bottom: Math.round(tip.y + 69 * k),
    };
    const glyphs = withoutCommas(cutGlyphs(picture, area, 14 * k));
    if (glyphs.length < 4 || glyphs.length > 6 || glyphs.at(-1).right >= area.right - 1) return null;
    const digits = glyphs.map(glyph => this.#recognise(glyph));
    if (digits.includes(null)) return null;
    const price = Number(digits.join(''));
    return this.#prices.has(price) ? price : null;
  }

  #recognise({ ratio, shape }) {
    const picture = centered(shape);
    let best = { score: MIN_SCORE, digit: null };
    for (const sample of this.#digits) {
      const score = likeness(picture, sample.shape) - Math.abs(ratio - sample.ratio) * 0.6;
      if (score >= best.score) best = { score, digit: sample.digit };
    }
    return best.digit;
  }
}

/** В английской игре разряды отделяет запятая: «100,000». Она намного ниже цифр. */
function withoutCommas(glyphs) {
  const tallest = Math.max(0, ...glyphs.map(({ height }) => height));
  return glyphs.filter(({ height }) => height > tallest * 0.6);
}

/** Левый верхний угол подсказки: почти чёрная панель со светлыми уголками возле ящика. */
function findTip(picture, shop, tile) {
  const k = detailScale(shop);
  const box = tileBox(shop, tile);
  const { width, height } = picture;
  const fromY = Math.max(2, Math.round(box.y - 6 * k));
  const toY = Math.min(height - 80 * k, box.y + box.height + 14 * k);
  const fromX = Math.max(2, Math.round(box.x - 260 * k));
  const toX = Math.min(width - 60 * k, box.x + box.width + 14 * k);
  let best = null;
  for (let y = fromY; y < toY; y++) {
    for (let x = fromX; x < toX; x++) {
      if (picture.near(x + 6 * k, y + 6 * k) > PANEL || picture.near(x + 6 * k, y + 60 * k) > PANEL) continue;
      if (![-1, 0, 1].some(d => picture.near(x + 6 * k, y + d) >= CORNER)) continue;
      if (![-1, 0, 1].some(d => picture.near(x + d, y + 5 * k) >= CORNER)) continue;
      const score = darkShare(picture, x, y, k);
      if (score > (best?.score ?? 0.95)) best = { x, y, score };
    }
  }
  return best;
}

/** Доля тёмных точек вдоль левого края панели. */
function darkShare(picture, x, y, k) {
  let dark = 0;
  let total = 0;
  for (let dy = 5; dy < 108 && y + dy * k < picture.height; dy += 4) {
    for (const dx of [5, 9, 13]) {
      total++;
      if (picture.near(x + dx * k, y + dy * k) <= PANEL) dark++;
    }
  }
  return dark / total;
}

/** Делит строку на отдельные цифры и приводит каждую к одному размеру. */
export function cutGlyphs({ gray, width }, { left, right, top, bottom }, maxGap) {
  let high = 0;
  let low = 255;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const value = gray[y * width + x];
      high = Math.max(high, value);
      low = Math.min(low, value);
    }
  }
  if (high - low < 90) return [];
  const threshold = low + (high - low) * 0.45;
  const isInk = (x, y) => gray[y * width + x] > threshold;
  const columnHasInk = x => {
    for (let y = top; y < bottom; y++) if (isInk(x, y)) return true;
    return false;
  };
  const rowHasInk = (y, from, to) => {
    for (let x = from; x < to; x++) if (isInk(x, y)) return true;
    return false;
  };

  const glyphs = [];
  for (let x = left; x < right; x++) {
    if (!columnHasInk(x)) {
      if (glyphs.length && x - glyphs.at(-1).right > maxGap) break;
      continue;
    }
    const box = { left: x, right: x, top, bottom };
    while (box.right < right && columnHasInk(box.right)) box.right++;
    while (!rowHasInk(box.top, box.left, box.right)) box.top++;
    while (!rowHasInk(box.bottom - 1, box.left, box.right)) box.bottom--;
    glyphs.push({
      right: box.right,
      height: box.bottom - box.top,
      ratio: (box.right - box.left) / (box.bottom - box.top),
      shape: resample(gray, width, box).map(value => Math.min(1, Math.max(0, (value - low) / (high - low)))),
    });
    x = box.right;
  }
  return glyphs;
}

/** Плавно вписывает прямоугольник картинки в размер образца цифры. */
function resample(gray, width, { left, right, top, bottom }) {
  const shape = new Float32Array(DIGIT_WIDTH * DIGIT_HEIGHT);
  const at = (x, y) => gray[Math.min(bottom - 1, y) * width + Math.min(right - 1, x)];
  for (let i = 0; i < shape.length; i++) {
    const px = Math.min(right - 1, left + (i % DIGIT_WIDTH + 0.5) * (right - left) / DIGIT_WIDTH - 0.5);
    const py = Math.min(bottom - 1, top + (Math.floor(i / DIGIT_WIDTH) + 0.5) * (bottom - top) / DIGIT_HEIGHT - 0.5);
    const x = Math.max(left, Math.floor(px));
    const y = Math.max(top, Math.floor(py));
    const fx = Math.max(0, px - x);
    const fy = Math.max(0, py - y);
    shape[i] = (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy;
  }
  return shape;
}

/** Вычитает среднее и приводит к единичной длине: сравнение не зависит от яркости. */
function centered(shape) {
  const mean = shape.reduce((sum, value) => sum + value, 0) / shape.length;
  const shifted = Float32Array.from(shape, value => value - mean);
  const length = Math.hypot(...shifted) || 1;
  return shifted.map(value => value / length * 100);
}
