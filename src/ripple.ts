// The ripple: one company's reach, lit up one degree at a time.
import type { Company } from './data.ts';
import { el, number, percent, plural } from './dom.ts';
import { rippleTo } from './map.ts';
import { state } from './state.ts';

const PAUSE = 1900; // between degrees, in milliseconds
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let timer = 0;

export function stopRipple() {
  clearTimeout(timer);
  timer = 0;
}

/** The controls, one row per degree, and the companies at the chosen degree */
export function rippleControls(describe: (c: Company) => Node): HTMLElement[] {
  const { view } = state;
  if (view.type !== 'ripple') return [];
  const rings: Company[][] = [];
  for (const [c, degree] of view.degrees) (rings[degree] ??= []).push(c);
  const last = rings.length - 1;
  const total = view.degrees.size - 1;

  const play = el('button', { class: 'btn', on: () => (timer ? pause() : start()) });
  const title = el('h3', {});
  const members = el('ul', { class: 'list' });
  let reached = 0;
  const rows = rings.slice(1).map((ring, i) => {
    reached += ring.length;
    const share =
      reached === total
        ? 'Everyone it can reach'
        : `${reached / total > 0.99 ? 'Over 99%' : percent(reached, total)} reached so far`;
    return el(
      'button',
      { class: 'row', on: () => (stopRipple(), show(i + 1)) },
      el('span', {}, plural(i + 1, 'degree'), el('small', {}, share)),
      el('em', {}, number(ring.length)),
    );
  });

  function show(step: number) {
    rippleTo(step);
    rows.forEach((row, i) => row.setAttribute('aria-pressed', String(i + 1 === step)));
    play.textContent = timer ? 'Pause' : step === last ? 'Play again' : 'Play';
    const ring = rings[step].toSorted((a, b) => b.links.size - a.links.size || a.name.localeCompare(b.name));
    title.textContent = `${plural(ring.length, 'company', 'companies')} at ${plural(step, 'degree')}`;
    members.replaceChildren(...ring.map((c) => el('li', {}, describe(c))));
  }
  function advance(step: number) {
    timer = step < last ? setTimeout(() => advance(step + 1), PAUSE) : 0;
    show(step);
  }
  function start() {
    const { step } = view as { step: number };
    advance(step >= last ? 1 : step + 1);
  }
  function pause() {
    stopRipple();
    show((view as { step: number }).step);
  }

  if (reducedMotion.matches) show(1);
  else advance(1);
  return [play, el('div', { class: 'rings' }, ...rows), title, members];
}
