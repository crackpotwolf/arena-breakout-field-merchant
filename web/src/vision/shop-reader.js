import { COLUMNS } from '../shop/tile.js';
import { median } from './picture.js';
import { solveLayout } from './layout-solver.js';
import { findShopFrame } from './shop-frame.js';

const TALLEST = { 1: 2, 2: 3, 3: 2 }; // ширина ящика → сколько рядов он занимает самое большее
const LABEL_CONTRAST = 1.15; // во столько раз подпись контрастнее границы ящика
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
  for (const { x, row, cols, rows, label, text, solid, same, clear, framed } of findTiles(picture, frame, lines)) {
    const last = row + rows - 1;
    // Размер срезанного снизу ящика известен, только если выше он быть не может.
    const cut = !isWhole(last) && rows === TALLEST[cols] && isAlmostWhole(last);
    if (!isWhole(row) || !(isWhole(last) || cut)) continue;
    if (!clear && !cut) continue;
    if (label) tiles.push({ x, y: row + first, cols, rows, ...(cut && { cut }) });
    else if (cols * rows === 1 && !text && !same && (framed || !solid)) empty.push({ x, y: row + first });
    // Клетка с ровным фоном, как у ящика, но без подписи — не пустая: подпись чем-то закрыта.
    // Если вся рамка клетки видна, а цвет не совсем как у ящика, это просвечивает светлая картина мира.
    // Большой ящик без подписи — нижняя часть того, чей верх ушёл за край.
  }
  tiles.sort((a, b) => a.y - b.y || a.x - b.x);
  return { ...frame, tiles, empty, rows: lines.filter((_, row) => isWhole(row)).length, scroll: findScrollbar(picture, frame, region.scale) };
}

/**
 * Линия внутри серого ящика вчетверо слабее границы, а внутри цветного — только в полтора раза.
 * Поэтому чем дальше фон клетки от обычного, тем ближе к границе должна быть линия.
 */
const BORDER = { usual: 0.42, colored: 0.76 };
const SURE = 0.16; // на столько выше или ниже — уверенно
const COLORED = 24; // фон отличается от обычного настолько — ящик точно раскрыт
const OTHER_BACKGROUND = 14; // у соседних клеток разный фон — это разные ящики
const EVEN_BACKGROUND = 7; // разброс яркости фона внутри одного ящика
const SAME_BACKGROUND = 4; // точно такой же фон, как у закрытого ящика
const GRAY = 10; // разница каналов: у закрытых ящиков до 8
const GRAY_BONUS = 100; // серых может остаться всего пара
const VIVID = 40; // такая разница каналов бывает только у раскрытых ящиков
const TIP_LEVEL = 0.55; // яркость подсказки ниже этой доли от яркости границ
const DARKER = 12; // настолько темнее закрытого ящика бывает только подсказка или пустая клетка
const FAINTEST = 2; // меньший перепад яркости — шум
const NO_LINE = -0.2; // линии совсем нет: её что-то закрыло, но уж точно это не граница
const MIN_SEEN = 0.25; // меньше четверти линии — не судим

/**
 * Ищет ящики. Яркость линий зависит от фона, цвета ящика и настроек экрана, поэтому сравниваем её
 * не с числом, а с самой яркой стороной той же клетки: каждая клетка ящика касается его края.
 */
