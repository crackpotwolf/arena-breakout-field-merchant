import { t } from '../i18n/index.js';
import { byId, element, itemImage } from './dom.js';
import { gain, gainClass, money, percent } from './format.js';
import { labelButton, setIcon } from './icons.js';
import { placeName, typeName } from './names.js';

const SIZE = { width: 300, height: 250 };

/** Маленькое окно поверх остальных: последний ящик и лучшие покупки. Нужно, когда монитор один. */
export class MiniWindow {
  #button = byId('mini');
  #window = null;
  #state = { status: '', entry: null, best: [] };

  constructor() {
    this.#button.hidden = !('documentPictureInPicture' in globalThis);
    this.#button.addEventListener('click', () => (this.#window ? this.#window.close() : this.#open()));
  }

  relabel() {
    setIcon(this.#button, 'window');
    labelButton(this.#button, t.page.mini);
    this.#render();
  }

  update(changes) {
    Object.assign(this.#state, changes);
    this.#render();
  }

  async #open() {
    const opened = await documentPictureInPicture.requestWindow(SIZE);
    this.#window = opened;
    this.#button.setAttribute('aria-pressed', 'true');
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      opened.document.head.append(element('link', { rel: 'stylesheet', href: link.href }));
    }
    opened.addEventListener('pagehide', () => {
      this.#window = null;
      this.#button.setAttribute('aria-pressed', 'false');
    });
    this.#render();
  }

  #render() {
    if (!this.#window) return;
    const { status, entry, best } = this.#state;
    const page = this.#window.document;
    page.documentElement.dataset.theme = document.documentElement.dataset.theme;
    page.title = t.page.title;
    page.body.className = 'mini';
    page.body.replaceChildren(
      entry?.verdict ? describe(entry) : element('p', { className: 'dim' }, status),
      element('h2', {}, t.page.buy),
      element('ol', { className: 'mini-best' }, ...(best.length ? best.map(bestRow) : [element('li', { className: 'dim' }, t.list.noBest)])),
    );
  }
}

function describe({ tile, verdict }) {
  if (verdict.conflict) return element('p', {}, `${typeName(tile)}, ${placeName(tile)}: ${t.detail.conflict}`);
  const { items, red, value, profit } = verdict;
  return element('div', { className: 'mini-last' },
    itemImage(items[0]),
    element('div', {},
      element('strong', {}, `${typeName(tile)}, ${placeName(tile)}`),
      element('p', {}, `${t.detail.redChance} ${percent(red)}`),
      element('p', { className: gainClass(verdict) }, profit === undefined ? money(value) : gain(profit))));
}

const bestRow = ({ tile, verdict }) => element('li', {},
  `${typeName(tile)}, ${placeName(tile)} `, element('span', { className: gainClass(verdict) }, gain(verdict.profit)));
