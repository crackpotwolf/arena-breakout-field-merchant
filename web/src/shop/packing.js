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
/** Доля ящиков, прочитанных неверно: обычно и когда сдвинулась почти вся лавка. */
const MAY_BE_WRONG = 0.08;
const MAY_BE_WRONG_AFTER_SHIFT = 0.15;
/** Столько ящиков должно быть видно на новых местах: остальные могут закрывать подсказка и предмет в руке. */
const MUST_BE_SEEN = 0.6;
/** С таким числом расхождений вариант уже не спасти. */
const HOPELESS = 3;
/** Если уложилось меньше, какой-то ящик ещё не попал на карту, и судить рано. */
const MOST_TILES = 0.8;

/** Ответ «купили что-то одно из нескольких, пока не видно что». */
const DISPUTED = Symbol('disputed');

const LEVEL = { good: 0, bad: 0, clash: 0, hidden: 0 };

/** Пол лавки: у каждого ряда занятые клетки записаны битами одного числа. */
class Floor {
  constructor(busy = new Uint16Array(SHOP_ROWS * 2)) { this.busy = busy; }

  get key() { return String.fromCharCode(...this.busy); }

  firstSpot({ cols, rows }) {
    const { busy } = this;
    const wide = (1 << cols) - 1;
    for (let y = 0; y < SHOP_ROWS * 2 - rows; y++) {
      let taken = 0;
      for (let row = y; row < y + rows; row++) taken |= busy[row];
      for (let x = 0; x <= COLUMNS - cols; x++) if (!(taken & (wide << x))) return { x, y };
    }
    return null;
  }

  /** Новый пол с этим ящиком; прежний не меняется. */
  with({ x, y, cols, rows }) {
    const busy = this.busy.slice();
    for (let row = y; row < y + rows; row++) busy[row] |= ((1 << cols) - 1) << x;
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

/** Виден только кусок ящика: угол и подпись те же, а размер меньше — остальное закрыла подсказка. */
export const isPartOf = (seen, whole) => seen.x === whole.x && seen.y === whole.y
  && seen.cols <= whole.cols && seen.rows <= whole.rows && tileArea(seen) < tileArea(whole)
  && Boolean(seen.type) && seen.type === whole.type;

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
 * @param limit с таким числом расхождений вариант бросаем
 * @param mayClash false — бросаем и при первом прямом противоречии
 * @returns { laid: [{ tile, x, y }], complete, good, bad, clash } или null. complete — уложены
 *   все; если часть лавки ещё не видели, порядок остальных неизвестен.
 */
export function arrange(tiles, removed = [], check = () => LEVEL, limit = HOPELESS, mayClash = true) {
  const queues = queuesByShape(tiles);
  let variants = [{ taken: queues.map(() => 0), was: new Floor(), now: new Floor(), laid: [], ...LEVEL }];
  for (let step = 0; step < tiles.length; step++) {
    const next = new Map();
    let isRefuted = false; // продолжить можно, но это противоречит картинке
    for (const variant of variants) {
      for (const longer of extend(variant, queues, removed, check)) {
        const key = `${longer.taken}|${longer.now.key}`;
        if (longer.bad >= limit || (longer.clash && !mayClash)) isRefuted = true;
        else if (!(next.get(key)?.bad <= longer.bad)) next.set(key, longer);
      }
    }
    if (!next.size && isRefuted && !mayClash) return null;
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
    const { good, bad, clash, hidden } = check(placed);
    return [{
      ...next,
      now: now.with(placed),
      laid: [...laid, { tile, x: placed.x, y: placed.y }],
      good: variant.good + good,
      bad: variant.bad + bad,
      clash: variant.clash + clash,
      hidden: variant.hidden + hidden,
    }];
  });
}

/**
 * Сверяет место ящика с тем, что видно: good — он там, bad — его там нет, clash — на его
 * месте другой ящик или пусто, hidden — место закрыто, и судить о нём нельзя.
 * @param view { tiles, empty: Set 'x:y', from, to, sure } — ящики с настоящими рядами лавки;
 *   sure — ящики за краем экрана, которые после покупки уже видели на новых местах
 */
function checkWith({ tiles, empty, from, to, sure = [] }) {
  const seen = new Map([...sure, ...tiles].map(tile => [tileKey(tile), tile]));
  const all = [...seen.values()];
  return placed => {
    const now = seen.get(tileKey(placed));
    if (now && !typesDiffer(now, placed)) return { ...LEVEL, good: 1 };
    if (now && !typesKnown(now, placed)) return { ...LEVEL, bad: 1 };
    if (all.some(other => isPartOf(other, placed))) return { ...LEVEL, hidden: 1 };
    const taken = Boolean(now) || all.some(other => overlaps(other, placed));
    const isVisible = placed.y >= from && placed.y + placed.rows <= to;
    if (taken || isVacant(placed, { empty, from, to })) return { ...LEVEL, bad: 1, clash: 1 };
    return { ...LEVEL, hidden: Number(isVisible) };
  };
}

const total = (tiles, check) => tiles.map(check).reduce((sum, one) => ({
  good: sum.good + one.good, bad: sum.bad + one.bad, clash: sum.clash + one.clash, hidden: sum.hidden + one.hidden,
}), LEVEL);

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
  const wrong = shifted ? MAY_BE_WRONG_AFTER_SHIFT : MAY_BE_WRONG;
  const found = findBest(tiles, single, view, before, wrong) ?? findBest(tiles, pairs, view, before, wrong);
  return found === DISPUTED ? null : found;
}

