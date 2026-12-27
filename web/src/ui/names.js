import { t } from '../i18n/index.js';

export const mapName = map => t.maps[map] ?? map;
export const modeName = mode => t.modes[mode] ?? mode;
export const typeLabel = ({ type }) => t.types[type] ?? type ?? '';
export const typeName = tile => typeLabel(tile) || t.tile.cargo;
export const placeName = ({ x, y }) => t.tile.place(y + 1, x + 1);
export const sizeName = ({ cols, rows }) => `${cols}×${rows}`;
export const qualityName = quality => t.qualities[quality] ?? quality;
