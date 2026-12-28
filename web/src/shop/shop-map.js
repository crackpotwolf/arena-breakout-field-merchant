import { explainPurchase, isPartOf, refinePurchase, typesDiffer, typesKnown } from './packing.js';
import { SHOP_ROWS, cellsOf, isVacant, moveDown, overlaps, tileArea, tileKey } from './tile.js';

/** Сколько одинаковых кадров подряд нужно, чтобы поверить увиденному. */
const FRAMES = {
  firstLook: 6, // первая сетка, если лавка уже прокручена
  purchase: 6, // ящики не на местах: проверить, не купили ли что-то
  nextTry: 3, // не сошлось: пауза до следующей проверки, с каждым разом дольше
  newShop: 7, // ничего знакомого: другая лавка
  similarShop: 45, // почти те же ящики, но на других местах
  newTile: 3,
  newUnnamedTile: 30, // курсор над пустой клеткой похож на подпись
  replaceTile: 40, // подсказка с ценой закрывает линии между ящиками
  soldTile: 25, // на месте ящика пустые клетки
};

const FAMILIAR = 0.75;
const MOSTLY_EMPTY = 0.6;
const SAME_PLACE = 4; // точек: меньшие сдвиги сетки — неточность измерения
/** Столько раз покупка не объяснила увиденное: это другая лавка или другое её место. */
const ENOUGH_TRIES = 2;
/** Карту из нескольких ящиков могли собрать, пока лавка ещё открывалась: с ней не считаемся. */
const TINY = 8;

/** Во столько раз больше уверенности должен набрать новый звук, чтобы сменить прежний. */
const CHANGE_MIND = 1.3;

