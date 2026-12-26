import './fonts.ts';
import './style.css';
import { loadFile, readBoards, SECTORS } from './data.ts';
import { $, el, isPhone, pageScrolls } from './dom.ts';
import { restartFacts, showLocalFact, startFacts } from './facts.ts';
import {
  DEFENSE,
  distancesFrom,
  EXECUTIVE,
  SAME_INDUSTRY,
  graph,
  GROUPS,
  LISTS,
  NONE,
  shortestRoutes,
  useList,
  type ListKey,
} from './graph.ts';
import { draw, emphasise, pointAt, resetMap, reveal, startMap } from './map.ts';
import { renderPanel, startPanel } from './panel.ts';
import { stopRipple } from './ripple.ts';
import { indexNames, searchBox } from './search.ts';
import { choose, companyKey, go, goBack, goHome, groupHash, personHash, state, type View } from './state.ts';

const listMenu = $<HTMLSelectElement>('list');
const groupMenu = $<HTMLSelectElement>('sector');

function switchList(list: ListKey) {
  useList(state.boards, list);
  listMenu.value = list;
  indexNames();
  resetMap();
  restartFacts();
}

function readView(): View {
  const hash = location.hash.slice(1);
  const company = (key: string) => state.boards.companies.find((c) => companyKey(c) === key);
  const [, a, b, n] = /^path-([a-z0-9]+)-([a-z0-9]+)(?:-(\d+))?$/.exec(hash) ?? [];
  if (a && b && a !== b) {
    const [from, to] = [company(a), company(b)];
    if (from && to)
      return { type: 'path', from, to, index: Math.max(0, +(n ?? 1) - 1), routes: null, route: null };
  }
  if (hash === 'connect' || hash.startsWith('connect-'))
    return { type: 'connect', from: company(hash.slice(8)) ?? null };
  if (hash.startsWith('ripple-')) {
    const found = company(hash.slice(7));
    if (found) return { type: 'ripple', company: found, degrees: new Map(), step: 0 };
  }
  if (hash.startsWith('c-')) {
    const found = company(hash.slice(2));
    if (found) return { type: 'company', company: found };
  }
  if (hash.startsWith('p-')) {
    const person = state.boards.people.find((p) => p.id === hash.slice(2));
    if (person) return { type: 'person', person };
  }
  const group = GROUPS.findIndex((_, i) => groupHash(i) === hash);
  // On a phone each sector is a screen of its own. Elsewhere it stays chosen until it is changed.
  if (group >= 0 || isPhone.matches) state.group = group;
  return { type: 'home' };
}

/** Number each step in the browser's history, to know how far back the site goes and where each page was */
const scrolled: number[] = [];
function trackHistory() {
  const known: number | undefined = history.state?.step;
  const step = known ?? (scrolled.length ? state.depth + 1 : 0);
  if (known === undefined) {
    history.replaceState({ step }, '');
    scrolled.length = step;
    scrolled[step] = 0;
  }
  state.depth = step;
  return scrolled[step] ?? 0;
}

/** On tablets, bring the map and the start of the panel into view when something is opened */
let opened = false;
function scrollToView(view: View) {
  const first = !opened;
  opened = true;
  if (first || isPhone.matches || !pageScrolls()) return;
  const mapTop = document.querySelector('header')!.offsetHeight;
  const top = view.type === 'connect' ? $('panel').offsetTop : mapTop;
  if (view.type === 'home' && scrollY <= top) return;
  const smooth = scrollY < top && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
}

