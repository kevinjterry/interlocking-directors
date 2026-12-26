import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readBoards, type BoardFile, type Company } from '../src/data.ts';
import {
  executiveSeats,
  graph,
  isExecutiveLink,
  isSameIndustry,
  shortestRoutes,
  useList,
} from '../src/graph.ts';

const row = (name: string, sp500 = 1): BoardFile['companies'][number] => [
  name,
  name,
  'Energy',
  '',
  '',
  sp500,
  0,
  'full',
  1,
  0,
  0,
  name < 'C' ? 'Drilling' : 'Pipes',
];
// A-B and A-C share a person, B-D and C-D share a person, and E stands alone. D is not in the S&P 500.
const boards = readBoards({
  asOf: '2026-01-01',
  notCovered: [],
  sources: [],
  boardSources: [],
  companies: [row('A'), row('B'), row('C'), row('D', 0), row('E')],
  people: [
    ['1', 'One'],
    ['2', 'Two'],
    ['3', 'Three'],
    ['4', 'Four'],
    ['5', 'Five'],
  ],
  seats: [
    [0, 0, 1, 'CEO'],
    [0, 1, 0, ''],
    [1, 0, 0, ''],
    [1, 2, 0, ''],
    [2, 1, 0, ''],
    [2, 3, 0, ''],
    [3, 2, 0, ''],
    [3, 3, 0, ''],
    [4, 4, 0, ''],
  ],
});
const [a, b, , d, e] = boards.companies;
const names = (route: Company[]) => route.map((c) => c.name).join('');

test('links companies that share a director', () => {
  useList(boards, 'all');
  assert.equal(graph.links.length, 4);
  assert.equal(graph.main.size, 4);
  assert.equal(a.links.get(b)?.people[0].name, 'One');
});
test('finds every shortest route', () => {
  useList(boards, 'all');
  const routes = shortestRoutes(a, d)!;
  assert.equal(routes.total, 2);
  assert.deepEqual([names(routes.nth(0)), names(routes.nth(1))].sort(), ['ABD', 'ACD']);
  assert.equal(shortestRoutes(a, e), null);
});
test('counts only seats on the chosen list', () => {
  useList(boards, 'sp');
  assert.equal(graph.companies.length, 4);
  assert.equal(graph.links.length, 2);
});
test('spots links made by an executive', () => {
  useList(boards, 'all');
  const executive = graph.links.filter(isExecutiveLink);
  assert.equal(executive.length, 1);
  assert.equal(executiveSeats(executive[0])[0].company, a);
});
test('spots links inside one industry', () => {
  useList(boards, 'all');
  const same = graph.links.filter(isSameIndustry).map((l) => names([l.a, l.b]));
  assert.deepEqual(same.sort(), ['AB', 'CD']);
});
test('the published data holds together', () => {
  const file: BoardFile = JSON.parse(
    readFileSync(new URL('../public/data/boards.json', import.meta.url), 'utf8'),
  );
  const real = readBoards(file);
  assert.ok(real.seats.every((s) => s.person && s.company));
  assert.ok(real.companies.every((c) => c.sector >= 0 && c.field));
  useList(real, 'all');
  assert.ok(graph.main.size > 500);
});
