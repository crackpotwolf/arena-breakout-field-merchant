import { explainPurchase, refinePurchase, typesDiffer, typesKnown } from './packing.js';
import { SHOP_ROWS, cellsOf, isVacant, moveDown, overlaps, tileArea, tileKey } from './tile.js';

/** Сколько одинаковых кадров подряд нужно, чтобы поверить увиденному. */
const FRAMES = {
  firstLook: 6, // первая сетка, если лавка уже прокручена
  purchase: 6, // ящики не на местах: проверить, не купили ли что-то
  newShop: 7, // ничего знакомого: другая лавка
  newTile: 3,
  newUnnamedTile: 30, // курсор над пустой клеткой похож на подпись
  replaceTile: 40, // подсказка с ценой закрывает линии между ящиками
  soldTile: 25, // на месте ящика пустые клетки
};

/** Во столько раз больше уверенности должен набрать новый звук, чтобы сменить прежний. */
const CHANGE_MIND = 1.3;

/** Считает, сколько раз подряд встретилось событие. */
class Streaks {
  #counts = new Map();
  hit(key) {
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    return count;
  }
  drop(key) { this.#counts.delete(key); }
  keepOnly(test) { for (const key of this.#counts.keys()) if (!test(key)) this.#counts.delete(key); }
  clear() { this.#counts.clear(); }
}

/**
 * Карта всей лавки. Собирается по частям, пока игрок листает, и помнит звук и цену
 * каждого ящика, даже если игра уложила их заново.
 */
export class ShopMap {
  constructor() { this.clear(); }

  clear() {
    /** Ключ → ящик { x, y, cols, rows, type, rarity, cart, price, cost, scan, gone }. price — обычная цена, cost — со скидкой. */
    this.tiles = new Map();
    this.offset = null; // ряд лавки, который сейчас первый на экране
    this.anchor = null; // как стояли сетка и ползунок, когда определили offset
    this.view = null;
    this.changed = true;
    this.waiting = null;
    this.triedPurchase = null;
    this.lastCart = new Set(); // что последним лежало в корзине: скорее всего, это и купят
    this.purchase = null; // последняя покупка: { tiles — ящики до неё, removed }
    this.bought = []; // всё, что купили в этой лавке
    this.sawBottom = false; // видели пустые ряды под последним ящиком
    this.learned = new Map(); // что узнали после покупки: ключ → { scan, price, cost }
    this.fresh = new Streaks();
    this.doubts = new Streaks();
    this.vacant = new Streaks();
  }

  get height() {
    return Math.max(0, ...[...this.tiles.values()].map(tile => tile.y + tile.rows));
  }

  /** Ящики, которые ещё не купили. */
  get present() {
    return [...this.tiles.values()].filter(tile => !tile.gone);
  }

  /**
   * Ряд, который сейчас первый на экране, или null, если лавку сдвинули, а новое место ещё не
   * определили. Со старым местом звуки достались бы не тем ящикам.
   */
  offsetFor(shop) {
    if (this.offset === null || Math.abs(shop.phase - this.anchor.phase) >= 3) return null;
    const from = shop.scroll?.from ?? null;
    const { scroll } = this.anchor;
    if (from === null || scroll === null || Math.abs(from - scroll) < 0.015) return this.offset;
    // Ползунок мог закрыться подсказкой с ценой. Тогда смотрим, на местах ли ящики.
    const { same } = this.#compare(shop, this.offset);
    return same >= Math.max(3, shop.tiles.length / 2) ? this.offset : null;
  }

  /** Дополняет карту тем, что видно на кадре. Возвращает true, если что-то изменилось. */
  update(shop) {
    if (shop.tiles.length < 3) return false;
    const offset = this.#locate(shop);
    if (offset === null) return false;
    this.anchor = { phase: shop.phase, scroll: shop.scroll?.from ?? null };
    if (offset !== this.offset) this.changed = true;
    this.offset = offset;
    this.view = { from: offset - shop.phase / shop.cell, rows: (shop.bottom - shop.top) / shop.cell };

    const isFirstLook = !this.tiles.size;
    const seen = shop.tiles.map(tile => moveDown(tile, offset));
    for (const tile of seen) {
      const known = this.tiles.get(tileKey(tile));
      if (!known) this.#meet(tile, isFirstLook);
      else if (typesDiffer(known, tile)) this.#doubt(known, tile);
      else this.#refresh(known, tile);
    }
    const cart = seen.filter(tile => tile.cart).map(tileKey);
    if (cart.length) this.lastCart = new Set(cart);
    const keys = new Set(seen.map(tileKey));
    this.fresh.keepOnly(key => keys.has(key) && !this.tiles.has(key));
    this.#noticeSold(emptyCells(shop, offset));

    const isBottom = this.view.from + this.view.rows > this.height + 0.5;
    if (isBottom && !this.sawBottom) this.changed = true;
    this.sawBottom ||= isBottom;

    const { changed } = this;
    this.changed = false;
    return changed;
  }

  /**
   * Запоминает звук ящика. Другой звук сменит прежний, только когда набрал заметно больше
   * уверенности: одного случайного звука мало, иначе прогноз прыгает.
   */
  mark(key, sound) {
    const tile = this.tiles.get(key);
    if (!tile) return;
    const heard = { ...tile.heard, [sound.id]: (tile.heard?.[sound.id] ?? 0) + sound.score };
    const { scan } = tile;
    const isBetter = !scan || (scan.id === sound.id
      ? sound.score > scan.score
      : heard[sound.id] > heard[scan.id] * CHANGE_MIND);
    this.#learn(key, { heard, scan: isBetter ? sound : scan });
  }

  /** @param prices { price, cost } */
  setPrice(key, prices) { this.#learn(key, prices); }

  #learn(key, facts) {
    Object.assign(this.tiles.get(key), facts);
    this.learned.set(key, { ...this.learned.get(key), ...facts });
  }

  /** Место купленного ящика может мелькнуть и опустеть снова — это всё та же покупка. */
  #addBought(tiles) {
    const isNew = tile => !this.bought.some(other => tileKey(other) === tileKey(tile) && other.scan?.id === tile.scan?.id && other.cost === tile.cost);
    this.bought.push(...tiles.filter(isNew));
  }

  #refresh(known, tile) {
    if (tile.type && !known.type) this.#set(known, 'type', tile.type);
    known.label ??= tile.label;
    if (tile.rarity) this.#set(known, 'rarity', tile.rarity);
    this.#set(known, 'gone', false);
    known.cart = Boolean(tile.cart);
    known.sure = true;
    this.vacant.drop(tileKey(known));
    this.doubts.drop(tileKey(known));
  }

  /** На месте ящика долго видна другая подпись: это уже другой ящик, прежняя отметка неверна. */
  #doubt(known, tile) {
    const key = tileKey(known);
    if (this.doubts.hit(key) < FRAMES.replaceTile) return;
    this.doubts.drop(key);
    this.#put(tile);
  }

  #set(tile, field, value) {
    if (tile[field] === value) return;
    tile[field] = value;
    this.changed = true;
  }

