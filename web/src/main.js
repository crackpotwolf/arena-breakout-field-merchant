import { loadSounds } from './audio/sound-library.js';
import { GameSession, NoSoundError, isSupported } from './session/game-session.js';
import { canRecord, recordSession } from './session/recorder.js';
import { Odds } from './shop/odds.js';
import { tileKey } from './shop/tile.js';
import { BoardView } from './ui/board-view.js';
import { renderDetail } from './ui/detail-view.js';
import { byId } from './ui/dom.js';
import { ListView } from './ui/list-view.js';
import { qualityName, raidName } from './ui/names.js';

const RAID_KEY = 'raid';
const NOTHING = { tiles: [], view: null, height: 0, quality: null };

/** Страница: связывает подключение к игре, расчёт шансов и отображение. */
class App {
  #loot;
  #odds;
  #samples; // { sounds, vision } — всё, что нужно для подключения к игре
  #session = null;
  #recording = null; // AbortController, пока идёт запись
  #shop = NOTHING;
  #focus = null;
  #board = new BoardView({ onSelect: key => this.#select(key === this.#focus ? null : key) });
  #lists = new ListView({ onSelect: key => this.#select(key) });

  async load() {
    const [loot, labels, digits, caption] = await Promise.all(['loot', 'labels', 'digits', 'caption'].map(loadJson));
    this.#loot = loot;
    this.#odds = new Odds(loot);
    this.#fillRaids();
    this.#samples = {
      sounds: await loadSounds(loot.sounds, 'assets/sounds'),
      vision: { labels, digits, caption, prices: loot.pools.map(({ price }) => price) },
    };
    this.#bind();
    this.#render();
    byId('listen').disabled = !isSupported();
    if (isSupported()) setStatus('Готово. Нажмите «Слушать игру».');
    else setStatus('Откройте эту страницу в Chrome или Edge на компьютере.', 'error');
  }

  #bind() {
    byId('listen').addEventListener('click', () => (this.#session ? this.#stop('Остановлено.') : this.#start()));
    byId('record').addEventListener('click', () => this.#record());
    byId('reset').addEventListener('click', () => this.#reset());
    byId('raid').addEventListener('change', ({ target }) => {
      storage.set(RAID_KEY, target.value);
      this.#render();
    });
  }

  #fillRaids() {
    const raids = this.#loot.raids.map(raid => ({ id: raid.id, name: raidName(raid) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    byId('raid').append(...raids.map(({ id, name }) => new Option(name, id)));
    const saved = storage.get(RAID_KEY);
    if (raids.some(({ id }) => id === saved)) byId('raid').value = saved;
  }

  async #start() {
    byId('listen').disabled = true;
    setStatus('Выберите окно игры.', 'wait');
    try {
      this.#session = await GameSession.connect(this.#samples);
    } catch (error) {
      setStatus(explain(error), 'error');
      return;
    } finally {
      byId('listen').disabled = false;
    }
    const on = (type, handle) => this.#session.addEventListener(type, ({ detail }) => handle(detail));
    on('look', look => this.#onLook(look));
    on('map', ({ map }) => this.#update(map));
    on('sound', match => this.#onSound(match));
    on('level', ({ peak }) => showLevel(peak));
    on('failed', ({ text }) => setStatus(`Сбой программы: ${text}. Обновите страницу.`, 'error'));
    on('ended', () => this.#stop('Игра закрыта или показ остановлен. Нажмите «Слушать игру».'));

    this.#showConnected(true);
    this.#focus = null;
    this.#update(NOTHING);
    setStatus('Откройте торговца в игре.', 'wait');
  }

  #stop(message) {
    this.#session?.close();
    this.#session = null;
    this.#showConnected(false);
    this.#board.hover = null;
    showLevel(0);
    setStatus(message, 'wait');
  }

  #showConnected(connected) {
    const button = byId('listen');
    button.textContent = connected ? 'Остановить' : 'Слушать игру';
    button.setAttribute('aria-pressed', connected);
    byId('record').hidden = !connected || !canRecord();
  }

  #reset() {
    this.#focus = null;
    if (this.#session) this.#session.reset();
    else this.#update(NOTHING);
  }

  #onLook({ open, hover, map }) {
    this.#board.hover = hover;
    if (map) this.#update(map);
    if (!open) setStatus(this.#shop.tiles.length ? 'Торговец закрыт. Отметки сохранены.' : 'Откройте торговца в игре.', 'wait');
    else if (map) setStatus(this.#progress());
  }

  #onSound({ sound, key }) {
    const tile = this.#shop.tiles.find(candidate => tileKey(candidate) === key);
    if (!tile) {
      if (this.#shop.tiles.length) setStatus('Слышу звук ящика, но не вижу, какой он. Наведите, подождите полсекунды и перетащите ещё раз.', 'wait');
      return;
    }
    if (!this.#judge({ ...tile, scan: sound })) return; // таких предметов не бывает: послышалось
    this.#session.mark(key, sound);
    this.#focus = key;
  }

  #progress() {
    const { tiles } = this.#shop;
    const checked = tiles.filter(tile => tile.scan).length;
    return checked ? `Слушаю. Проверено ящиков: ${checked} из ${tiles.length}` : 'Лавка найдена. Наводите на ящики и перетаскивайте.';
  }

  #update(shop) {
    this.#shop = shop;
    this.#render();
    if (this.#session && shop.tiles.length) setStatus(this.#progress());
  }

  #select(key) {
    this.#focus = key;
    this.#render();
  }

  #judge(tile) {
    const raid = this.#loot.raids.find(({ id }) => id === byId('raid').value);
    return this.#odds.judge(tile, raid?.profile ?? null, this.#shop.quality);
  }

  #render() {
    const { tiles, view, height, quality } = this.#shop;
    const entries = tiles.map(tile => ({ tile, verdict: this.#judge(tile) }));
    byId('guide').hidden = entries.length > 0;
    byId('legend').hidden = !entries.length;
    byId('hint').hidden = !quality || quality === 'red';
    byId('hint').textContent = quality ? `Игра пишет: лучший загадочный груз здесь — ${qualityName(quality)}. Красных в загадочных грузах нет.` : '';
    this.#board.render(entries, view, height);
    this.#board.focus = this.#focus;
    this.#lists.render(entries);
    renderDetail(entries.find(({ tile }) => tileKey(tile) === this.#focus));
  }

  /** Первое нажатие начинает запись, второе останавливает и сохраняет. */
  async #record() {
    if (this.#recording) {
      this.#recording.abort();
      return;
    }
    const button = byId('record');
    const label = button.textContent;
    this.#recording = new AbortController();
    this.#recording.signal.addEventListener('abort', () => {
      button.disabled = true;
      button.textContent = 'Сохраняю…';
    });
    try {
      const onProgress = left => { button.textContent = `Остановить запись, осталось ${left} с`; };
      await recordSession(this.#session, { onProgress, stop: this.#recording.signal });
      setStatus('Запись сохранена.');
    } catch (error) {
      setStatus(`Запись не сохранилась: ${error.message}`, 'error');
    }
    this.#recording = null;
    button.textContent = label;
    button.disabled = false;
  }
}

async function loadJson(name) {
  const response = await fetch(`data/${name}.json`);
  if (!response.ok) throw new Error(`нет файла ${name}.json`);
  return response.json();
}

function setStatus(text, kind = 'ok') {
  const node = byId('status');
  node.textContent = text;
  node.dataset.kind = kind;
}

/** Полоска громкости: от −80 дБ до полной. */
function showLevel(peak) {
  const share = (20 * Math.log10(Math.max(peak, 1e-4)) + 80) / 80;
  byId('meter').style.transform = `scaleX(${Math.min(1, Math.max(0, share))})`;
}

function explain(error) {
  if (error instanceof NoSoundError) return 'Звук не передаётся. Нажмите ещё раз и включите «Поделиться с аудио в системе».';
  if (error.name === 'NotAllowedError') return 'Выбор окна отменён.';
  return `Не удалось подключиться: ${error.message}`;
}

/** Память браузера. В закрытом режиме её может не быть, тогда выбор живёт до закрытия страницы. */
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* ничего страшного */ } },
};

new App().load().catch(error => setStatus(`Не загрузилось: ${error.message}`, 'error'));
