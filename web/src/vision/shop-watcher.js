import { ShopMap } from '../shop/shop-map.js';
import { moveDown, tileKey } from '../shop/tile.js';
import { Wallet } from '../shop/wallet.js';
import { HoverTracker } from './hover-tracker.js';
import { LabelReader } from './label-reader.js';
import { readLimit } from './limit-caption.js';
import { readMoney } from './money-reader.js';
import { Picture } from './picture.js';
import { PriceReader } from './price-reader.js';
import { readBestQuality } from './quality-caption.js';
import { LAYOUT_COUNT, shopRegion } from './screen-layout.js';
import { readShop } from './shop-reader.js';
import { readTileState } from './tile-state.js';

const CLOSED_AFTER = 700; // мс без лавки — торговец закрыт
const NEXT_LAYOUT_AFTER = 1500; // мс без лавки — пробуем другое расположение интерфейса
const MAX_FOR_SALE = 5; // обычно торговец покупает 3 предмета за рейд, берём с запасом
const NEW_RAID_AFTER = 60000; // мс без лавки — деньги могли измениться без покупок
const MONEY_EVERY = 4;
const MOSTLY_SAME = 0.6;
const CAPTION_EVERY = 8; // строка под лавкой меняется редко

/** Следит за лавкой кадр за кадром: ведёт карту, определяет ящик под курсором и его цену. */
export class ShopWatcher {
  #map = new ShopMap();
  #hover = new HoverTracker();
  #wallet = new Wallet();
  #labels;
  #typesByPrice = new Map();
  #prices;
  #caption;

  #layout = 0;
  #picture = null;
  #open = false;
  #isBuying = false; // видны ящики, а не вкладка «Продать»
  #lastSeen = -Infinity;
  #view = null; // что было на прошлом кадре
  #frames = 0;
  #quality = null;
  #limit = null; // { count, over } — сколько грузов дороже over
  #limitGuess = '';
  #priceGuess = null;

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
    const { tiles, view, height, bought } = this.#map;
    return { tiles: [...tiles.values()], view, height, bought, quality: this.#quality, limit: this.#limit };
  }

  mark(key, sound) { this.#map.mark(key, sound); }

  reset() {
    this.#map.clear();
    this.#hover.reset();
    this.#forgetRaid();
    this.#view = null;
  }

  /** Разбирает кадр. Возвращает { open, hover, map? } или null, если сообщать не о чем. */
  look(image, region, time) {
    const picture = new Picture(image, this.#picture);
    this.#picture = picture;
    const shop = readShop(picture, region);
    if (!shop) return this.#lose(time);

    if (time - this.#lastSeen > NEW_RAID_AFTER) this.#forgetRaid();
    let changed = !this.#open;
    this.#open = true;
    this.#lastSeen = time;
    if (this.#isSteady(shop)) {
      const known = this.#map.bought.length;
      changed = this.#learn(picture, shop) || changed;
      this.#judgePurchases(this.#map.bought.slice(known), picture, region);
      if (this.#frames % MONEY_EVERY === 0) this.#wallet.see(readMoney(picture, region, this.#prices));
      if (this.#frames++ % CAPTION_EVERY === 0) {
        changed = this.#learnQuality(picture, shop, region) || changed;
        changed = this.#learnLimit(picture, shop, region) || changed;
      }
    }
    const { present } = this.#map;
    const offset = this.#map.offsetFor(shop);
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

  /**
   * Лавку не листают прямо сейчас: сетка и ползунок на месте, большинство ящиков тоже. Весь набор
   * ящиков совпадать не должен: движущаяся подсказка закрывает то один, то другой.
   */
  #isSteady({ phase, scroll, tiles }) {
    const last = this.#view;
    const keys = new Set(tiles.map(tileKey));
    this.#view = { place: `${Math.round(phase)} ${scroll?.from.toFixed(2)}`, keys };
    if (last?.place !== this.#view.place) return false;
    const same = [...keys].filter(key => last.keys.has(key)).length;
    return same >= Math.max(keys.size, last.keys.size) * MOSTLY_SAME;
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

  /** Запас у торговца общий: отмечаем, какие ящики купил сам игрок. */
  #judgePurchases(bought, picture, region) {
    if (!bought.length) return;
    const isOwn = this.#wallet.isOwnPurchase(bought, readMoney(picture, region, this.#prices));
    for (const tile of bought) tile.isOwn = isOwn;
  }

  #forgetRaid() {
    this.#wallet.forget();
    this.#limit = null;
    this.#limitGuess = '';
  }

  /** Строку закрывает подсказка с ценой, поэтому помним прочитанное до конца рейда. */
  #learnLimit(picture, shop, region) {
    const limit = readLimit(picture, shop, region, this.#prices);
    if (!limit) return false;
    const guess = JSON.stringify(limit);
    const isSure = guess === this.#limitGuess;
    this.#limitGuess = guess;
    if (!isSure || guess === JSON.stringify(this.#limit)) return false;
    this.#limit = limit;
    return true;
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
