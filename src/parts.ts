// Pieces shared by the desktop panel and the phone screens.
import { RANKED, SECTORS, type Company, type Person, type Seat } from './data.ts';
import { el, isPhone } from './dom.ts';
import { graph } from './graph.ts';
import { choose, goBack, goHome } from './state.ts';

export type Content = Array<Node | string | null | false>;

export const listed = (c: Company) => {
  if (graph.list === 'top') return `#${c.valueRank} by market value`;
  return c.fortuneRank && graph.list !== 'sp' ? `Fortune #${c.fortuneRank}` : '';
};
/** The same with its date, for a company's own page */
export const listedWhen = (c: Company) => {
  if (graph.list === 'top') return `#${c.valueRank} by market value on ${RANKED.value}`;
  return c.fortuneRank && graph.list !== 'sp' ? `#${c.fortuneRank} in the ${RANKED.fortune} Fortune 500` : '';
};
export const joinParts = (...parts: string[]) => parts.filter(Boolean).join(' · ');
/** Some filings give titles in capitals */
export const jobTitle = (s: Seat) =>
  s.title.replace(/[A-Z]{4,}/g, (word) => word[0] + word.slice(1).toLowerCase()) ||
  (s.executive ? 'Executive' : '');
export const role = (s: Seat) =>
  joinParts(
    jobTitle(s),
    s.leaving ? 'Leaving soon' : '',
    s.notInVote ? 'From filings, not vote results' : '',
    s.unconfirmed ? 'From an older or unconfirmed list' : '',
  );

export const list = (items: Array<Node | Node[]>) =>
  el('ul', { class: 'list' }, ...items.map((item) => el('li', {}, ...[item].flat())));
export const button = (text: string, on: () => void, attributes = {}) =>
  el('button', { class: 'btn', on, ...attributes }, text);
export const backLink = (text = 'Overview', on = () => goHome()) =>
  isPhone.matches
    ? el('button', { class: 'back', on: goBack }, 'Back')
    : el('button', { class: 'back', on }, text);
export const heading = (text: string) => el('h2', { tabindex: -1 }, text);

/** The companies each name in the panel stands for, so pointing at it can show them on the map */
export const places = new WeakMap<Element, Company[]>();
export function placed<T extends Element>(node: T, companies: Company[]): T {
  places.set(node, companies);
  return node;
}
export const boardsOf = (p: Person) => p.seats.map((s) => s.company);

export function companyRow(
  c: Company,
  detail = joinParts(c.ticker, listed(c), SECTORS[c.sector]),
  count?: number,
) {
  return placed(
    el(
      'button',
      { class: 'row', on: () => choose(c) },
      el('i', { class: 'dot', sector: c.sector }),
      el('span', {}, c.name, el('small', {}, detail)),
      count === undefined ? null : el('em', {}, String(count)),
    ),
    [c],
  );
}
