import widgetCssText from './widget.css';
import widgetClient from './widget-client.js';

export const effects = ['shimmer', 'pulse', 'reveal', 'cascade', 'wave', 'focus', 'rise', 'outline', 'flip', 'echo', 'scatter', 'type-on'];
export const backgroundStyles = ['none', 'brush', 'panel', 'ink'];
export const textSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const effectDurations = { shimmer: 3.8, pulse: 3, reveal: 4.4, cascade: 4.2, wave: 1.6, focus: 4.4, rise: 4.4, outline: 4.4, flip: 4.6, echo: 4, scatter: 4.6, 'type-on': 4.8 };

export const widgetCss = widgetCssText;
export const widgetScript = widgetClient.trimEnd()
  .replace('__WIDGET_DURATIONS__', JSON.stringify(effectDurations))
  .replace('__WIDGET_SPEEDS__', JSON.stringify(textSpeeds))
  .replace('__WIDGET_EFFECTS__', JSON.stringify(effects))
  .replace('__WIDGET_BACKGROUNDS__', JSON.stringify(backgroundStyles));

export const widgetArt = `<div class="widget"><svg class="widget-art brush" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><defs><path id="brush-path" d="M20 30 52 23 86 25 112 19 183 22 232 17 273 21 333 15 383 22 371 30 390 34 376 43 385 53 370 59 378 69 358 74 370 82 344 89 300 88 260 94 213 91 166 97 121 93 71 98 31 90 43 82 17 78 32 67 10 62 28 54 15 48 35 42Z"/></defs><use href="#brush-path" class="art-shape"/><use href="#brush-path" class="brush-reveal"/><path class="brush-detail" d="M43 30 83 26M291 88l52-5M24 69l25-3" stroke-width="3" stroke-linecap="round"/></svg><svg class="widget-art panel" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path class="art-shape" d="M47 20H375L353 100H25Z"/><path class="panel-track" d="M47 20H375L353 100H25Z"/><path class="panel-border" pathLength="100" d="M47 20H375L353 100H25Z"/></svg><svg class="widget-art ink" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path class="art-shape" d="M40 52 62 39 48 27 78 33 95 19 113 29 150 20 167 30 196 17 219 29 249 20 268 30 294 19 307 35 342 29 331 44 365 49 348 60 368 72 337 75 345 90 315 84 295 101 274 88 240 101 222 90 188 103 166 90 130 100 112 86 80 96 72 80 44 81 57 68Z"/><g class="art-detail"><circle cx="22" cy="36" r="5"/><circle cx="35" cy="91" r="4"/><circle cx="377" cy="33" r="5"/><circle cx="367" cy="94" r="4"/><circle cx="82" cy="13" r="3"/><circle cx="321" cy="108" r="3"/></g></svg><span class="sample" aria-hidden="true"></span></div>`;
