/** Колонок в лавке. */
export const COLUMNS = 9;
/** Рядов во всей лавке: найдено по ходу ползунка прокрутки. */
export const SHOP_ROWS = 30;

/**
 * Ящик лавки: место и размер в клетках.
 * @typedef {{ x: number, y: number, cols: number, rows: number }} Tile
 */

export const tileKey = ({ x, y, cols, rows }) => `${x}:${y}:${cols}:${rows}`;
export const tileArea = ({ cols, rows }) => cols * rows;
export const moveDown = (tile, rows) => ({ ...tile, y: tile.y + rows });
export const overlaps = (a, b) => a.x < b.x + b.cols && b.x < a.x + a.cols
  && a.y < b.y + b.rows && b.y < a.y + a.rows;

/** Клетки, которые занимает ящик: ['x:y', …]. */
export function cellsOf({ x, y, cols, rows }) {
  return Array.from({ length: cols * rows }, (_, i) => `${x + i % cols}:${y + Math.floor(i / cols)}`);
}
