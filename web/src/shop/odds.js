const RED = 6;

/** Загадочные грузы: к ним относится строка игры «Самое высокое качество…». */
const MYSTERY = new Set(['Mystery Cargo', 'Uncommon Mystery Cargo', 'Rare Mystery Cargo']);

/** Второй по сходству звук учитываем, только если он почти не уступает первому. */
const CLOSE_SECOND = 0.88;

/** Сначала ищем строго, потом ослабляем то, что могли прочитать неверно. */
const ATTEMPTS = [
  { price: true, type: true, raid: true },
  { price: true, type: true, raid: true, turned: true },
  { price: true, raid: true },
  { type: true, raid: true },
  { type: true, raid: true, turned: true },
  { raid: true },
  { raid: true, turned: true },
  {},
];

const CONFLICT = Object.freeze({ conflict: true, items: [], value: null });

/** Возможное содержимое ящиков, шансы и выгода по таблице выпадения. */
export class Odds {
  #items;
  #pools;
  #cache = new Map();

  constructor({ items, pools }) {
    this.#items = new Map(items.map(item => [item.id, item]));
    this.#pools = pools.map(pool => ({ ...pool, total: pool.items.reduce((sum, [, weight]) => sum + weight, 0) }));
  }

  /**
   * Что может быть в ящике.
   * @param tile ящик: { cols, rows, type, price, cost, rarity, scan }. В таблице ищем обычную
   *   цену price, а выгоду считаем от cost — сколько платить на самом деле
   * @param profile таблица рейда или null
   * @param bestQuality лучшее качество загадочных грузов, если игра его написала
   * @param limit { count, over } — сколько в лавке грузов дороже over, если игра это написала
   * @returns null, если с таблицей ничего не сошлось. profit есть, только когда известна цена.
   *   { conflict: true, items: [] } — звук противоречит строке игры или цвету раскрытого ящика:
   *   что-то из этого прочитано неверно, поэтому ни шансов, ни выгоды не обещаем
   */
  judge(tile, profile = null, bestQuality = null, limit = null) {
    const sounds = soundsOf(tile.scan);
    const noRed = Boolean(bestQuality) && bestQuality !== 'red' && MYSTERY.has(tile.type);
    const highest = limit?.count === 0 ? limit.over : Infinity;
    const key = [tile.cols, tile.rows, tile.type, tile.price, tile.cost, tile.rarity, sounds, profile, noRed, highest].join('|');
    if (!this.#cache.has(key)) this.#cache.set(key, this.#compute(tile, sounds, profile, { noRed, highest }));
    return this.#cache.get(key);
  }

  #compute(tile, sounds, profile, { noRed, highest }) {
    for (const use of ATTEMPTS) {
      const found = this.#collect({
        cols: use.turned ? tile.rows : tile.cols,
        rows: use.turned ? tile.cols : tile.rows,
        price: use.price ? tile.price : null,
        type: use.type ? tile.type : null,
        profile: use.raid ? profile : null,
        sounds,
      });
      if (!found.length) continue;
      // Предмет раскрыт: его качество видно по цвету ячейки.
      const possible = tile.rarity ? found.filter(({ item }) => item.rarity === tile.rarity) : found;
      const cheap = possible.filter(({ item }) => item.price <= highest);
      const calm = noRed ? cheap.filter(({ item }) => item.rarity < RED) : cheap;
      if (!calm.length) return CONFLICT;
      return summarize(calm, {
        cost: tile.cost ?? tile.price,
        redRemoved: calm.length < cheap.length,
        overLimit: cheap.length < possible.length ? highest : null,
        typeConflict: Boolean(tile.type) && !use.type,
        priceConflict: Boolean(tile.price) && !use.price,
      });
    }
    return null;
  }

  #collect({ cols, rows, price, type, profile, sounds }) {
    const weights = new Map();
    for (const pool of this.#pools) {
      if (profile !== null && pool.profile !== profile) continue;
      if (type && pool.type !== type) continue;
      if (price && pool.price !== price) continue;
      for (const [id, weight] of pool.items) {
        const item = this.#items.get(id);
        if (!weight || !item || item.size[0] !== cols || item.size[1] !== rows) continue;
        if (sounds.length && !sounds.includes(item.sound)) continue;
        weights.set(item, (weights.get(item) ?? 0) + pool.weight * weight / pool.total);
      }
    }
    return [...weights].map(([item, weight]) => ({ item, weight }));
  }
}

function soundsOf(scan) {
  if (!scan) return [];
  const { second } = scan;
  return second && second.score > scan.score * CLOSE_SECOND ? [scan.id, second.id] : [scan.id];
}

function summarize(found, { cost, ...flags }) {
  const total = sum(found, ({ weight }) => weight);
  const items = found.map(({ item, weight }) => ({ ...item, chance: weight / total }))
    .sort((a, b) => b.rarity - a.rarity || b.chance - a.chance);
  const prices = items.map(item => item.price);
  const result = {
    ...flags,
    items,
    red: sum(items.filter(item => item.rarity >= RED), item => item.chance),
    value: sum(items, item => item.chance * item.price),
    low: Math.min(...prices),
    high: Math.max(...prices),
  };
  // Если цена не сошлась с таблицей, выгоду не обещаем.
  if (!cost || flags.priceConflict) return result;
  return {
    ...result,
    profit: result.value - cost,
    luck: sum(items.filter(item => item.price > cost), item => item.chance),
  };
}

const sum = (list, valueOf) => list.reduce((total, entry) => total + valueOf(entry), 0);
