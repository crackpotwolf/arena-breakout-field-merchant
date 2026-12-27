import { clock } from '../clock.js';

const SECONDS = 90;
const FORMAT = { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 25e6, audioBitsPerSecond: 256e3 };

/** Записывать умеет только локальный сервер: он складывает файлы в папку «записи». */
export const canRecord = () => location.hostname === 'localhost';

/**
 * Записывает игру для настройки: видео со звуком, снимки лавки и решения программы.
 * @param onProgress получает число оставшихся секунд
 * @param stop AbortSignal: остановить раньше и сохранить то, что есть
 */
export async function recordSession(session, { onProgress, stop }) {
  const id = Date.now();
  const start = clock();
  const sinceStart = time => Math.round(time - start);
  const log = [];
  const shots = [];
  const listening = new AbortController();
  const on = (type, handle) => session.addEventListener(type, ({ detail }) => handle(detail), { signal: listening.signal });
  on('look', ({ time, open, hover }) => log.push({ t: sinceStart(time), open, hover }));
  on('sound', ({ sound, key }) => log.push({ t: sinceStart(sound.time), sound, key }));
  on('shot', shot => shots.push(shot));

  const chunks = [];
  const recorder = new MediaRecorder(session.stream, FORMAT);
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const stopped = new Promise(resolve => { recorder.onstop = resolve; });
  session.shoot(SECONDS * 1000);
  recorder.start(1000);
  for (let left = SECONDS; left > 0 && recorder.state === 'recording' && !stop.aborted; left--) {
    onProgress(left);
    await second(stop);
  }
  session.shoot(0);
  if (recorder.state === 'recording') recorder.stop();
  await stopped;
  listening.abort();

  await save(`${id}.webm`, new Blob(chunks));
  for (const { time, image } of shots) await save(`${id}-${String(sinceStart(time)).padStart(5, '0')}.png`, image);
  await save(`${id}.json`, JSON.stringify(log));
}

/** Ждёт секунду или сразу заканчивает, если запись остановили. */
function second(stop) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 1000);
    stop.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

async function save(name, body) {
  const response = await fetch(`/recordings/${name}`, { method: 'POST', body });
  if (!response.ok) throw new Error(`сервер ответил ${response.status}`);
}
