import { COLUMNS, SHOP_ROWS, isVacant, overlaps, tileArea, tileKey } from './tile.js';

/**
 * После покупки игра укладывает ящики заново: по возрастанию площади, каждый на
 * первое свободное место слева направо, сверху вниз. Поэтому новое место можно вычислить.
 *
 * Ящики одной формы всегда идут в прежнем порядке. А в каком порядке чередуются разные
 * формы одной площади (3×2 и 2×3), по картинке до покупки видно не всегда: одну и ту же
 * укладку дают несколько порядков. Поэтому ведём все варианты сразу и оставляем тот,
 * который сошёлся с тем, что видно после покупки.
 */
const MAX_VARIANTS = 24;
/** Доля ящиков, которых может быть не видно: обычно и когда сдвинулась почти вся лавка. */
const MAY_BE_HIDDEN = 0.08;
const MAY_BE_HIDDEN_AFTER_SHIFT = 0.15; // подсказка с ценой закрывает до трёх ящиков
/** С таким числом расхождений вариант уже не спасти. */
const HOPELESS = 3;
/** Если уложилось меньше, какой-то ящик ещё не попал на карту, и судить рано. */
const MOST_TILES = 0.8;

class Floor {
  constructor(busy = new Uint8Array(COLUMNS * SHOP_ROWS * 2)) { this.busy = busy; }

  #isFree(x, y, cols, rows) {
    for (let row = y; row < y + rows; row++) {
      for (let col = x; col < x + cols; col++) if (this.busy[row * COLUMNS + col]) return false;
    }
    return true;
  }

  firstSpot({ cols, rows }) {
    for (let y = 0; y < SHOP_ROWS * 2 - rows; y++) {
      for (let x = 0; x <= COLUMNS - cols; x++) if (this.#isFree(x, y, cols, rows)) return { x, y };
    }
    return null;
  }

  /** Новый пол с этим ящиком; прежний не меняется. */
  with({ x, y, cols, rows }) {
    const busy = this.busy.slice();
    for (let row = y; row < y + rows; row++) busy.fill(1, row * COLUMNS + x, row * COLUMNS + x + cols);
    return new Floor(busy);
  }
}

/** Прочитан ли тип у обоих. Незнакомая надпись могла попасть не в свою группу — это слабый довод. */
export const typesKnown = (a, b) => Boolean(a.type && b.type);

const isGroup = label => label.startsWith('#');

/** Разные ли это ящики, если судить по подписям. Непрочитанная подпись ничего не доказывает. */
export function typesDiffer({ label: a, type: typeA }, { label: b, type: typeB }) {
  if (typeA && typeB) return typeA !== typeB;
  // Незнакомые надписи сравниваем только между собой: образец мог не подойти случайно.
  return Boolean(a && b && isGroup(a) && isGroup(b) && a !== b);
}

/** Очереди ящиков одной формы, от маленькой площади к большой. */
function queuesByShape(tiles) {
  const queues = new Map();
  for (const tile of [...tiles].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const shape = `${tile.cols}x${tile.rows}`;
    if (!queues.has(shape)) queues.set(shape, []);
    queues.get(shape).push(tile);
  }
  return [...queues.values()].sort((a, b) => tileArea(a[0]) - tileArea(b[0]));
}

/**
 * Укладывает ящики заново без купленных.
 * @param check оценивает место ящика: { good, bad, clash }
 * @returns { laid: [{ tile, x, y }], complete, good, bad, clash } или null. complete — уложены
 *   все; если часть лавки ещё не видели, порядок остальных неизвестен.
 */
export function arrange(tiles, removed = [], check = () => ({ good: 0, bad: 0, clash: 0 })) {
  const queues = queuesByShape(tiles);
  let variants = [{ taken: queues.map(() => 0), was: new Floor(), now: new Floor(), laid: [], good: 0, bad: 0, clash: 0 }];
  for (let step = 0; step < tiles.length; step++) {
    const next = new Map();
    for (const variant of variants) {
      for (const longer of extend(variant, queues, removed, check)) {
        const key = `${longer.taken}|${longer.now.busy}`;
        if (longer.bad < HOPELESS && !(next.get(key)?.bad <= longer.bad)) next.set(key, longer);
      }
    }
    if (!next.size) return step && variants.length ? { ...variants[0], complete: false } : null;
    variants = [...next.values()].sort((a, b) => a.bad - b.bad).slice(0, MAX_VARIANTS);
  }
  return { ...variants[0], complete: true };
}

