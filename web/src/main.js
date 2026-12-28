import { loadSounds } from './audio/sound-library.js';
import { switchLanguage, t, translatePage } from './i18n/index.js';
import { GameSession, NoSoundError, isSupported } from './session/game-session.js';
import { SECONDS, canRecord, recordSession } from './session/recorder.js';
import { bestBuys } from './shop/best-buys.js';
import { Ledger } from './shop/ledger.js';
import { Odds } from './shop/odds.js';
import { settings } from './settings.js';
import { tileKey } from './shop/tile.js';
import { BoardView } from './ui/board-view.js';
import { Chime } from './ui/chime.js';
import { renderDetail } from './ui/detail-view.js';
import { byId } from './ui/dom.js';
import { money } from './ui/format.js';
import { LedgerView } from './ui/ledger-view.js';
import { ListView } from './ui/list-view.js';
import { MiniWindow } from './ui/mini-window.js';
import { qualityName } from './ui/names.js';
import { RaidPicker } from './ui/raid-picker.js';
import { bindThemeButton, labelThemeButton } from './ui/theme-button.js';
import { labelVersion, loadVersion } from './ui/version-link.js';

const AUDIO_KEY = 'audio';
const SILENCE = 1e-5;
const SILENT_TOO_LONG = 10000; // мс
const NOTHING = { tiles: [], view: null, height: 0, bought: [], quality: null, limit: null };

/** Страница: связывает подключение к игре, расчёт шансов и отображение. */
class App {
  #picker;
  #odds;
  #samples; // { sounds, vision } — всё, что нужно для подключения к игре
  #session = null;
  #recording = null; // AbortController, пока идёт запись
  #recordLabel = () => t.button.record(SECONDS);
  #status = { text: () => t.status.loading, kind: 'wait' };
  #shop = NOTHING;
  #isOpen = false; // виден ли торговец
  #best = []; // ключи лучших покупок
  #silentSince = null;
  #focus = null;
  #doubtful = null; // { key, id } — последний звук, который противоречит остальному
  #ledger = new Ledger(settings);
  #ledgerView = null;
  #chime = new Chime();
  #mini = new MiniWindow();
  #board = new BoardView({ onSelect: key => this.#select(key === this.#focus ? null : key) });
  #lists = new ListView({ onSelect: key => this.#select(key) });

  async load() {
    bindThemeButton(() => this.#mini.relabel());
    this.#relabel();
    loadVersion();
    byId('language').addEventListener('click', () => {
      switchLanguage();
      this.#relabel();
      this.#picker?.relabel();
      this.#render();
    });
    const [loot, labels, digits, caption] = await Promise.all(['loot', 'labels', 'digits', 'caption'].map(loadJson));
    this.#odds = new Odds(loot);
    this.#ledgerView = new LedgerView(this.#ledger, new Map(loot.items.map(item => [item.id, item])));
    this.#ledgerView.render();
    this.#picker = new RaidPicker(loot.raids, { onChange: () => this.#render() });
    this.#samples = {
      sounds: await loadSounds(loot.sounds, 'assets/sounds'),
      vision: { labels, digits, caption, pools: loot.pools.map(({ price, type }) => ({ price, type })) },
    };
    this.#bind();
    this.#render();
    byId('listen').disabled = !isSupported();
    if (isSupported()) this.#say(() => t.status.ready);
    else this.#say(() => t.status.unsupported, 'error');
  }

  fail(error) { this.#say(() => t.status.loadFailed(error.message), 'error'); }

  /** Показывает состояние. text — функция, чтобы после смены языка написать то же самое заново. */
  #say(text, kind = 'ok') {
    this.#status = { text, kind };
    this.#showStatus();
  }

