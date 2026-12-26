// The map itself: drawing on the canvas, zooming, panning and hovering.
import { SECTORS, SHORT_SECTORS, type Company, type Link } from './data.ts';
import { $, el, plural } from './dom.ts';
import { EXECUTIVE, executiveSeats, graph, groupLinks, inGroup, NONE } from './graph.ts';
import { CELL, clusters, HALF_SIDE, layout } from './layout.ts';
import { choose, goHome, state } from './state.ts';

interface Camera {
  x: number;
  y: number;
  zoom: number;
}
interface Picture {
  canvas: HTMLCanvasElement;
  camera: Camera | null;
}

const canvas = $<HTMLCanvasElement>('web');
const context = canvas.getContext('2d')!;
const tip = $('tip');
const stage = $('stage');
let bodyFont = '';
const CURVE = 0.22; // how far links bend toward the middle
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let width = 0;
let height = 0;
let wide: boolean | null = null;
let camera: Camera = { x: 0, y: 0, zoom: 1 };
let fitZoom = 1;
let hovered: Company | null = null;
/** Companies ringed because the reader is pointing at their name in the panel */
let pointed = new Set<Company>();
let colors = { background: '', ink: '', soft: '', edge: '', sectors: [] as string[] };
// What to emphasise, or null for everything
let litCompanies: Set<Company> | null = null;
let litLinks: Set<Link> | null = null;
/** How far the newest ring of a ripple has travelled, from 0 to 1 */
let spreading = 1;
let rippleFrame = 0;

const pixelRatio = () => Math.min(2, devicePixelRatio || 1);
const toX = (x: number, c = camera) => (x - c.x) * c.zoom + width / 2;
const toY = (y: number, c = camera) => (y - c.y) * c.zoom + height / 2;
const dotSize = (c: Company) => c.radius * (camera.zoom / fitZoom) ** 0.55 * Math.min(1.15, fitZoom);

function readColors() {
  bodyFont = getComputedStyle(document.body).fontFamily;
  const probe = el('i');
  document.body.append(probe);
  const read = (name: string) => {
    probe.style.color = `var(--${name})`;
    return getComputedStyle(probe).color;
  };
  colors = {
    background: read('bg'),
    ink: read('ink'),
    soft: read('soft'),
    edge: read('edge'),
    sectors: SECTORS.map((_, i) => read('s' + i)),
  };
  probe.remove();
  forgetPictures();
}

// ---- Emphasis

export function emphasise() {
  const { view, group } = state;
  litCompanies = litLinks = null;
  if (view.type === 'company') {
    litCompanies = new Set([view.company, ...view.company.links.keys()]);
    litLinks = new Set(view.company.links.values());
  } else if (view.type === 'person') {
    litCompanies = new Set(view.person.seats.map((s) => s.company));
    litLinks = new Set(graph.links.filter((l) => l.people.includes(view.person)));
  } else if (view.type === 'ripple') {
    const { degrees, step } = view;
    const reached = (c: Company) => (degrees.get(c) ?? Infinity) <= step;
    litCompanies = new Set([...degrees.keys()].filter(reached));
    // Only the links that carry the ripple outward, not those between companies at the same degree
    litLinks = new Set(
      graph.links.filter((l) => reached(l.a) && reached(l.b) && degrees.get(l.a) !== degrees.get(l.b)),
    );
  } else if (view.type === 'path') {
    const { route } = view;
    litCompanies = new Set(route ?? [view.from, view.to]);
    litLinks = new Set(route?.slice(1).map((c, i) => c.links.get(route[i])!));
  } else if (group >= 0) {
    litCompanies = new Set(graph.companies.filter((c) => inGroup(c, group)));
    litLinks = new Set(groupLinks(group));
  }
}

