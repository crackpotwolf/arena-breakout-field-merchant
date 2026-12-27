import { ShopMap } from '../shop/shop-map.js';
import { moveDown, tileKey } from '../shop/tile.js';
import { HoverTracker } from './hover-tracker.js';
import { LabelReader } from './label-reader.js';
import { Picture } from './picture.js';
import { PriceReader } from './price-reader.js';
import { readBestQuality } from './quality-caption.js';
import { LAYOUT_COUNT, shopRegion } from './screen-layout.js';
import { readShop } from './shop-reader.js';
import { readTileState } from './tile-state.js';

const CLOSED_AFTER = 700; // мс без лавки — торговец закрыт
const NEXT_LAYOUT_AFTER = 1500; // мс без лавки — пробуем другое расположение интерфейса
const CAPTION_EVERY = 8; // строка под лавкой меняется редко

/** Следит за лавкой кадр за кадром: ведёт карту, определяет ящик под курсором и его цену. */
export class ShopWatcher {
  #map = new ShopMap();
  #hover = new HoverTracker();
  #labels;
  #prices;
  #caption;

  #layout = 0;
  #picture = null;
  #open = false;
  #isBuying = false; // видны ящики, а не вкладка «Продать»
  #lastSeen = -Infinity;
  #view = '';
  #frames = 0;
  #quality = null;
  #priceGuess = null;

  constructor({ labels, digits, caption, prices }) {
    this.#labels = new LabelReader(labels);
    this.#prices = new PriceReader(digits, prices);
    this.#caption = caption;
  }

  /** Какую часть кадра вырезать для разбора. */
  regionFor(width, height) { return shopRegion(width, height, this.#layout); }

  get snapshot() {
    const { tiles, view, height } = this.#map;
    return { tiles: [...tiles.values()], view, height, quality: this.#quality };
  }

  mark(key, sound) { this.#map.mark(key, sound); }

  reset() {
    this.#map.clear();
    this.#hover.reset();
    this.#view = '';
  }

  /** Разбирает кадр. Возвращает { open, hover, map? } или null, если сообщать не о чем. */
  look(image, region, time) {
    const picture = new Picture(image, this.#picture);
    this.#picture = picture;
    const shop = readShop(picture, region);
    if (!shop) return this.#lose(time);

    let changed = !this.#open;
    this.#open = true;
    this.#lastSeen = time;
    if (this.#isSteady(shop)) {
      changed = this.#learn(picture, shop) || changed;
      if (this.#frames++ % CAPTION_EVERY === 0) changed = this.#learnQuality(picture, shop, region) || changed;
    }
    const { offset, present } = this.#map;
    const hover = offset === null || !this.#isBuying ? null : this.#hover.read(picture, shop, present, offset);
    if (hover) changed = this.#learnPrice(picture, shop, hover) || changed;
    return { open: true, hover, ...(changed && { map: this.snapshot }) };
  }

  #lose(time) {
    const missing = time - this.#lastSeen;
    if (missing > NEXT_LAYOUT_AFTER) this.#layout = (this.#layout + 1) % LAYOUT_COUNT;
    if (!this.#open || missing <= CLOSED_AFTER) return null;
    this.#open = false;
    return { open: false, hover: null };
  }

  /** Два кадра подряд выглядят одинаково: лавку не листают прямо сейчас. */
  #isSteady({ phase, scroll, tiles }) {
    const view = `${Math.round(phase)} ${scroll?.from.toFixed(2)} ${tiles.map(tileKey)}`;
    const steady = view === this.#view;
    this.#view = view;
    return steady;
  }

  #learn(picture, shop) {
    for (const tile of shop.tiles) {
      tile.type = this.#labels.read(picture, shop, tile);
      Object.assign(tile, readTileState(picture, shop, tile));
    }
    // На вкладке «Продать» такая же сетка, но у предметов нет подписей ящиков.
    this.#isBuying = shop.tiles.some(tile => tile.type);
    if (!this.#isBuying) return false;
    const before = this.#map.tiles.size;
    const changed = this.#map.update(shop);
    if (this.#map.tiles.size < before) this.#hover.reset();
    return changed;
  }

  #learnQuality(picture, shop, region) {
    const quality = readBestQuality(picture, shop, region, this.#caption);
    const changed = quality !== this.#quality;
    this.#quality = quality;
    return changed;
  }

  /** Цена засчитывается, когда прочитана одинаково на двух кадрах подряд над тем же ящиком. */
  #learnPrice(picture, shop, key) {
    const tile = this.#map.tiles.get(key);
    if (!tile || tile.price !== null) return false;
    const price = this.#prices.read(picture, shop, moveDown(tile, -this.#map.offset));
    const guess = price && `${key} ${price}`;
    const sure = guess && guess === this.#priceGuess;
    this.#priceGuess = guess;
    if (!sure) return false;
    this.#map.setPrice(key, price);
    return true;
  }
}
