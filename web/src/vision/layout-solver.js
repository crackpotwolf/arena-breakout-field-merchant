import { COLUMNS } from '../shop/tile.js';

/** Какие бывают ящики: ширина и высота в клетках. */
const SHAPES = [[1, 1], [2, 1], [1, 2], [2, 2], [3, 2], [2, 3]];
/** Столько лучших вариантов раскладки ведём одновременно. */
const BEAM = 48;
/** Вариант, который настолько хуже лучшего, уже не догонит. */
const HOPELESS = 4;

const NO_LABEL = 1.2; // у каждого ящика слева вверху подпись
const LONELY = 0.5; // клетка с фоном ящика, но без подписи: скорее всего, часть соседнего
const LABEL_BELOW = 0.6; // подпись внутри ящика, не в первом ряду
const LABEL_ASIDE = 0.05; // длинная подпись тянется и на соседнюю клетку

/**
 * Делит сетку на ящики. Не решает о каждой линии отдельно, а ищет раскладку, которая лучше всего
 * объясняет всю картинку сразу: одна закрытая или странная линия её не портит.
 *
 * Счёт раскладки — число противоречий со знаком минус: граница внутри ящика, край без границы,
 * ящик без подписи. У правильной раскладки он около нуля на любом шаге.
 * @param grid { rows, right, below, label, solid } — right и below: насколько линия справа и снизу
 *   от клетки похожа на границу, от −1 (внутри ящика) до 1, 0 — не видно; label — есть ли подпись;
 *   solid — фон как у ящика, а не как у пустой клетки
 * @returns [{ x, row, cols, rows }]
 */
export function solveLayout({ rows, right, below, label, solid }) {
  const options = Array.from({ length: rows * COLUMNS }, (_, i) => optionsAt(i, rows, right, below, label, solid));
  let beam = [{ busy: 0, score: 0, tile: null, from: null }];
  for (let i = 0; i < options.length; i++) {
    const next = new Map();
    const keep = state => {
      const rival = next.get(state.busy);
      if (!rival || rival.score < state.score) next.set(state.busy, state);
    };
    for (const state of beam) {
      // Биты busy — занятые клетки, начиная с текущей.
      if (state.busy & 1) {
        keep({ ...state, busy: state.busy >>> 1 });
        continue;
      }
      for (const { mask, score, tile } of options[i]) {
        if (!(state.busy & mask)) keep({ busy: (state.busy | mask) >>> 1, score: state.score + score, tile, from: state });
      }
    }
    let best = -Infinity;
    for (const { score } of next.values()) best = Math.max(best, score);
    beam = [...next.values()].filter(({ score }) => score >= best - HOPELESS);
    if (beam.length > BEAM) beam = beam.sort((a, b) => b.score - a.score).slice(0, BEAM);
  }
  const tiles = [];
  for (let state = beam.sort((a, b) => b.score - a.score)[0]; state?.tile; state = state.from) tiles.push(state.tile);
  return tiles;
}

function optionsAt(i, count, right, below, label, solid) {
  const x = i % COLUMNS;
  const row = Math.floor(i / COLUMNS);
  const found = [];
  for (const [cols, rows] of SHAPES) {
    if (x + cols > COLUMNS || row + rows > count) continue;
    let mask = 0;
    let score = 0;
    if (!label[i] && cols * rows > 1) score = -NO_LABEL;
    else if (!label[i] && solid[i]) score = -LONELY;
    for (let dy = 0; dy < rows; dy++) {
      for (let dx = 0; dx < cols; dx++) {
        const cell = i + dy * COLUMNS + dx;
        mask |= 1 << (dy * COLUMNS + dx);
        score -= dx + 1 < cols ? Math.max(0, right[cell]) : Math.max(0, -right[cell]);
        score -= dy + 1 < rows ? Math.max(0, below[cell]) : Math.max(0, -below[cell]);
        if (label[cell] && dy && !dx) score -= LABEL_BELOW;
        else if (label[cell] && dx && !dy) score -= LABEL_ASIDE;
      }
    }
    found.push({ mask, score, tile: { x, row, cols, rows } });
  }
  return found;
}