/** Прочитали ли у ящика хоть что-то, кроме формы. */
const isNamed = tile => Boolean(tile.type || tile.label || tile.scan);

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
    this.nextTry = 0;
    this.tries = 0;
    this.stable = null; // { seen, frames } — сколько кадров подряд видны одни и те же ящики
    this.lastCart = new Set(); // что последним лежало в корзине: скорее всего, это и купят
    this.purchase = null; // последняя покупка: { tiles — ящики до неё, removed }
    this.bought = []; // всё, что купили в этой лавке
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
      if (!known && this.present.some(other => isPartOf(tile, other))) continue; // остальное закрыла подсказка
      if (!known && this.#grow(tile)) continue;
      if (!known) this.#meet(tile, isFirstLook);
      else if (typesDiffer(known, tile)) this.#doubt(known, tile);
      else this.#refresh(known, tile);
    }
    const cart = seen.filter(tile => tile.cart).map(tileKey);
    if (cart.length) this.lastCart = new Set(cart);
    const keys = new Set(seen.map(tileKey));
    this.fresh.keepOnly(key => keys.has(key) && !this.tiles.has(key));
    this.#noticeSold(emptyCells(shop, offset), { from: offset, to: offset + shop.rows, keys });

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

  /** Раньше видели только кусок ящика, а теперь он виден целиком. Отметка и цена остаются. */
  #grow(tile) {
    const part = this.present.find(other => isPartOf(other, tile));
    if (!part || this.present.some(other => other !== part && overlaps(other, tile))) return false;
    if (this.fresh.hit(tileKey(tile)) < FRAMES.newTile) return true;
    this.tiles.delete(tileKey(part));
    this.tiles.set(tileKey(tile), { ...part, cols: tile.cols, rows: tile.rows });
    this.changed = true;
    return true;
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

  #noticeSold(empty, { from, to, keys }) {
    // Пока часть ящиков закрыта, судить рано: пустым место могло стать из-за сдвига соседей.
    const share = tile => cellsOf(tile).filter(cell => empty.has(cell)).length / tileArea(tile);
    const isHidden = tile => tile.y >= from && tile.y + tile.rows <= to && !keys.has(tileKey(tile)) && share(tile) < MOSTLY_EMPTY;
    if (this.present.some(isHidden)) return;
    for (const tile of this.present) {
      if (tile.y < from) continue; // верх ушёл за край, а нижние клетки без подписи похожи на пустые
      const key = tileKey(tile);
      // Сквозь пустую клетку просвечивает картина мира, поэтому отдельные клетки могут не прочитаться.
      if (share(tile) < MOSTLY_EMPTY) continue; // счёт сбросится, как только ящик снова увидят
      if (this.vacant.hit(key) >= FRAMES.soldTile) {
        if (isNamed(tile)) this.#addBought([tile]); // без подписи — это была ошибка, а не ящик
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
    const picture = `${near} ${whole.map(tile => `${tileKey(tile)} ${tile.type ?? tile.label}`)} ${[...emptyCells(shop, 0)]}`;
    // Подсказка и предмет в руке двигаются, поэтому ждём не одинаковой картинки, а одного и того же места.
    const frames = this.#steady(`${near} ${Math.round(shop.phase / SAME_PLACE)}`);
    const stable = this.#stableFrames(whole); // одна ошибка чтения не должна стереть карту
    if (frames >= FRAMES.purchase && frames >= this.nextTry && this.triedPurchase !== picture) {
      this.triedPurchase = picture;
      this.nextTry = frames + FRAMES.nextTry * ++this.tries;
      const moved = [...new Set([near, best?.offset ?? 0, 0])].find(offset => this.#repack(shop, offset, !best));
      if (moved !== undefined) return moved;
    }
    if (best) return best.offset;
    const isTiny = this.tiles.size < Math.min(TINY, shop.tiles.length);
    // Карту нельзя стирать, пока не проверили, не купили ли что-то.
    // Те же ящики на других местах — скорее всего, покупка, которую пока не удалось вычислить: ждём дольше.
    if (this.#familiarShare(whole) >= FAMILIAR && stable < FRAMES.similarShop) return null;
    const isSure = this.tries >= ENOUGH_TRIES || (isTiny ? stable >= FRAMES.newTile : this.tries && stable >= FRAMES.newShop);
    if (hint === null || !isSure) return null;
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
      else if (present.some(other => isPartOf(placed, other) || isPartOf(other, placed))) continue;
      else if (present.some(other => overlaps(other, placed))) wrong++;
    }
    const view = { empty: emptyCells(shop, offset), from: offset, to: offset + shop.rows };
    wrong += present.filter(tile => isVacant(tile, view)).length;
    return { offset, same, wrong, score: same - 3 * wrong };
  }

  /** Игра уложила ящики заново после покупки: переносим отметки и цены на новые места. */
  #repack(shop, offset, shifted) {
    const { present } = this;
    const named = present.filter(isNamed);
    // Клетка, принятая за ящик по ошибке, не даёт вычислить укладку: тогда пробуем без таких.
    return this.#repackTiles(present, shop, offset, shifted)
      || (named.length < present.length && this.#repackTiles(named, shop, offset, shifted));
  }

  #repackTiles(tiles, shop, offset, shifted) {
    const view = {
      tiles: shop.tiles.filter(tile => !tile.cut).map(tile => moveDown(tile, offset)),
      empty: emptyCells(shop, offset),
      from: offset,
      to: offset + shop.rows,
    };
    const sure = tiles.filter(tile => tile.sure && (tile.y < view.from || tile.y + tile.rows > view.to));
    const refined = this.purchase && refinePurchase(this.purchase, tiles, { ...view, sure });
    const result = refined || explainPurchase(tiles, view, this.lastCart, shifted);
    if (!result) return false;
    if (!refined) {
      this.#addBought(result.removed.filter(isNamed));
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

  /** Какая доля увиденных ящиков есть на карте, пусть и на другом месте. */
  #familiarShare(tiles) {
    const look = ({ cols, rows, type, label }) => `${cols}x${rows} ${type ?? label}`;
    const known = this.present.map(look);
    const found = tiles.filter(tile => {
      const i = known.indexOf(look(tile));
      if (i >= 0) known.splice(i, 1);
      return i >= 0;
    });
    return found.length / Math.max(tiles.length, 1);
  }

  #stableFrames(tiles) {
    const seen = tiles.map(tile => `${tileKey(tile)} ${tile.type ?? tile.label}`).join();
    if (this.stable?.seen !== seen) this.stable = { seen, frames: 0 };
    return ++this.stable.frames;
  }

  /** Сколько кадров подряд держится одна и та же картинка. */
  #steady(picture) {
    if (this.waiting?.picture !== picture) {
      this.waiting = { picture, frames: 0 };
      this.nextTry = 0;
      this.tries = 0;
    }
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
