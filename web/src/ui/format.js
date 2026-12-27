import { t } from '../i18n/index.js';
import { isRisky } from '../shop/best-buys.js';

const number = (value, digits = 0) => value.toLocaleString(t.locale, { maximumFractionDigits: digits });

export function percent(share) {
  if (share === 0) return '0%';
  if (share < 0.001) return `<${number(0.1, 1)}%`;
  return `${number(share * 100, share < 0.1 ? 1 : 0)}%`;
}

const amount = (value, thousand, million) => (
  value >= 1e6 ? number(value / 1e6, 1) + million : number(Math.round(value / 1000)) + thousand);

/** Выгода со знаком. Меньше тысячи — считай ничего. */
const signed = (value, format) => (
  Math.abs(value) < 1000 ? t.money.zero : `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`);

export const money = value => amount(value, t.money.thousand, t.money.million);
export const gain = value => signed(value, money);

/** То же самое коротко — для надписей на маленьких ящиках. */
export const shortMoney = value => amount(value, t.money.shortThousand, t.money.shortMillion);
export const shortGain = value => signed(value, shortMoney);

/** Цвет выгоды: зелёный — надёжная, жёлтый — рискованная, серый — убыток. */
export const gainClass = verdict => (isRisky(verdict) ? 'risky' : verdict.profit > 0 ? 'plus' : 'minus');
