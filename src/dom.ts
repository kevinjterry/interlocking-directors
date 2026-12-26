// Small helpers for building the page.
type Child = Node | string | null | undefined | false;
type Attributes = { on?: () => void; sector?: number } & Record<string, unknown>;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Make an element. `on` is its click handler and `sector` sets its colour. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  { on, sector, ...attributes }: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (on) node.addEventListener('click', on);
  if (sector !== undefined) node.style.setProperty('--c', `var(--s${sector})`);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}
export const externalLink = (href: string, text: string) =>
  el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

export const number = (n: number) => n.toLocaleString('en-US');
export const plural = (n: number, one: string, many = one + 's') => `${number(n)} ${n === 1 ? one : many}`;
export const percent = (part: number, whole: number) => Math.round((100 * part) / whole) + '%';
/** Lower case without accents, for matching */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
export const listNames = (names: string[]) => new Intl.ListFormat('en-US').format(names);
export const longDate = (day: string) =>
  new Date(day + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
/** Notes on when a source was read, with dates spelled out */
export const readable = (note: string) =>
  note.replace('live page', 'company web page').replace(/\d{4}-\d{2}-\d{2}/g, (day) =>
    new Date(day + 'T12:00').toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
  );

/** On phones the whole page scrolls, with the map held at the top. On larger screens only the panel does. */
export const pageScrolls = () => getComputedStyle(document.body).display === 'block';
/** Phones get their own screens, built around one company at a time instead of the whole map */
export const isPhone = matchMedia('(max-width: 599px)');
