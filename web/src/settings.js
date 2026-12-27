/** Память браузера. В закрытом режиме её может не быть, тогда выбор живёт до закрытия страницы. */
const local = new Map();

export const settings = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return local.get(key) ?? null; }
  },
  set(key, value) {
    local.set(key, value);
    try { localStorage.setItem(key, value); } catch { /* останется в local */ }
  },
};
