import { COLUMNS } from '../shop/tile.js';
import { median } from './picture.js';
import { COLORED } from './tile-state.js';
import { findShopFrame } from './shop-frame.js';

const SHAPES = new Set(['1x1', '2x1', '1x2', '2x2', '3x2', '2x3']); // других ящиков не бывает
const TALLEST = { 1: 2, 2: 3, 3: 2 }; // ширина ящика → сколько рядов он занимает самое большее
const UNSURE = 'unsure'; // перегородка видна местами: её могла закрыть длинная подпись
/** У раскрытого ящика фон цветной, и сетка внутри него заметна: граница должна быть ярче неё. */
const COLORED_WALL = 75;
const EVEN = 8; // разброс яркости вдоль одной линии
const ALMOST_WHOLE = 0.8; // нижний ряд лавки игра срезает примерно на десятую часть

/**
 * Читает лавку с картинки. Возвращает null, если её там нет, иначе рамку и
 * tiles — ящики, видимые целиком (cut — кроме узкой полоски снизу); empty — пустые клетки; rows — число целых рядов;
 * scroll — место ползунка. Ряды считаются от первого целого на экране.
 */
export function readShop(picture, region) {
  const frame = findShopFrame(picture, region);
  if (!frame) return null;
  const { top, bottom, cell, phase } = frame;

  const first = phase < 2.5 ? 0 : -1; // обрезанный верхний ряд получает номер −1
  const lines = [];
  for (let y = top + phase + first * cell; y < bottom - 3; y += cell) lines.push(y);
  const isWhole = row => lines[row] >= top - 3 && lines[row] + cell <= bottom - 1;

  const isAlmostWhole = row => lines[row] >= top - 3 && lines[row] + cell * ALMOST_WHOLE <= bottom;

  const tiles = [];
  const empty = [];
  for (const { x, row, cols, rows } of groupCells(picture, frame, lines)) {
    const last = row + rows - 1;
    // Размер срезанного снизу ящика известен, только если выше он быть не может.
    const cut = !isWhole(last) && rows === TALLEST[cols] && isAlmostWhole(last);
    if (!isWhole(row) || !(isWhole(last) || cut)) continue;
    if (hasLabel(picture, frame.left + x * cell, lines[row], cell)) tiles.push({ x, y: row + first, cols, rows, ...(cut && { cut }) });
    else if (cols * rows === 1) empty.push({ x, y: row + first });
    // Большой ящик без подписи — нижняя часть того, чей верх ушёл за край.
  }
  tiles.sort((a, b) => a.y - b.y || a.x - b.x);
  return { ...frame, tiles, empty, rows: lines.filter((_, row) => isWhole(row)).length, scroll: findScrollbar(picture, frame, region.scale) };
}

/** Объединяет клетки, между которыми нет перегородки, и оставляет только прямоугольники. */
function groupCells(picture, frame, lines) {
  const { left, top, cell } = frame;
  const count = lines.length * COLUMNS;
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const unclear = new Uint8Array(count);
  const rootOf = i => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const link = (a, b, wall, mayBeHidden = false) => {
    if (wall === false) parent[rootOf(a)] = rootOf(b);
    else if (wall === null && !mayBeHidden) unclear[a] = unclear[b] = 1;
  };

  const colored = Array.from({ length: count }, (_, i) => isColored(picture, left + i % COLUMNS * cell, lines[Math.floor(i / COLUMNS)], cell));
  const wallBetween = (a, b) => (colored[a] && colored[b] ? { ...frame, wall: COLORED_WALL } : frame);
  const right = []; // перегородка справа от клетки
  const below = []; // и под ней
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / COLUMNS);
    const col = i % COLUMNS;
    if (col + 1 < COLUMNS) right[i] = hasWall(picture, wallBetween(i, i + 1), left + (col + 1) * cell, lines[row], true);
    if (row + 1 < lines.length) below[i] = hasWall(picture, wallBetween(i, i + COLUMNS), left + col * cell, lines[row + 1], false);
  }
  // Длинная подпись закрывает границу, но в соседнем ряду тех же двух ящиков она видна.
  const seenNearby = i => [[i, i + COLUMNS], [i - COLUMNS, i - COLUMNS]]
    .some(([upper, other]) => below[upper] === false && below[upper + 1] === false && right[other] === true);

  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / COLUMNS);
    if (i % COLUMNS + 1 < COLUMNS) link(i, i + 1, right[i] === UNSURE ? seenNearby(i) : right[i]);
    if (row + 1 < lines.length) {
      // Линия вплотную к верхнему краю не читается; обрезанный ящик выдаст отсутствие подписи.
      const hidden = lines[row + 1] <= top + cell;
      link(i, i + COLUMNS, below[i] === UNSURE ? false : below[i], hidden);
    }
  }

  const groups = new Map();
  for (let i = 0; i < count; i++) {
    const root = rootOf(i);
    const row = Math.floor(i / COLUMNS);
    const col = i % COLUMNS;
    const group = groups.get(root) ?? { x: col, right: col, row, bottom: row, size: 0, unclear: false };
    group.x = Math.min(group.x, col);
    group.right = Math.max(group.right, col);
    group.bottom = row;
    group.size++;
    if (unclear[i]) group.unclear = true;
    groups.set(root, group);
  }
  return [...groups.values()]
    .map(group => ({ ...group, cols: group.right - group.x + 1, rows: group.bottom - group.row + 1 }))
    .filter(({ size, cols, rows, unclear: doubtful }) => !doubtful && size === cols * rows && SHAPES.has(`${cols}x${rows}`));
}