/** Light everything within this many degrees, with the newest ring travelling outward */
export function rippleTo(step: number) {
  const { view } = state;
  if (view.type !== 'ripple') return;
  const outward = step === view.step + 1;
  view.step = step;
  emphasise();
  cancelAnimationFrame(rippleFrame);
  spreading = 1;
  if (outward && !reducedMotion.matches) {
    const start = performance.now();
    const move = (now: number) => {
      spreading = Math.min(1, Math.max(0, (now - start) / 900));
      draw();
      if (spreading < 1) rippleFrame = requestAnimationFrame(move);
    };
    spreading = 0;
    rippleFrame = requestAnimationFrame(move);
  }
  draw();
}

/** The company a highlighted link takes its colour from, if any */
function linkOwner(link: Link): Company | null {
  const { view, group } = state;
  if (view.type === 'company' || view.type === 'ripple') return view.company;
  if (hovered && !litCompanies) return hovered;
  if (view.type !== 'home' || group < 0) return null;
  if (group === EXECUTIVE) return executiveSeats(link)[0].company;
  return inGroup(link.a, group) ? link.a : link.b;
}

// ---- Drawing

let queued = 0;
export function draw() {
  queued ||= requestAnimationFrame(() => {
    queued = 0;
    paint();
  });
}

function bend(link: Link, c = camera) {
  const ax = toX(link.a.x, c);
  const ay = toY(link.a.y, c);
  const bx = toX(link.b.x, c);
  const by = toY(link.b.y, c);
  const mx = ((ax + bx) / 2) * (1 - CURVE) + toX(0, c) * CURVE;
  const my = ((ay + by) / 2) * (1 - CURVE) + toY(0, c) * CURVE;
  return [ax, ay, mx, my, bx, by] as const;
}

// The faint links are the slow part, so they are kept as a picture. While the view moves, a picture of the
// whole web is stretched to fit; once it stops, the links on screen are drawn sharply again.
const newPicture = (): Picture => ({ canvas: document.createElement('canvas'), camera: null });
const wholeWeb = newPicture();
const sharp = newPicture();
let lastCamera: Camera | null = null;
let settleTimer = 0;
const sameView = (a: Camera | null, b: Camera) => a?.x === b.x && a.y === b.y && a.zoom === b.zoom;
function forgetPictures() {
  wholeWeb.camera = sharp.camera = lastCamera = null;
}

function drawPicture(picture: Picture, from: Camera) {
  const ratio = pixelRatio();
  const target = picture.canvas;
  if (target.width !== canvas.width || target.height !== canvas.height) {
    target.width = canvas.width;
    target.height = canvas.height;
  }
  const g = target.getContext('2d')!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  g.strokeStyle = colors.edge;
  g.lineWidth = 1;
  g.beginPath();
  for (const link of graph.links) {
    const [ax, ay, mx, my, bx, by] = bend(link, from);
    if (Math.max(ax, bx, mx) < 0 || Math.min(ax, bx, mx) > width) continue;
    if (Math.max(ay, by, my) < 0 || Math.min(ay, by, my) > height) continue;
    g.moveTo(ax, ay);
    g.quadraticCurveTo(mx, my, bx, by);
  }
  g.stroke();
  picture.camera = { ...from };
}

// ---- Pulses: now and then, a faint one travels along a link. Only on the overview, while nothing is pointed at
// or chosen.

const PULSE_TIME = 670;
const PULSE_GAP = 900;
let pulse: { link: Link; forward: boolean; start: number } | null = null;
let pulseTimer = 0;
let pulsesPaused = false;

const mayPulse = () =>
  !pulsesPaused &&
  !reducedMotion.matches &&
  !document.hidden &&
  !litCompanies &&
  !hovered &&
  !pointed.size &&
  state.view.type === 'home';

