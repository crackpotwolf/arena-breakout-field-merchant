import { INPUT_RATE } from '../audio/sound-detector.js';
import { clock } from '../clock.js';
import { SoundMatcher } from './sound-matcher.js';

const url = path => new URL(path, import.meta.url);

/**
 * Чей звук слушаем: 'window' — только игры, тогда разговоры в Discord и музыка не мешают;
 * 'system' — всего компьютера. Второй нужен, если Chrome не отдаёт звук одного окна.
 */
const displayOptions = audioSource => ({
  video: { displaySurface: 'window', frameRate: { ideal: 30, max: 30 } },
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false, restrictOwnAudio: true },
  systemAudio: 'include',
  windowAudio: audioSource,
  audioSelection: 'preferred', // просим Chrome сразу включить звук
  selfBrowserSurface: 'exclude',
});

export const isSupported = () => Boolean(navigator.mediaDevices?.getDisplayMedia) && 'MediaStreamTrackProcessor' in globalThis;

/**
 * Подключение к игре: показ окна, звук и два фоновых потока.
 *
 * События:
 *   look   { open, hover, map? } — разобран кадр
 *   map    { map } — карта изменилась по нашей команде
 *   sound  { sound, key } — услышан ящик; key — какой он, или null
 *   level  { peak } — громкость
 *   shot   { time, image } — снимок для записи
 *   failed { text } — фоновый поток не загрузился или упал
 *   ended  — игра закрыта или показ остановлен
 */
export class GameSession extends EventTarget {
  #stream;
  #audioContext;
  #ears;
  #eyes;
  #matcher = new SoundMatcher();
  #active = true;

  /** Спрашивает у пользователя окно игры. Без звука работать нельзя, поэтому бросает ошибку. */
  static async connect({ sounds, vision }, audioSource) {
    const stream = await navigator.mediaDevices.getDisplayMedia(displayOptions(audioSource));
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach(track => track.stop());
      throw new NoSoundError();
    }
    const session = new GameSession(stream);
    try {
      await session.#listen(sounds);
      session.#watch(vision);
    } catch (error) {
      session.close(); // не оставляем показ окна включённым
      throw error;
    }
    return session;
  }

  constructor(stream) {
    super();
    this.#stream = stream;
  }

  get stream() { return this.#stream; }

  mark(key, { id, score, second }) { this.#eyes.postMessage({ command: 'mark', key, sound: { id, score, second } }); }
  reset() { this.#eyes.postMessage({ command: 'reset' }); }
  shoot(duration) { this.#eyes.postMessage({ command: 'shoot', duration }); }

  close() {
    this.#active = false;
    this.#stream.getTracks().forEach(track => track.stop());
    this.#ears?.terminate();
    this.#eyes?.terminate();
    this.#audioContext?.close();
  }

  async #listen(sounds) {
    const [track] = this.#stream.getAudioTracks();
    const context = new AudioContext({ sampleRate: INPUT_RATE });
    this.#audioContext = context;
    await context.resume();
    await context.audioWorklet.addModule(url('../audio/capture.worklet.js'));
    const capture = new AudioWorkletNode(context, 'capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.#ears = this.#startWorker('../audio/sound.worker.js');

    const { port1, port2 } = new MessageChannel();
    this.#ears.postMessage({ sounds, port: port1 }, [port1]);
    capture.port.postMessage({ port: port2 }, [port2]);
    this.#ears.onmessage = ({ data: hit }) => {
      if (hit.kind === 'pickup') this.#matcher.hear({ ...hit, time: clock() - (context.currentTime - hit.at) * 1000 });
    };
    // Приходит вместе со звуком, поэтому работает и в свёрнутом окне, где таймеры замедлены.
    capture.port.onmessage = ({ data: { peak } }) => {
      this.#emit('level', { peak });
      for (const match of this.#matcher.settle(clock())) this.#emit('sound', match);
    };
    context.createMediaStreamSource(new MediaStream([track])).connect(capture);
    track.addEventListener('ended', () => this.#emit('ended'));
  }

  #watch(samples) {
    const [track] = this.#stream.getVideoTracks();
    const { readable } = new MediaStreamTrackProcessor({ track, maxBufferSize: 2 });
    this.#eyes = this.#startWorker('../vision/vision.worker.js');
    this.#eyes.onmessage = ({ data: { type, ...detail } }) => {
      if (type === 'look') this.#matcher.see(detail);
      if (type === 'problem') console.error(detail.text);
      else this.#emit(type, detail);
    };
    this.#eyes.postMessage({ command: 'start', frames: readable, samples }, [readable]);
  }

  #startWorker(path) {
    const worker = new Worker(url(path), { type: 'module' });
    worker.onerror = ({ message }) => this.#emit('failed', { text: message ?? path });
    return worker;
  }

  #emit(type, detail) {
    if (this.#active) this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

export class NoSoundError extends Error {}
