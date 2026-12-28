const LIMIT = 200;
const KEY = 'purchases';

/**
 * Счёт покупок. Хранится только в браузере.
 * Запись: { id, type, cols, rows, price, value, items: [{ id, price }], item }.
 * item — что оказалось внутри, null — игрок ещё не отметил. value — средняя цена содержимого:
 * это не результат, поэтому в итог она не входит.
 */
export class Ledger {
  #store;

  /** @param store { get, set } — память браузера */
  constructor(store) {
    this.#store = store;
    this.entries = read(store);
  }

  add({ type, cols, rows, price, cost }, verdict) {
    const items = verdict?.items.map(item => ({ id: item.id, price: item.price })) ?? [];
    const item = items.length === 1 ? items[0].id : null;
    const id = Math.max(0, ...this.entries.map(entry => entry.id)) + 1;
    this.entries = [{ id, type, cols, rows, price: cost ?? price, value: verdict?.value ?? null, items, item }, ...this.entries].slice(0, LIMIT);
    this.#save();
  }

  /** Отмечает, что оказалось внутри. */
  reveal(id, item) {
    const entry = this.entries.find(candidate => candidate.id === id);
    if (entry) entry.item = item;
    this.#save();
  }

  remove(id) {
    this.entries = this.entries.filter(entry => entry.id !== id);
    this.#save();
  }

  clear() {
    this.entries = [];
    this.#save();
  }

  /** spent — потрачено на всё; profit — итог только по known покупкам, где известны цена и содержимое. */
  get total() {
    const known = this.entries.map(profitOf).filter(profit => profit !== null);
    return {
      count: this.entries.length,
      spent: this.entries.reduce((sum, { price }) => sum + (price ?? 0), 0),
      known: known.length,
      profit: known.reduce((sum, profit) => sum + profit, 0),
    };
  }

  #save() { this.#store.set(KEY, JSON.stringify(this.entries)); }
}

/** Сколько принесла покупка, или null, если цена или содержимое неизвестны. */
export function profitOf({ price, items, item }) {
  const inside = items.find(({ id }) => id === item);
  return price && inside ? inside.price - price : null;
}

function read(store) {
  try {
    const entries = JSON.parse(store.get(KEY));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}
