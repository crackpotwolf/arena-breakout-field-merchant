const BEFORE = 550; // мс: курсор уже был на ящике до звука
const AFTER = 180;
const AT_ONCE = 150; // курсор на ящике в сам момент звука
const SETTLE = 220; // ждём, чтобы увидеть и кадры сразу после звука
const MEMORY = 60; // кадров

/** Решает, какому ящику принадлежит услышанный звук: тому, который был под курсором. */
export class SoundMatcher {
  #looks = [];
  #waiting = [];
  #lastSound = -Infinity; // время предыдущего звука

  see({ time, hover }) {
    this.#looks.push({ time, hover });
    if (this.#looks.length > MEMORY) this.#looks.shift();
  }

  hear(sound) { this.#waiting.push(sound); }

  /** Звуки, для которых уже видны все нужные кадры: [{ sound, key }]. */
  settle(now) {
    const ready = this.#waiting.filter(({ time }) => now - time > SETTLE);
    if (ready.length) this.#waiting = this.#waiting.filter(sound => !ready.includes(sound));
    return ready.map(sound => {
      const key = this.#tileAt(sound.time);
      this.#lastSound = sound.time;
      return { sound, key };
    });
  }

  /**
   * Ящик, который был под курсором. Если мышь быстро пронеслась с одного на другой и в сам
   * момент звука курсора не видно, не гадаем: неверная отметка хуже пропущенной.
   */
  #tileAt(time) {
    const winner = this.#vote(time, AFTER);
    const before = this.#vote(time, 0);
    const isSeen = this.#looks.some(look => look.hover && look.time <= time && look.time > time - AT_ONCE);
    return before && before !== winner && !isSeen ? null : winner;
  }

  /**
   * Каждый кадр голосует за свой ящик; чем ближе к звуку, тем весомее голос. Кадры до предыдущего
   * звука не в счёт: тогда игрок держал прошлый ящик.
   */
  #vote(time, after) {
    const votes = new Map();
    const from = Math.max(time - BEFORE, this.#lastSound);
    for (const look of this.#looks) {
      if (!look.hover || look.time < from || look.time > time + after) continue;
      const weight = 1 / (1 + Math.abs(look.time - time) / 120);
      votes.set(look.hover, (votes.get(look.hover) ?? 0) + weight);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
}
