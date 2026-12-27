import { INPUT_RATE } from './sound-detector.js';

/** Загружает эталонные звуки ящиков: [{ id, kind, wave }]. */
export function loadSounds(list, folder) {
  const decoder = new OfflineAudioContext(1, 1, INPUT_RATE);
  const load = async (id, kind, file) => {
    const response = await fetch(`${folder}/${file}`);
    if (!response.ok) throw new Error(`нет звука ${file}`);
    return { id, kind, wave: toMono(await decoder.decodeAudioData(await response.arrayBuffer())) };
  };
  return Promise.all(list.flatMap(({ id, pickup, drop }) => [load(id, 'pickup', pickup), load(id, 'drop', drop)]));
}

function toMono(audio) {
  const wave = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < wave.length; i++) wave[i] += data[i] / audio.numberOfChannels;
  }
  return wave;
}
