import { COLUMNS } from '../shop/tile.js';

/** Где стоит лавка на экране 1920×1080. На других экранах всё пересчитывается от этих чисел. */
export const SHOP = { left: 1256.3, top: 191.3, bottom: 890, cell: 64 };
/** На столько лавка опускается, когда над ней появляется строка «Игрок … получил предмет». */
export const BANNER = 37.4;
/** Запас вокруг лавки. Справа и снизу он больше: туда выходит подсказка с ценой. */
const MARGIN = { left: 14, right: 190, top: 12, bottom: 96 };

const fit = (width, height) => Math.min(height / 1080, width / 1920);
const windowed = title => (width, height) => ({ scale: fit(width, height - title), alignX: 0.5, alignY: 0.5, title });

/**
 * Как игра может разместить интерфейс. Обычно подходит первый вариант: по центру,
 * это 16:9, 21:9, 32:9, 16:10 и 4:3. Остальные пробуются, если лавка не нашлась.
 */
const LAYOUTS = [
  (width, height) => ({ scale: fit(width, height), alignX: 0.5, alignY: 0.5 }),
  (width, height) => ({ scale: fit(width, height), alignX: 0.5, alignY: 0 }),
  (width, height) => ({ scale: fit(width, height), alignX: 1, alignY: 0.5 }),
  (width, height) => ({ scale: height / 1080, alignX: 1, alignY: 0.5 }),
  ...[24, 32, 40, 48].map(windowed),
];
export const LAYOUT_COUNT = LAYOUTS.length;

/**
 * Часть кадра, нужная для разбора.
 * x, y, width, height — её место в кадре; left, top — угол лавки внутри неё.
 */
export function shopRegion(width, height, layout = 0) {
  const { scale, alignX, alignY, title = 0 } = LAYOUTS[layout](width, height);
  const originX = (width - 1920 * scale) * alignX;
  const originY = title + (height - title - 1080 * scale) * alignY;
  const x = Math.max(0, Math.round(originX + (SHOP.left - MARGIN.left) * scale));
  const y = Math.max(0, Math.round(originY + (SHOP.top - MARGIN.top) * scale));
  const right = Math.min(width, Math.round(originX + (SHOP.left + SHOP.cell * COLUMNS + MARGIN.right) * scale));
  const bottom = Math.min(height, Math.round(originY + (SHOP.bottom + MARGIN.bottom) * scale));
  return {
    x, y, scale,
    width: right - x,
    height: bottom - y,
    left: originX + SHOP.left * scale - x,
    top: originY + SHOP.top * scale - y,
    cell: SHOP.cell * scale,
  };
}

/** Размеры мелких деталей измерены на экране высотой 1440, где клетка 85,33 точки. */
export const detailScale = shop => shop.cell / 85.33;

/** Прямоугольник ящика на картинке. */
export function tileBox(shop, { x, y, cols, rows }) {
  return {
    x: shop.left + x * shop.cell,
    y: shop.top + shop.phase + y * shop.cell,
    width: cols * shop.cell,
    height: rows * shop.cell,
  };
}
