import { clock } from '../clock.js';
import { ShopWatcher } from './shop-watcher.js';

const FRAME_EVERY = 65; // мс: 15 кадров в секунду хватает
const SHOT_EVERY = 300;

let watcher = null;
let shootUntil = 0; // до этого времени сохраняем снимки для записи

const report = message => self.postMessage(message);

async function watch(frames) {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let nextFrame = 0;
  let nextShot = 0;
  for await (const frame of frames) {
    const time = clock();
    if (time < nextFrame) {
      frame.close();
      continue;
    }
    nextFrame = time + FRAME_EVERY;

    const region = watcher.regionFor(frame.displayWidth, frame.displayHeight);
    const { x, y, width, height } = region;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.drawImage(frame, x, y, width, height, 0, 0, width, height);
    frame.close();

    if (time < shootUntil && time >= nextShot) {
      nextShot = time + SHOT_EVERY;
      report({ type: 'shot', time, image: await canvas.convertToBlob({ type: 'image/png' }) });
    }
    try {
      const news = watcher.look(context.getImageData(0, 0, width, height), region, time);
      if (news) report({ type: 'look', time, ...news });
    } catch (error) {
      report({ type: 'problem', text: error.stack ?? String(error) });
    }
  }
  report({ type: 'ended' });
}

const commands = {
  start({ frames, samples }) {
    watcher = new ShopWatcher(samples);
    watch(frames);
  },
  mark({ key, sound }) {
    watcher.mark(key, sound);
    report({ type: 'map', map: watcher.snapshot });
  },
  reset() {
    watcher.reset();
    report({ type: 'map', map: watcher.snapshot });
  },
  shoot({ duration }) { shootUntil = clock() + duration; },
};

self.onmessage = ({ data: { command, ...options } }) => commands[command](options);
