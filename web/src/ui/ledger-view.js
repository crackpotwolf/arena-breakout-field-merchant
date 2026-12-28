import { t } from '../i18n/index.js';
import { profitOf } from '../shop/ledger.js';
import { byId, element } from './dom.js';
import { gain, money } from './format.js';
import { sizeName, typeName } from './names.js';

const CONFIRM_FOR = 4000; // мс: столько ждём второго нажатия

/** Список покупок и общий итог. */
export class LedgerView {
  #ledger;
  #names;
  #isClearing = false; // нажали «Очистить», ждём подтверждения
  #timer = null;

  /** @param names номер предмета → предмет */
  constructor(ledger, names) {
    this.#ledger = ledger;
    this.#names = names;
    byId('purchases-clear').addEventListener('click', () => this.#clear());
  }

  render() {
    const { entries, total } = this.#ledger;
    byId('purchases').hidden = !entries.length;
    byId('purchases-clear').textContent = this.#isClearing ? t.ledger.confirmClear : t.ledger.clear;
    byId('purchases-total').replaceChildren(
      `${t.ledger.total(total.count, money(total.spent))} `,
      ...(total.known ? [`${t.ledger.result(total.known)} `, element('strong', { className: total.profit > 0 ? 'plus' : 'minus' }, gain(total.profit))] : [t.ledger.askInside]),
    );
    byId('purchases-list').replaceChildren(...entries.map(entry => this.#row(entry)));
  }

  /** Счёт накоплен за много рейдов и не восстановится, поэтому стираем вторым нажатием. */
  #clear() {
    if (this.#isClearing) this.#ledger.clear();
    this.#isClearing = !this.#isClearing;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#isClearing = false;
      this.render();
    }, CONFIRM_FOR);
    this.render();
  }

  #row(entry) {
    const profit = profitOf(entry);
    const paid = entry.price ? t.ledger.paid(money(entry.price)) : '?';
    return element('li', { className: 'purchase' },
      element('span', { className: 'purchase-name' }, `${typeName(entry)} ${sizeName(entry)}`),
      element('span', { className: `list-value ${profit > 0 ? 'plus' : 'minus'}` }, profit === null ? paid : gain(profit)),
      this.#choice(entry),
      this.#removeButton(entry));
  }

  /** Что оказалось внутри: до ответа показываем среднюю цену, но в итог её не берём. */
  #choice(entry) {
    const select = element('select', { className: 'select-small', ariaLabel: t.ledger.inside });
    const options = entry.items.map(({ id, price }) => new Option(`${t.itemName(this.#names.get(id))}, ${money(price)}`, id));
    select.append(new Option(entry.value === null ? t.ledger.unknown : t.ledger.average(money(entry.value)), ''), ...options);
    select.value = entry.item ?? '';
    select.addEventListener('change', () => {
      this.#ledger.reveal(entry.id, select.value ? Number(select.value) : null);
      this.render();
    });
    return select;
  }

  #removeButton(entry) {
    const button = element('button', { type: 'button', className: 'button-remove', title: t.ledger.remove, ariaLabel: t.ledger.remove }, '×');
    button.addEventListener('click', () => {
      this.#ledger.remove(entry.id);
      this.render();
    });
    return button;
  }
}
