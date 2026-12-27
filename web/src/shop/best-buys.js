/** Столько лучших ящиков отмечаем на карте. Купить за рейд можно два или три. */
const COUNT = 3;
/** Меньшую выгоду не считаем. */
export const NOTABLE_PROFIT = 1000;

export const isWorthIt = verdict => verdict?.profit >= NOTABLE_PROFIT;

/** В среднем выгодно, но чаще всего покупка уходит в минус: всё держится на редком дорогом предмете. */
export const isRisky = verdict => isWorthIt(verdict) && verdict.luck < 0.5;

/** Сначала надёжные покупки, потом рискованные, потом убыточные. Внутри — по выгоде. */
export function compareBuys(a, b) {
  const order = verdict => (isRisky(verdict) ? 1 : isWorthIt(verdict) ? 0 : 2);
  return order(a) - order(b) || b.profit - a.profit;
}

/** Что купить в первую очередь: из проверенных ящиков, которые ещё не купили. */
export function bestBuys(entries) {
  return entries
    .filter(({ tile, verdict }) => tile.scan && !tile.gone && isWorthIt(verdict))
    .sort((a, b) => compareBuys(a.verdict, b.verdict))
    .slice(0, COUNT);
}
