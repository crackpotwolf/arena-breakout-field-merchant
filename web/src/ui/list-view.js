import { t } from '../i18n/index.js';
import { compareBuys, isRisky } from '../shop/best-buys.js';
import { tileKey } from '../shop/tile.js';
import { byId, element } from './dom.js';
import { gain, gainClass, money, percent } from './format.js';
import { placeName, sizeName, typeName } from './names.js';

const LENGTH = 6;

/** Список справа: лучшие проверенные ящики. */
export class ListView {
  constructor({ onSelect }) {
    byId('best').addEventListener('click', event => {
      const row = event.target.closest('.list-row');
      if (row) onSelect(row.dataset.key);
    });
  }

  render(entries) {
    const checked = entries.filter(({ tile, verdict }) => verdict && !verdict.conflict && tile.scan && !tile.gone);
    fill('best', keepRisky(checked.sort(byBenefit)), t.list.noBest);
  }
}

/** Сначала ящики с известной выгодой, потом остальные по ожидаемой цене. */
function byBenefit({ verdict: a }, { verdict: b }) {
  const unknown = verdict => Number(verdict.profit === undefined);
  return unknown(a) - unknown(b) || (unknown(a) ? b.value - a.value : compareBuys(a, b));
}

/** Лучшему рискованному ящику оставляем последнюю строку, иначе надёжные вытеснят его из списка. */
function keepRisky(entries) {
  const place = entries.findIndex(({ verdict }) => isRisky(verdict));
  return place < LENGTH ? entries : [...entries.slice(0, LENGTH - 1), entries[place]];
}

function fill(id, entries, emptyText) {
  const rows = entries.slice(0, LENGTH).map(({ tile, verdict }) => element('li', {},
    element('button', { type: 'button', className: 'list-row', dataset: { key: tileKey(tile) } },
      element('span', {}, `${typeName(tile)} ${sizeName(tile)}, ${placeName(tile)}`),
      element('span', { className: 'list-value' }, ...worth(verdict)))));
  byId(id).replaceChildren(...(rows.length ? rows : [element('li', { className: 'list-empty' }, emptyText)]));
}

function worth(verdict) {
  const { red, value, profit } = verdict;
  const sum = profit === undefined ? money(value) : element('span', { className: gainClass(verdict) }, gain(profit));
  return red > 0 ? [element('span', { className: 'red' }, percent(red)), ' · ', sum] : [sum];
}
