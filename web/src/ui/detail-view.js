import { t } from '../i18n/index.js';
import { isRisky } from '../shop/best-buys.js';
import { byId, element, itemImage } from './dom.js';
import { gain, gainClass, money, percent } from './format.js';
import { placeName, sizeName, typeName } from './names.js';

const POOR_SOUND = 0.42;

/** Подробности выбранного ящика. */
export function renderDetail(entry) {
  const box = byId('detail');
  box.hidden = !entry;
  if (!entry) return;
  const { tile, verdict } = entry;
  box.replaceChildren(
    element('h2', {}, `${typeName(tile)}, ${sizeName(tile)}`),
    dim(placeName(tile)),
    ...(verdict ? describe(tile, verdict) : [line(t.detail.nothing)]),
  );
}

const line = (...content) => element('p', {}, ...content);
const dim = text => element('p', { className: 'dim' }, text);

function describe(tile, verdict) {
  if (verdict.conflict) return [line(t.detail.conflict)];
  const { red, value, low, high, items } = verdict;
  return [
    line(`${t.detail.redChance} `, element('strong', { className: red > 0 ? 'red' : '' }, percent(red)), `, ${t.detail.value(money(value))}`),
    deal(tile, verdict),
    dim(low === high ? t.detail.single : t.detail.range(money(low), money(high))),
    ...notes(tile, verdict).map(dim),
    element('ul', { className: 'detail-items' }, ...items.map(itemRow)),
  ];
}

function deal({ price, cost }, verdict) {
  const { profit, luck, priceConflict } = verdict;
  if (priceConflict) return dim(t.detail.priceConflict);
  const paid = cost ?? price;
  if (!price) return dim(t.detail.noPrice);
  return line(
    `${t.detail.price(money(paid), paid < price && money(price))} `,
    element('strong', { className: gainClass(verdict) }, gain(profit)),
    element('br'),
    t.detail.luck(percent(luck)),
  );
}

function notes({ scan, rarity }, verdict) {
  const { redRemoved, overLimit, typeConflict } = verdict;
  return [
    !scan && t.detail.noSound,
    isRisky(verdict) && t.detail.risky,
    redRemoved && t.detail.redRemoved,
    overLimit && t.detail.overLimit(money(overLimit)),
    rarity && t.detail.revealed,
    typeConflict && t.detail.typeConflict,
    scan?.score < POOR_SOUND && t.detail.poorSound,
  ].filter(Boolean);
}

function itemRow(item) {
  return element('li', { dataset: { rarity: item.rarity } },
    itemImage(item),
    element('span', { className: 'item-name' }, t.itemName(item)),
    element('span', { className: 'dim' }, money(item.price)),
    element('span', {}, percent(item.chance)));
}
