import { moveDown, tileKey } from '../shop/tile.js';
import { median } from './picture.js';
import { tileBox } from './screen-layout.js';

/** Точки фона в каждой клетке ящика, где нет подписи, значка и линий. */
const POINTS = [[0.12, 0.62], [0.12, 0.88], [0.32, 0.92], [0.5, 0.92], [0.68, 0.92], [0.88, 0.88], [0.88, 0.62], [0.88, 0.4]];

/** Закрытые ящики одинаковой яркости, а тот, что под курсором, светлее примерно на 16. */
const LIT_FROM = 8; // подсветка разгорается не сразу
const LIT_FROM_IN_CART = 12; // ящик в корзине и без курсора светлее соседей
const LIT_SHARE = 0.3; // остальное может закрывать подсказка
const ENOUGH_NEIGHBOURS = 4;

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
      if (box.y < shop.top - 3 || box.y + box.height > shop.bottom + 2) continue;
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
    return brighterThanNeighbours(closed, this.#closedUsual) ?? this.#brighterThanBefore(seen);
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
  const shares = closed.map(({ key, points, from }) => {
    const lit = points.filter(value => value >= usual + from && value <= usual + TOO_BRIGHT).length;
    return { key, share: lit / points.length };
  }).sort((a, b) => b.share - a.share);
  const [first, second] = shares;
  return first.share >= LIT_SHARE && first.share >= (second?.share ?? 0) + 0.15 ? first.key : null;
}

function backgroundOf(picture, shop, tile) {
  const box = tileBox(shop, tile);
  const points = new Float32Array(tile.cols * tile.rows * POINTS.length);
  let i = 0;
  for (let row = 0; row < tile.rows; row++) {
    for (let col = 0; col < tile.cols; col++) {
      for (const [x, y] of POINTS) points[i++] = picture.near(box.x + (col + x) * shop.cell, box.y + (row + y) * shop.cell);
    }
  }
  return points;
}

/** lit — доля равномерно посветлевших точек, dark — потемневших, level — насколько стало светлее. */
function compare(points, usual) {
  const changes = Array.from(points, (value, i) => value - usual[i]);
  const brighter = changes.filter(change => change >= NOISE && change <= TOO_BRIGHT);
  const level = median(brighter) ?? 0;
  const even = brighter.filter(change => Math.abs(change - level) <= Math.max(4, level * 0.35));
  return { level, lit: even.length / points.length, dark: changes.filter(change => change <= -NOISE).length / points.length };
}
