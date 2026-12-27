/**
 * Следит за деньгами игрока, чтобы отличать его покупки от чужих: запас у торговца общий,
 * и ящик может купить другой игрок. Тогда лавка меняется, а деньги — нет.
 *
 * Сверять остаток с ценой нельзя: после покупки игра иногда показывает ноль.
 */
export class Wallet {
  #money = null;
  #candidate = null;
  #hasPaid = false; // денег стало меньше, а покупку на лавке ещё не заметили

  forget() {
    this.#money = this.#candidate = null;
    this.#hasPaid = false;
  }

  /** Новой сумме верим, когда она прочитана дважды подряд. */
  see(money) {
    if (money === null) return;
    if (money === this.#candidate) this.#settle(money);
    this.#candidate = money;
  }

  /**
   * С лавки пропали ящики: купил ли их сам игрок.
   * @param money сколько денег сейчас или null
   */
  isOwnPurchase(tiles, money) {
    if (money !== null) this.#settle(money);
    const hasPaid = this.#hasPaid;
    this.#hasPaid = false;
    if (this.#money === null) return true; // денег не видно — считаем, как раньше, своей
    // С нулём на счету уменьшаться нечему, тогда судим по корзине.
    return hasPaid || (this.#money === 0 && tiles.some(tile => tile.cart));
  }

  #settle(money) {
    if (this.#money !== null && money < this.#money) this.#hasPaid = true;
    this.#money = money;
  }
}
