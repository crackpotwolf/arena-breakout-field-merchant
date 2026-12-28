import { moveDown, tileKey } from '../shop/tile.js';
import { median } from './picture.js';
import { tileBox } from './screen-layout.js';

/** Точки фона в каждой клетке ящика, где нет подписи, значка и линий. */
const POINTS = [[0.12, 0.62], [0.12, 0.88], [0.32, 0.92], [0.5, 0.92], [0.68, 0.92], [0.88, 0.88], [0.88, 0.62], [0.88, 0.4]];

/** Закрытые ящики одинаковой яркости, а тот, что под курсором, светлее примерно на 16. */
const LIT_FROM = 8; // подсветка разгорается не сразу
const LIT_FROM_IN_CART = 12; // ящик в корзине и без курсора светлее соседей
const LIT_SHARE = 0.3; // остальное может закрывать подсказка
/** Подсказка закрыла почти весь ящик: хватит и меньшей доли, если светлое почти всё, что осталось видно. */
const LIT_SHARE_COVERED = 0.12;
const LIT_OF_VISIBLE = 0.6;
const MOSTLY_LIT = 0.6;
const ENOUGH_NEIGHBOURS = 4;
const MAY_BE_CUT = 0.2; // на столько клетки раскрытый ящик может уходить за нижний край
const MUST_BE_VISIBLE = 0.5; // а от закрытого достаточно половины: остальное уже известно по карте

const NOISE = 4; // меньшие изменения яркости не считаем
const TOO_BRIGHT = 60; // это уже текст подсказки или курсор

/**
 * Определяет ящик под курсором: игра подсвечивает его фон. Подсказка с ценой, наоборот,
 * затемняет соседние ящики, поэтому считаем именно светлые точки.
 *
 * Закрытые ящики сравниваем с соседями на том же кадре. У раскрытых фон цветной, поэтому
 * их сравниваем с тем, как они выглядели раньше.
 */
export class HoverTracker {
  #usual = new Map(); // ключ раскрытого ящика → обычная яркость его точек
  #closedUsual = null; // обычная яркость закрытых ящиков

  reset() { this.#usual.clear(); }

  /** Ключ ящика под курсором или null. offset — ряд лавки, первый на экране. */
  read(picture, shop, tiles, offset) {
    const seen = [];
    const closed = [];
    for (const tile of tiles) {
      const local = moveDown(tile, -offset);
      const box = tileBox(shop, local);
      const visible = (Math.min(box.y + box.height, shop.bottom) - Math.max(box.y, shop.top)) / box.height;
      const isWhole = box.y >= shop.top - 3 && box.y + box.height <= shop.bottom + shop.cell * MAY_BE_CUT;
      if (tile.rarity ? !isWhole : visible < MUST_BE_VISIBLE) continue;
      const points = backgroundOf(picture, shop, local);
      const key = tileKey(tile);
      if (!tile.rarity) {
        closed.push({ key, points, from: tile.cart ? LIT_FROM_IN_CART : LIT_FROM });
        continue;
      }
      const usual = this.#usual.get(key);
      if (usual) seen.push({ key, points, usual, ...compare(points, usual) });
      else this.#usual.set(key, points);
    }

    // Когда целых ящиков на экране мало, сравниваем с яркостью, которую видели недавно.
    if (closed.length >= ENOUGH_NEIGHBOURS) this.#closedUsual = median(closed.map(({ points }) => median([...points])));
    const key = brighterThanNeighbours(closed, this.#closedUsual);
    if (key === null) return this.#brighterThanBefore(seen);
    // Курсор точно на другом ящике. Если раскрытый светлее обычного, его запомнили слишком тёмным,
    // например пока лавка открывалась: иначе он вечно казался бы подсвеченным.
    for (const tile of seen) if (tile.lit >= MOSTLY_LIT) tile.usual.set(tile.points);
    return key;
  }

  #brighterThanBefore(seen) {
    const lit = seen.filter(tile => tile.lit >= LIT_SHARE).sort((a, b) => b.lit - a.lit || b.level - a.level);
    // Если светлеет сразу многое, изменился весь экран: привыкаем к новой яркости.
    const everything = seen.length >= 4 && lit.length > seen.length * 0.5;
    for (const tile of seen) {
      if (everything) tile.usual.set(tile.points);
      else if (tile.lit < 0.12 && tile.dark < 0.12) tile.points.forEach((value, i) => { tile.usual[i] += (value - tile.usual[i]) * 0.08; });
    }
    if (everything || !lit.length) return null;
    const [first, second] = lit;
    return !second || first.lit >= second.lit + 0.15 ? first.key : null;
  }
}

/** Ключ закрытого ящика, который светлее остальных, или null. */
function brighterThanNeighbours(closed, usual) {
  if (usual === null || !closed.length) return null;
  const tiles = closed.map(({ key, points, from }) => {
    const lit = points.filter(value => value >= usual + from && value <= usual + TOO_BRIGHT).length;
    const visible = points.filter(value => value > usual - LIT_FROM).length; // подсказка темнее ящиков
    return { key, share: lit / points.length, ofVisible: lit / Math.max(visible, 1) };
  }).sort((a, b) => b.share - a.share);
  const [first, second] = tiles;
  if (first.share >= LIT_SHARE) return first.share >= (second?.share ?? 0) + 0.15 ? first.key : null;

  const covered = tiles.filter(tile => tile.share >= LIT_SHARE_COVERED && tile.ofVisible >= LIT_OF_VISIBLE);
  return covered.length === 1 ? covered[0].key : null;
}

function backgroundOf(picture, shop, tile) {
  const box = tileBox(shop, tile);
  const points = [];
  for (let row = 0; row < tile.rows; row++) {
    for (let col = 0; col < tile.cols; col++) {
      for (const [x, y] of POINTS) {
        const py = box.y + (row + y) * shop.cell;
        if (tile.rarity || (py > shop.top && py < shop.bottom)) points.push(picture.near(box.x + (col + x) * shop.cell, py));
      }
    }
  }
  return Float32Array.from(points);
}

/** lit — доля равномерно посветлевших точек, dark — потемневших, level — насколько стало светлее. */
function compare(points, usual) {
  const changes = Array.from(points, (value, i) => value - usual[i]);
  const brighter = changes.filter(change => change >= NOISE && change <= TOO_BRIGHT);
  const level = median(brighter) ?? 0;
  const even = brighter.filter(change => Math.abs(change - level) <= Math.max(4, level * 0.35));
  return { level, lit: even.length / points.length, dark: changes.filter(change => change <= -NOISE).length / points.length };
}
