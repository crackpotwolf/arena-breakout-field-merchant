export const byId = id => document.getElementById(id);

/** Создаёт элемент: свойства, data-атрибуты в dataset, остальное — содержимое. */
export function element(tag, { dataset, ...properties } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  for (const [name, value] of Object.entries(dataset ?? {})) {
    if (value !== undefined && value !== null && value !== false) node.dataset[name] = value === true ? '' : value;
  }
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
}

export const itemImage = item => element('img', { src: new URL(`../../assets/items/${item.id}.png`, import.meta.url).href, alt: '' });