export function pausePulses(paused: boolean) {
  pulsesPaused = paused;
  draw();
}
/** Called after every drawing: keeps a pulse moving, or lines up the next one. Between pulses the map rests. */
function continuePulse() {
  if (!mayPulse()) {
    clearTimeout(pulseTimer);
    pulseTimer = 0;
    if (pulse) draw();
    pulse = null;
  } else if (pulse) {
    if (performance.now() - pulse.start > PULSE_TIME * 1.8) pulse = null;
    draw();
  } else {
    pulseTimer ||= setTimeout(() => {
      pulseTimer = 0;
      if (mayPulse()) startPulse();
      draw();
    }, PULSE_GAP);
  }
}
function startPulse() {
  const inSight = (c: Company) => {
    const [x, y] = [toX(c.x), toY(c.y)];
    return x > 0 && y > 0 && x < width && y < height;
  };
  for (let i = 0; i < 40; i++) {
    const link = graph.links[Math.floor(Math.random() * graph.links.length)];
    if (!link || !inSight(link.a) || !inSight(link.b)) continue;
    // Short links are hidden under the dots around them
    const length = Math.hypot(link.a.x - link.b.x, link.a.y - link.b.y) * camera.zoom;
    if (length < Math.min(width, height) * 0.3) continue;
    pulse = { link, forward: Math.random() < 0.5, start: performance.now() };
    return;
  }
}
/** Add a square, its corners slightly rounded, with about the same area as a circle of this radius */
function square(x: number, y: number, radius: number) {
  const half = radius * HALF_SIDE;
  context.roundRect(x - half, y - half, 2 * half, 2 * half, half * 0.36);
}

/** The trail goes under the dots, and the ring where it lands goes over them */
function drawPulse(part: 'trail' | 'ring') {
  if (!pulse || (part === 'ring' && performance.now() - pulse.start < PULSE_TIME)) return;
  const { link, forward } = pulse;
  let [ax, ay, mx, my, bx, by] = bend(link);
  if (!forward) [ax, ay, bx, by] = [bx, by, ax, ay];
  const raw = Math.max(0, performance.now() - pulse.start) / PULSE_TIME;
  const t = Math.min(1, raw);
  // Sets off gently, hurries through the middle and slows as it arrives
  const head = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
  const point = (p: number) => [
    (1 - p) ** 2 * ax + 2 * p * (1 - p) * mx + p * p * bx,
    (1 - p) ** 2 * ay + 2 * p * (1 - p) * my + p * p * by,
  ];
  const after = Math.min(1, Math.max(0, (raw - 1) / 0.8));
  const opened = 1 - (1 - after) ** 3;
  const fade = Math.min(1, t / 0.2) * (1 - after) ** 2;
  context.strokeStyle = context.fillStyle = colors.soft;
  context.lineCap = 'round';
  const strength = 0.4;
  // The path behind it glows faintly, with a brighter tail near the head
  const steps = 24;
  for (let i = 0; part === 'trail' && i < steps; i++) {
    const [p, q] = [(head * i) / steps, (head * (i + 1)) / steps];
    context.globalAlpha = strength * fade * (0.3 + 0.7 * (i / steps) ** 2);
    context.lineWidth = 1 + 0.8 * (i / steps) ** 2;
    context.beginPath();
    context.moveTo(...(point(p) as [number, number]));
    context.lineTo(...(point(q) as [number, number]));
    context.stroke();
  }
  if (part === 'trail' && raw < 1) {
    context.globalAlpha = strength * fade;
    context.beginPath();
    square(...(point(head) as [number, number]), 2.4);
    context.fill();
  } else if (part === 'ring') {
    // A ring opens around the company it reached
    const end = forward ? link.b : link.a;
    context.globalAlpha = strength * fade;
    context.lineWidth = 1.5;
    context.beginPath();
    square(toX(end.x), toY(end.y), dotSize(end) + 2 + 7 * opened);
    context.stroke();
  }
  context.lineCap = 'butt';
}

