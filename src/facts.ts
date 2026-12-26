// The rotating facts. They are worked out from whichever list is showing, so they stay right when the data changes.
import { SECTORS, type Company } from './data.ts';
import { $, el, number, percent, plural } from './dom.ts';
import {
  DEFENSE,
  SAME_INDUSTRY,
  distancesFrom,
  EXECUTIVE,
  graph,
  GROUPS,
  groupLinks,
  inGroup,
  NONE,
  LISTS,
  type ListKey,
} from './graph.ts';
import { pausePulses } from './map.ts';
import { companyHash, go, goHome, pathHash, state } from './state.ts';

interface Fact {
  text: string;
  show?: () => void;
  label?: string;
  /** An entry on the sources page */
  source?: string;
}
const SECONDS = 15;
let facts: Fact[] = [];
let current = 0;
let timer = 0;
let paused = false;
let resting = false;

const best = <T>(items: T[], score: (item: T) => number) => items.toSorted((a, b) => score(b) - score(a))[0];
const open = (c: Company) => () => go(companyHash(c));
const highlight = (group: number) => () => goHome(group);

const listName = { sp: 'S&P 500', f: 'Fortune 500', top: 'top 100' };
const directorsOn = (list: ListKey) =>
  new Set(state.boards.seats.filter((s) => LISTS[list].has(s.company)).map((s) => s.person)).size;

/** "Carvana and Garmin have the fewest (6 each)" */
function tied(companies: Company[], what: string) {
  const size = companies[0].seats.length;
  if (companies.length === 1) return `${companies[0].name} has the ${what} (${size})`;
  if (companies.length > 3) return `${companies.length} companies tie for the ${what} (${size} each)`;
  const names = new Intl.ListFormat('en-US').format(companies.map((c) => c.name));
  return `${names} have the ${what} (${size} each)`;
}

