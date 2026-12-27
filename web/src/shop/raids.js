/** Режимы от самого слабого к самому сложному. */
const BY_DIFFICULTY = ['Normal', 'Lockdown', 'Forbidden', 'Infected', 'Deep Infected'];

const difficulty = ({ mode }) => {
  const place = BY_DIFFICULTY.indexOf(mode);
  return place < 0 ? BY_DIFFICULTY.length : place; // новый режим, которого мы ещё не знаем, — в конец
};

/** Рейды по картам: карта → рейды от слабого к сложному. */
export function raidsByMap(raids) {
  const maps = new Map();
  for (const raid of [...raids].sort((a, b) => difficulty(a) - difficulty(b))) {
    if (!maps.has(raid.map)) maps.set(raid.map, []);
    maps.get(raid.map).push(raid);
  }
  return maps;
}

/** Рейд на другой карте: тот же режим, а если его там нет — самый близкий по сложности. */
export function closestRaid(raids, wanted) {
  if (!wanted) return raids[0];
  const distance = raid => Math.abs(difficulty(raid) - difficulty(wanted));
  return raids.reduce((best, raid) => (distance(raid) < distance(best) ? raid : best));
}
