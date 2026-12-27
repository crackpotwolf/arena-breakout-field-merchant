import { t } from '../i18n/index.js';
import { settings } from '../settings.js';
import { byId } from './dom.js';
import { labelButton, setIcon } from './icons.js';

const KEY = 'signal'; // прежний ключ 'chime' не читаем: тогда сигнал был включён сразу
/** Тихо и коротко: мы слышим тот же звук системы, и сигнал не должен заглушить следующий ящик. */
const VOLUME = 0.03;
const LENGTH = 0.14;
const NOTES = [{ at: 0, hertz: 660 }, { at: 0.08, hertz: 880 }];

/** Тихий сигнал о выгодном ящике и кнопка, которая его включает. */
export class Chime {
  #button = byId('chime');
  #context = null;

  constructor() {
    this.#button.addEventListener('click', () => {
      settings.set(KEY, this.isOn ? 'off' : 'on');
      this.relabel();
      this.play();
    });
  }

  /** Пока игрок сам не включит, молчим. */
  get isOn() { return settings.get(KEY) === 'on'; }

  relabel() {
    setIcon(this.#button, this.isOn ? 'bell' : 'bellOff');
    labelButton(this.#button, this.isOn ? t.page.chimeOff : t.page.chimeOn);
  }

  play() {
    if (!this.isOn) return;
    const context = this.#context ??= new AudioContext();
    context.resume();
    for (const { at, hertz } of NOTES) {
      const start = context.currentTime + at;
      const tone = new OscillatorNode(context, { frequency: hertz });
      const volume = new GainNode(context, { gain: 0 });
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(VOLUME, start + 0.01);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + LENGTH);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + LENGTH + 0.02);
    }
  }
}