export function buildFacts() {
  const { list, companies, people, links, ranked, connectors, averageDistance, hub, farthest } = graph;
  if (!hub || !farthest.a || !farthest.b) return;
  const [top, next] = ranked;
  const onSp500 = list === 'sp';

  // How often a sector's links stay inside it, against its share of all other companies
  const sectors = SECTORS.map((name, sector) => {
    const members = companies.filter((c) => c.sector === sector);
    const ends = members.flatMap((c) => [...c.links.keys()]);
    const inside = ends.filter((c) => c.sector === sector).length;
    const expected = (members.length - 1) / (companies.length - 1);
    return {
      name,
      sector,
      size: members.length,
      inside: inside / 2,
      links: ends.length - inside / 2,
      stay: inside / ends.length,
      pull: inside / ends.length / expected,
      average: ends.length / members.length,
    };
  }).filter((s) => s.size >= (companies.length > 300 ? 20 : 8));
  const tightest = best(sectors, (s) => s.pull);
  const loosest = best(sectors, (s) => -s.pull);
  const busiest = best(sectors, (s) => s.average);

  const crossings = new Map<string, number>();
  for (const { a, b } of links) {
    if (a.sector === b.sector) continue;
    const key = [a.sector, b.sector].sort((x, y) => x - y).join();
    crossings.set(key, (crossings.get(key) ?? 0) + 1);
  }
  const [bridge, bridgeLinks] = best([...crossings], ([, n]) => n);
  const [sideA, sideB] = bridge.split(',').map((i) => SECTORS[+i]);

  const pair = links.toSorted(
    (x, y) =>
      y.people.length - x.people.length || y.a.links.size + y.b.links.size - x.a.links.size - x.b.links.size,
  )[0];
  const mostSeats = connectors[0].seats.length;
  const single = people.filter((p) => p.seats.length === 1).length;
  const confirmed = companies.filter((c) => c.coverage === 'full' && !c.seats.some((s) => s.unconfirmed));
  const sizes = confirmed.map((c) => c.seats.length);
  const smallest = confirmed.filter((c) => c.seats.length === Math.min(...sizes));
  const biggest = confirmed.filter((c) => c.seats.length === Math.max(...sizes));
  const filled = companies.reduce((sum, c) => sum + c.seats.length, 0);
  const known = companies.filter((c) => c.seats.length).length;
  const executive = groupLinks(EXECUTIVE).length;
  const sameIndustry = groupLinks(SAME_INDUSTRY).length;

  facts = [
    {
      text:
        list === 'all'
          ? `${number(people.length)} people fill the ${number(filled)} seats on these ${known} boards. The S&P 500 alone has ${number(directorsOn('sp'))} directors.`
          : `The ${listName[list]} has ${number(people.length)} directors in total, filling ${number(filled)} board seats${known < 500 && list === 'f' ? ` at the ${known} companies with a known board` : ''}.`,
    },
    {
      text: `If nobody sat on more than one board, ${list === 'all' ? 'these companies' : `the ${listName[list]}`} would need ${number(filled - people.length)} more directors to fill the same seats.`,
    },
    {
      text: `The average board has ${(sizes.reduce((sum, n) => sum + n, 0) / sizes.length).toFixed(1)} seats. ${tied(smallest, 'fewest')}, and ${tied(biggest, 'most')}.`,
      show: open(biggest[0]),
      label: `See ${biggest[0].name}`,
    },
    {
      text: `${percent(single, people.length)} of directors sit on just one of these boards. The other ${number(people.length - single)} create every link you see.`,
    },
    {
      text:
        next.links.size < top.links.size
          ? `${top.name} is the most entwined company: it shares directors with ${top.links.size} others.`
          : `${top.name} and ${next.name} are the most entwined companies: each shares directors with ${top.links.size} others.`,
      show: open(top),
    },
    {
      text: `Pick any two companies in the main web and, on average, they’re ${averageDistance.toFixed(1)} degrees apart.`,
      show: () => go(pathHash(top, farthest.a === top ? farthest.b! : farthest.a!)),
      label: 'See an example',
    },
    {
      text: `In ${plural(executive, 'link')} of ${number(links.length)}, the shared director is an executive at one of the two companies.`,
      show: highlight(EXECUTIVE),
    },
    {
      text: `${plural(sameIndustry, 'link')} ${sameIndustry === 1 ? 'joins' : 'join'} two companies in the same industry.`,
      show: highlight(SAME_INDUSTRY),
    },
    {
      text: `${tightest.name} is the tightest-knit sector: ${percent(tightest.stay, 1)} of its connections stay inside it, ${tightest.pull.toFixed(tightest.pull < 10 ? 1 : 0)} times what its size alone would suggest.`,
      show: highlight(tightest.sector),
    },
    {
      text: `${pair.a.name} and ${pair.b.name} share ${pair.people.length} directors: ${pair.people.map((p) => p.name).join(', ')}.`,
      show: () => go(pathHash(pair.a, pair.b)),
    },
    {
      text: `Nobody here sits on more than ${mostSeats} boards. ${connectors.filter((p) => p.seats.length === mostSeats).length} people sit on exactly ${mostSeats}.`,
      show: () => {
        state.tab = 'people';
        goHome(NONE);
      },
    },
    {
      text: 'US antitrust law restricts one person from being a director or officer of two competing companies, subject to size tests and exceptions.',
      source: 'law',
    },
    {
      text: `${hub.name} has the shortest average distance: it’s only ${hub.averageDistance.toFixed(1)} degrees from the typical company in the main web.`,
      show: open(hub),
    },
    {
      text: `${loosest.name} looks outward: ${loosest.inside ? 'only ' + loosest.inside : 'none'} of its ${loosest.links} links ${loosest.inside === 1 ? 'joins' : 'join'} two companies in the sector.`,
      show: highlight(loosest.sector),
    },
    {
      text: `The companies furthest apart, such as ${farthest.a.name} and ${farthest.b.name}, are ${farthest.degrees} degrees apart.`,
      show: () => go(pathHash(farthest.a!, farthest.b!)),
    },
    { text: `The busiest route between two sectors joins ${sideA} and ${sideB}, with ${bridgeLinks} links.` },
    {
      text: `${busiest.name} companies are the best connected on average, with ${busiest.average.toFixed(1)} links each.`,
      show: highlight(busiest.sector),
    },
    {
      text: 'In the first decade of the 2000s, the number of directors on six or more large-company boards fell from 17 to zero.',
      source: 'era',
    },
  ];
  if (onSp500) {
    facts.splice(3, 0, {
      text: `Linked S&P 500 companies averaged 3.2 degrees apart in 2000 and 4.2 in 2010, a study found. By our count, from different data, it’s now ${averageDistance.toFixed(1)}.`,
      source: 'study',
    });
  }

  const contractors = companies.filter((c) => c.armsRank);
  if (contractors.length > 9) {
    const both = links.filter((l) => l.a.armsRank && l.b.armsRank).length;
    const between = both
      ? `only ${plural(both, 'link')} ${both === 1 ? 'joins' : 'join'} two contractors`
      : 'no two contractors share one';
    facts.splice(5, 0, {
      text: `${contractors.filter((c) => c.links.size).length} of the ${contractors.length} defense contractors here share a director with another company, but ${between}.`,
      show: highlight(DEFENSE),
    });
  }

  if (!onSp500) {
    const rank = (c: Company) => (list === 'top' ? c.valueRank : c.fortuneRank);
    const loner = best(
      confirmed.filter((c) => rank(c) && !c.links.size),
      (c) => -rank(c),
    );
    if (loner) {
      const place = list === 'top' ? `#${rank(loner)} by market value` : `Fortune #${rank(loner)}`;
      facts.push({
        text: `${loner.name}, ${place}, is the highest-ranked company with no shared directors that we found.`,
        show: open(loner),
      });
    }
  }
}

