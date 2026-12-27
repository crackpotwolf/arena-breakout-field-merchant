import { t } from '../i18n/index.js';
import { settings } from '../settings.js';
import { byId } from './dom.js';
import { labelButton, setIcon } from './icons.js';

const root = document.documentElement;
const isLight = () => root.dataset.theme === 'light';

/** Кнопка темы. Первую тему ставит короткий код в index.html, чтобы страница не мигала. */
export function bindThemeButton(onChange) {
  byId('theme').addEventListener('click', () => {
    root.dataset.theme = isLight() ? 'dark' : 'light';
    settings.set('theme', root.dataset.theme);
    labelThemeButton();
    onChange();
  });
}

export function labelThemeButton() {
  setIcon(byId('theme'), 'theme');
  labelButton(byId('theme'), isLight() ? t.page.darkTheme : t.page.lightTheme);
}
