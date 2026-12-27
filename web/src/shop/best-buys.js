/** Столько ящиков можно купить за рейд, пока не прочитали число на кнопке «Купить (2/3)». */
export const USUAL_BUYS = 2;
/** Меньшую выгоду не считаем. */
export const NOTABLE_PROFIT = 1000;

export const isWorthIt = verdict => verdict?.profit >= NOTABLE_PROFIT;

/** Самые выгодные из проверенных ящиков. count — сколько ещё можно купить. */
export function bestBuys(entries, count = USUAL_BUYS) {
  return entries
    .filter(({ tile, verdict }) => tile.scan && !tile.gone && isWorthIt(verdict))
    .sort((a, b) => b.verdict.profit - a.verdict.profit)
    .slice(0, Math.max(0, count));
}
