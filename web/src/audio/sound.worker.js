import { SoundDetector } from './sound-detector.js';

/** Слушает поток из порта и сообщает о найденных звуках. at — время по часам аудиосистемы. */
self.onmessage = ({ data: { sounds, port } }) => {
  const detector = new SoundDetector(sounds);
  let start = null;
  port.onmessage = ({ data: { samples, time } }) => {
    start ??= time;
    for (const hit of detector.push(samples)) self.postMessage({ ...hit, at: start + hit.time });
  };
};
