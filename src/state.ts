// What the page is showing. The address after # names the view, so every view can be linked to.
import type { Boards, Company, Person } from './data.ts';
import { graph, NONE, type Routes } from './graph.ts';

export type View =
  | { type: 'home' }
  | { type: 'company'; company: Company }
  | { type: 'person'; person: Person }
  | { type: 'ripple'; company: Company; degrees: Map<Company, number>; step: number }
  | { type: 'connect'; from: Company | null }
  | {
      type: 'path';
      from: Company;
      to: Company;
      index: number;
      routes: Routes | null;
      route: Company[] | null;
    };

export const state = {
  boards: null as unknown as Boards,
  view: { type: 'home' } as View,
  /** The highlighted sector or group */
  group: NONE,
  tab: 'companies' as 'companies' | 'people',
};

export const companyKey = (c: Company) => (c.ticker || c.name).toLowerCase().replace(/[^a-z0-9]/g, '');
export const companyHash = (c: Company) => 'c-' + companyKey(c);
export const rippleHash = (c: Company) => 'ripple-' + companyKey(c);
export const personHash = (p: Person) => 'p-' + p.id;
export const pathHash = (a: Company, b: Company, route = 0) =>
  `path-${companyKey(a)}-${companyKey(b)}` + (route ? `-${route + 1}` : '');

export function go(hash: string) {
  if (location.hash.slice(1) === hash) dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}
export function goHome(group = state.group) {
  state.group = group;
  go('');
}

/** While two companies are being picked, choosing one fills the next empty box instead of opening it */
export function choose(c: Company) {
  const { view } = state;
  if (view.type !== 'connect') go(companyHash(c));
  else if (!view.from) go('connect-' + companyKey(c));
  else if (view.from !== c) go(pathHash(view.from, c));
}
export function connectRandomPair() {
  const pool = [...graph.main];
  const pick = () => pool[Math.floor(Math.random() * pool.length)];
  const a = pick();
  let b = pick();
  while (b === a) b = pick();
  go(pathHash(a, b));
}
