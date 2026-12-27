const BLOCK = 2048;
const LEVEL_EVERY = 32;

/** Собирает звук игры в блоки моно и передаёт их распознавателю, а странице — громкость. */
class CaptureProcessor extends AudioWorkletProcessor {
  #block = new Float32Array(BLOCK);
  #used = 0;
  #time = 0;
  #target = null;
  #peak = 0;
  #calls = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }) => { this.#target = data.port; };
  }

  process([channels]) {
    // Тишина тоже идёт в поток, иначе собьётся счёт времени.
    const length = channels[0]?.length ?? 128;
    for (let i = 0; i < length; i++) {
      let value = 0;
      for (const channel of channels) value += channel[i];
      this.#push(channels.length ? value / channels.length : 0, i);
    }
    if (++this.#calls % LEVEL_EVERY === 0) {
      this.port.postMessage({ peak: this.#peak });
      this.#peak = 0;
    }
    return true;
  }

  #push(value, index) {
    this.#peak = Math.max(this.#peak, Math.abs(value));
    if (this.#used === 0) this.#time = currentTime + index / sampleRate;
    this.#block[this.#used++] = value;
    if (this.#used < BLOCK) return;
    this.#target?.postMessage({ samples: this.#block, time: this.#time }, [this.#block.buffer]);
    this.#block = new Float32Array(BLOCK);
    this.#used = 0;
  }
}

registerProcessor('capture', CaptureProcessor);