function drawFaintLinks(moving: boolean) {
  if (moving && camera.zoom < fitZoom * 2.5 && !sameView(sharp.camera, camera)) {
    if (!wholeWeb.camera) drawPicture(wholeWeb, fitAll());
    const from = wholeWeb.camera!;
    const scale = camera.zoom / from.zoom;
    const left = toX(from.x) - (width / 2) * scale;
    const top = toY(from.y) - (height / 2) * scale;
    context.drawImage(wholeWeb.canvas, left, top, width * scale, height * scale);
  } else {
    if (!sameView(sharp.camera, camera)) drawPicture(sharp, camera);
    context.drawImage(sharp.canvas, 0, 0, width, height);
  }
}

/** In a ripple, a dot lights up when the ripple arrives */
const isLit = (c: Company) => {
  const { view } = state;
  if (!litCompanies || pointed.has(c)) return true;
  if (!litCompanies.has(c)) return false;
  return view.type !== 'ripple' || spreading > 0.8 || view.degrees.get(c)! < view.step;
};

function drawDot(c: Company) {
  const x = toX(c.x);
  const y = toY(c.y);
  const size = dotSize(c);
  if (x < -20 || y < -20 || x > width + 20 || y > height + 20) return;
  const outline = (radius: number) => {
    context.beginPath();
    square(x, y, radius);
  };
  context.globalAlpha = 1;
  context.fillStyle = colors.background;
  outline(size + Math.min(1.5, 1.3 * fitZoom));
  context.fill();
  context.globalAlpha = isLit(c) ? 1 : 0.2;
  context.fillStyle = colors.sectors[c.sector];
  outline(size);
  context.fill();
  const { view } = state;
  const chosen =
    ((view.type === 'company' || view.type === 'ripple') && c === view.company) ||
    (view.type === 'connect' && c === view.from) ||
    (view.type === 'path' && (c === view.from || c === view.to));
  if (c === hovered || chosen || pointed.has(c)) {
    context.globalAlpha = 1;
    context.lineWidth = 2;
    context.strokeStyle = colors.ink;
    outline(size + 3.5);
    context.stroke();
  }
}

function paint() {
  const moving = !!lastCamera && !sameView(lastCamera, camera);
  lastCamera = { ...camera };
  // At full size, a finger on a phone's map scrolls the page. Zoomed in, it moves the map.
  stage.classList.toggle('zoomed', isZoomedIn());
  if (moving) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(draw, 120);
  }
  const ratio = pixelRatio();
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const hoverLinks = hovered && !litCompanies ? new Set(hovered.links.values()) : null;
  context.globalAlpha = litLinks ? 0.05 : hoverLinks ? 0.1 : width < 800 ? 0.13 : 0.24;
  drawFaintLinks(moving);
  drawPulse('trail');

  const inFront = (c: Company) =>
    litCompanies ? litCompanies.has(c) : hoverLinks ? c === hovered || hovered!.links.has(c) : false;
  for (const c of graph.companies) if (!inFront(c)) drawDot(c);
  const { view } = state;
  const strong = litLinks ?? hoverLinks;
  if (strong) {
    const many = strong.size > 60;
    for (const link of strong) {
      const owner = linkOwner(link);
      let [ax, ay, mx, my, bx, by] = bend(link);
      context.globalAlpha = many ? 0.45 : 0.9;
      if (view.type === 'ripple') {
        const from = view.degrees.get(link.a)!;
        const to = view.degrees.get(link.b)!;
        if (Math.max(from, to) < view.step) context.globalAlpha = 0.12;
        else if (spreading < 1) {
          // Draw only the part of the curve the ripple has covered
          if (from > to) [ax, ay, bx, by] = [bx, by, ax, ay];
          const t = 1 - (1 - spreading) ** 2;
          const [nx, ny] = [mx + (bx - mx) * t, my + (by - my) * t];
          [mx, my] = [ax + (mx - ax) * t, ay + (my - ay) * t];
          [bx, by] = [mx + (nx - mx) * t, my + (ny - my) * t];
        }
      }
      context.lineWidth = (many ? 0.8 : 1.4) + (link.people.length - 1) * 1.3;
      context.strokeStyle = owner ? colors.sectors[owner.sector] : colors.ink;
      context.beginPath();
      context.moveTo(ax, ay);
      context.quadraticCurveTo(mx, my, bx, by);
      context.stroke();
    }
  }
  for (const c of graph.companies) if (inFront(c)) drawDot(c);
  // Ringed dots go on top so their neighbors don't cover them
  if (view.type === 'ripple') drawDot(view.company);
  pointed.forEach(drawDot);
  drawPulse('ring');
  drawLabels();
  continuePulse();
}

