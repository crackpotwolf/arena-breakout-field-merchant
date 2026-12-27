import { COLUMNS, tileArea, tileKey } from '../shop/tile.js';
import { byId, element, itemImage } from './dom.js';
import { compact, gain, money, percent } from './format.js';
import { placeName, typeLabel, typeName } from './names.js';

const NOTABLE_RED = 0.01;
const NOTABLE_PROFIT = 1000;
const GAP = 2;

/** Карта лавки. Перерисовывает только те ящики, которые изменились. */
export class BoardView {
  #board = byId('board');
  #tiles = new Map(); // ключ → { node, look }
  #view = element('span', { className: 'board-view', title: 'Эта часть лавки сейчас на экране' });
  #hover = null;
  #focus = null;

  constructor({ onSelect }) {
    this.#board.addEventListener('click', event => {
      const tile = event.target.closest('.tile');
      if (tile) onSelect(tile.dataset.key);
    });
    new ResizeObserver(() => this.#fit()).observe(this.#board);
  }

  /** @param entries [{ tile, verdict }] */
  render(entries, view, height) {
    this.#board.hidden = !entries.length;
    const old = this.#tiles;
    this.#tiles = new Map(entries.map(({ tile, verdict }) => {
      const key = tileKey(tile);
      const content = describe(tile, verdict);
      const look = JSON.stringify(content);
      const same = old.get(key);
      return [key, same?.look === look ? same : { look, node: createTile(tile, key, content) }];
    }));
    const nodes = [...this.#tiles.values()].map(({ node }) => node);
    for (const [key, { node }] of old) if (this.#tiles.get(key)?.node !== node) node.remove();
    this.#board.append(...nodes.filter(node => !node.isConnected));

    if (view) {
      const from = Math.max(0, view.from);
      this.#view.style.setProperty('--from', from);
      this.#view.style.setProperty('--rows', Math.max(0, Math.min(height - from, view.rows)));
      if (!this.#view.isConnected) this.#board.prepend(this.#view);
    }
    this.#fit();
    this.#light(this.#hover, true);
    this.#press(this.#focus, true);
  }

  set hover(key) {
    if (key === this.#hover) return;
    this.#light(this.#hover, false);
    this.#hover = key;
    this.#light(key, true);
  }

  set focus(key) {
    this.#press(this.#focus, false);
    this.#focus = key;
    this.#press(key, true);
  }

  #light(key, on) { this.#tiles.get(key)?.node.toggleAttribute('data-hover', on); }
  #press(key, on) { this.#tiles.get(key)?.node.setAttribute('aria-pressed', on); }

  /** Клетки квадратные: высота ряда равна ширине колонки. */
  #fit() {
    const width = this.#board.clientWidth - 8 - GAP * (COLUMNS - 1);
    if (width > 0) this.#board.style.setProperty('--cell', `${width / COLUMNS}px`);
  }
}

/** Всё, от чего зависит вид ящика. */
function describe(tile, verdict) {
  const name = `${typeName(tile)}, ${placeName(tile)}`;
  if (!tile.scan || !verdict) return { gone: tile.gone, type: typeLabel(tile), title: `${name}: ещё не проверен` };
  const { red, value, profit, items } = verdict;
  const hasRed = red >= NOTABLE_RED;
  const price = tile.price ? `, цена ${money(tile.price)}` : '';
  return {
    gone: tile.gone,
    kind: profit === undefined ? 'unknown' : profit >= NOTABLE_PROFIT ? 'good' : 'bad',
    red: hasRed && percent(red),
    sum: (!hasRed || tile.cols > 1) && compact(profit === undefined ? money(value) : gain(profit)),
    items: items.slice(0, tileArea(tile) > 2 ? 2 : 1).map(({ id }) => id),
    title: `${name}\nШанс красного ${percent(red)}\nВнутри в среднем на ${money(value)}${price}`,
  };
}

function createTile(tile, key, { gone, type, kind, red, sum, items, title }) {
  const content = items
    ? [
      element('span', { className: 'tile-items' }, ...items.map(id => itemImage({ id }))),
      element('span', { className: 'tile-sum' }, red ? element('span', { className: 'red' }, red) : null, sum ? element('span', {}, sum) : null),
    ]
    : [element('span', { className: 'tile-type' }, type)];
  const node = element('button', { type: 'button', className: 'tile', title, dataset: { key, kind, red: Boolean(red), gone } }, ...content);
  node.style.gridArea = `${tile.y + 1} / ${tile.x + 1} / span ${tile.rows} / span ${tile.cols}`;
  node.setAttribute('aria-pressed', 'false');
  return node;
}
