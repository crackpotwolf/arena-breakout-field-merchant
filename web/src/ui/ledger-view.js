import { t } from '../i18n/index.js';
import { worthOf } from '../shop/ledger.js';
import { byId, element } from './dom.js';
import { gain, money } from './format.js';
import { sizeName, typeName } from './names.js';

const LENGTH = 8;

/** Список покупок и общий итог. */
export class LedgerView {
  #ledger;
  #names;

  /** @param names номер предмета → предмет */
  constructor(ledger, names) {
    this.#ledger = ledger;
    this.#names = names;
  }

  render() {
    const { entries, total } = this.#ledger;
    byId('purchases').hidden = !entries.length;
    byId('purchases-total').replaceChildren(
      `${t.ledger.total(total.count, money(total.spent))} `,
      element('strong', { className: total.profit > 0 ? 'plus' : 'minus' }, gain(total.profit)),
    );
    byId('purchases-list').replaceChildren(...entries.slice(0, LENGTH).map(entry => this.#row(entry)));
  }

  #row(entry) {
    const worth = worthOf(entry);
    const profit = entry.price && worth !== null ? worth - entry.price : null;
    return element('li', { className: 'purchase' },
      element('span', { className: 'purchase-name' }, `${typeName(entry)} ${sizeName(entry)}`),
      element('span', { className: `list-value ${profit > 0 ? 'plus' : 'minus'}` }, profit === null ? '?' : gain(profit)),
      this.#choice(entry),
      this.#removeButton(entry));
  }

  /** Что оказалось внутри: до ответа считаем по средней цене. */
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
