// Phone screens: a start screen, sectors, and a small web around one company. The rest is shared with the panel.
import { REPOSITORY, SECTORS, type Company } from './data.ts';
import { el, externalLink, percent, plural } from './dom.ts';
import { DEFENSE, graph, GROUPS, groupLinks, inGroup } from './graph.ts';
import { renderPanel, aboutData } from './panel.ts';
import { button, backLink, companyRow, heading, list, type Content } from './parts.ts';
import { choose, companyHash, go, groupHash, personHash } from './state.ts';

/** How much of each long list has been opened, so going back finds it as it was */
const opened = new Map<string, number>();
function firstFew<T>(key: string, items: T[], few: number, row: (item: T) => Node): Content {
  const shown = opened.get(key) ?? few;
  const more = () => {
    opened.set(key, shown + 25);
    renderPanel();
  };
  return [list(items.slice(0, shown).map(row)), items.length > shown && button('Show more', more)];
}

export function startScreen(): Content {
  const { companies, ranked, connectors, main } = graph;
  const connected = companies.filter((c) => c.links.size).length;
  const surprise = () => go(companyHash([...main][Math.floor(Math.random() * main.size)]));
  return [
    heading(`${percent(connected, companies.length)} of America’s biggest companies share a director`),
    el(
      'p',
      { class: 'lead' },
      `Many directors sit on more than one board. Look up any of ${companies.length} companies to see who connects it to the others.`,
    ),
    el(
      'div',
      { class: 'ways' },
      button('Connect two companies', () => go('connect')),
      button('Surprise me', surprise),
    ),
    el('h3', {}, 'Most connected companies'),
    ...firstFew('companies', ranked, 5, (c) => companyRow(c, undefined, c.links.size)),
    el('h3', {}, 'People on the most boards'),
    ...firstFew('people', connectors, 5, (p) =>
      el(
        'button',
        { class: 'row', on: () => go(personHash(p)) },
        el('span', {}, p.name, el('small', {}, p.seats.map((s) => s.company.name).join(', '))),
        el('em', {}, String(p.seats.length)),
      ),
    ),
    el('h3', {}, 'Browse'),
    el(
      'div',
      { class: 'sectors' },
      ...GROUPS.map((name, i) =>
        el(
          'button',
          { class: 'btn', on: () => go(groupHash(i)) },
          i < SECTORS.length ? el('i', { class: 'dot', sector: i }) : null,
          name,
        ),
      ),
    ),
    button('See the whole map', () => go('map')),
    ...aboutData(),
    el(
      'p',
      { class: 'name' },
      el('b', {}, 'Interlocking Directors'),
      externalLink(REPOSITORY, 'View on GitHub'),
    ),
  ];
}

export function groupScreen(group: number): Content {
  const shown = graph.ranked.filter((c) => inGroup(c, group));
  const connected = shown.filter((c) => c.links.size).length;
  return [
    backLink(),
    heading(GROUPS[group]),
    el(
      'p',
      {},
      `${connected} of ${plural(shown.length, 'company', 'companies')} share a director with another company, through ${plural(groupLinks(group).length, 'link')}`,
    ),
    group === DEFENSE &&
      el(
        'p',
        {},
        'The US companies among the world’s 100 largest arms sellers in 2025, as ranked by SIPRI. For some, defense is a small part of sales.',
      ),
    ...firstFew('group' + group, shown, 20, (c) => companyRow(c, undefined, c.links.size)),
  ];
}

const ROW = 64;
/** One company in the middle, and the companies it shares directors with on either side */
export function web(centre: Company) {
  const around = [...centre.links].sort(
    ([a, x], [b, y]) =>
      y.people.length - x.people.length || b.links.size - a.links.size || a.name.localeCompare(b.name),
  );
  const sides = [around.filter((_, i) => i % 2 === 0), around.filter((_, i) => i % 2 === 1)];
  const height = Math.max(2, sides[0].length) * ROW;
  const middle = el('i', { class: 'dot', sector: centre.sector });

  const ns = 'http://www.w3.org/2000/svg';
  const lines = document.createElementNS(ns, 'svg');
  lines.setAttribute('viewBox', `0 0 100 ${height}`);
  lines.setAttribute('preserveAspectRatio', 'none');
  lines.setAttribute('aria-hidden', 'true');
  const columns = sides.map((side, right) => {
    const top = (height - side.length * ROW) / 2;
    return el(
      'ul',
      {},
      ...side.map(([c, link], i) => {
        const y = top + (i + 0.5) * ROW;
        const line = document.createElementNS(ns, 'path');
        const [edge, bend] = right ? [59, 54] : [41, 46];
        line.setAttribute('d', `M50 ${height / 2}C${bend} ${height / 2} ${bend} ${y} ${edge} ${y}`);
        line.style.setProperty('--c', `var(--s${c.sector})`);
        line.style.strokeWidth = String(1 + link.people.length);
        lines.append(line);
        const square = el('i', { class: 'dot', sector: c.sector });
        const [first, ...others] = link.people;
        const open = () => {
          // The square glides to the middle as its company takes over
          middle.style.viewTransitionName = 'none';
          square.style.viewTransitionName = 'middle';
          choose(c);
        };
        return el(
          'li',
          {},
          el(
            'button',
            { on: open },
            square,
            el(
              'span',
              {},
              el('b', {}, c.name),
              el(
                'small',
                {},
                others.length
                  ? plural(link.people.length, 'director')
                  : first.name.replace(/ [A-Z]\.(?= )/g, ''),
              ),
            ),
          ),
        );
      }),
    );
  });
  const figure = el(
    'div',
    { class: 'web', role: 'group', 'aria-label': `Companies that share a director with ${centre.name}` },
    columns[0],
    el('div', { class: 'middle' }, middle),
    columns[1],
  );
  figure.style.height = height + 'px';
  figure.prepend(lines);
  return figure;
}