/** Цветной ли фон у клетки. Смотрим у боковых краёв: в середине может быть нарисован предмет. */
function isColored(picture, x, y, cell) {
  let hits = 0;
  for (const dx of [0.06, 0.94]) {
    for (const dy of [0.3, 0.75, 0.9]) {
      if (y + dy * cell < 0 || y + dy * cell >= picture.height) continue;
      const color = picture.color(x + dx * cell, y + dy * cell);
      const high = Math.max(...color);
      if (high >= 55 && high - Math.min(...color) >= COLORED) hits++;
    }
  }
  return hits >= 2;
}

/** Есть ли перегородка вдоль стороны клетки. null — сторону почти не видно. */
function hasWall(picture, { top, bottom, cell, reach, wall }, x, y, vertical) {
  const hits = [];
  let total = 0;
  for (let k = 0.1; k <= 0.9; k += 0.04) {
    const px = Math.round(vertical ? x : x + k * cell);
    const py = Math.round(vertical ? y + k * cell : y);
    if (py - reach < top + 3 || py + reach > bottom) continue;
    const contrast = vertical ? picture.acrossColumn(px, py, reach) : picture.acrossRow(px, py, reach);
    total++;
    if (contrast >= wall) hits.push(contrast);
  }
  if (total < 5) return null;
  const share = hits.length / total;
  if (share >= 0.62) return true;
  // Рядом с буквами линии не видно. Но у настоящей яркость ровная, а у случайных совпадений разная.
  const usual = median(hits);
  if (hits.filter(contrast => Math.abs(contrast - usual) <= EVEN).length >= total * 0.38) return true;
  return share >= 0.3 && UNSURE;
}

/** Есть ли подпись в левом верхнем углу. */
function hasLabel({ gray, width }, x, y, cell) {
  let ink = 0;
  for (let py = Math.round(y + cell * 0.05); py < y + cell * 0.24; py++) {
    for (let px = Math.round(x + cell * 0.03); px < x + cell * 0.7; px++) if (gray[py * width + px] >= 135) ink++;
  }
  return ink / (cell * cell) > 0.008;
}

/** Место ползунка прокрутки в долях от высоты лавки. */
function findScrollbar({ gray, width }, { right, top, bottom, cell }, scale) {
  const x = Math.round(right + 6 * scale);
  if (x + 2 >= width) return null;
  let start = null;
  let end = null;
  for (let y = top; y <= bottom; y++) {
    const i = y * width + x;
    if (Math.max(gray[i - 1], gray[i], gray[i + 1]) < 88) continue;
    start ??= y;
    end = y;
  }
  if (start === null || end - start < cell * 0.5) return null;
  const height = bottom - top;
  return { from: (start - top) / height, to: (end + 1 - top) / height };
}