function drawLabels() {
  const { view, group } = state;
  const taken: number[][] = [];
  context.globalAlpha = 1;
  context.lineJoin = 'round';
  context.textBaseline = 'middle';
  context.textAlign = 'center';

  /** Draw text unless it would leave the map or cover another label */
  const put = (text: string, x: number, y: number, font: string, color: string) => {
    context.font = font;
    const half = context.measureText(text).width / 2 + 3;
    const [left, top, right, bottom] = [x - half, y - 9, x + half, y + 9];
    if (left < 0 || right > width || top < 0 || bottom > height) return false;
    if (taken.some((t) => left < t[2] && right > t[0] && top < t[3] && bottom > t[1])) return false;
    taken.push([left, top, right, bottom]);
    context.lineWidth = 4;
    context.strokeStyle = colors.background;
    context.strokeText(text, x, y);
    context.fillStyle = color;
    context.fillText(text, x, y);
    return true;
  };

  const named = new Set<Company>();
  const nameCompany = (c: Company, bold = false) => {
    if (named.has(c)) return;
    named.add(c);
    const x = toX(c.x);
    const y = toY(c.y);
    if (x < 0 || y < 0 || x > width || y > height) return;
    const offset = dotSize(c) + 12;
    const font = `${bold ? 650 : 500} 13px ${bodyFont}`;
    if (!put(c.name, x, y - offset, font, colors.ink)) put(c.name, x, y + offset, font, colors.ink);
  };
  // The companies in question come first, and no label may cover their squares
  const main = new Set([...pointed].filter((c) => c !== hovered));
  if (view.type === 'company' || view.type === 'ripple') main.add(view.company);
  if (view.type === 'connect' && view.from) main.add(view.from);
  if (view.type === 'path') (view.route ?? [view.from, view.to]).forEach((c) => main.add(c));
  if (view.type === 'person') litCompanies?.forEach((c) => main.add(c));
  for (const c of main) {
    const half = dotSize(c) + 2;
    taken.push([toX(c.x) - half, toY(c.y) - half, toX(c.x) + half, toY(c.y) + half]);
  }
  main.forEach((c) => nameCompany(c, true));

  const sectorFont = `650 ${wide ? 14 : 13}px ${bodyFont}`;
  for (const cluster of clusters) {
    if (!cluster.size) continue;
    const full = wide && width >= 800 ? SECTORS[cluster.sector] : SHORT_SECTORS[cluster.sector];
    const short = SHORT_SECTORS[cluster.sector];
    const above = toY(cluster.top) - 16;
    const below = toY(cluster.bottom) + 16;
    const [near, far, step] = cluster.above ? [above, below, -18] : [below, above, 18];
    const color = !litCompanies || group === cluster.sector ? colors.ink : colors.soft;
    /** Label the cluster if there is room at this height, keeping labels on the map when only just off it */
    const label = (text: string, y: number, mayCover = true) => {
      context.font = sectorFont;
      const half = context.measureText(text).width / 2 + 5;
      let x = toX(cluster.centerX);
      if (cluster.side) x = cluster.side < 0 ? toX(cluster.left) - half - 3 : toX(cluster.right) + half + 3;
      else if (x < -80 || x > width + 80) return true;
      const nearX = Math.min(width - half, Math.max(half, x));
      const nearY = Math.min(height - 12, Math.max(12, y));
      if (Math.abs(nearX - x) >= 60 || Math.abs(nearY - y) >= 60) return true;
      const covers = (c: Company) =>
        Math.abs(toX(c.x) - nearX) < half - 4 + dotSize(c) && Math.abs(toY(c.y) - nearY) < 7 + dotSize(c);
      if (!mayCover && graph.companies.some(covers)) return false;
      return put(text, nearX, nearY, sectorFont, color);
    };
    if (cluster.side) label(short, toY(cluster.centerY));
    else
      void (
        label(full, near, false) ||
        label(short, near, false) ||
        label(short, near + step, false) ||
        label(full, near) ||
        label(short, near) ||
        label(short, near + step) ||
        (height > 220 && label(short, far))
      );
  }

  const zoomedIn = camera.zoom / fitZoom > 1.7;
  if (view.type === 'ripple') {
    // Name the newest ring when it is small enough to read
    const ring = graph.ranked.filter((c) => view.degrees.get(c) === view.step);
    if (spreading === 1 && (zoomedIn || ring.length <= 20)) ring.forEach((c) => nameCompany(c));
  } else if (
    view.type === 'home' && isPhone()
      ? CELL * camera.zoom > 38
      : zoomedIn || (litCompanies && view.type !== 'home')
  )
    for (const c of graph.ranked) if (!litCompanies || litCompanies.has(c)) nameCompany(c);
}