function findTiles(picture, frame, lines) {
  const count = lines.length * COLUMNS;
  const right = Array(count).fill(null);
  const below = Array(count).fill(null);
  const strongest = new Float32Array(count);
  const note = (cell, side) => {
    if (side && side.share >= MIN_SEEN && cell >= 0 && cell < count) strongest[cell] = Math.max(strongest[cell], side.level);
  };
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / COLUMNS);
    const col = i % COLUMNS;
    right[i] = readLine(picture, frame, frame.left + (col + 1) * frame.cell, lines[row], true);
    below[i] = readLine(picture, frame, frame.left + col * frame.cell, lines[row] + frame.cell, false);
    if (col + 1 < COLUMNS) { // рамка самой лавки другой яркости
      note(i, right[i]);
      note(i + 1, right[i]);
    }
    note(i, below[i]);
    note(i + COLUMNS, below[i]);
  }
  // У цветных ящиков граница ярче, поэтому берём не середину, а ближе к слабым.
  const seen = strongest.filter(Boolean).sort();
  const usual = seen[Math.floor(seen.length * 0.2)] ?? 0;
  const cornerOf = i => [frame.left + i % COLUMNS * frame.cell, lines[Math.floor(i / COLUMNS)]];
  const backgrounds = right.map((_, i) => backgroundOf(picture, frame, ...cornerOf(i)));
  const hasText = backgrounds.map((points, i) => hasLabel(picture, ...cornerOf(i), frame, points, usual));
  const closed = closedBackground(backgrounds.filter((_, i) => hasText[i]), usual);
  const coloring = backgrounds.map(points => Math.min(1, (median(points.map(color => distance(color, closed))) ?? 0) / COLORED));
  const isOther = (a, b) => backgrounds[a].length > 0 && backgrounds[b].length > 0
    && !backgrounds[a].some(one => backgrounds[b].some(other => distance(one, other) < OTHER_BACKGROUND));
  const likeBorder = (line, a, b) => {
    if (!line) return 0;
    const reference = Math.max(Math.min(strongest[a] || usual, strongest[b] || usual), usual * 0.6);
    if (line.share < MIN_SEEN) return NO_LINE;
    if (isOther(a, b)) return line.share;
    const border = BORDER.usual + (BORDER.colored - BORDER.usual) * Math.min(coloring[a], coloring[b]);
    return line.share * Math.min(1, Math.max(-1, (line.level / reference - border) / SURE));
  };
  const grid = {
    rows: lines.length,
    right: right.map((line, i) => (i % COLUMNS + 1 < COLUMNS ? likeBorder(line, i, i + 1) : 1)),
    below: below.map((line, i) => likeBorder(line, i, Math.min(i + COLUMNS, count - 1))),
    // Подсказка темнее любого ящика: текст на ней — не подпись.
    label: hasText.map((text, i) => text && isLight(backgrounds[i], closed)),
    text: hasText,
    solid: backgrounds.map(points => isSolid(points, closed)),
    same: backgrounds.map(points => isTileColor(points, closed)),
  };
  return solveLayout(grid).map(tile => {
    const corner = tile.row * COLUMNS + tile.x;
    return { ...tile, label: grid.label[corner], text: grid.text[corner], solid: grid.solid[corner], same: grid.same[corner], ...bordersOf(tile, grid) };
  });
}

/**
 * clear — видно, где ящик кончается: на каждой стороне есть хотя бы одна линия, похожая на границу.
 * framed — границы видны целиком.
 */
function bordersOf({ x, row, cols, rows }, { right, below, rows: count }) {
  const at = (dx, dy) => (row + dy) * COLUMNS + x + dx;
  const across = Array.from({ length: cols }, (_, dx) => dx);
  const down = Array.from({ length: rows }, (_, dy) => dy);
  const sides = [
    down.map(dy => right[at(cols - 1, dy)]),
    across.map(dx => below[at(dx, rows - 1)]),
    x ? down.map(dy => right[at(-1, dy)]) : [1],
    row ? across.map(dx => below[at(dx, -1)]) : [1],
  ];
  return { clear: sides.every(side => Math.max(...side) > 0.2), framed: sides.flat().every(line => line > 0.6) };
}

/**
 * Линия сетки вдоль стороны клетки: level — насколько она светлее соседних точек, share — какая
 * часть видна. null — сторона у самого края лавки.
 */
