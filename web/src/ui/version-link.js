import { t } from '../i18n/index.js';
import { byId } from './dom.js';

let current = null;

/** Узнаёт номер версии. Файл version.json создаётся при публикации; без него номер не показываем. */
export async function loadVersion() {
  try {
    const response = await fetch('version.json', { cache: 'no-store' });
    if (response.ok) current = await response.json();
  } catch { /* не страшно: просто не покажем номер */ }
  labelVersion();
}

export function labelVersion() {
  const link = byId('version');
  link.hidden = !current;
  if (!current) return;
  const date = new Date(`${current.date}T12:00`).toLocaleDateString(t.locale);
  link.textContent = t.page.version(current.version, date);
  link.title = t.page.changes;
}