/** Все ящики, которые игра могла уложить следующими. */
function extend(variant, queues, removed, check) {
  const { taken, was, now, laid } = variant;
  const waiting = queues.map((queue, i) => queue[taken[i]]);
  const area = Math.min(...waiting.filter(Boolean).map(tileArea));
  return waiting.flatMap((tile, i) => {
    if (!tile || tileArea(tile) !== area) return [];
    const old = was.firstSpot(tile);
    if (old?.x !== tile.x || old.y !== tile.y) return [];
    const next = { ...variant, taken: taken.with(i, taken[i] + 1), was: was.with(tile) };
    if (removed.includes(tile)) return [next];
    const placed = { ...tile, ...now.firstSpot(tile) };
    const { good, bad, clash } = check(placed);
    return [{
      ...next,
      now: now.with(placed),
      laid: [...laid, { tile, x: placed.x, y: placed.y }],
      good: variant.good + good,
      bad: variant.bad + bad,
      clash: variant.clash + clash,
    }];
  });
}

/**
 * Сверяет место ящика с тем, что видно: good — он там, bad — его там нет, clash — на его
 * месте другой ящик или пусто. Если bad без clash, ящик мог закрыть курсор.
 * @param view { tiles, empty: Set 'x:y', from, to, sure } — ящики с настоящими рядами лавки;
 *   sure — ящики за краем экрана, которые после покупки уже видели на новых местах
 */
function checkWith({ tiles, empty, from, to, sure = [] }) {
  const seen = new Map([...sure, ...tiles].map(tile => [tileKey(tile), tile]));
  const all = [...seen.values()];
  return placed => {
    const now = seen.get(tileKey(placed));
    if (now && !typesDiffer(now, placed)) return { good: 1, bad: 0, clash: 0 };
    if (now && !typesKnown(now, placed)) return { good: 0, bad: 1, clash: 0 };
    const taken = Boolean(now) || all.some(other => overlaps(other, placed));
    const isVisible = placed.y >= from && placed.y + placed.rows <= to;
    if (!isVisible && !taken && !isVacant(placed, { empty, from, to })) return { good: 0, bad: 0, clash: 0 };
    return { good: 0, bad: 1, clash: Number(taken || isVacant(placed, { empty, from, to })) };
  };
}

const LEVEL = { good: 0, bad: 0, clash: 0 };
const total = (tiles, check) => tiles.map(check).reduce((sum, { good, bad, clash }) => (
  { good: sum.good + good, bad: sum.bad + bad, clash: sum.clash + clash }), LEVEL);

/**
 * Ищет, какие ящики купили, если лавка теперь выглядит иначе.
 *
 * Ящики того же размера сдвигаются на место купленного, и форма лавки почти не меняется.
 * Поэтому сверяем и подписи, и клетки, которые опустели.
 * @param tiles ящики до покупки
 * @param cart ключи ящиков, которые последними лежали в корзине
 * @param shifted почти ничего не осталось на месте: подсказкой это не объяснить, лавку точно переложили
 * @returns { laid, removed } или null, если покупкой это не объяснить
 */
export function explainPurchase(tiles, view, cart = new Set(), shifted = false) {
  // При равенстве побеждает первый вариант, поэтому начинаем с того, что лежало в корзине.
  const inCart = tiles.filter(tile => cart.has(tileKey(tile)));
  const single = [...(inCart.length ? [inCart] : []), ...[...inCart, ...tiles].map(tile => [tile])];
  const pairs = tiles.flatMap((tile, i) => tiles.slice(i + 1).map(other => [tile, other]));
  const before = total(tiles, checkWith(view));
  const hidden = shifted ? MAY_BE_HIDDEN_AFTER_SHIFT : MAY_BE_HIDDEN;
  return findBest(tiles, single, view, before, hidden) ?? findBest(tiles, pairs, view, before, hidden);
}

/** Уточняет укладку после уже найденной покупки, когда стала видна другая часть лавки. */
export function refinePurchase({ tiles, removed }, current, view) {
  return findBest(tiles, [removed], view, total(current, checkWith(view)));
}

function findBest(tiles, options, view, before, hidden = MAY_BE_HIDDEN) {
  if (!before.clash) return null; // ничто не противоречит прежней укладке
  const check = checkWith(view);
  let best = null;
  for (const removed of options) {
    const found = arrange(tiles, removed, check);
    if (!found || found.laid.length + removed.length < tiles.length * MOST_TILES) continue;
    const extra = found.complete ? Math.max(0, view.tiles.length + (view.sure?.length ?? 0) - found.good - found.bad) : 0;
    const bad = found.bad + extra;
    if (!best || bad < best.bad) best = { laid: found.laid, removed, good: found.good, bad, extra, clash: found.clash };
    if (best.bad === 0) break;
  }
  // Ничто не должно противоречить новой укладке. Подсказка с ценой закрывает линии, и сетка
  // читается неверно: тогда ждём чистого кадра. Немного ящиков может быть просто не видно.
  const isExplained = best && best.clash === 0 && best.good >= 4
    && best.extra <= Math.floor(best.good * MAY_BE_HIDDEN) && best.bad <= Math.floor(best.good * hidden);
  return isExplained && best.bad < before.bad ? best : null;
}
