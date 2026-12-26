// The panel beside the map: overview, company, person and "connect two companies".
import { edgarUrl, reportUrl, SECTORS, type Company, type Link, type Person, type Seat } from './data.ts';
import { $, el, externalLink, number, listNames, percent, plural, readable, isTouch } from './dom.ts';
import {
  DEFENSE,
  EXECUTIVE,
  executiveSeats,
  graph,
  groupLinks,
  GROUPS,
  inGroup,
  LISTS,
  NONE,
  SAME_INDUSTRY,
} from './graph.ts';
import { pointAt } from './map.ts';
import { rippleControls } from './ripple.ts';
import { searchBox } from './search.ts';
import {
  choose,
  companyHash,
  companyKey,
  connectRandomPair,
  go,
  goHome,
  pathHash,
  personHash,
  rippleHash,
  state,
  type View,
} from './state.ts';

type Content = Array<Node | string | null | false>;

const listed = (c: Company) => {
  if (graph.list === 'top') return `#${c.valueRank} by market value`;
  return c.fortuneRank && graph.list !== 'sp' ? `Fortune #${c.fortuneRank}` : '';
};
const joinParts = (...parts: string[]) => parts.filter(Boolean).join(' · ');
/** Some filings give titles in capitals */
const jobTitle = (s: Seat) =>
  s.title.replace(/[A-Z]{4,}/g, (word) => word[0] + word.slice(1).toLowerCase()) ||
  (s.executive ? 'Executive' : '');
const role = (s: Seat) =>
  joinParts(
    jobTitle(s),
    s.leaving ? 'Leaving soon' : '',
    s.notInVote ? 'From filings, not vote results' : '',
    s.unconfirmed ? 'From an older or unconfirmed list' : '',
  );

const list = (items: Array<Node | Node[]>) =>
  el('ul', { class: 'list' }, ...items.map((item) => el('li', {}, ...[item].flat())));
const button = (text: string, on: () => void, attributes = {}) =>
  el('button', { class: 'btn', on, ...attributes }, text);
const backLink = (text = 'Overview', on = () => goHome()) => el('button', { class: 'back', on }, text);
const heading = (text: string) => el('h2', { tabindex: -1 }, text);
const boardUrl = (c: Company) => state.boards.ownSource.get(c)?.url || edgarUrl(c.cik);

/** The companies each name in the panel stands for, so pointing at it can show them on the map */
const places = new WeakMap<Element, Company[]>();
function placed<T extends Element>(node: T, companies: Company[]): T {
  places.set(node, companies);
  return node;
}
const boardsOf = (p: Person) => p.seats.map((s) => s.company);

