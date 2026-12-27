import { cutGlyphs } from './price-reader.js';
import { detailScale } from './screen-layout.js';

const isOrange = ([r, g, b]) => r > 150 && g > 70 && g < 190 && b < 90 && r - b > 100;

/**
 * Сколько ящиков ещё можно купить: на кнопке написано «Купить (2/3)» — осталось и всего.
 * @returns { left, limit } или null, если кнопки не видно
 */
export function readBuyButton(picture, shop, digits) {
  const k = detailScale(shop);
  const band = findBand(picture, shop, k);
  if (!band) return null;

  // Текст темнее кнопки, а распознаватель цифр ждёт светлое на тёмном.
  const width = band.right - band.left;
  const height = band.bottom - band.top;
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      gray[y * width + x] = Math.min(255, Math.max(0, (125 - picture.gray[(band.top + y) * picture.width + band.left + x]) * 4));
    }
  }
  const glyphs = cutGlyphs({ gray, width }, { left: 0, right: width, top: 0, bottom: height }, width);
  const [left, , limit] = glyphs.slice(-4, -1).map(glyph => digits.recognise(glyph));
  const counts = [left, limit].map(Number);
  const isReal = left !== null && limit !== null && counts[0] <= counts[1] && counts[1] >= 1 && counts[1] <= 5;
  return glyphs.length > 4 && isReal ? { left: counts[0], limit: counts[1] } : null;
}

/** Середина оранжевой кнопки в правой половине под лавкой. */
function findBand(picture, shop, k) {
  const middle = (shop.left + shop.right) / 2;
  const probes = [0.12, 0.2, 0.85, 0.93].map(share => middle + (shop.right - middle) * share);
  let top = null;
  let bottom = null;
  for (let y = Math.round(shop.bottom + 20 * k); y < picture.height; y++) {
    if (probes.filter(x => isOrange(picture.color(x, y))).length >= 3) {
      top ??= y;
      bottom = y;
    } else if (top !== null && bottom - top > 25 * k) break;
  }
  if (top === null || bottom - top < 30 * k) return null;
  const quarter = (shop.right - middle) / 6;
  return { left: Math.round(middle + quarter), right: Math.round(shop.right - quarter), top: top + Math.round(5 * k), bottom: bottom - Math.round(3 * k) };
}
