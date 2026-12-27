import { COLUMNS, SHOP_ROWS, tileArea, tileKey } from './tile.js';

/**
 * После покупки игра укладывает ящики заново: по возрастанию площади, каждый на
 * первое свободное место слева направо, сверху вниз. Поэтому новое место можно вычислить.
 */
class Floor {
  #busy = new Uint8Array(COLUMNS * SHOP_ROWS * 2);

  #isFree(x, y, cols, rows) {
    for (let row = y; row < y + rows; row++) {
      for (let col = x; col < x + cols; col++) if (this.#busy[row * COLUMNS + col]) return false;
    }
    return true;
  }

  firstSpot({ cols, rows }) {
    for (let y = 0; y < SHOP_ROWS * 2 - rows; y++) {
      for (let x = 0; x <= COLUMNS - cols; x++) if (this.#isFree(x, y, cols, rows)) return { x, y };
    }
    return null;
  }

  put({ x, y, cols, rows }) {
    for (let row = y; row < y + rows; row++) this.#busy.fill(1, row * COLUMNS + x, row * COLUMNS + x + cols);
  }
}

/** Порядок, в котором игра укладывала ящики. Если часть лавки ещё не видели, вернёт известное начало. */
export function packingOrder(tiles) {
  const floor = new Floor();
  const left = [...tiles].sort((a, b) => tileArea(a) - tileArea(b) || a.y - b.y || a.x - b.x);
  const order = [];
  while (left.length) {
    const area = tileArea(left[0]);
    const next = left.findIndex(tile => {
      if (tileArea(tile) !== area) return false;
      const spot = floor.firstSpot(tile);
      return spot?.x === tile.x && spot.y === tile.y;
    });
    if (next < 0) return { order, complete: false };
    const [tile] = left.splice(next, 1);
    floor.put(tile);
    order.push(tile);
  }
  return { order, complete: true };
}

/** Укладывает ящики в данном порядке: [{ tile, x, y }]. */
export function pack(order) {
  const floor = new Floor();
  return order.flatMap(tile => {
    const spot = floor.firstSpot(tile);
    if (!spot) return [];
    floor.put({ ...tile, ...spot });
    return [{ tile, ...spot }];
  });
}

/**
 * Ищет, какие ящики купили, если лавка теперь выглядит как visible.
 * @param tiles ящики до покупки
 * @param visible видимые сейчас ящики с настоящими рядами лавки
 * @param rows видимые ряды: { from, to }
 * @returns { laid, removed, good, bad } или null, если покупкой это не объяснить
 */
export function explainPurchase(tiles, visible, rows) {
  const { order, complete } = packingOrder(tiles);
  if (order.length < 5) return null;
  const seen = new Map(visible.map(tile => [tileKey(tile), tile]));

  const without = removed => {
    const laid = pack(order.filter(tile => !removed.includes(tile)));
    let good = 0;
    let bad = 0;
    for (const { tile, x, y } of laid) {
      if (y < rows.from || y + tile.rows > rows.to) continue;
      const now = seen.get(tileKey({ ...tile, x, y }));
      if (now && !(now.type && tile.type && now.type !== tile.type)) good++;
      else bad++;
    }
    if (complete) bad += Math.max(0, seen.size - good - bad);
    return { laid, removed, good, bad };
  };
  const better = (a, b) => (b.bad < a.bad ? b : a);

  // Ящики, лежавшие в корзине, проверяем первыми; иначе перебираем по одному и парами.
  const cart = order.filter(tile => tile.cart);
  const single = [...(cart.length ? [cart] : []), ...cart.map(tile => [tile]), ...order.map(tile => [tile])];
  let best = single.map(without).reduce(better);
  for (let i = 0; best.bad > 0 && i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) best = better(best, without([order[i], order[j]]));
  }
  return best.good >= 4 && best.bad <= Math.floor(best.good * 0.08) ? best : null;
}
