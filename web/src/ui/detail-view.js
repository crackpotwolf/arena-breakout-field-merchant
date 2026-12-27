import { byId, element, itemImage } from './dom.js';
import { gain, money, percent } from './format.js';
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
    ...(verdict ? describe(tile, verdict) : [line('Для такого звука и размера предметов в таблице нет. Перетащите ящик ещё раз.')]),
  );
}

const line = (...content) => element('p', {}, ...content);
const dim = text => element('p', { className: 'dim' }, text);

function describe(tile, verdict) {
  const { red, value, low, high, items } = verdict;
  return [
    line('Шанс красного ', element('strong', { className: red > 0 ? 'red' : '' }, percent(red)), `, ожидаемая цена ${money(value)}`),
    deal(tile, verdict),
    dim(low === high ? 'Возможен только один предмет.' : `Цена предмета: ${money(low)} – ${money(high)}`),
    ...notes(tile, verdict).map(dim),
    element('ul', { className: 'detail-items' }, ...items.map(itemRow)),
  ];
}

function deal({ price }, { profit, luck, priceConflict }) {
  if (priceConflict) return dim('Цена, звук и размер не сошлись с таблицей, поэтому выгода не посчитана. Перетащите ящик ещё раз.');
  if (!price) return dim('Цена ящика ещё не прочитана: наведите на него и подождите подсказку.');
  return line(
    `Цена ящика ${money(price)}, средняя выгода `,
    element('strong', { className: profit > 0 ? 'plus' : 'minus' }, gain(profit)),
    element('br'),
    `Содержимое дороже ящика в ${percent(luck)} случаев`,
  );
}

function notes({ scan, rarity }, { redRemoved, typeConflict }) {
  return [
    !scan && 'Звук ещё не проверен: это средний шанс для ящика такого типа и размера.',
    redRemoved && 'Красные убраны: игра пишет, что их в загадочных грузах нет.',
    rarity && 'Предмет раскрыт, его видно в игре.',
    typeConflict && 'Звук не подошёл к типу ящика, поэтому тип не учтён.',
    scan?.score < POOR_SOUND && 'Звук был слышен плохо. Лучше перетащить ещё раз.',
  ].filter(Boolean);
}

function itemRow(item) {
  return element('li', { dataset: { rarity: item.rarity } },
    itemImage(item),
    element('span', { className: 'item-name', title: item.en }, item.name),
    element('span', { className: 'dim' }, money(item.price)),
    element('span', {}, percent(item.chance)));
}
