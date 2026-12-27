const MAPS = {
  Farm: 'Ферма',
  Valley: 'Долина',
  Armory: 'Арсенал',
  Northridge: 'Северный хребет',
  'TV Station': 'Телецентр',
  Airport: 'Аэропорт',
};
const MODES = {
  Normal: 'обычный',
  Lockdown: 'блокада',
  Forbidden: 'запретная зона',
  Infected: 'заражение',
  'Deep Infected': 'тяжёлое заражение',
};
const TYPES = {
  'Mystery Cargo': 'Загадочный груз',
  'Uncommon Mystery Cargo': 'Необычный таинственный груз',
  'Rare Mystery Cargo': 'Редкий таинственный груз',
  Tools: 'Инструменты',
  Paper: 'Бумага',
  'Household Items': 'Домашняя утварь',
  Flammables: 'Горючие предметы',
  'Energy Items': 'Энергопредметы',
  'Building Materials': 'Стройматериалы',
};
const QUALITIES = { red: 'красный', gold: 'золотой', purple: 'фиолетовый', blue: 'синий' };

export const raidName = ({ map, mode }) => `${MAPS[map] ?? map}, ${MODES[mode] ?? mode}`;
export const typeName = ({ type }) => TYPES[type] ?? 'Груз';
export const typeLabel = ({ type }) => TYPES[type] ?? '';
export const placeName = ({ x, y }) => `ряд ${y + 1}, место ${x + 1}`;
export const sizeName = ({ cols, rows }) => `${cols}×${rows}`;
export const qualityName = quality => QUALITIES[quality];
