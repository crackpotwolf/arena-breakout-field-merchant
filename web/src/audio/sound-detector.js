import { FFT } from './fft.js';
import { HalfRate } from './half-rate.js';

export const INPUT_RATE = 48000;
const RATE = INPUT_RATE / 2;

const BLOCK = 16384;
const HOP = 4096;
const TEMPLATE_LENGTH = Math.round(0.32 * RATE);
/** Ищем в самом конце блока, где эталон ещё помещается целиком: так ответ приходит раньше. */
const FIRST_LAG = BLOCK - TEMPLATE_LENGTH - HOP;

const LOW_BIN = Math.floor(120 * BLOCK / RATE);
const HIGH_BIN = Math.floor(10000 * BLOCK / RATE);
const NOISE_BLOCKS = 8;
/**
 * Во сколько раз шум прямо сейчас важнее фона за последние секунды. Голос и стрельба громкие
 * и короткие: без этого они заглушали ящики.
 */
const SUDDEN_NOISE = 4;

const THRESHOLD = 0.33;
const MERGE_SECONDS = 0.09;
/** Столько секунд после звука слабые и тихие совпадения считаем его хвостом. */
const TAIL_SECONDS = 0.5;

/** Полосы шириной около 1/12 октавы: в них измеряем шум. */
const BANDS = (() => {
  const bands = [];
  for (let from = LOW_BIN; from < HIGH_BIN;) {
    const to = Math.min(HIGH_BIN, Math.max(from + 4, Math.round(from * 1.06)));
    bands.push({ from, to });
    from = to;
  }
  return bands;
})();

/**
 * Ищет звуки ящиков в непрерывном потоке.
 *
 * Игра проигрывает одни и те же записи, поэтому сравниваем саму форму волны:
 * считаем нормированную корреляцию каждого эталона с потоком. Перед сравнением
 * поток и эталон одинаково «выбеливаются» по текущему шуму — частоты, где шумно,
 * почти не участвуют. Так тихий щелчок слышен на фоне ветра и шагов.
 */
export class SoundDetector {
  #fft = new FFT(BLOCK);
  #templates;
  // Рабочие массивы создаются один раз, чтобы не нагружать сборщик мусора.
  #re = new Float64Array(BLOCK);
  #im = new Float64Array(BLOCK);
  #whiteRe = new Float64Array(BLOCK);
  #whiteIm = new Float64Array(BLOCK);
  #energy = new Float64Array(BLOCK + 1);
  #weight = new Float64Array(HIGH_BIN);

  /** @param sounds [{ id, kind: 'pickup' | 'drop', wave: Float32Array }], частота INPUT_RATE */
  constructor(sounds) {
    this.#templates = sounds.map(sound => this.#prepare(sound));
    this.reset();
  }

  reset() {
    this.halfRate = new HalfRate();
    this.buffer = new Float32Array(BLOCK * 2);
    this.used = 0;
    this.position = 0; // номер первого отсчёта буфера
    this.noise = [];
    this.candidates = [];
    this.last = null;
  }

  /**
   * Принимает очередной кусок звука и возвращает найденное:
   * [{ time, id, kind, score, second }], time — секунды от начала потока.
   */
  push(input) {
    const samples = this.halfRate.run(input);
    const hits = [];
    for (let from = 0; from < samples.length;) {
      const count = Math.min(samples.length - from, this.buffer.length - this.used);
      this.buffer.set(samples.subarray(from, from + count), this.used);
      this.used += count;
      from += count;
      while (this.used >= BLOCK) {
        hits.push(...this.#analyse());
        this.buffer.copyWithin(0, HOP, this.used);
        this.used -= HOP;
        this.position += HOP;
      }
    }
    return hits;
  }

  #prepare({ id, kind, wave }) {
    const padded = new Float32Array(wave.length + 128);
    padded.set(wave);
    const { start, sound } = trimSilence(new HalfRate().run(padded));
    const re = new Float64Array(BLOCK);
    const im = new Float64Array(BLOCK);
    re.set(sound);
    this.#fft.run(re, im);
    return { id, kind, lead: start / RATE, length: sound.length, re: re.slice(0, HIGH_BIN), im: im.slice(0, HIGH_BIN) };
  }

  #analyse() {
    const re = this.#re;
    const im = this.#im;
    re.set(this.buffer.subarray(0, BLOCK));
    im.fill(0);
    this.#fft.run(re, im);
    this.#updateWeight();
    this.#updateEnergy();

