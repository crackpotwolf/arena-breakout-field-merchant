import { t } from '../i18n/index.js';
import { settings } from '../settings.js';
import { closestRaid, raidsByMap } from '../shop/raids.js';
import { byId } from './dom.js';
import { mapName, modeName } from './names.js';

const STORAGE_KEY = 'raid';

/** Выбор рейда: сначала карта, потом режим из тех, что на ней есть. Помнит выбор до следующего раза. */
export class RaidPicker {
  #map = byId('map');
  #mode = byId('mode');
  #raids;
  #current = null;

  /** @param raids [{ id, map, mode, profile }] */
  constructor(raids, { onChange }) {
    this.#raids = raidsByMap(raids);
    this.#current = raids.find(({ id }) => id === settings.get(STORAGE_KEY)) ?? null;
    this.relabel();

    this.#map.addEventListener('change', () => {
      const raidsHere = this.#raids.get(this.#map.value);
      this.#choose(raidsHere ? closestRaid(raidsHere, this.#current) : null, onChange);
    });
    this.#mode.addEventListener('change', () => {
      this.#choose(this.#raids.get(this.#map.value).find(({ id }) => id === this.#mode.value), onChange);
    });
  }

  /** Выбранный рейд или null, если карта любая. */
  get raid() { return this.#current; }

  /** Заново пишет названия, когда сменился язык. */
  relabel() {
    const names = [...this.#raids.keys()].map(map => [mapName(map), map]).sort(([a], [b]) => a.localeCompare(b, t.locale));
    this.#map.replaceChildren(new Option(t.page.anyMap, ''), ...names.map(([name, map]) => new Option(name, map)));
    this.#show(this.#current);
  }

  #choose(raid, onChange) {
    settings.set(STORAGE_KEY, raid?.id ?? '');
    this.#show(raid);
    onChange();
  }

  #show(raid) {
    this.#current = raid;
    this.#map.value = raid?.map ?? '';
    this.#mode.hidden = !raid;
    if (!raid) return;
    this.#mode.replaceChildren(...this.#raids.get(raid.map).map(({ id, mode }) => new Option(modeName(mode), id)));
    this.#mode.value = raid.id;
  }
}