function readLine(picture, { top, bottom, cell, reach }, x, y, vertical) {
  const levels = [];
  let total = 0;
  for (let k = 0.1; k <= 0.9; k += 0.04) {
    const px = Math.round(vertical ? x : x + k * cell);
    const py = Math.round(vertical ? y + k * cell : y);
    if (py - reach < top + 3 || py + reach > bottom) continue;
    total++;
    const level = vertical ? picture.acrossColumn(px, py, reach) : picture.acrossRow(px, py, reach);
    if (level >= FAINTEST) levels.push(level);
  }
  if (total < 5) return null;
  const level = median(levels) ?? 0;
  // У настоящей линии яркость ровная, у рисунка и букв — случайная.
  const even = levels.filter(value => Math.abs(value - level) <= Math.max(4, level * 0.2)).length;
  return { level, share: even / total };
}

const brightness = ([r, g, b]) => (77 * r + 150 * g + 29 * b) >> 8;
const distance = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Обычный цвет точек: по каждому каналу середина. */
const middleOf = points => [0, 1, 2].map(channel => median(points.map(color => color[channel])) ?? 0);

/**
 * Фон закрытых ящиков: он серый и встречается чаще других. Раскрытых может быть больше, но они
 * разных цветов, а подсказка с текстом намного темнее.
 */
function closedBackground(cells, usual) {
  const colors = cells.map(middleOf).filter(color => brightness(color) > usual * TIP_LEVEL);
  let best = { score: 0, color: [0, 0, 0] };
  for (const color of colors) {
    const isGray = Math.max(...color) - Math.min(...color) <= GRAY;
    const score = colors.filter(other => distance(color, other) <= EVEN_BACKGROUND).length * (isGray ? GRAY_BONUS : 1);
    if (score > best.score) best = { score, color };
  }
  return best.color;
}

/** Фон клетки хотя бы местами не темнее закрытого ящика. */
const isLight = (points, closed) => points.filter(color => Math.max(...color) >= Math.max(...closed) - DARKER).length >= points.length * 0.4;

/** Точно фон ящика: ровный и такой же, как у закрытых, или ровный и яркого цвета, как у раскрытых. */
function isTileColor(points, closed) {
  if (points.length < 4) return false;
  const middle = middleOf(points);
  if (!points.every(color => distance(color, middle) <= SAME_BACKGROUND)) return false;
  return distance(middle, closed) <= SAME_BACKGROUND || Math.max(...middle) - Math.min(...middle) >= VIVID;
}

/** Ровный фон не темнее закрытого ящика. Через пустую клетку просвечивает картина мира, она тёмная или пёстрая. */
function isSolid(points, closed) {
  if (points.length < 4) return false;
  const middle = middleOf(points);
  const same = points.filter(color => distance(color, middle) <= EVEN_BACKGROUND).length;
  return same >= points.length * 0.7 && Math.max(...middle) >= Math.max(...closed) - EVEN_BACKGROUND;
}

/** Точки фона клетки. Смотрим у боковых краёв: в середине может быть нарисован предмет. */
function backgroundOf(picture, { top, bottom, cell }, x, y) {
  const colors = [];
  for (const dx of [0.07, 0.93]) {
    for (const dy of [0.4, 0.55, 0.72, 0.9]) {
      if (y + dy * cell > top + 2 && y + dy * cell < bottom - 2) colors.push(picture.color(x + dx * cell, y + dy * cell));
    }
  }
  return colors;
}

/** Есть ли подпись в левом верхнем углу. Она намного светлее фона, а сам фон у ящиков разный. */
function hasLabel({ gray, width }, x, y, { top, bottom, cell }, points, usual) {
  if (!points.length) return false;
  const bright = median(points.map(brightness)) + usual * LABEL_CONTRAST;
  const fromX = Math.round(x + cell * 0.03);
  const toX = Math.round(x + cell * 0.7);
  const edge = fromX + cell * 0.12; // подпись начинается у самого края, рисунок предмета — обычно дальше
  let ink = 0;
  let startsAtEdge = false;
  for (let py = Math.max(top, Math.round(y + cell * 0.05)); py < Math.min(bottom, y + cell * 0.24); py++) {
    for (let px = fromX; px < toX; px++) {
      if (gray[py * width + px] < bright) continue;
      ink++;
      if (px < edge) startsAtEdge = true;
    }
  }
  return startsAtEdge && ink / (cell * cell) > 0.008;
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
