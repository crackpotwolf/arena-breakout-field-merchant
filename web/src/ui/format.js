const number = (value, digits = 0) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });

export function percent(share) {
  if (share === 0) return '0%';
  if (share < 0.001) return '<0,1%';
  return `${number(share * 100, share < 0.1 ? 1 : 0)}%`;
}

export const money = value => (value >= 1e6 ? `${number(value / 1e6, 1)} млн` : `${number(Math.round(value / 1000))} тыс.`);

/** Выгода со знаком. Меньше тысячи — считай ничего. */
export function gain(value) {
  if (Math.abs(value) < 1000) return 'ноль';
  return `${value > 0 ? '+' : '−'}${money(Math.abs(value))}`;
}

/** Короткая запись для маленьких ящиков: «25 тыс.» → «25к». */
export const compact = text => text.replace(' тыс.', 'к').replace(' млн', 'м');