    const templates = this.#templates;
    for (let t = 0; t < templates.length; t += 2) this.#correlate(templates[t], templates[t + 1]);
    return this.#release((this.position + FIRST_LAG + HOP) / RATE - MERGE_SECONDS);
  }

  /** Вес частоты обратен шуму на ней: нижние 30% уровней за последние секунды плюс то, что звучит сейчас. */
  #updateWeight() {
    const re = this.#re;
    const im = this.#im;
    this.noise.push(BANDS.map(({ from, to }) => {
      let sum = 0;
      for (let k = from; k < to; k++) sum += re[k] * re[k] + im[k] * im[k];
      return sum / (to - from);
    }));
    if (this.noise.length > NOISE_BLOCKS) this.noise.shift();

    BANDS.forEach(({ from, to }, band) => {
      const levels = this.noise.map(block => block[band]);
      const now = levels.at(-1);
      const floor = levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.3)] + SUDDEN_NOISE * now;
      // Добавка не даёт пустым частотам получить бесконечный вес.
      this.#weight.fill(1 / (floor + 1e-6), from, to);
    });
  }

  /** Накопленная энергия выбеленного потока: по ней считаем громкость любого отрезка. */
  #updateEnergy() {
    const re = this.#whiteRe.fill(0);
    const im = this.#whiteIm.fill(0);
    for (let k = LOW_BIN; k < HIGH_BIN; k++) {
      const gain = Math.sqrt(this.#weight[k]);
      re[k] = this.#re[k] * gain;
      im[k] = this.#im[k] * gain;
      re[BLOCK - k] = re[k];
      im[BLOCK - k] = -im[k];
    }
    this.#fft.run(re, im, true);
    const energy = this.#energy;
    for (let i = 0; i < BLOCK; i++) {
      const value = re[i] / BLOCK;
      energy[i + 1] = energy[i] + value * value;
    }
  }

  /** Корреляция с двумя эталонами за одно обратное преобразование: в re первый, в im второй. */
  #correlate(first, second) {
    const re = this.#whiteRe.fill(0);
    const im = this.#whiteIm.fill(0);
    const signalRe = this.#re;
    const signalIm = this.#im;
    const weight = this.#weight;
    let firstNorm = 0;
    let secondNorm = 0;
    for (let k = LOW_BIN; k < HIGH_BIN; k++) {
      const w = weight[k];
      const a = first.re[k];
      const b = first.im[k];
      const x1 = (signalRe[k] * a + signalIm[k] * b) * w;
      const y1 = (signalIm[k] * a - signalRe[k] * b) * w;
      firstNorm += (a * a + b * b) * w;
      let x2 = 0;
      let y2 = 0;
      if (second) {
        const c = second.re[k];
        const d = second.im[k];
        x2 = (signalRe[k] * c + signalIm[k] * d) * w;
        y2 = (signalIm[k] * c - signalRe[k] * d) * w;
        secondNorm += (c * c + d * d) * w;
      }
      re[k] = x1 - y2;
      im[k] = y1 + x2;
      re[BLOCK - k] = x1 + y2;
      im[BLOCK - k] = x2 - y1;
    }
    this.#fft.run(re, im, true);
    this.#collect(first, re, Math.sqrt(2 * firstNorm / BLOCK));
    if (second) this.#collect(second, im, Math.sqrt(2 * secondNorm / BLOCK));
  }

  /** Запоминает лучшее совпадение эталона в блоке, если оно выше порога. */
  #collect(template, correlation, norm) {
    const energy = this.#energy;
    const { length } = template;
    // Сравниваем квадраты: корень нужен только лучшему.
    let bestSquare = (THRESHOLD * BLOCK * norm) ** 2;
    let bestLag = -1;
    for (let lag = FIRST_LAG; lag < FIRST_LAG + HOP; lag++) {
      const value = correlation[lag];
      if (value <= 0) continue;
      const local = energy[lag + length] - energy[lag];
      if (value * value > bestSquare * local) {
        bestSquare = value * value / local;
        bestLag = lag;
      }
    }
    if (bestLag < 0) return;
    const local = Math.sqrt(energy[bestLag + length] - energy[bestLag]);
    this.candidates.push({
      id: template.id,
      kind: template.kind,
      score: correlation[bestLag] / BLOCK / (local * norm + 1e-9),
      level: local / Math.sqrt(length),
      time: (this.position + bestLag) / RATE - template.lead,
    });
  }

  /** Объединяет близкие по времени совпадения и отдаёт те, что уже не изменятся. */
  #release(until) {
    const strongest = this.candidates.sort((a, b) => b.score - a.score);
    const hits = [];
    const waiting = [];
    for (const candidate of strongest) {
      const owner = hits.find(hit => Math.abs(hit.time - candidate.time) <= MERGE_SECONDS);
      if (!owner) hits.push({ ...candidate, second: null });
      else if (!owner.second && candidate.id !== owner.id) {
        owner.second = { id: candidate.id, kind: candidate.kind, score: candidate.score };
      }
      if ((owner ?? candidate).time > until) waiting.push(candidate);
    }
    this.candidates = waiting;
    return hits.filter(hit => hit.time <= until).sort((a, b) => a.time - b.time).filter(hit => {
      if (this.#isTail(hit)) return false;
      this.last = hit;
      return true;
    });
  }

  #isTail(hit) {
    const { last } = this;
    return last !== null && hit.time - last.time < TAIL_SECONDS
      && hit.score < last.score * 0.72 && hit.level < last.level * 0.35;
  }
}

/** Отрезает тишину по краям и слишком длинный конец. */
function trimSilence(wave) {
  const peak = wave.reduce((highest, value) => Math.max(highest, Math.abs(value)), 0);
  const loud = value => Math.abs(value) >= peak * 0.02;
  const start = Math.max(0, wave.findIndex(loud) - 24);
  const end = wave.findLastIndex(loud) + 1;
  return { start, sound: wave.slice(start, Math.min(end, start + TEMPLATE_LENGTH)) };
}
