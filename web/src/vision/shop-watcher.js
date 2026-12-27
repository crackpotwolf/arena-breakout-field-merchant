import { ShopMap } from '../shop/shop-map.js';
import { moveDown, tileKey } from '../shop/tile.js';
import { readBuyButton } from './buy-button.js';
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
const MAX_FOR_SALE = 5; // обычно торговец покупает 3 предмета за рейд, берём с запасом
const CAPTION_EVERY = 8; // строка под лавкой меняется редко

/** Следит за лавкой кадр за кадром: ведёт карту, определяет ящик под курсором и его цену. */
export class ShopWatcher {
  #map = new ShopMap();
  #hover = new HoverTracker();
  #labels;
  #typesByPrice = new Map();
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
  #buys = null; // { count, bought } — сколько ещё можно было купить и сколько к тому времени купили

  /** @param pools [{ price, type }] — какие ящики сколько стоят */
  constructor({ labels, digits, caption, pools }) {
    this.#labels = new LabelReader(labels);
    for (const { price, type } of pools) {
      const types = this.#typesByPrice.get(price) ?? [];
      if (!types.includes(type)) this.#typesByPrice.set(price, [...types, type]);
    }
    this.#prices = new PriceReader(digits, this.#typesByPrice.keys());
    this.#caption = caption;
  }

  /** Какую часть кадра вырезать для разбора. */
  regionFor(width, height) { return shopRegion(width, height, this.#layout); }

  get snapshot() {
    const { tiles, view, height, bought, sawBottom } = this.#map;
    return { tiles: [...tiles.values()], view, height, bought, buys: this.#buysLeft, sawBottom, quality: this.#quality };
  }

  /** Сколько ящиков ещё можно купить; null — на кнопке ещё не прочитали. */
  get #buysLeft() {
    if (!this.#buys) return null;
    return Math.max(0, this.#buys.count - Math.max(0, this.#map.bought.length - this.#buys.bought));
  }

  mark(key, sound) { this.#map.mark(key, sound); }

  reset() {
    this.#buys = null;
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
      if (this.#frames++ % CAPTION_EVERY === 0) {
        changed = this.#learnQuality(picture, shop, region) || changed;
        changed = this.#learnBuys(picture, shop) || changed;
      }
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
      Object.assign(tile, this.#labels.read(picture, shop, tile), readTileState(picture, shop, tile));
    }
    // На вкладке «Продать» такая же сетка, но там всего несколько предметов без подписей ящиков.
    this.#isBuying = shop.tiles.length > MAX_FOR_SALE || shop.tiles.some(tile => tile.type);
    if (!this.#isBuying) return false;
    const before = this.#map.tiles.size;
    const changed = this.#map.update(shop);
    if (this.#map.tiles.size < before) this.#hover.reset();
    return changed;
  }

  /** Ящики в корзине на кнопке уже вычтены, но купить их ещё можно. */
  #learnBuys(picture, shop) {
    const button = this.#isBuying ? readBuyButton(picture, shop, this.#prices) : null;
    if (!button) return false;
    const before = this.#buysLeft;
    const inCart = this.#map.present.filter(tile => tile.cart).length;
    this.#buys = { count: button.left + inCart, bought: this.#map.bought.length };
    return this.#buysLeft !== before;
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
    const local = moveDown(tile, -this.#map.offset);
    const prices = this.#prices.read(picture, shop, local);
    const guess = prices && `${key} ${prices.price} ${prices.cost}`;
    const sure = guess && guess === this.#priceGuess;
    this.#priceGuess = guess;
    if (!sure) return false;
    this.#map.setPrice(key, prices);
    this.#labels.learn(local, this.#typesByPrice.get(prices.price));
    return true;
  }
}
