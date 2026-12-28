import { cutGlyphs } from './price-reader.js';
import { SHOP } from './screen-layout.js';

/** Нижняя строка всегда на одном месте, даже если над ней есть ещё одна. От низа лавки, экран 1920×1080. */
const LINE = { top: -20, bottom: 4 };
const TALL = 0.78; // цифры и скобки выше букв
const BRACKET = { height: 0.9, ratio: 0.36 };
const SHIFTS = [0, 1, -1]; // цифры «40» на некоторых экранах касаются друг друга, пробуем разные разрезы

/**
 * Строка под лавкой «Имеются загадочные грузы (0) стоимостью более 400 000 коэнов». Число бывает разным.
 * Читаем только цифры, поэтому язык игры не важен.
 * Возвращает { count, over } — сколько в лавке грузов дороже over — или null, если строки нет.
 */
export function readLimit(picture, shop, region, digits) {
  // Когда строки нет, лавка доходит до самого низа.
  const fullBottom = region.top + (SHOP.bottom - SHOP.top) * region.scale;
  if (shop.bottom > fullBottom - 20 * region.scale) return null;
  const area = {
    left: Math.round(shop.left),
    right: Math.round(shop.right),
    top: Math.round(fullBottom + LINE.top * region.scale),
    bottom: Math.round(fullBottom + LINE.bottom * region.scale),
  };
  for (const shift of SHIFTS) {
    const limit = parse(cutGlyphs(picture, area, Infinity, shift), digits);
    if (limit) return limit;
  }
  return null;
}

function parse(glyphs, digits) {
  const highest = Math.max(0, ...glyphs.map(({ height }) => height));
  const tall = glyphs.filter(({ height }) => height >= highest * TALL);
  const isBracket = ({ height, ratio }) => height >= highest * BRACKET.height && ratio <= BRACKET.ratio;
  const open = tall.findIndex(isBracket);
  const close = tall.findIndex((glyph, i) => i > open && isBracket(glyph));
  if (open < 0 || close < 0) return null;

  const read = part => part.map(glyph => digits.recognise(glyph) ?? '?').join('');
  const count = read(tall.slice(open + 1, close));
  const [over] = read(tall.slice(close + 1)).match(/[1-9]\d\d000(?!\d)/) ?? [];
  return over && /^\d{1,2}$/.test(count) ? { count: Number(count), over: Number(over) } : null;
}