/** Различить их по картинке нельзя: одна форма и подпись. */
const lookAlike = (a, b) => a.length === b.length
  && a.every((tile, i) => tile.cols === b[i].cols && tile.rows === b[i].rows && !typesDiffer(tile, b[i]));

/** Уточняет укладку после уже найденной покупки, когда стала видна другая часть лавки. */
export function refinePurchase({ tiles, removed }, current, view) {
  const found = findBest(tiles, [removed], view, total(current, checkWith(view)));
  return found === DISPUTED ? null : found;
}

function findBest(tiles, options, view, before, wrong = MAY_BE_WRONG) {
  if (!before.clash) return null; // ничто не противоречит прежней укладке
  const check = checkWith(view);
  let best = null;
  let isDisputed = false; // другой набор ящиков объясняет картинку так же хорошо
  for (const removed of options) {
    const found = arrange(tiles, removed, check, best ? Math.min(HOPELESS, best.bad + 1) : HOPELESS, false);
    if (!found || found.laid.length + removed.length < tiles.length * MOST_TILES) continue;
    if (!found.complete && found.hidden) continue; // и ящики не все, и часть закрыта: слишком мало данных
    const extra = found.complete ? Math.max(0, view.tiles.length + (view.sure?.length ?? 0) - found.good - found.bad) : 0;
    const bad = found.bad + extra;
    if (best && bad === best.bad && found.good === best.good && !lookAlike(removed, best.removed)) isDisputed = true;
    if (best && (bad > best.bad || (bad === best.bad && found.good <= best.good))) continue;
    isDisputed = false;
    best = { laid: found.laid, removed, good: found.good, bad, extra, clash: found.clash, hidden: found.hidden };
    if (best.bad === 0 && !best.hidden) break;
  }
  // Ничто не должно противоречить новой укладке. Подсказка с ценой закрывает линии, и сетка
  // читается неверно: тогда ждём чистого кадра. Немного ящиков может быть просто не видно.
  const isExplained = best && best.clash === 0 && best.good >= 4
    && best.good >= (best.good + best.hidden) * MUST_BE_SEEN
    && best.extra <= Math.floor(best.good * MAY_BE_WRONG) && best.bad <= Math.floor(best.good * wrong);
  if (!isExplained || best.bad >= before.bad) return null;
  // Часть лавки закрыта, и купить могли любой из нескольких: ждём, пока подсказка уйдёт.
  return isDisputed && best.hidden ? DISPUTED : best;
}
