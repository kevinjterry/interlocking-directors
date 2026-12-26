// The network for whichever company list is showing, and the measures worked out from it.
import { SECTORS, type Boards, type Company, type Link, type Person, type Seat } from './data.ts';

export type ListKey = 'all' | 'sp' | 'f' | 'top';
interface CompanyList {
  /** "shares no directors with ..." */
  others: string;
  /** "sits on 2 ..." */
  boards: string;
  has(c: Company): boolean;
  /** "609 of the 682 ..." */
  describe(): string;
}
export const LISTS: Record<ListKey, CompanyList> = {
  all: {
    others: 'other companies covered here',
    boards: 'of these boards',
    has: () => true,
    describe: () => {
      const more = graph.companies.filter((c) => !c.sp500 && !c.fortuneRank).length;
      return `companies covered here: the S&P 500, the Fortune 500 and ${more} more`;
    },
  },
  sp: {
    others: 'other S&P 500 companies',
    boards: 'S&P 500 boards',
    has: (c) => c.sp500,
    describe: () => 'S&P 500 companies',
  },
  f: {
    others: 'other Fortune 500 companies',
    boards: 'Fortune 500 boards',
    has: (c) => c.fortuneRank > 0,
    describe: () => 'Fortune 500 companies covered here',
  },
  top: {
    others: 'other top 100 companies',
    boards: 'top 100 boards',
    has: (c) => c.valueRank > 0,
    describe: () => 'most valuable US companies on the stock market',
  },
};

// Groups that can be highlighted: every sector, then three that cut across sectors
export const NONE = -1;
export const DEFENSE = SECTORS.length;
export const EXECUTIVE = SECTORS.length + 1;
export const SAME_INDUSTRY = SECTORS.length + 2;
export const GROUPS = [...SECTORS, 'Defense contractors', 'Executive links', 'Same industry'];

export const graph = {
  list: 'all' as ListKey,
  companies: [] as Company[],
  people: [] as Person[],
  links: [] as Link[],
  /** Companies, most links first */
  ranked: [] as Company[],
  /** People on two or more boards, most boards first */
  connectors: [] as Person[],
  /** The largest set of companies that all connect */
  main: new Set<Company>(),
  /** How many ordered pairs are each number of degrees apart */
  spread: [] as number[],
  averageDistance: 0,
  farthest: { degrees: 0, a: null as Company | null, b: null as Company | null },
  hub: null as Company | null,
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Rebuild the network from the companies on a list. Only seats on that list count. */
export function useList(boards: Boards, list: ListKey) {
  const { has } = LISTS[list];
  graph.list = list;
  graph.companies = boards.companies.filter(has);
  graph.links = [];
  for (const c of boards.companies) {
    c.seats = [];
    c.links = new Map();
  }
  for (const p of boards.people) p.seats = [];
  for (const seat of boards.seats) {
    if (!has(seat.company)) continue;
    seat.person.seats.push(seat);
    seat.company.seats.push(seat);
  }
  graph.people = boards.people.filter((p) => p.seats.length);
  for (const person of graph.people) {
    person.seats.forEach(({ company: a }, i) => {
      for (const { company: b } of person.seats.slice(i + 1)) {
        let link = a.links.get(b);
        if (!link) {
          link = { a, b, people: [] };
          graph.links.push(link);
          a.links.set(b, link);
          b.links.set(a, link);
        }
        link.people.push(person);
      }
    });
  }
  for (const c of graph.companies) c.radius = c.links.size ? 3 + 1.65 * Math.sqrt(c.links.size) : 2.6;
  graph.ranked = graph.companies.toSorted((a, b) => b.links.size - a.links.size || byName(a, b));
  graph.connectors = graph.people
    .filter((p) => p.seats.length > 1)
    .sort((a, b) => b.seats.length - a.seats.length || byName(a, b));
  measureDistances();
}

/** Degrees from one company to every company it can reach */
export function distancesFrom(start: Company): Map<Company, number> {
  const found = new Map([[start, 0]]);
  // A Map visits entries added during the loop, so this is a breadth-first search
  for (const [company, degrees] of found)
    for (const next of company.links.keys()) if (!found.has(next)) found.set(next, degrees + 1);
  return found;
}

function measureDistances() {
  let main: Company[] = [];
  const seen = new Set<Company>();
  for (const c of graph.companies) {
    if (!c.links.size || seen.has(c)) continue;
    const members = [...distancesFrom(c).keys()];
    members.forEach((m) => seen.add(m));
    if (members.length > main.length) main = members;
  }
  graph.main = new Set(main);
  graph.spread = [];
  graph.hub = null;
  graph.farthest = { degrees: 0, a: null, b: null };
  let sum = 0;
  for (const c of main) {
    let total = 0;
    for (const [other, degrees] of distancesFrom(c)) {
      total += degrees;
      graph.spread[degrees] = (graph.spread[degrees] ?? 0) + 1;
      if (degrees > graph.farthest.degrees) graph.farthest = { degrees, a: c, b: other };
    }
    sum += total;
    c.averageDistance = total / (main.length - 1);
    if (!graph.hub || c.averageDistance < graph.hub.averageDistance) graph.hub = c;
  }
  graph.averageDistance = sum / main.length / (main.length - 1);
}

export interface Routes {
  total: number;
  nth(i: number): Company[];
}
/** Every shortest route between two companies: how many there are, and the nth, without listing them all */
export function shortestRoutes(from: Company, to: Company): Routes | null {
  const distance = distancesFrom(to);
  if (!distance.has(from)) return null;
  const closer = (c: Company) => [...c.links.keys()].filter((n) => distance.get(n) === distance.get(c)! - 1);
  const counts = new Map([[to, 1]]);
  const count = (c: Company): number => {
    let n = counts.get(c);
    if (n === undefined) {
      n = closer(c).reduce((sum, next) => sum + count(next), 0);
      counts.set(c, n);
    }
    return n;
  };
  return {
    total: count(from),
    nth(i) {
      const route = [from];
      while (route.at(-1) !== to) {
        for (const next of closer(route.at(-1)!)) {
          if (i < count(next)) {
            route.push(next);
            break;
          }
          i -= count(next);
        }
      }
      return route;
    },
  };
}

/** The seats that make a link an executive link: a shared director who is an executive at either company */
export const executiveSeats = (link: Link): Seat[] =>
  link.people.flatMap((p) =>
    p.seats.filter((s) => s.executive && (s.company === link.a || s.company === link.b)),
  );
export const isExecutiveLink = (link: Link) => executiveSeats(link).length > 0;

export const isSameIndustry = (link: Link) => link.a.field === link.b.field;

export function inGroup(c: Company, group: number): boolean {
  if (group === DEFENSE) return c.armsRank > 0;
  if (group === EXECUTIVE) return [...c.links.values()].some(isExecutiveLink);
  if (group === SAME_INDUSTRY) return [...c.links.values()].some(isSameIndustry);
  return c.sector === group;
}
export const groupLinks = (group: number): Link[] =>
  group === EXECUTIVE
    ? graph.links.filter(isExecutiveLink)
    : group === SAME_INDUSTRY
      ? graph.links.filter(isSameIndustry)
      : graph.links.filter((l) => inGroup(l.a, group) || inGroup(l.b, group));