function companyRow(c: Company, detail = joinParts(c.ticker, listed(c), SECTORS[c.sector]), count?: number) {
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

function sourceLine(c: Company): Content {
  const own = state.boards.ownSource.get(c);
  if (own?.url)
    return ['Source: ', externalLink(own.url, 'where we found this board'), ` (${readable(own.asOf)})`];
  if (c.cik)
    return ['Source: ', externalLink(edgarUrl(c.cik), 'SEC filings'), own ? ` (${readable(own.asOf)})` : ''];
  return [];
}

const reportLine = (subject: string) => el('p', {}, externalLink(reportUrl(subject), 'Report an error'));

// ---- Company and person

function companyPanel(c: Company): Content {
  const seats = c.seats.toSorted(
    (a, b) =>
      b.person.seats.length - a.person.seats.length ||
      Number(b.executive) - Number(a.executive) ||
      a.person.name.localeCompare(b.person.name),
  );
  const connections = c.links.size
    ? `Shares directors with ${plural(c.links.size, 'company', 'companies')}`
    : c.coverage === 'none'
      ? 'No board list available, so its connections are unknown'
      : `Shares no directors with ${LISTS[graph.list].others}`;
  return [
    backLink(),
    heading(c.name),
    el('p', {}, joinParts(c.ticker, listed(c), c.industry, c.hq)),
    c.coverage === 'partial' &&
      el(
        'p',
        {},
        'This company doesn’t publish an up-to-date list we could confirm, so names may be missing or out of date.',
      ),
    el('p', {}, connections),
    c.armsRank > 0 && el('p', {}, `Defense contractor: #${c.armsRank} in the world by arms sales`),
    c.links.size > 0 && button('Connect to another', () => go('connect-' + companyKey(c))),
    c.links.size > 0 && button('See its ripple', () => go(rippleHash(c))),
    seats.length > 0 &&
      el(
        'h3',
        {},
        c.coverage === 'partial' ? plural(seats.length, 'known director') : `Board of ${seats.length}`,
      ),
    list(
      seats.map((s) => {
        const others = s.person.seats.filter((o) => o.company !== c);
        const row = placed(
          el(
            'button',
            { class: 'row', on: () => go(personHash(s.person)) },
            el('span', {}, s.person.name, role(s) ? el('small', {}, role(s)) : null),
          ),
          boardsOf(s.person),
        );
        if (!others.length) return row;
        const also = others.map((o) =>
          placed(el('button', { on: () => choose(o.company) }, o.company.name), [o.company]),
        );
        return [row, el('div', { class: 'also' }, ...also)];
      }),
    ),
    el('p', { class: 'note' }, ...sourceLine(c)),
    reportLine(c.name),
  ];
}

function ripplePanel({ company: c, degrees }: Extract<View, { type: 'ripple' }>): Content {
  return [
    backLink(c.name, () => go(companyHash(c))),
    heading(`How far ${c.name} reaches`),
    el(
      'p',
      {},
      degrees.size > 1
        ? `Its directors sit on other boards, whose directors sit on others. Follow them one degree at a time to ${plural(degrees.size - 1, 'company', 'companies')}.`
        : `${c.name} shares no directors with ${LISTS[graph.list].others}.`,
    ),
    ...(degrees.size > 1 ? rippleControls(companyRow) : []),
  ];
}

function personPanel({ person }: Extract<View, { type: 'person' }>): Content {
  const { seats } = person;
  const { boards } = LISTS[graph.list];
  const which = seats.length === 1 && graph.list !== 'all' ? boards.slice(0, -1) : boards;
  return [
    backLink(),
    heading(person.name),
    el('p', {}, `Sits on ${seats.length} ${which}`),
    el('h3', {}, 'Boards'),
    list(seats.map((s) => companyRow(s.company, joinParts(s.company.ticker, listed(s.company), role(s))))),
    reportLine(person.name),
  ];
}

// ---- Connect two companies

function companyBoxes(first: Company | null, second: Company | null) {
  return [first, second].map((chosen, i) => {
    const other = i ? first : second;
    const label = i ? 'Second company' : 'First company';
    const id = 'end' + i;
    const input = el('input', {
      id,
      type: 'search',
      placeholder: 'Search for a company',
      role: 'combobox',
      'aria-expanded': false,
      'aria-controls': id + 'hits',
      'aria-autocomplete': 'list',
      autocomplete: 'off',
      spellcheck: false,
    });
    const hits = el('ul', { class: 'hits', id: id + 'hits', role: 'listbox', 'aria-label': label });
    hits.hidden = true;
    input.value = chosen?.name ?? '';
    searchBox(input, hits, {
      allow: ({ company }) => !!company && company !== other,
      take: ({ company }) => {
        if (!company) return;
        if (!other) go('connect-' + companyKey(company));
        else go(i ? pathHash(other, company) : pathHash(company, other));
      },
      settled: chosen?.name,
    });
    return el('div', { class: 'combo' }, el('label', { for: id }, label), input, hits);
  });
}

function connectPanel({ from }: Extract<View, { type: 'connect' }>): Content {
  return [
    backLink(),
    heading('Connect two companies'),
    el(
      'p',
      {},
      'Find the shortest chain of shared directors between them. Search, or pick companies on the map.',
    ),
    ...companyBoxes(from, null),
    button('Surprise me', connectRandomPair),
  ];
}

/** How unusual a distance is among all connected pairs */
function compareDistance(from: Company, degrees: number) {
  const { main, spread, averageDistance } = graph;
  if (!main.has(from)) return 'They’re in a small group of their own, apart from the main web.';
  const average = `The average pair is ${averageDistance.toFixed(1)} degrees apart.`;
  if (Math.abs(degrees - averageDistance) < 1) return `That’s typical. ${average}`;
  const closer = degrees < averageDistance;
  const total = spread.reduce((sum, n) => sum + n, 0);
  const beyond = spread.reduce((sum, n, i) => sum + (i && (closer ? i > degrees : i < degrees) ? n : 0), 0);
  const share = (100 * beyond) / total;
  const pairs = share >= 99 ? 'almost all pairs' : `${Math.round(share)}% of pairs`;
  return `That’s ${closer ? 'closer' : 'further apart'} than ${pairs}. ${average}`;
}
function explainNoChain(...companies: Company[]) {
  const alone = companies.filter((c) => !c.links.size);
  if (!alone.length) return 'They sit in separate groups that share no directors.';
  return alone
    .map((c) =>
      c.coverage === 'none'
        ? `We don’t have a board list for ${c.name}.`
        : `${c.name} shares no directors with ${LISTS[graph.list].others} that we found.`,
    )
    .join(' ');
}

/** "Jane Doe (CEO of X) sits on both boards" */
function sharedDirectors(a: Company, b: Company) {
  const link = a.links.get(b)!;
  const runs = executiveSeats(link);
  const people = link.people.flatMap((p, i): Content => {
    const at = runs.filter((s) => s.person === p).map((s) => s.company.name);
    return [
      i ? ', ' : '',
      el('button', { on: () => go(personHash(p)) }, p.name),
      at.length ? ` (executive at ${at.join(' and ')})` : '',
    ];
  });
  const verb = link.people.length > 1 ? ' sit on both boards' : ' sits on both boards';
  return el('li', { class: 'via' }, ...people, verb);
}

function pathPanel({ from, to, route, routes, index }: Extract<View, { type: 'path' }>): Content {
  const top = [backLink(), ...companyBoxes(from, to)];
  const bottom = [button('Surprise me', connectRandomPair)];
  if (!route || !routes) {
    return [
      ...top,
      el('div', { class: 'degrees' }, heading(`No chain found between ${from.name} and ${to.name}`)),
      el('p', {}, explainNoChain(from, to)),
      ...bottom,
    ];
  }
  const degrees = route.length - 1;
  const showAnother = () => {
    history.replaceState(null, '', '#' + pathHash(from, to, (index + 1) % routes.total));
    dispatchEvent(new HashChangeEvent('hashchange'));
    $('another').focus({ preventScroll: true });
  };
  return [
    ...top,
    el(
      'div',
      { class: 'degrees' },
      el('b', {}, String(degrees)),
      heading(`${degrees === 1 ? 'degree' : 'degrees'} between ${from.name} and ${to.name}`),
    ),
    el('p', {}, compareDistance(from, degrees)),
    routes.total > 1 && button('Show another route', showAnother, { id: 'another' }),
    ...bottom,
    el(
      'h3',
      {},
      routes.total > 1
        ? `Route ${index + 1} of ${number(routes.total)}, all equally short`
        : 'The only route this short',
    ),
    el(
      'ol',
      { class: 'path' },
      ...route.flatMap((c, i) => {
        const stop = el('li', {}, companyRow(c));
        return i ? [sharedDirectors(route[i - 1], c), stop] : [stop];
      }),
    ),
    el(
      'p',
      { class: 'note' },
      degrees === 1
        ? 'Directors on the same board meet and work together, so this is a real working relationship between people. It doesn’t mean the companies have a business relationship.'
        : 'Directors on the same board meet and work together, so each link is a real relationship between people. The chain doesn’t mean the two companies have dealings with each other.',
    ),
    el(
      'p',
      {},
      'Check the boards: ',
      ...route.flatMap((c, i) => [i ? ', ' : '', externalLink(boardUrl(c), c.name)]),
    ),
  ];
}

// ---- Overview

function executiveOverview(): Content {
  const links = groupLinks(EXECUTIVE);
  const seats = links
    .flatMap((link) => executiveSeats(link).map((seat) => ({ seat, link })))
    .sort((a, b) => a.seat.person.name.localeCompare(b.seat.person.name));
  const people = new Set(seats.map((s) => s.seat.person)).size;
  return [
    el('h2', {}, `${percent(links.length, graph.links.length)} of links involve an executive`),
    el(
      'p',
      {},
      `${number(links.length)} of ${number(graph.links.length)} links, through ${plural(people, 'executive')}`,
    ),
    el(
      'p',
      { class: 'lead' },
      'In these, the shared director helps run one of the two companies, usually as chief executive. In every other link, the shared director isn’t an executive at either company.',
    ),
    el(
      'p',
      {},
      'Lines take the color of the company the person works for. Titles come from SEC filings and may lag behind a job change.',
    ),
    el('h3', {}, 'Who they are'),
    list(
      seats.map(({ seat, link }) => {
        const other = link.a === seat.company ? link.b : link.a;
        const job = `${jobTitle(seat)}, ${seat.company.name}`;
        return placed(
          el(
            'button',
            { class: 'row', on: () => go(personHash(seat.person)) },
            el('i', { class: 'dot', sector: seat.company.sector }),
            el(
              'span',
              {},
              seat.person.name,
              el('small', {}, job),
              el('small', {}, `Also on the board of ${other.name}`),
            ),
          ),
          [seat.company, other],
        );
      }),
    ),
  ];
}

function sameIndustryOverview(): Content {
  const links = groupLinks(SAME_INDUSTRY);
  const companies = new Set(links.flatMap((l) => [l.a, l.b])).size;
  const industries = new Map<string, Link[]>();
  for (const l of links) industries.set(l.a.field, [...(industries.get(l.a.field) ?? []), l]);
  const ordered = [...industries].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]));
  return [
    el(
      'h2',
      {},
      `${plural(links.length, 'link')} ${links.length === 1 ? 'joins' : 'join'} two companies in the same industry`,
    ),
    el(
      'p',
      {},
      `${percent(links.length, graph.links.length)} of all ${number(graph.links.length)} links, connecting ${companies} companies in ${plural(ordered.length, 'industry', 'industries')}`,
    ),
    el(
      'p',
      { class: 'lead' },
      'Each pair shares at least one director and works in the same standard industry. Some are close rivals, while others do quite different things: hotels and restaurants, for example, count as one industry.',
    ),
    ...ordered.flatMap(([name, pairs]) => [
      el('h3', {}, name),
      list(
        pairs
          .toSorted((x, y) => x.a.name.localeCompare(y.a.name))
          .map((l) =>
            placed(
              el(
                'button',
                { class: 'row', on: () => go(pathHash(l.a, l.b)) },
                el('i', { class: 'dot', sector: l.a.sector }),
                el(
                  'span',
                  {},
                  `${l.a.name} and ${l.b.name}`,
                  el('small', {}, listNames(l.people.map((p) => p.name))),
                ),
              ),
              [l.a, l.b],
            ),
          ),
      ),
    ]),
    el('p', { class: 'note' }, el('a', { href: './sources.html#industries' }, 'How industries are defined')),
  ];
}

