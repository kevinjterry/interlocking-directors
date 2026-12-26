// Search boxes: the one in the header and the two on the Connect view behave the same way.
import { SECTORS, type Company, type Person } from './data.ts';
import { el, fold } from './dom.ts';
import { graph } from './graph.ts';

export type Entry = { company: Company; person?: never } | { person: Person; company?: never };
interface Indexed {
  entry: Entry;
  name: string;
  words: string[];
  ticker: string;
  weight: number;
}
interface Options {
  allow: (entry: Entry) => boolean;
  take: (entry: Entry) => void;
  /** Text to return to when nothing is chosen */
  settled?: string;
}

let index: Indexed[] = [];
export function indexNames() {
  const add = (entry: Entry, name: string, ticker: string, weight: number): Indexed => ({
    entry,
    name: fold(name),
    words: fold(name).split(/[^a-z0-9&]+/),
    ticker: fold(ticker),
    weight,
  });
  index = [
    ...graph.companies.map((company) => add({ company }, company.name, company.ticker, company.links.size)),
    ...graph.people.map((person) => add({ person }, person.name, '', person.seats.length)),
  ];
}

function find(query: string, allow: Options['allow']): Entry[] {
  const text = fold(query.trim());
  if (!text) return [];
  const parts = text.split(/\s+/);
  const score = (x: Indexed) => {
    if (x.ticker === text) return 0;
    if (x.name.startsWith(text)) return 1;
    if (parts.every((part) => x.words.some((word) => word.startsWith(part)))) return 2;
    return x.name.includes(text) ? 3 : null;
  };
  return index
    .filter((x) => allow(x.entry))
    .map((x) => ({ x, score: score(x) }))
    .filter((r): r is { x: Indexed; score: number } => r.score !== null)
    .sort(
      (a, b) =>
        a.score - b.score ||
        Number(!!a.x.entry.person) - Number(!!b.x.entry.person) ||
        b.x.weight - a.x.weight ||
        a.x.name.localeCompare(b.x.name),
    )
    .slice(0, 9)
    .map((r) => r.x.entry);
}

export function searchBox(
  input: HTMLInputElement,
  hits: HTMLElement,
  { allow, take, settled = '' }: Options,
) {
  let found: Entry[] = [];
  let active = 0;

  const close = () => {
    hits.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  const pick = (entry: Entry) => {
    input.value = settled;
    found = [];
    close();
    input.blur();
    take(entry);
  };
  const show = () => {
    const typed = !!input.value.trim();
    hits.hidden = !typed;
    input.setAttribute('aria-expanded', String(typed));
    hits.replaceChildren(
      ...found.map((entry, i) => {
        const { company, person } = entry;
        const detail = company
          ? [company.ticker, SECTORS[company.sector]].filter(Boolean).join(' · ')
          : person.seats.map((s) => s.company.name).join(', ');
        const item = el(
          'li',
          { role: 'option', id: hits.id + i, 'aria-selected': i === active },
          (company ?? person).name,
          el('small', {}, detail),
        );
        item.addEventListener('pointerdown', (e) => e.preventDefault());
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => pick(entry));
        // iPhones close the keyboard, and with it this list, before the click arrives. So a tap counts as soon
        // as the finger lifts, unless it was scrolling the list.
        let start = 0;
        let tapping = false;
        item.addEventListener(
          'touchstart',
          (e) => {
            tapping = e.touches.length === 1;
            start = e.touches[0].clientY;
          },
          { passive: true },
        );
        item.addEventListener(
          'touchmove',
          (e) => {
            if (Math.abs(e.touches[0].clientY - start) > 10) tapping = false;
          },
          { passive: true },
        );
        item.addEventListener('touchcancel', () => (tapping = false));
        item.addEventListener('touchend', (e) => {
          if (!tapping) return;
          e.preventDefault();
          pick(entry);
        });
        return item;
      }),
    );
    if (found.length) input.setAttribute('aria-activedescendant', hits.id + active);
    else {
      input.removeAttribute('aria-activedescendant');
      hits.append(el('li', { role: 'option', 'aria-disabled': true }, 'No match on this list'));
    }
    hits.children[active]?.scrollIntoView({ block: 'nearest' });
  };
  const search = () => {
    found = find(input.value, allow);
    active = 0;
    show();
  };

  input.addEventListener('input', search);
  input.addEventListener('focus', () => (settled ? input.select() : search()));
  input.addEventListener('blur', () => {
    if (settled) input.value = settled;
    close();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!found.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
      show();
    } else if (e.key === 'Enter' && !hits.hidden && found[active]) pick(found[active]);
    else if (e.key === 'Escape' && !hits.hidden) {
      e.preventDefault();
      e.stopPropagation();
      input.value = settled;
      close();
    }
  });
}