  /** При первом взгляде на лавку верим всем подписанным ящикам сразу. */
  #meet(tile, isFirstLook) {
    const key = tileKey(tile);
    const rivals = [...this.tiles.values()].filter(other => overlaps(other, tile));
    const present = rivals.filter(other => !other.gone);
    if (present.some(other => other.scan)) return;

    const named = tile.type || tile.label || tileArea(tile) > 1;
    const age = this.fresh.hit(key);
    if (age < (named ? (isFirstLook ? 1 : FRAMES.newTile) : FRAMES.newUnnamedTile)) return;
    if (present.length) {
      if (this.doubts.hit(key) < FRAMES.replaceTile) return;
      this.doubts.drop(key);
    }

    for (const rival of rivals) this.tiles.delete(tileKey(rival));
    this.#put(tile);
  }

  #put(tile) {
    const { x, y, cols, rows, type = null, label = null, rarity = null } = tile;
    this.tiles.set(tileKey(tile), { x, y, cols, rows, type, label, rarity, cart: Boolean(tile.cart), price: null, cost: null, scan: null, gone: false, sure: true });
    this.changed = true;
  }

  #noticeSold(empty) {
    for (const tile of this.present) {
      const key = tileKey(tile);
      if (!cellsOf(tile).every(cell => empty.has(cell))) this.vacant.drop(key);
      else if (this.vacant.hit(key) >= FRAMES.soldTile) {
        this.#addBought([tile]);
        if (tile.scan) tile.gone = true;
        else this.tiles.delete(key);
        this.changed = true;
      }
    }
  }

  /**
   * Где в лавке находится то, что видно. Главное — совпадение ящиков с уже известными.
   * Ползунок может прочитаться неверно, поэтому он решает, только когда сравнить не с чем.
   */
  #locate(shop) {
    const hint = rowFromScroll(shop);
    const near = hint ?? 0;
    if (!this.tiles.size) return near === 0 || this.#steady(`first ${near}`) >= FRAMES.firstLook ? near : null;

    const best = this.#bestMatch(shop, near);
    if (best?.wrong === 0) {
      this.waiting = null;
      return best.offset;
    }
    // Что-то не на своих местах. Если картинка устоялась, проверяем, не купили ли ящик.
    // Ползунок гаснет сам, а срезанные ящики то видны, то нет: по ним не судим.
    const whole = shop.tiles.filter(tile => !tile.cut);
    const picture = `${near} ${whole.map(tile => `${tileKey(tile)} ${tile.type ?? tile.label}`)}`;
    const frames = this.#steady(picture);
    if (frames >= FRAMES.purchase && this.triedPurchase !== picture) {
      this.triedPurchase = picture;
      const moved = [...new Set([near, best?.offset ?? 0, 0])].find(offset => this.#repack(shop, offset, !best));
      if (moved !== undefined) return moved;
    }
    if (best) return best.offset;
    if (hint === null || frames < FRAMES.newShop) return null;
    // Ползунок мог прочитаться неверно: пока где-то узнаётся хотя бы половина, это та же лавка.
    if (this.#allMatches(shop).some(({ same }) => same >= shop.tiles.length / 2)) return null;
    const { same, wrong } = this.#compare(shop, near);
    if (wrong > same) this.clear(); // на том же месте другие ящики
    return near;
  }

  #bestMatch(shop, near) {
    const distance = ({ offset }) => Math.abs(offset - near);
    return this.#allMatches(shop)
      .filter(({ same, wrong }) => same >= Math.min(3, shop.tiles.length, this.tiles.size) && wrong <= Math.max(1, same * 0.25))
      .sort((a, b) => b.score - a.score || distance(a) - distance(b))[0];
  }

  #allMatches(shop) {
    return Array.from({ length: SHOP_ROWS }, (_, offset) => this.#compare(shop, offset));
  }

  #compare(shop, offset) {
    const { present } = this;
    let same = 0;
    let wrong = 0;
    for (const tile of shop.tiles) {
      const placed = moveDown(tile, offset);
      const known = this.tiles.get(tileKey(placed));
      if (known && !typesDiffer(known, tile)) same++;
      else if (known) wrong += Number(typesKnown(known, tile));
      else if (present.some(other => overlaps(other, placed))) wrong++;
    }
    const view = { empty: emptyCells(shop, offset), from: offset, to: offset + shop.rows };
    wrong += present.filter(tile => isVacant(tile, view)).length;
    return { offset, same, wrong, score: same - 3 * wrong };
  }

  /** Игра уложила ящики заново после покупки: переносим отметки и цены на новые места. */
  #repack(shop, offset, shifted) {
    const view = {
      tiles: shop.tiles.filter(tile => !tile.cut).map(tile => moveDown(tile, offset)),
      empty: emptyCells(shop, offset),
      from: offset,
      to: offset + shop.rows,
    };
    const tiles = this.present;
    const sure = tiles.filter(tile => tile.sure && (tile.y < view.from || tile.y + tile.rows > view.to));
    const refined = this.purchase && refinePurchase(this.purchase, tiles, { ...view, sure });
    const result = refined || explainPurchase(tiles, view, this.lastCart, shifted);
    if (!result) return false;
    if (!refined) {
      this.#addBought(result.removed);
      this.purchase = { tiles, removed: result.removed };
      this.learned.clear();
    }
    this.tiles = new Map(result.laid.map(({ tile, x, y }) => {
      const key = tileKey({ ...tile, x, y });
      return [key, { ...tile, x, y, cart: false, sure: false, ...(refined && this.learned.get(key)) }];
    }));
    this.lastCart.clear();
    this.vacant.clear();
    this.doubts.clear();
    this.waiting = null;
    this.changed = true;
    return true;
  }

  /** Сколько кадров подряд держится одна и та же картинка. */
  #steady(picture) {
    if (this.waiting?.picture !== picture) this.waiting = { picture, frames: 0 };
    return ++this.waiting.frames;
  }
}

const emptyCells = ({ empty }, offset) => new Set(empty.map(({ x, y }) => `${x}:${y + offset}`));

/** Ряд лавки, который сейчас первый на экране, по ползунку прокрутки. null — ползунка не видно. */
function rowFromScroll({ scroll, top, bottom, cell, phase }) {
  if (!scroll) return null;
  const travel = 1 - (scroll.to - scroll.from);
  if (travel < 0.02) return 0;
  const hiddenRows = SHOP_ROWS - (bottom - top) / cell;
  const row = Math.max(0, scroll.from - 0.003) / travel * hiddenRows + phase / cell;
  return Math.max(0, Math.round(row));
}