function overview(): Content {
  const { group, tab, boards } = state;
  const { list: listKey, main } = graph;
  const all = group === NONE;
  const shown = graph.ranked.filter((c) => all || inGroup(c, group));
  const connected = shown.filter((c) => c.links.size).length;
  const connectors = graph.connectors.filter((p) => all || p.seats.some((s) => inGroup(s.company, group)));
  const links = all ? graph.links : groupLinks(group);
  const share = shown.length ? percent(connected, shown.length) : '';
  const title = all
    ? `${share} share a director with another company`
    : shown.length
      ? `${GROUPS[group]}: ${share} share a director`
      : `${GROUPS[group]}: none on this list`;
  const tabButton = (key: typeof tab, text: string) =>
    button(
      text,
      () => {
        state.tab = key;
        renderPanel();
        $('panel').querySelector<HTMLElement>('.tabs [aria-pressed=true]')?.focus();
      },
      { 'aria-pressed': tab === key },
    );
  const missing = graph.companies.filter((c) => c.coverage === 'none').map((c) => c.name);
  return [
    el('h2', {}, title),
    el(
      'p',
      {},
      all
        ? `${connected} of the ${shown.length} ${LISTS[listKey].describe()}`
        : `${connected} of ${shown.length} companies, counting links to any ${group === DEFENSE ? 'company' : 'sector'}`,
    ),
    group === DEFENSE &&
      el(
        'p',
        {},
        'These are the US companies among the world’s 100 largest arms sellers in 2025, as ranked by the research institute SIPRI. For some, such as Amphenol and Eaton, defense is a small part of sales. Colors still show each company’s sector.',
      ),
    el(
      'p',
      { class: 'lead' },
      `A line means one person sits on both boards. No single person links them all: it’s ${plural(connectors.length, 'director')} with 2 to ${connectors[0]?.seats.length ?? 2} seats each, making ${plural(links.length, 'link')}${all ? ` that chain ${main.size} companies into one web` : ''}.`,
    ),
    el(
      'p',
      {},
      'Bigger squares have more links, and sit nearer the middle of their sector. ' +
        (isTouch.matches && innerWidth < 600
          ? 'Tap a sector to zoom in, then a company to see its board.'
          : 'Click one to see its board.'),
    ),
    el('div', { class: 'tabs' }, tabButton('companies', 'Companies'), tabButton('people', 'People')),
    el(
      'p',
      { class: 'hint' },
      tab === 'companies'
        ? 'Ranked by how many companies each shares a director with'
        : 'Everyone on two or more boards, ranked by number of boards',
    ),
    tab === 'companies'
      ? list(shown.map((c) => companyRow(c, undefined, c.links.size)))
      : list(
          connectors.map((p) =>
            placed(
              el(
                'button',
                { class: 'row', on: () => go(personHash(p)) },
                el('span', {}, p.name, el('small', {}, p.seats.map((s) => s.company.name).join(', '))),
                el('em', {}, String(p.seats.length)),
              ),
              boardsOf(p),
            ),
          ),
        ),
    el('h3', {}, 'About the data'),
    el(
      'p',
      {},
      `Boards as of ${new Date(boards.asOf + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}, compiled from SEC filings: annual meeting votes, insider filings, proxy statements and board change notices. Mutual insurers, co-ops and private companies don’t file these, so their boards come from their own websites and reports. A few seats may be wrong or missing. Only boards on the chosen list count.`,
    ),
    (listKey === 'top' || listKey === 'all') &&
      el('p', {}, 'Market values are from December 26, 2026 and change daily.'),
    (listKey === 'f' || listKey === 'all') &&
      el(
        'p',
        {},
        `Fortune 500 ranks are from the June 2026 list. ${listNames(boards.notCovered)} are left out because they have stopped filing since then. Boards for ${listNames(missing)} aren’t available.`,
      ),
    el('p', {}, el('a', { href: './sources.html' }, 'See every source')),
  ];
}