// ---- Camera

/** The view that shows a set of companies */
function frame(companies: Iterable<Company>, maxZoom: number): Camera {
  const xs = [...companies].map((c) => c.x);
  const ys = [...companies].map((c) => c.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const marginX = width < 600 ? 14 : wide ? Math.min(90, width * 0.09) : 84;
  const marginY = Math.min(48, Math.max(28, height * 0.12));
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    zoom: Math.min(
      maxZoom,
      (width - 2 * marginX) / (right - left + 20),
      (height - 2 * marginY) / (bottom - top + 20),
    ),
  };
}
const fitAll = () => frame(graph.companies, 3);
const isPhone = () => width < 600;
const isZoomedIn = () => camera.zoom > fitZoom * 1.02;

let flight = 0;
function flyTo(target: Camera) {
  cancelAnimationFrame(flight);
  if (reducedMotion.matches) {
    camera = target;
    draw();
    return;
  }
  const from = { ...camera };
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / 450));
    const eased = 1 - (1 - t) ** 3;
    camera = {
      x: from.x + (target.x - from.x) * eased,
      y: from.y + (target.y - from.y) * eased,
      zoom: from.zoom * (target.zoom / from.zoom) ** eased,
    };
    draw();
    if (t < 1) flight = requestAnimationFrame(step);
  };
  flight = requestAnimationFrame(step);
}
function zoomAt(px: number, py: number, factor: number) {
  cancelAnimationFrame(flight);
  const zoom = Math.min(fitZoom * 14, Math.max(fitZoom * (isPhone() ? 1 : 0.6), camera.zoom * factor));
  const x = (px - width / 2) / camera.zoom + camera.x;
  const y = (py - height / 2) / camera.zoom + camera.y;
  camera = { zoom, x: x - (px - width / 2) / zoom, y: y - (py - height / 2) / zoom };
  draw();
}
/** Move only if something highlighted is out of sight */
export function reveal() {
  const { type } = state.view;
  if (isPhone() && (type === 'home' || type === 'connect')) {
    const sector = type === 'home' ? graph.companies.filter((c) => c.sector === state.group) : [];
    return flyTo(sector.length ? frame(sector, fitZoom * 5) : fitAll());
  }
  if (!litCompanies || state.view.type === 'home') return;
  const edge = 24;
  const { view } = state;
  const subject = view.type === 'ripple' ? [...view.degrees.keys()] : [...litCompanies];
  const hidden = subject.some((c) => {
    const x = toX(c.x);
    const y = toY(c.y);
    return x < edge || y < edge || x > width - edge || y > height - edge;
  });
  if (hidden) flyTo(frame(subject, fitZoom * 2.5));
}
/** Lay the map out again after the list changes */
export function resetMap() {
  layout(!!wide);
  forgetPictures();
  camera = fitAll();
  fitZoom = camera.zoom;
}
function resize() {
  const box = stage.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const wasFitted = !width || Math.abs(camera.zoom - fitZoom) < 0.001;
  width = box.width;
  height = box.height;
  canvas.width = Math.round(width * pixelRatio());
  canvas.height = Math.round(height * pixelRatio());
  // A phone's map is always laid out wide, so that it fills the screen from side to side
  const nowWide = width >= height || width < 600;
  if (nowWide !== wide) {
    wide = nowWide;
    resetMap();
  } else {
    forgetPictures();
    const fitted = fitAll();
    fitZoom = fitted.zoom;
    if (wasFitted) camera = fitted;
  }
  paint();
}

