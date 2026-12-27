/** Столько лучших ящиков отмечаем на карте. Купить за рейд можно два или три. */
const COUNT = 3;
/** Меньшую выгоду не считаем. */
export const NOTABLE_PROFIT = 1000;

export const isWorthIt = verdict => verdict?.profit >= NOTABLE_PROFIT;

/** Самые выгодные из проверенных ящиков, которые ещё не купили. */
export function bestBuys(entries) {
  return entries
    .filter(({ tile, verdict }) => tile.scan && !tile.gone && isWorthIt(verdict))
    .sort((a, b) => b.verdict.profit - a.verdict.profit)
    .slice(0, COUNT);
}
