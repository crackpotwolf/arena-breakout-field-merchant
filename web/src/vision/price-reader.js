import { likeness } from './picture.js';
import { detailScale, tileBox } from './screen-layout.js';

const DIGIT_WIDTH = 8;
const DIGIT_HEIGHT = 12;
const DIGIT_STEP = 0.7; // от цифры до цифры в долях высоты
const MIN_SCORE = 0.72;

const PANEL = 32; // фон подсказки темнее
const CORNER = 120; // её уголки светлее

/** Зачёркнутую цену подбираем из известных, поэтому хватает и среднего сходства. */
const MIN_STRUCK_SCORE = 0.6;
/** Скидок больше половины не бывает. */
const MIN_DISCOUNTED = 0.5;

/**
 * Читает цену ящика из подсказки, которая появляется у курсора.
 * Со скидкой там две цены: «27 000 ~~30 000~~».
 */
export class PriceReader {
  #digits;
  #prices;

  /**
   * @param digits образцы цифр [{ digit, ratio, shape }]
   * @param prices все обычные цены, которые бывают в игре: по ним проверяем прочитанное
   */
  constructor(digits, prices) {
    this.#digits = digits.map(({ digit, ratio, shape }) => ({ digit, ratio, raw: shape, shape: centered(shape) }));
    this.#prices = new Set(prices);
  }

  /** { price — обычная цена, cost — сколько платить } или null, если цену не разобрать. */
  read(picture, shop, tile) {
    const tip = findTip(picture, shop, tile);
    if (!tip) return null;
    const k = detailScale(shop);
    const line = {
      left: Math.round(tip.x + 49 * k),
      right: Math.min(picture.width, Math.round(tip.x + 225 * k)),
      top: Math.round(tip.y + 45 * k),
      bottom: Math.round(tip.y + 69 * k),
    };
    const strike = findStrike(picture, line, 30 * k);
    const right = strike ? strike.left - 1 : Math.min(line.right, Math.round(tip.x + 150 * k));
    const cost = this.#readNumber(picture, { ...line, right }, 14 * k);
    if (cost === null) return null;
    if (!strike) return this.#prices.has(cost) ? { price: cost, cost } : null;
    const price = this.#readStruck(picture, line, strike, 14 * k, cost);
    return price && { price, cost };
  }

  #readNumber(picture, area, maxGap) {
    const glyphs = withoutCommas(cutGlyphs(picture, area, maxGap));
    if (glyphs.length < 4 || glyphs.length > 6 || glyphs.at(-1).right >= area.right - 1) return null;
    const digits = glyphs.map(glyph => this.recognise(glyph));
    return digits.includes(null) ? null : Number(digits.join(''));
  }

  /** Обычная цена зачёркнута: стираем черту и ищем, какая из известных цен больше похожа. */
  #readStruck({ gray, width }, line, strike, maxGap, cost) {
    const clean = { gray: gray.slice(line.top * width, line.bottom * width), width };
    clean.gray.fill(strike.background, (strike.top - line.top) * width, (strike.bottom - line.top) * width);
    const area = { left: strike.left, right: Math.min(width, strike.right + 1), top: 0, bottom: line.bottom - line.top };
    const glyphs = withoutCommas(cutGlyphs(clean, area, maxGap));
    let best = { score: MIN_STRUCK_SCORE, price: null };
    for (const price of this.#prices) {
      const digits = String(price);
      if (price <= cost || cost < price * MIN_DISCOUNTED || digits.length !== glyphs.length) continue;
      const scores = glyphs.map((glyph, i) => this.#likenessUnderStrike(glyph, digits[i], strike, line.top));
      const score = scores.reduce((sum, value) => sum + value, 0) / scores.length;
      if (score > best.score) best = { score, price };
    }
    return best.price;
  }

  /** Сравнивает цифру с образцом без строк, по которым прошла черта. */
  #likenessUnderStrike({ top, height, shape }, digit, strike, lineTop) {
    const from = Math.floor((strike.top - lineTop - top) / height * DIGIT_HEIGHT) - 1;
    const to = Math.ceil((strike.bottom - lineTop - top) / height * DIGIT_HEIGHT) + 1;
    const visible = values => centered(Float32Array.from(values).filter((_, i) => {
      const row = Math.floor(i / DIGIT_WIDTH);
      return row < from || row >= to;
    }));
    const seen = visible(shape);
    return Math.max(...this.#digits.filter(sample => String(sample.digit) === digit).map(sample => likeness(seen, visible(sample.raw))));
  }

  /** Цифра строкой или числом, как в образцах, либо null. */
  recognise(glyph) { return this.match(glyph).digit; }

  /** То же вместе со сходством: { digit, score }. */
  match({ ratio, shape }) {
    const picture = centered(shape);
    let best = { score: MIN_SCORE, digit: null };
    for (const sample of this.#digits) {
      const score = likeness(picture, sample.shape) - Math.abs(ratio - sample.ratio) * 0.6;
      if (score >= best.score) best = { score, digit: sample.digit };
    }
    return best;
  }
}

