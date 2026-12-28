import { COLUMNS } from '../shop/tile.js';
import { BANNER } from './screen-layout.js';

/** На маленьком экране тонкие линии размыты, поэтому пороги ниже. */
const LIMITS = {
  sharp: { edge: 28, frame: 1.1 },
  blurred: { edge: 13, frame: 0.7 },
  dark: { edge: 13, frame: 1.8 }, // линии слабые, зато сплошные: иначе лавкой покажется трава
};

/**
 * Рамка лавки и точное место линий сетки или null, если лавки на картинке нет.
 * phase — отступ первой целой линии от верха: он меняется, когда лавку листают.
 */
export function findShopFrame(picture, region) {
  // На тёмной картинке линии слабее, чем обычно на таком экране: тогда ищем слабые, но сплошные.
  if (region.scale < 0.85) return findFrame(picture, region, LIMITS.blurred);
  return findFrame(picture, region, LIMITS.sharp) ?? findFrame(picture, region, LIMITS.dark);
}

function findFrame(picture, region, limits) {
  const { cell } = region;
  const reach = Math.max(3, Math.round(cell * 0.06));

  const sides = findSides(picture, region, reach, limits);
  if (!sides) return null;
  const top = findTop(picture, region, sides, reach);
  if (top === null) return null;
  const { left: edge, right, bottom } = sides;

  const coarse = { left: edge, top, bottom, cell: (right - edge) / COLUMNS, reach };
  const phase = findPhase(picture, coarse);
  if (phase === null) return null;
  // Наружная рамка чуть смещена относительно сетки, поэтому уточняем по самим линиям.
  const left = settle(columnBrightness(picture, edge, right, top, bottom, reach), edge, cell, COLUMNS, 3.5);
  return { left, right, top, bottom, cell, phase, reach };
}

/** Боковые линии: они непрерывны сверху донизу, в отличие от линий между ящиками. */
function findSides(picture, region, reach, { edge, frame }) {
  const from = Math.round(region.top + 6);
  const to = Math.min(picture.height - 2, Math.round(region.top + region.cell * 9));
  const found = [];
  for (let shift = -6; shift <= 6; shift++) {
    const left = Math.round(region.left) + shift;
    const right = Math.round(region.left + shift + region.cell * COLUMNS);
    if (left < reach + 1 || right + reach + 1 >= picture.width) continue;
    const score = picture.columnShare(left, from, to, reach, edge) + picture.columnShare(right, from, to, reach, edge);
    found.push({ left, right, score });
  }
  // Линия толщиной в две точки видна при нескольких сдвигах: берём середину.
  const highest = Math.max(...found.map(({ score }) => score));
  const equal = found.filter(({ score }) => score >= highest - 0.03);
  const best = equal[equal.length >> 1];
  if (!best || best.score < frame) return null;

  const framed = y => [best.left, best.right].some(x => picture.acrossColumn(x, y, reach) >= edge * 0.85);
  let bottom = to;
  for (let y = to, gap = 0; y < picture.height - 2 && gap < 6; y++) {
    if (framed(y)) {
      bottom = y;
      gap = 0;
    } else gap++;
  }
  return { left: best.left, right: best.right, bottom };
}

/** Верхняя линия: под ней перегородки между колонками есть, над ней нет. */
function findTop(picture, region, { left, right }, reach) {
  const pitch = (right - left) / COLUMNS;
  const countWalls = (from, to) => {
    let count = 0;
    for (let col = 1; col < COLUMNS; col++) {
      const x = Math.round(left + col * pitch);
      if ([x - 1, x, x + 1].some(near => picture.columnShare(near, Math.max(0, from), to, reach, 14) > 0.7)) count++;
    }
    return count;
  };
  for (const shift of [0, BANNER * region.scale]) {
    const line = brightestRow(picture, Math.round(region.top + shift), left, right, reach);
    const above = countWalls(line - Math.round(pitch * 0.14), line - 2);
    const below = countWalls(line + 3, line + Math.round(pitch * 0.2));
    if (above < 2 && below >= 2) return line;
  }
  return null;
}

function brightestRow({ gray, width }, guess, left, right, reach) {
  let best = guess;
  let strongest = 0;
  for (let y = guess - 7; y <= guess + 7; y++) {
    let sum = 0;
    for (let x = left + 8; x < right - 8; x += 3) sum += Math.max(0, gray[y * width + x] - gray[(y - reach) * width + x]);
    if (sum > strongest) {
      strongest = sum;
      best = y;
    }
  }
  return best;
}

function findPhase(picture, { left, top, bottom, cell, reach }) {
  const { gray, width } = picture;
  const height = bottom - top;
  const share = new Float32Array(height + 1);
  const light = new Float32Array(height + 1);
  const columns = [];
  for (let col = 0; col < COLUMNS; col++) for (let k = 0.12; k < 0.9; k += 0.06) columns.push(Math.round(left + (col + k) * cell));

  for (let y = reach + 2; y < height - reach; y++) {
    let hits = 0;
    for (const x of columns) {
      if (picture.acrossRow(x, top + y, reach) >= 6) hits++;
      const i = (top + y) * width + x;
      light[y] += Math.max(0, gray[i] - Math.max(gray[i - reach * width], gray[i + reach * width], 40));
    }
    share[y] = hits / columns.length;
  }

  const scores = [];
  for (let phase = 0; phase < cell; phase += 0.5) {
    let sum = 0;
    let rows = 0;
    for (let y = phase; y < height - reach; y += cell) {
      if (y < reach + 2) continue;
      const i = Math.round(y);
      sum += Math.max(share[i], (share[i - 1] + share[i + 1]) / 2);
      rows++;
    }
    scores.push(sum / rows);
  }
  const highest = Math.max(...scores);
  if (highest < 0.42) return null;
  const first = scores.indexOf(highest);
  let last = first;
  while (scores[last + 1] >= highest - 0.02) last++;
  const rough = ((first + last) >> 1) * 0.5;

  const exact = settle(light, rough - cell, cell, Math.floor(height / cell) + 1, 2.5) + cell;
  return exact > cell - 2.5 ? exact - cell : exact; // линия у самого верха: сетка не сдвинута
}

function columnBrightness({ gray, width }, left, right, top, bottom, reach) {
  const light = new Float32Array(width);
  for (let y = top + 4; y < bottom - 4; y += 3) {
    for (let x = left + reach; x < right - reach; x++) {
      const i = y * width + x;
      const rise = gray[i] - Math.max(gray[i - reach], gray[i + reach], 40);
      if (rise > 0) light[x] += rise;
    }
  }
  return light;
}

/** Сдвиг, при котором линии с шагом cell в сумме ярче всего. */
function settle(light, start, cell, count, spread) {
  const at = position => {
    const i = Math.floor(position);
    const f = position - i;
    return (light[i] ?? 0) * (1 - f) + (light[i + 1] ?? 0) * f;
  };
  let best = -1;
  let from = start;
  let to = start;
  for (let shift = -spread; shift <= spread; shift += 0.25) {
    let sum = 0;
    for (let k = 1; k < count; k++) sum += at(start + shift + k * cell);
    if (sum > best * 1.02) {
      best = sum;
      from = to = start + shift;
    } else if (sum > best * 0.98) to = start + shift;
  }
  return (from + to) / 2;
}
