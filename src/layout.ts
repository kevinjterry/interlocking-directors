// Where each company goes: one block per sector around a ring, on a grid, with the best connected in the middle.
import { SECTORS, type Company } from './data.ts';
import { graph } from './graph.ts';

/** A company's square has the area of a circle of its radius. This is half its side, for a radius of 1. */
export const HALF_SIDE = Math.sqrt(Math.PI) / 2;
/** The width of a grid cell, just larger than the biggest square */
export const CELL = 19;

export interface Cluster {
  sector: number;
  size: number;
  x: number;
  y: number;
  /** The box its squares ended up in, for placing the label */
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
  above: boolean;
  /** -1 or 1 when the label goes to the left or right instead */
  side: number;
}
export let clusters: Cluster[] = [];

/** `beside` puts the labels of the outermost sectors next to them when the map is tall */
export function layout(wide: boolean, beside = true) {
  const { companies } = graph;
  const members = SECTORS.map((_, sector) => companies.filter((c) => c.sector === sector));
  const scale = Math.sqrt(companies.length / 500) + 0.05;
  const radiusX = (wide ? 365 : 235) * scale;
  const radiusY = (wide ? 235 : 350) * scale;
  const centers = placeAroundEllipse(
    members.map((m) => (m.length ? Math.sqrt(m.length) + 1.2 : 0)),
    radiusX,
    radiusY,
  );
  members.forEach((list, sector) => {
    // Every sector sits on the same grid, so rows and columns line up across the map
    const column = Math.round(centers[sector].x / CELL);
    const row = Math.round(centers[sector].y / CELL);
    const cells = cellsFromMiddle(list.length);
    list
      .toSorted((a, b) => b.links.size - a.links.size || a.name.localeCompare(b.name))
      .forEach((c, i) => {
        c.x = (column + cells[i][0]) * CELL;
        c.y = (row + cells[i][1]) * CELL;
      });
  });
  clusters = members.map((list, sector) => measure(list, sector, centers[sector], wide || !beside, radiusY));
}

/** The cells of a block as close to square as the count allows, nearest the middle first. Spare cells are left
 * empty at the corners. */
function cellsFromMiddle(count: number): [number, number][] {
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const middleX = (columns - 1) / 2;
  const middleY = (rows - 1) / 2;
  const distance = ([x, y]: [number, number]) => Math.hypot(x - middleX, y - middleY);
  return Array.from({ length: columns * rows }, (_, i): [number, number] => [
    i % columns,
    Math.floor(i / columns),
  ])
    .sort((a, b) => distance(a) - distance(b) || a[1] - b[1] || a[0] - b[0])
    .slice(0, count)
    .map(([x, y]) => [x - Math.floor(middleX), y - Math.floor(middleY)]);
}

/** Centers spaced along the ellipse by arc length, so each gets room in proportion to its weight */
function placeAroundEllipse(weights: number[], radiusX: number, radiusY: number) {
  const POINTS = 2000;
  const start = -Math.PI * 0.8;
  const arc = [0];
  for (let i = 1; i <= POINTS; i++) {
    const angle = start + (2 * Math.PI * (i - 0.5)) / POINTS;
    arc.push(arc[i - 1] + Math.hypot(radiusX * Math.sin(angle), radiusY * Math.cos(angle)));
  }
  const total = weights.reduce((a, b) => a + b);
  let used = 0;
  return weights.map((weight) => {
    const middle = ((used + weight / 2) / total) * arc[POINTS];
    used += weight;
    const angle = start + (2 * Math.PI * arc.findIndex((length) => length >= middle)) / POINTS;
    return { x: radiusX * Math.cos(angle), y: radiusY * Math.sin(angle) };
  });
}

function measure(
  list: Company[],
  sector: number,
  { x, y }: { x: number; y: number },
  wide: boolean,
  radiusY: number,
): Cluster {
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
  return {
    sector,
    size: list.length,
    x,
    y,
    left: Math.min(...list.map((c) => c.x - c.radius)),
    right: Math.max(...list.map((c) => c.x + c.radius)),
    top: Math.min(...list.map((c) => c.y - c.radius)),
    bottom: Math.max(...list.map((c) => c.y + c.radius)),
    centerX: mean(list.map((c) => c.x)),
    centerY: mean(list.map((c) => c.y)),
    above: y < 0,
    side: !wide && Math.abs(y) < radiusY * 0.85 ? Math.sign(x) : 0,
  };
}