/** Черта через старую цену: светлая линия намного длиннее любой цифры. null — черты нет. */
function findStrike({ gray, width }, { left, right, top, bottom }, minLength) {
  let high = 0;
  let low = 255;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      high = Math.max(high, gray[y * width + x]);
      low = Math.min(low, gray[y * width + x]);
    }
  }
  const threshold = low + (high - low) * 0.3;
  let strike = null;
  for (let y = top; y < bottom; y++) {
    let start = left;
    for (let x = left; x <= right; x++) {
      if (x < right && gray[y * width + x] > threshold) continue;
      if (x - start >= minLength) {
        strike ??= { left: start, right: x, top: y, bottom: y, background: low };
        strike.left = Math.min(strike.left, start);
        strike.right = Math.max(strike.right, x);
        strike.bottom = y + 1;
      }
      start = x + 1;
    }
  }
  return strike;
}

/** В английской игре разряды отделяет запятая: «100,000». Она намного ниже цифр. */
export function withoutCommas(glyphs) {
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

/**
 * Делит строку на отдельные цифры и приводит каждую к одному размеру.
 * @param shift если цифры могут касаться друг друга: на сколько точек сдвинуть разрез от ровных долей
 */
export function cutGlyphs({ gray, width }, { left, right, top, bottom }, maxGap, shift = null) {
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

  const trim = box => {
    while (box.top < box.bottom && !rowHasInk(box.top, box.left, box.right)) box.top++;
    while (box.top < box.bottom && !rowHasInk(box.bottom - 1, box.left, box.right)) box.bottom--;
  };

  const glyphs = [];
  for (let x = left; x < right; x++) {
    if (!columnHasInk(x)) {
      if (glyphs.length && x - glyphs.at(-1).right > maxGap) break;
      continue;
    }
    const box = { left: x, right: x, top, bottom };
    while (box.right < right && columnHasInk(box.right)) box.right++;
    x = box.right;
    trim(box);
    for (const part of shift === null ? [box] : splitTouching(box, shift)) {
      trim(part);
      if (part.top === part.bottom) continue; // в отрезанном куске ничего нет
      glyphs.push({
        left: part.left,
        right: part.right,
        top: part.top,
        height: part.bottom - part.top,
        ratio: (part.right - part.left) / (part.bottom - part.top),
        shape: resample(gray, width, part).map(value => Math.min(1, Math.max(0, (value - low) / (high - low)))),
      });
    }
  }
  return glyphs;
}

/** Режет слипшиеся цифры на части почти одной ширины. */
function splitTouching(box, shift) {
  const width = box.right - box.left;
  const count = Math.max(1, Math.round(width / (box.bottom - box.top) / DIGIT_STEP));
  const edge = i => box.left + Math.round(i * width / count) + (i > 0 && i < count ? shift : 0);
  return Array.from({ length: count }, (_, i) => ({ ...box, left: edge(i), right: edge(i + 1) }));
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
