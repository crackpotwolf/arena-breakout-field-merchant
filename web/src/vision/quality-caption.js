import { likeness } from './picture.js';
import { SHOP, detailScale } from './screen-layout.js';

const WIDTH = 75;
const HEIGHT = 13;
const COLORS = {
  gold: (r, g, b) => r > 150 && g > 105 && b < 90 && r - b > 90,
  red: (r, g, b) => r > 150 && g < 95 && b < 95,
  purple: (r, g, b) => r > 110 && b > 150 && g < 110,
  blue: (r, g, b) => b > 150 && r < 110,
};

/**
 * Лучшее качество загадочных грузов в лавке: 'gold', 'red', 'purple', 'blue' или null.
 *
 * Под лавкой бывают две похожие строки. «Самое высокое качество доступного груза — …»
 * говорит обо всей лавке, а «Для вас открыты загадочные грузы…» — только о раскрытых.
 * Нужна первая, sample — её начало.
 */
export function readBestQuality(picture, shop, region, sample) {
  const { scale } = region;
  // Когда строки нет, лавка доходит до самого низа.
  if (shop.bottom > region.top + (SHOP.bottom - SHOP.top - 20) * scale) return null;
  if (!speaksOfWholeShop(picture, shop, sample)) return null;

  const counts = Object.fromEntries(Object.keys(COLORS).map(name => [name, 0]));
  const toY = Math.min(picture.height, shop.bottom + 44 * scale);
  for (let y = shop.bottom + Math.round(10 * scale); y < toY; y++) {
    for (let x = Math.round(shop.left); x < shop.right; x++) {
      const color = picture.color(x, y);
      for (const name in COLORS) {
        if (!COLORS[name](...color)) continue;
        counts[name]++;
        break;
      }
    }
  }
  const [name, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count > 60 * scale ** 2 ? name : null;
}

function speaksOfWholeShop(picture, shop, sample) {
  for (let x = 6; x <= 90; x++) if (likeness(cutCaption(picture, shop, x), sample) > 0.75) return true;
  return false;
}

/** Начало строки под лавкой, приведённое к одному размеру. */
export function cutCaption(picture, shop, x) {
  const k = detailScale(shop);
  const strip = new Float32Array(WIDTH * HEIGHT);
  for (let row = 0, i = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++, i++) {
      strip[i] = Math.max(0, picture.near(shop.left + (x + col * 2) * k, shop.bottom + (26 + row * 2) * k) - 60);
    }
  }
  return strip;
}