// ---- Pointer

function nearest(
  px: number,
  py: number,
  reach: number,
  among: Iterable<Company> = graph.companies,
): Company | null {
  let found: Company | null = null;
  let closest = reach;
  for (const c of among) {
    const distance = Math.hypot(toX(c.x) - px, toY(c.y) - py) - dotSize(c);
    if (distance < closest) {
      closest = distance;
      found = c;
    }
  }
  return found;
}

/** A finger is wider than a company on a small map, so the first tap zooms in on a sector */
function tapWithFinger(px: number, py: number) {
  const lit = state.view.type !== 'home' && litCompanies ? nearest(px, py, 20, litCompanies) : null;
  if (lit) return choose(lit);
  if (CELL * camera.zoom >= 12) {
    const c = nearest(px, py, 18);
    if (c) choose(c);
    return;
  }
  let sector = -1;
  let closest = 24;
  for (const c of clusters) {
    if (!c.size) continue;
    const dx = Math.max(toX(c.left) - px, 0, px - toX(c.right));
    const dy = Math.max(toY(c.top) - py, 0, py - toY(c.bottom));
    const middle = Math.hypot(toX(c.centerX) - px, toY(c.centerY) - py) / 1000;
    if (Math.hypot(dx, dy) + middle < closest) {
      closest = Math.hypot(dx, dy) + middle;
      sector = c.sector;
    }
  }
  if (sector < 0) return;
  // On the overview this also lists the sector's companies in the panel
  if (isPhone() && state.view.type === 'home') goHome(sector);
  else
    flyTo(
      frame(
        graph.companies.filter((c) => c.sector === sector),
        fitZoom * 5,
      ),
    );
}

/** Show where companies are on the map while their names are pointed at in the panel */
export function pointAt(companies: Company[]) {
  const onList = companies.filter((c) => graph.companies.includes(c));
  pointed = new Set(onList);
  const [c] = onList;
  const x = c && toX(c.x);
  const y = c && toY(c.y);
  const inSight = c && x > 0 && y > 0 && x < width && y < height;
  if (onList.length === 1 && inSight) setHover(c, [x, y]);
  else setHover(null);
  draw();
}

export function setHover(c: Company | null, point?: [number, number]) {
  if (c !== hovered) {
    hovered = c;
    canvas.classList.toggle('hot', !!c);
    draw();
    if (c) {
      const { view } = state;
      const link = view.type === 'company' ? view.company.links.get(c) : null;
      tip.replaceChildren(
        el('b', {}, c.name),
        link && view.type === 'company'
          ? `Shares ${link.people.map((p) => p.name).join(', ')} with ${view.company.name}`
          : view.type === 'ripple' && view.degrees.get(c)
            ? `${plural(view.degrees.get(c)!, 'degree')} from ${view.company.name}`
            : c.links.size
              ? `Shares directors with ${plural(c.links.size, 'company', 'companies')}`
              : 'Shares no directors with the others',
      );
    }
  }
  tip.hidden = !c;
  if (!c || !point) return;
  const [x, y] = point;
  tip.style.left = Math.max(6, Math.min(width - tip.offsetWidth - 6, x + 14)) + 'px';
  tip.style.top = (y + tip.offsetHeight + 20 > height ? y - tip.offsetHeight - 12 : y + 16) + 'px';
}

