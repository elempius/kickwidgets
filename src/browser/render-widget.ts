import { fontFamily } from '../shared/settings';
import { SPEEDS, type Background, type Effect, type WidgetSettings } from '../shared/types';
import { WIDGET_MARKUP } from '../shared/widget-markup';

const DURATIONS: Record<Effect, number> = {
  shimmer: 3.8,
  pulse: 3,
  reveal: 4.4,
  cascade: 4.2,
  wave: 1.6,
  focus: 4.4,
  rise: 4.4,
  outline: 4.4,
  flip: 4.6,
  echo: 4,
  scatter: 4.6,
  'type-on': 4.8,
};
const DELAYS: Partial<Record<Effect, number>> = { cascade: 38, wave: 65, scatter: 35 };
const SPLIT_EFFECTS = new Set<Effect>(['cascade', 'wave', 'scatter']);
const fitted = new WeakSet<HTMLElement>();
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const segment = (value: string): string[] => (segmenter ? Array.from(segmenter.segment(value), part => part.segment) : Array.from(value));

interface RenderOptions {
  effect: Effect;
  background: Background;
  animateBackground: boolean;
  speed: number;
  smallFirst: boolean;
}

function fitText(sample: HTMLElement): void {
  sample.style.fontSize = '';
  if (sample.clientWidth && sample.scrollWidth > sample.clientWidth) {
    sample.style.fontSize = `${(parseFloat(getComputedStyle(sample).fontSize) * sample.clientWidth) / sample.scrollWidth}px`;
  }
}

/** Fills a `.stage` element with the shared widget markup and returns its text layer. */
export function mountWidget(stage: HTMLElement): HTMLElement {
  stage.innerHTML = WIDGET_MARKUP;
  const sample = stage.querySelector<HTMLElement>('.sample')!;
  if (!fitted.has(stage)) {
    fitted.add(stage);
    window.addEventListener('resize', () => fitText(sample));
    document.fonts?.ready.then(() => fitText(sample)).catch(() => {});
  }
  return sample;
}

export function renderWidget(stage: HTMLElement, text: string, options: RenderOptions): void {
  const sample = stage.querySelector<HTMLElement>('.sample');
  if (!sample) return;
  const rate = SPEEDS.includes(options.speed as (typeof SPEEDS)[number]) ? options.speed : 1;
  const small = options.smallFirst ? 'on' : 'off';
  const layoutChanged = stage.dataset.smallFirst !== small;
  stage.dataset.backgroundMotion = options.animateBackground ? 'on' : 'off';
  stage.dataset.smallFirst = small;
  stage.style.setProperty('--text-duration', `${(DURATIONS[options.effect] || DURATIONS.shimmer) / rate}s`);
  stage.style.setProperty('--glyph-delay', `${(DELAYS[options.effect] || 0) / rate}ms`);
  const unchanged =
    !layoutChanged &&
    stage.dataset.effect === options.effect &&
    stage.dataset.background === options.background &&
    sample.dataset.text === text;
  if (unchanged) return;
  stage.dataset.effect = options.effect;
  stage.dataset.background = options.background;
  sample.dataset.text = text;
  stage.setAttribute('aria-label', text || 'Empty text');
  const chars = segment(text);

  if (SPLIT_EFFECTS.has(options.effect) || options.smallFirst) {
    sample.replaceChildren();
    let index = 0;
    for (const line of text.split('\n')) {
      const row = document.createElement('span');
      row.className = 'line';
      if (SPLIT_EFFECTS.has(options.effect)) {
        for (const char of segment(line)) {
          const glyph = document.createElement('span');
          glyph.className = 'glyph';
          glyph.style.setProperty('--i', String(index++));
          glyph.textContent = char;
          row.append(glyph);
        }
      } else {
        row.textContent = line || '\u00a0';
      }
      sample.append(row);
    }
  } else {
    sample.textContent = text;
  }
  sample.style.setProperty('--steps', String(Math.max(1, chars.length)));
  fitText(sample);
}

const REVEAL_MS = 700;
const BURN_LETTER_MS = 800;
const BURN_STAGGER_MS = 20;
const BURN_MAX_STAGGER_MS = 400;
const burnTimers = new WeakMap<HTMLElement, { reveal: ReturnType<typeof setTimeout>; cleanup: ReturnType<typeof setTimeout> }>();

export function revealNewText(stage: HTMLElement): void {
  const sample = stage.querySelector<HTMLElement>('.sample:not(.burn-ghost)');
  if (!sample || typeof sample.animate !== 'function') return;
  const accent = getComputedStyle(sample).color || '#39ff14';
  sample.animate(
    [
      { opacity: 0, filter: 'blur(14px)', transform: 'translateY(0.3em) scale(0.94)' },
      { opacity: 0.95, filter: 'blur(1.5px)', transform: 'translateY(0.03em) scale(1.01)', textShadow: `0 0 18px ${accent}`, offset: 0.6 },
      { opacity: 1, filter: 'blur(0)', transform: 'translateY(0) scale(1)' },
    ],
    { duration: REVEAL_MS, easing: 'ease-in-out' },
  );
}

/** Burns the currently rendered text away, hiding the new text until the old one is gone. */
export function burnOldText(stage: HTMLElement): void {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    stage.classList.remove('burning');
    return;
  }
  const widget = stage.querySelector<HTMLElement>('.widget');
  if (!widget) return;

  const timers = burnTimers.get(stage);
  if (timers) {
    clearTimeout(timers.reveal);
    clearTimeout(timers.cleanup);
    burnTimers.delete(stage);
  }
  for (const ghost of widget.querySelectorAll('.burn-ghost')) ghost.remove();

  const sample = widget.querySelector<HTMLElement>('.sample');
  const text = sample?.dataset.text;
  if (!sample || !text || text === '—') {
    stage.classList.remove('burning');
    return;
  }

  stage.classList.add('burning');
  const ghost = sample.cloneNode(true) as HTMLElement;
  ghost.classList.add('burn-ghost');
  ghost.replaceChildren();
  let index = 0;
  for (const line of text.split('\n')) {
    const row = document.createElement('span');
    row.className = 'line';
    for (const char of segment(line)) {
      const glyph = document.createElement('span');
      glyph.className = 'glyph';
      glyph.style.setProperty('--burn-delay', `${Math.min(index++ * BURN_STAGGER_MS, BURN_MAX_STAGGER_MS)}ms`);
      glyph.textContent = char;
      row.append(glyph);
    }
    ghost.append(row);
  }
  widget.append(ghost);

  const reveal = setTimeout(() => {
    revealNewText(stage);
    stage.classList.remove('burning');
    burnTimers.delete(stage);
  }, BURN_LETTER_MS + BURN_MAX_STAGGER_MS);
  const cleanup = setTimeout(() => ghost.remove(), 1700);
  burnTimers.set(stage, { reveal, cleanup });
}

export function bumpWidget(stage: HTMLElement): void {
  stage.classList.remove('bump');
  void stage.offsetWidth;
  stage.classList.add('bump');
}

export function applyTheme(settings: Pick<WidgetSettings, 'color' | 'font' | 'backgroundColor'>): void {
  document.documentElement.style.setProperty('--accent', `#${settings.color}`);
  document.documentElement.style.setProperty('--font', fontFamily(settings.font));
  if (settings.backgroundColor) {
    document.documentElement.style.setProperty('--background-color', `#${settings.backgroundColor}`);
  } else {
    document.documentElement.style.removeProperty('--background-color');
  }
}