export function renderPanel() {
  const { view, group } = state;
  const content =
    view.type === 'company'
      ? companyPanel(view.company)
      : view.type === 'ripple'
        ? ripplePanel(view)
        : view.type === 'person'
          ? personPanel(view)
          : view.type === 'connect'
            ? connectPanel(view)
            : view.type === 'path'
              ? pathPanel(view)
              : group === EXECUTIVE
                ? executiveOverview()
                : group === SAME_INDUSTRY
                  ? sameIndustryOverview()
                  : overview();
  const panel = $('panel');
  panel.scrollTop = 0;
  panel.replaceChildren(...content.filter((c): c is Node | string => !!c));
  if (view.type === 'connect' && matchMedia('(pointer:fine)').matches)
    $(view.from ? 'end1' : 'end0').focus({ preventScroll: true });
}

export function startPanel() {
  const panel = $('panel');
  let over: Element | null = null;
  const show = (target: EventTarget | null) => {
    let node = target as Element | null;
    while (node && node !== panel && !places.has(node)) node = node.parentElement;
    const found = node && places.has(node) ? node : null;
    if (found === over) return;
    over = found;
    pointAt(found ? places.get(found)! : []);
  };
  // A mouse or the keyboard can point at a name. A tap opens it straight away.
  panel.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && show(e.target));
  panel.addEventListener('pointerleave', () => show(null));
  panel.addEventListener('focusin', (e) => (e.target as Element).matches(':focus-visible') && show(e.target));
  panel.addEventListener('focusout', () => show(null));
}