function listen() {
  const at = (e: MouseEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  /** How far a press may wander and still count as a click or tap */
  const slack = (e: PointerEvent) => (e.pointerType === 'mouse' ? 5 : 10);
  const touches = new Map<number, [number, number]>();
  let moved = 0;
  let spread = 0;
  let middle: [number, number] = [0, 0];

  canvas.addEventListener('pointerdown', (e) => {
    cancelAnimationFrame(flight);
    canvas.setPointerCapture(e.pointerId);
    if (!touches.size) moved = 0;
    touches.set(e.pointerId, at(e));
    spread = 0;
    setHover(null);
  });
  canvas.addEventListener('pointermove', (e) => {
    const now = at(e);
    const before = touches.get(e.pointerId);
    if (!before) {
      if (e.pointerType === 'mouse') setHover(nearest(...now, 8), now);
      return;
    }
    moved += Math.hypot(now[0] - before[0], now[1] - before[1]);
    touches.set(e.pointerId, now);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const between: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (spread) {
        camera.x -= (between[0] - middle[0]) / camera.zoom;
        camera.y -= (between[1] - middle[1]) / camera.zoom;
        zoomAt(...between, distance / spread);
      }
      middle = between;
      spread = distance;
      moved = 99;
    } else if (moved > slack(e) && (e.pointerType === 'mouse' || isZoomedIn() || !isPhone())) {
      canvas.classList.add('drag');
      camera.x -= (now[0] - before[0]) / camera.zoom;
      camera.y -= (now[1] - before[1]) / camera.zoom;
      draw();
    }
  });
  const lift = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    spread = 0;
    if (touches.size) return;
    canvas.classList.remove('drag');
    // Back at full size, the map settles into the middle again
    if (e.pointerType !== 'mouse' && isPhone() && !isZoomedIn()) flyTo(fitAll());
    if (e.type !== 'pointerup' || moved > slack(e)) return;
    if (e.pointerType !== 'mouse') return tapWithFinger(...at(e));
    const c = nearest(...at(e), 8);
    if (c) choose(c);
    else if (state.view.type !== 'home' && state.view.type !== 'connect') goHome();
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', () => setHover(null));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      setHover(null);
      const amount = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 16 : 1)));
      zoomAt(...at(e), Math.exp(-amount * (e.ctrlKey ? 0.012 : 0.004)));
    },
    { passive: false },
  );
  $('zin').addEventListener('click', () => {
    // The middle of the web is empty, so zoom toward the chosen company or the closest dot
    const { view } = state;
    const target =
      view.type === 'company' || view.type === 'ripple'
        ? view.company
        : nearest(width / 2, height / 2, Infinity);
    if (target) zoomAt(toX(target.x), toY(target.y), 1.5);
  });
  $('zout').addEventListener('click', () => zoomAt(width / 2, height / 2, 1 / 1.5));
  $('fit').addEventListener('click', () => {
    if (isPhone() && state.view.type === 'home') goHome(NONE);
    else flyTo(fitAll());
  });
}

/** Read the page's colours and font again, then redraw */
export function restyleMap() {
  readColors();
  draw();
}

export function startMap() {
  readColors();
  listen();
  resize();
  // Labels are drawn on the canvas, so they need a redraw once the font arrives
  void Promise.all([500, 650].map((w) => document.fonts.load(`${w} 13px ${bodyFont}`, 'Aa'))).then(
    restyleMap,
  );
  new ResizeObserver(resize).observe(stage);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', restyleMap);
  document.addEventListener('visibilitychange', draw);
}
