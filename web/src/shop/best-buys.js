/** Столько ящиков можно купить у торговца за рейд. */
export const BUYS_PER_RAID = 2;
/** Меньшую выгоду не считаем. */
export const NOTABLE_PROFIT = 1000;

export const isWorthIt = verdict => verdict?.profit >= NOTABLE_PROFIT;

/** Самые выгодные из проверенных ящиков — столько, сколько ещё можно купить. */
export function bestBuys(entries, bought = 0) {
  return entries
    .filter(({ tile, verdict }) => tile.scan && !tile.gone && isWorthIt(verdict))
    .sort((a, b) => b.verdict.profit - a.verdict.profit)
    .slice(0, Math.max(0, BUYS_PER_RAID - bought));
}
