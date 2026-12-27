import { settings } from '../settings.js';
import en from './en.js';
import ru from './ru.js';

const LANGUAGES = { ru, en };
/** С этими языками браузера показываем русскую страницу, с остальными — английскую. */
const READ_RUSSIAN = ['ru', 'be', 'kk', 'uk'];

const guess = () => (READ_RUSSIAN.includes(navigator.language.slice(0, 2)) ? 'ru' : 'en');

let language = settings.get('language') in LANGUAGES ? settings.get('language') : guess();

/** Надписи на выбранном языке. */
export let t = LANGUAGES[language];

export function switchLanguage() {
  language = language === 'ru' ? 'en' : 'ru';
  t = LANGUAGES[language];
  settings.set('language', language);
}

/** Переводит неподвижные надписи: data-t — текст, data-t-title и data-t-label — подсказка и имя. */
export function translatePage() {
  document.documentElement.lang = language;
  document.title = t.page.title;
  document.querySelector('meta[name="description"]').content = t.page.description;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t.page[node.dataset.t];
  for (const node of document.querySelectorAll('[data-t-title]')) node.title = t.page[node.dataset.tTitle];
  for (const node of document.querySelectorAll('[data-t-label]')) node.setAttribute('aria-label', t.page[node.dataset.tLabel]);
}
