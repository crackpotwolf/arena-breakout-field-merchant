import { median } from './picture.js';
import { tileBox } from './screen-layout.js';

/** Точки фона, где нет подписи, значка и линий. Доли ширины и высоты ящика. */
const BACKGROUND = [[0.08, 0.72], [0.06, 0.9], [0.94, 0.72], [0.94, 0.9], [0.5, 0.95], [0.25, 0.95], [0.75, 0.95]];

const RARITY = { red: 6, gold: 5, purple: 4, blue: 3, green: 2 };

/** Разница между каналами цвета: у серых ящиков до 8, у тёмно-фиолетового раскрытого уже 24. */
export const COLORED = 16;

/** Раскрыт ли предмет (rarity — его качество по цвету ячейки) и лежит ли ящик в корзине. */
export function readTileState(picture, shop, tile) {
  const box = tileBox(shop, tile);
  const colors = BACKGROUND.map(([x, y]) => picture.color(box.x + x * box.width, box.y + y * box.height));
  const [r, g, b] = [0, 1, 2].map(channel => median(colors.map(color => color[channel])));
  return { rarity: rarityOf(r, g, b), cart: hasCartRibbon(picture, box) };
}

function rarityOf(r, g, b) {
  if (Math.max(r, g, b) - Math.min(r, g, b) < COLORED) return null; // серый фон закрытого ящика
  if (r > b) return g > r * 0.55 ? RARITY.gold : RARITY.red;
  if (g >= b) return RARITY.green;
  return r > g ? RARITY.purple : RARITY.blue;
}

/** Ящик в корзине пересекает оранжевая лента. */
function hasCartRibbon(picture, box) {
  let orange = 0;
  for (let k = 0.08; k < 0.95; k += 0.05) {
    const [r, g, b] = picture.color(box.x + k * box.width, box.y + box.height / 2);
    if (r > 120 && g < 100 && b < 75) orange++;
  }
  return orange >= 10;
}
