// Where each dot goes: one cluster per sector around a ring, with well-connected companies drifting inward.
import { SECTORS, type Company } from './data.ts';
import { graph } from './graph.ts';

export interface Cluster {
  sector: number;
  size: number;
  x: number;
  y: number;
  /** The box its dots ended up in, for placing the label */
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

const STEPS = 260;

export function layout(wide: boolean) {
  const { companies, links } = graph;
  const members = SECTORS.map((_, sector) => companies.filter((c) => c.sector === sector));
  const scale = Math.sqrt(companies.length / 500);
  const radiusX = (wide ? 345 : 225) * scale;
  const radiusY = (wide ? 225 : 330) * scale;
  const centers = placeAroundEllipse(
    members.map((m) => (m.length ? Math.sqrt(m.length) + 1.2 : 0)),
    radiusX,
    radiusY,
  );

  // Start each cluster as a spiral, best connected in the middle
  members.forEach((list, sector) =>
    list
      .toSorted((a, b) => b.links.size - a.links.size)
      .forEach((c, i) => {
        const angle = i * 2.39996;
        const distance = 8 * Math.sqrt(i);
        c.x = centers[sector].x + distance * Math.cos(angle);
        c.y = centers[sector].y + distance * Math.sin(angle);
      }),
  );

  const row = companies.slice();
  const reach = 2 * Math.max(...companies.map((c) => c.radius)) + 16;
  for (let step = 0; step < STEPS; step++) {
    const cool = 1 - step / STEPS;
    // Links pull gently
    for (const { a, b } of links) {
      const dx = (b.x - a.x) * 0.0022 * cool;
      const dy = (b.y - a.y) * 0.0022 * cool;
      a.x += dx;
      a.y += dy;
      b.x -= dx;
      b.y -= dy;
    }
    // Clusters hold together, with unconnected companies on the outside
    for (const c of companies) {
      const out = c.links.size ? 1 : 1.12;
      const pull = 0.035 * (cool + 0.15);
      c.x += (centers[c.sector].x * out - c.x) * pull;
      c.y += (centers[c.sector].y * out - c.y) * pull;
    }
    separate(row, reach);
  }
  clusters = members.map((list, sector) => measure(list, sector, centers[sector], wide, radiusY));
}

/** Push overlapping dots apart. Sorted by x, each dot only needs comparing with the few beside it. */
function separate(row: Company[], reach: number) {
  row.sort((a, b) => a.x - b.x);
  for (let i = 0; i < row.length; i++) {
    for (let j = i + 1; j < row.length; j++) {
      const a = row[i];
      const b = row[j];
      const dx = b.x - a.x;
      if (dx > reach) break;
      const dy = b.y - a.y;
      const gap = a.radius + b.radius + (a.sector === b.sector ? 4 : 16);
      if (Math.abs(dx) > gap || Math.abs(dy) > gap) continue;
      const distance = Math.hypot(dx, dy) || 0.01;
      if (distance >= gap) continue;
      const push = ((gap - distance) / distance) * 0.42;
      a.x -= dx * push;
      a.y -= dy * push;
      b.x += dx * push;
      b.y += dy * push;
    }
  }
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
