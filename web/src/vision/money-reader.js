import { cutGlyphs, withoutCommas } from './price-reader.js';
import { COLUMNS } from '../shop/tile.js';
import { SHOP } from './screen-layout.js';

/** Строка «Имеется: 127 548» под лавкой, от нижнего и правого края лавки на экране 1920×1080. */
const LINE = { top: 20, bottom: 44, left: 210, right: 3 };
const MAX_GAP = 14; // между разрядами, если дальше стоит узкая единица
/** Цифры здесь касаются друг друга. Где кончается одна, точно не видно: пробуем несколько разрезов. */
const SHIFTS = [0, 1, 2, -1];
const ICON_WIDTH = 1.7; // в долях высоты цифр, с запасом
const MAX_DIGITS = 9;

/** Сколько денег у игрока или null, если строку не разобрать. */
export function readMoney(picture, region, digits) {
  const { scale } = region;
  const bottom = region.top + (SHOP.bottom - SHOP.top) * scale;
  const right = region.left + COLUMNS * SHOP.cell * scale;
  const area = {
    left: Math.round(right - LINE.left * scale),
    right: Math.min(picture.width, Math.round(right - LINE.right * scale)),
    top: Math.round(bottom + LINE.top * scale),
    bottom: Math.min(picture.height, Math.round(bottom + LINE.bottom * scale)),
  };
  let best = null;
  for (const shift of SHIFTS) {
    const reading = readNumber(withoutCommas(cutGlyphs(picture, area, Infinity, shift)), digits, scale);
    if (reading && reading.score > (best?.score ?? 0)) best = reading;
  }
  return best && best.number.length <= MAX_DIGITS ? Number(best.number) : null;
}

/**
 * Число прижато вправо, поэтому идём справа налево, пока не упрёмся в значок денег.
 * Возвращает { number, score } — цифры и среднее сходство — или null.
 */
function readNumber(glyphs, digits, scale) {
  let number = '';
  let total = 0;
  let next = null;
  while (glyphs.length) {
    const glyph = glyphs.at(-1);
    if (next && next.left - glyph.right > MAX_GAP * scale) return null;
    const { digit, score } = digits.match(glyph);
    if (digit === null) return next && isOnlyIcon(glyphs, next.height) ? { number, score: total / number.length } : null;
    number = digit + number;
    total += score;
    next = glyphs.pop();
  }
  return null;
}

/** Слева от числа остался только значок. Если там что-то ещё, мы не разобрали цифру. */
function isOnlyIcon(glyphs, digitHeight) {
  const tall = glyphs.filter(({ height }) => height >= digitHeight * 0.9); // буквы подписи ниже цифр
  return !tall.length || glyphs.at(-1).right - tall[0].left <= digitHeight * ICON_WIDTH;
}