const homeTitle = document.title;
function showView() {
  const place = trackHistory();
  const view = readView();
  state.fullMap = isPhone.matches && location.hash === '#map';
  // A link to something outside the chosen list opens the full list
  const needed =
    view.type === 'company' || view.type === 'ripple'
      ? [view.company]
      : view.type === 'connect'
        ? [view.from]
        : view.type === 'path'
          ? [view.from, view.to]
          : [];
  const outside = needed.some((c) => c && !LISTS[graph.list].has(c));
  if (outside || (view.type === 'person' && !view.person.seats.length)) switchList('all');
  if (view.type === 'path') {
    view.routes = shortestRoutes(view.from, view.to);
    if (view.routes) {
      view.index %= view.routes.total;
      view.route = view.routes.nth(view.index);
    }
  }
  if (view.type === 'ripple') view.degrees = distancesFrom(view.company);
  stopRipple();
  state.view = view;
  document.body.dataset.view = state.fullMap ? 'map' : view.type;
  groupMenu.value = state.group === NONE ? '' : String(state.group);
  const subject =
    view.type === 'company'
      ? view.company.name
      : view.type === 'person'
        ? view.person.name
        : view.type === 'path'
          ? `${view.from.name} to ${view.to.name}`
          : view.type === 'ripple'
            ? `How far ${view.company.name} reaches`
            : '';
  document.title = subject ? `${subject} · Interlocking Directors` : homeTitle;
  pointAt([]);
  emphasise();
  renderPanel();
  if (isPhone.matches) scrollTo(0, place);
  else scrollToView(view);
  reveal();
  draw();
  showLocalFact();
}

function listen() {
  addEventListener('hashchange', () => {
    const calm = !isPhone.matches || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm || !document.startViewTransition) return showView();
    // A quick second tap skips the first animation, which counts as an error unless it is caught
    let shown = false;
    const show = () => {
      if (!shown) showView();
      shown = true;
    };
    const change = document.startViewTransition(show);
    change.ready.catch(() => {});
    // The page must change even if the animation is held up, such as by the keyboard closing
    setTimeout(show, 300);
  });
  addEventListener('scroll', () => (scrolled[state.depth] = scrollY), { passive: true });
  const phoneSetUp = () => {
    if (isPhone.matches) history.scrollRestoration = 'manual';
    // The lists aren't offered on a phone, so don't leave one on
    if (isPhone.matches && graph.list !== 'all') switchList('all');
  };
  phoneSetUp();
  isPhone.addEventListener('change', () => {
    phoneSetUp();
    showView();
  });
  $('mapback').addEventListener('click', goBack);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.view.type !== 'home') goHome();
  });
  groupMenu.addEventListener('change', () => goHome(groupMenu.value === '' ? NONE : +groupMenu.value));
  listMenu.addEventListener('change', () => {
    const { view } = state;
    const list = listMenu.value as ListKey;
    switchList(list);
    const open =
      view.type === 'company' || view.type === 'ripple'
        ? [view.company]
        : view.type === 'path'
          ? [view.from, view.to]
          : [];
    const gone =
      open.some((c) => !LISTS[list].has(c)) || (view.type === 'person' && !view.person.seats.length);
    if (gone) goHome();
    else showView();
  });
  $('connect').addEventListener('click', () => {
    const { view } = state;
    go(view.type === 'company' || view.type === 'ripple' ? 'connect-' + companyKey(view.company) : 'connect');
  });
  searchBox($<HTMLInputElement>('q'), $('hits'), {
    allow: ({ company }) => state.view.type !== 'connect' || (!!company && company !== state.view.from),
    take: ({ company, person }) => (company ? choose(company) : go(personHash(person))),
  });
}

async function start() {
  state.boards = readBoards(await loadFile());
  groupMenu.append(
    ...SECTORS.map((name, i) => el('option', { value: i }, name)),
    el('option', { value: DEFENSE }, 'Defense'),
    el('option', { value: EXECUTIVE }, 'Executive links'),
    el('option', { value: SAME_INDUSTRY }, 'Same industry'),
  );
  useList(state.boards, 'all');
  indexNames();
  startMap();
  startPanel();
  startFacts(matchMedia('(prefers-reduced-motion: reduce)').matches);
  listen();
  showView();
}

start().catch((error) => {
  console.error(error);
  $('panel').replaceChildren(
    el('h2', {}, 'The board data didn’t load'),
    el('p', {}, 'Check your connection, then reload the page.'),
  );
});
