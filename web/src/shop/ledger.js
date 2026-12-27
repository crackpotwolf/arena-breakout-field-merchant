const LIMIT = 200;
const KEY = 'purchases';

/**
 * Счёт покупок. Хранится только в браузере.
 * Запись: { id, type, cols, rows, price, value, items: [{ id, price }], item }.
 * item — что оказалось внутри, null — игрок ещё не отметил, тогда считаем по средней цене.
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

  /** Считаем только покупки, у которых известны и цена, и содержимое. */
  get total() {
    const known = this.entries.filter(entry => entry.price && worthOf(entry) !== null);
    const spent = known.reduce((sum, { price }) => sum + price, 0);
    const received = known.reduce((sum, entry) => sum + worthOf(entry), 0);
    return { count: this.entries.length, spent, received, profit: received - spent };
  }

  #save() { this.#store.set(KEY, JSON.stringify(this.entries)); }
}

/** Цена содержимого: отмеченного предмета или средняя. */
export const worthOf = ({ items, item, value }) => items.find(({ id }) => id === item)?.price ?? value;

function read(store) {
  try {
    const entries = JSON.parse(store.get(KEY));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}