  #showStatus() {
    const node = byId('status');
    node.textContent = this.#status.text();
    node.dataset.kind = this.#status.kind;
    this.#mini.update({ status: node.textContent });
  }

  /** Пишет все надписи на выбранном языке. */
  #relabel() {
    translatePage();
    labelThemeButton();
    labelVersion();
    this.#chime.relabel();
    this.#mini.relabel();
    this.#ledgerView?.render();
    this.#showConnected(Boolean(this.#session));
    this.#showRecord(this.#recordLabel);
    this.#showStatus();
  }

  #showRecord(label) {
    this.#recordLabel = label;
    byId('record').textContent = label();
  }

  #bind() {
    byId('listen').addEventListener('click', () => (this.#session ? this.#stop(() => t.status.stopped) : this.#start()));
    byId('record').addEventListener('click', () => this.#record());
    byId('reset').addEventListener('click', () => this.#reset());
  }

  async #start() {
    byId('listen').disabled = true;
    this.#say(() => t.status.chooseWindow, 'wait');
    try {
      this.#session = await GameSession.connect(this.#samples, this.#audioSource);
    } catch (error) {
      if (error instanceof NoSoundError && this.#audioSource === 'window') {
        this.#useSystemAudio();
        return;
      }
      this.#say(() => explain(error), 'error');
      return;
    } finally {
      byId('listen').disabled = false;
    }
    const on = (type, handle) => this.#session.addEventListener(type, ({ detail }) => handle(detail));
    on('look', look => this.#onLook(look));
    on('map', ({ map }) => this.#update(map));
    on('sound', match => this.#onSound(match));
    on('level', ({ peak }) => this.#onLevel(peak));
    on('failed', ({ text }) => this.#say(() => t.status.crashed(text), 'error'));
    on('ended', () => this.#stop(() => t.status.ended));

    this.#showConnected(true);
    this.#focus = null;
    this.#silentSince = null;
    this.#update(NOTHING);
    this.#say(() => t.status.openMerchant, 'wait');
  }

  get #audioSource() { return settings.get(AUDIO_KEY) ?? 'window'; }

  /** Chrome не отдал звук одной игры: в следующий раз попросим звук всего компьютера. */
  #useSystemAudio() {
    settings.set(AUDIO_KEY, 'system');
    this.#say(() => t.status.gameIsSilent, 'error');
  }

  /** Открытый торговец без единого звука — признак, что звук окна до нас не доходит. */
  #onLevel(peak) {
    showLevel(peak);
    if (peak > SILENCE || !this.#isOpen || this.#audioSource !== 'window') {
      this.#silentSince = null;
      return;
    }
    this.#silentSince ??= performance.now();
    if (performance.now() - this.#silentSince < SILENT_TOO_LONG) return;
    this.#stop(() => '');
    this.#useSystemAudio();
  }

  #stop(message) {
    this.#session?.close();
    this.#session = null;
    this.#showConnected(false);
    this.#board.hover = null;
    this.#isOpen = false;
    this.#render();
    showLevel(0);
    this.#say(message, 'wait');
  }

  #showConnected(connected) {
    const button = byId('listen');
    button.textContent = connected ? t.button.stop : t.button.listen;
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
    const isSwitched = open !== this.#isOpen;
    this.#isOpen = open;
    if (map) this.#update(map);
    else if (isSwitched) this.#render();
    if (!open) this.#say(() => (this.#shop.tiles.length ? t.status.merchantClosed : t.status.openMerchant), 'wait');
    else if (map) this.#say(() => this.#progress());
  }

  #onSound({ sound, key }) {
    const tile = this.#shop.tiles.find(candidate => tileKey(candidate) === key);
    if (!tile) {
      if (this.#shop.tiles.length) this.#say(() => t.status.missed, 'wait');
      return;
    }
    const verdict = this.#judge({ ...tile, scan: sound });
    // Таких предметов не бывает или они противоречат тому, что пишет игра: скорее всего, послышалось.
    // Противоречивый звук запоминаем, только если он повторился на том же ящике.
    const isRepeated = this.#doubtful?.key === key && this.#doubtful.id === sound.id;
    this.#doubtful = verdict?.conflict ? { key, id: sound.id } : null;
    if (!verdict || (verdict.conflict && !isRepeated)) {
      this.#say(() => t.status.mismatch, 'wait');
      return;
    }
    this.#session.mark(key, sound);
    this.#focus = key;
  }

  #progress() {
    const { tiles } = this.#shop;
    const checked = tiles.filter(tile => tile.scan).length;
    return checked ? t.status.checked(checked, tiles.length) : t.status.found;
  }

  #update(shop) {
    const isSameShop = shop.bought.length >= this.#shop.bought.length;
    const bought = shop.bought.slice(isSameShop ? this.#shop.bought.length : 0);
    const own = bought.filter(tile => tile.isOwn); // остальное купили другие игроки
    for (const tile of own) this.#ledger.add(tile, this.#judge(tile));
    if (own.length) this.#ledgerView.render();

    const before = this.#best;
    this.#shop = shop;
    this.#render();
    // Ящики переехали после покупки: новые места лучших — не новость.
    if (this.#session && !bought.length && this.#best.some(key => !before.includes(key))) this.#chime.play();
    if (this.#session && shop.tiles.length) this.#say(() => this.#progress());
  }

  #select(key) {
    this.#focus = key;
    this.#render();
  }

  #judge(tile) {
    return this.#odds.judge(tile, this.#picker.raid?.profile ?? null, this.#shop.quality, this.#shop.limit);
  }

  #render() {
    const { tiles, view, height, quality, limit } = this.#shop;
    const judged = tiles.map(tile => ({ tile, verdict: this.#judge(tile) }));
    const best = bestBuys(judged);
    const entries = judged.map(entry => ({ ...entry, rank: best.indexOf(entry) + 1 || null }));
    this.#best = best.map(({ tile }) => tileKey(tile));
    byId('guide').hidden = entries.length > 0;
    byId('legend').hidden = !entries.length;
    const hints = [
      quality && quality !== 'red' && t.hint(qualityName(quality)),
      limit && t.limitHint(limit.count, money(limit.over)),
    ].filter(Boolean);
    byId('hint').hidden = !hints.length;
    byId('hint').textContent = hints.join(' ');
    // Полоска «это сейчас на экране» нужна, только когда лавка не помещается в игре целиком.
    const isPartial = this.#isOpen && view && height > view.rows;
    this.#board.render(entries, isPartial ? view : null, height);
    this.#board.focus = this.#focus;
    this.#lists.render(entries);
    const focused = entries.find(({ tile }) => tileKey(tile) === this.#focus);
    renderDetail(focused);
    this.#mini.update({ entry: focused, best });
  }

  /** Первое нажатие начинает запись, второе останавливает и сохраняет. */
  async #record() {
    if (this.#recording) {
      this.#recording.abort();
      return;
    }
    const button = byId('record');
    this.#recording = new AbortController();
    this.#recording.signal.addEventListener('abort', () => {
      button.disabled = true;
      this.#showRecord(() => t.button.saving);
    });
    try {
      const onProgress = left => this.#showRecord(() => t.button.stopRecord(left));
      await recordSession(this.#session, { onProgress, stop: this.#recording.signal });
      this.#say(() => t.status.recordSaved);
    } catch (error) {
      this.#say(() => t.status.recordFailed(error.message), 'error');
    }
    this.#recording = null;
    this.#showRecord(() => t.button.record(SECONDS));
    button.disabled = false;
  }
}

async function loadJson(name) {
  const response = await fetch(`data/${name}.json`);
  if (!response.ok) throw new Error(`${name}.json`);
  return response.json();
}

/** Полоска громкости: от −80 дБ до полной. */
function showLevel(peak) {
  const share = (20 * Math.log10(Math.max(peak, 1e-4)) + 80) / 80;
  byId('meter').style.transform = `scaleX(${Math.min(1, Math.max(0, share))})`;
}

function explain(error) {
  if (error instanceof NoSoundError) return t.status.noSound;
  if (error.name === 'NotAllowedError') return t.status.cancelled;
  return t.status.connectFailed(error.message);
}

const app = new App();
app.load().catch(error => app.fail(error));