/** A fact about the company or group just opened, before the rotation carries on */
export function showLocalFact() {
  const { view, group } = state;
  if (view.type === 'company' && graph.main.has(view.company)) {
    const c = view.company;
    const near = [...distancesFrom(c).values()].filter((degrees) => degrees === 2).length;
    show({
      text: `${c.name} links directly to ${plural(c.links.size, 'company', 'companies')} and reaches ${near} more at two degrees. It’s ${c.averageDistance.toFixed(1)} degrees from the average company.`,
    });
  } else if (view.type === 'home' && group >= 0 && group !== EXECUTIVE && group !== SAME_INDUSTRY) {
    const top = graph.ranked.find((c) => inGroup(c, group));
    if (!top?.links.size) return;
    const ends = graph.companies.filter((c) => inGroup(c, group)).flatMap((c) => [...c.links.keys()]);
    const inside = percent(ends.filter((c) => inGroup(c, group)).length, ends.length);
    show({
      text: `${GROUPS[group]}: ${top.name} has the most connections (${top.links.size}), and ${inside} of the ${group === DEFENSE ? 'group' : 'sector'}’s connections stay inside it.`,
      show: open(top),
    });
  }
}

function show(fact: Fact) {
  const line = $('fact');
  line.classList.remove('in');
  line.replaceChildren(
    fact.text,
    fact.show
      ? el('button', { class: 'link', on: fact.show }, fact.label ?? 'Show me')
      : fact.source
        ? el('a', { class: 'link', href: `./sources.html#${fact.source}` }, 'Source')
        : '',
  );
  void line.offsetWidth; // restarts the slide-in
  line.classList.add('in');
  schedule();
}
function schedule() {
  clearTimeout(timer);
  if (!paused && !resting && !document.hidden) timer = setTimeout(() => turn(1), SECONDS * 1000);
}
function turn(by: number) {
  current = (current + by + facts.length) % facts.length;
  show(facts[current]);
}
export function restartFacts() {
  buildFacts();
  current = 0;
  if (facts.length) show(facts[0]);
}
function setPaused(value: boolean) {
  paused = value;
  pausePulses(value);
  $('pause').setAttribute('aria-label', value ? 'Play facts and animation' : 'Pause facts and animation');
  $('pause')
    .querySelector('path')!
    .setAttribute('d', value ? 'M5 3v10l8-5z' : 'M5 3v10M11 3v10');
  schedule();
}

export function startFacts(startPaused: boolean) {
  const bar = $('facts');
  const rest = (value: boolean) => () => {
    resting = value;
    schedule();
  };
  $('next').addEventListener('click', () => turn(1));
  $('prev').addEventListener('click', () => turn(-1));
  $('pause').addEventListener('click', () => setPaused(!paused));
  bar.addEventListener('mouseenter', rest(true));
  bar.addEventListener('mouseleave', rest(false));
  bar.addEventListener('focusin', (e) => {
    if ((e.target as Element).matches(':focus-visible')) rest(true)();
  });
  bar.addEventListener('focusout', rest(false));
  document.addEventListener('visibilitychange', schedule);
  if (startPaused) setPaused(true);
  restartFacts();
}
