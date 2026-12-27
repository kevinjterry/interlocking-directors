// The sources page: everything the site is built from, with links to the original publishers.
import './fonts.ts';
import './style.css';
import { edgarUrl, loadFile, MEANING, REPOSITORY, reportUrl } from './data.ts';
import { $, el, externalLink, longDate, readable } from './dom.ts';

const INTRO: Record<string, string> = {
  'Company lists':
    'Which companies are included. The rankings belong to their publishers, so get them there.',
  Boards: 'Who sits on each board. These are public records, free to download from the SEC.',
  'Research and law': 'Behind the facts that don’t come from our own counts.',
};

async function start() {
  const file = await loadFile();
  const groups = [...new Set(file.sources.map((s) => s.group))];
  const sections = groups.map((group) =>
    el(
      'section',
      {},
      el('h2', {}, group),
      el('p', {}, INTRO[group]),
      el(
        'ul',
        {},
        ...file.sources
          .filter((s) => s.group === group)
          .map((s) =>
            el(
              'li',
              s.id ? { id: s.id } : {},
              externalLink(s.url, s.title),
              el('small', {}, s.by),
              el('span', {}, `${s.used}.`),
              el('small', {}, `Read ${readable(s.read)}`),
            ),
          ),
      ),
    ),
  );
  const boards = file.boardSources
    .map(([i, url, asOf]) => ({
      name: file.companies[i][0],
      url: url || edgarUrl(file.companies[i][8]),
      asOf,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  $('sources').append(
    el(
      'p',
      {},
      `Last updated ${longDate(file.asOf)}. Boards change often, so some seats may have changed since.`,
    ),
    el('p', {}, MEANING),
    ...sections,
    el(
      'section',
      {},
      el('h2', {}, 'Boards we looked up one by one'),
      el(
        'p',
        {},
        'The SEC’s insider filings don’t fully cover these companies, so each board has its own source.',
      ),
      el(
        'ul',
        { class: 'columns' },
        ...boards.map((b) => el('li', {}, externalLink(b.url, b.name), el('small', {}, readable(b.asOf)))),
      ),
    ),
  );
  $('sources').append(
    el(
      'footer',
      {},
      'Open source under the MIT license · ',
      externalLink(REPOSITORY, 'View on GitHub'),
      ' · ',
      externalLink(reportUrl('sources or data'), 'Report an error'),
    ),
  );
  // The sections didn't exist when the browser first looked for the linked entry
  const linked = location.hash && document.getElementById(location.hash.slice(1));
  if (linked) {
    linked.classList.add('linked');
    linked.scrollIntoView();
  }
}

start().catch((error) => {
  console.error(error);
  $('sources').append(el('p', {}, 'The list of sources didn’t load. Reload the page to try again.'));
});
