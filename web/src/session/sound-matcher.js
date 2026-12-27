const BEFORE = 550; // мс: курсор уже был на ящике до звука
const AFTER = 180;
const SETTLE = 220; // ждём, чтобы увидеть и кадры сразу после звука
const MEMORY = 60; // кадров

/** Решает, какому ящику принадлежит услышанный звук: тому, который был под курсором. */
export class SoundMatcher {
  #looks = [];
  #waiting = [];

  see({ time, hover }) {
    this.#looks.push({ time, hover });
    if (this.#looks.length > MEMORY) this.#looks.shift();
  }

  hear(sound) { this.#waiting.push(sound); }

  /** Звуки, для которых уже видны все нужные кадры: [{ sound, key }]. */
  settle(now) {
    const ready = this.#waiting.filter(({ time }) => now - time > SETTLE);
    if (ready.length) this.#waiting = this.#waiting.filter(sound => !ready.includes(sound));
    return ready.map(sound => ({ sound, key: this.#tileAt(sound.time) }));
  }

  /** Каждый кадр голосует за свой ящик; чем ближе к звуку, тем весомее голос. */
  #tileAt(time) {
    const votes = new Map();
    for (const look of this.#looks) {
      if (!look.hover || look.time < time - BEFORE || look.time > time + AFTER) continue;
      const weight = 1 / (1 + Math.abs(look.time - time) / 120);
      votes.set(look.hover, (votes.get(look.hover) ?? 0) + weight);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
}
