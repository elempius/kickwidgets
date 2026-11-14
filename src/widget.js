export const effects = ['shimmer', 'pulse', 'reveal', 'cascade', 'wave', 'focus', 'rise', 'outline', 'flip', 'echo', 'scatter', 'type-on'];
export const backgroundStyles = ['none', 'brush', 'panel', 'ink'];
export const textSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const effectDurations = { shimmer: 3.8, pulse: 3, reveal: 4.4, cascade: 4.2, wave: 1.6, focus: 4.4, rise: 4.4, outline: 4.4, flip: 4.6, echo: 4, scatter: 4.6, 'type-on': 4.8 };

export const widgetArt = `<div class="widget"><svg class="widget-art brush" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><defs><path id="brush-path" d="M20 30 52 23 86 25 112 19 183 22 232 17 273 21 333 15 383 22 371 30 390 34 376 43 385 53 370 59 378 69 358 74 370 82 344 89 300 88 260 94 213 91 166 97 121 93 71 98 31 90 43 82 17 78 32 67 10 62 28 54 15 48 35 42Z"/></defs><use href="#brush-path" class="art-shape"/><use href="#brush-path" class="brush-reveal"/><path class="brush-detail" d="M43 30 83 26M291 88l52-5M24 69l25-3" stroke-width="3" stroke-linecap="round"/></svg><svg class="widget-art panel" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path class="art-shape" d="M47 20H375L353 100H25Z"/><path class="panel-track" d="M47 20H375L353 100H25Z"/><path class="panel-border" pathLength="100" d="M47 20H375L353 100H25Z"/></svg><svg class="widget-art ink" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path class="art-shape" d="M40 52 62 39 48 27 78 33 95 19 113 29 150 20 167 30 196 17 219 29 249 20 268 30 294 19 307 35 342 29 331 44 365 49 348 60 368 72 337 75 345 90 315 84 295 101 274 88 240 101 222 90 188 103 166 90 130 100 112 86 80 96 72 80 44 81 57 68Z"/><g class="art-detail"><circle cx="22" cy="36" r="5"/><circle cx="35" cy="91" r="4"/><circle cx="377" cy="33" r="5"/><circle cx="367" cy="94" r="4"/><circle cx="82" cy="13" r="3"/><circle cx="321" cy="108" r="3"/></g></svg><span class="sample" aria-hidden="true"></span></div>`;

export const widgetCss = `
.stage{display:grid;place-items:center;overflow:hidden;perspective:700px}
.widget{position:relative;display:inline-grid;place-items:center;max-width:100%;min-width:0;font-size:clamp(1rem,8vw,6rem)}
[data-background=brush] .widget,[data-background=panel] .widget,[data-background=ink] .widget{padding:.2em .7em}
.widget-art{display:none;position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
[data-background=brush] .brush,[data-background=panel] .panel,[data-background=ink] .ink{display:block}
.brush-reveal{fill:color-mix(in srgb,var(--background-color,var(--accent)) 55%,#101910);opacity:0}
[data-background=brush] .brush-reveal{animation:brush-paint 6s ease-in-out infinite}
@keyframes brush-paint{0%,5%{clip-path:inset(0 100% 0 0);opacity:0}22%,76%{clip-path:inset(0);opacity:.3}93%,100%{clip-path:inset(0);opacity:0}}
.panel-track{fill:none;stroke:color-mix(in srgb,var(--background-color,var(--accent)) 30%,#101910);stroke-width:1.5}
.panel-border{fill:none;stroke:var(--background-color,var(--accent));stroke-width:2.5;stroke-dasharray:18 82;opacity:.8}
[data-background=panel] .panel-border{animation:panel-border 3.5s linear infinite}
@keyframes panel-border{from{stroke-dashoffset:0}to{stroke-dashoffset:-100}}
[data-background=ink] .art-detail circle{transform-box:fill-box;transform-origin:center;animation:ink-spark 2.8s ease-in-out infinite}
[data-background=ink] .art-detail circle:nth-child(2){animation-delay:.25s}[data-background=ink] .art-detail circle:nth-child(3){animation-delay:.5s}[data-background=ink] .art-detail circle:nth-child(4){animation-delay:.75s}[data-background=ink] .art-detail circle:nth-child(5){animation-delay:1s}[data-background=ink] .art-detail circle:nth-child(6){animation-delay:1.25s}
@keyframes ink-spark{0%,100%{opacity:.45;transform:scale(.75)}50%{opacity:1;transform:scale(1.4)}}
.art-shape{fill:color-mix(in srgb,var(--background-color,var(--accent)) 24%,#101910)}.art-detail{fill:color-mix(in srgb,var(--background-color,var(--accent)) 38%,#101910)}.brush-detail{fill:none;stroke:color-mix(in srgb,var(--background-color,var(--accent)) 38%,#101910)}
.sample{position:relative;z-index:1;display:inline-block;max-width:100%;min-width:0;padding:.15em 0;color:var(--accent);font:700 clamp(1rem,8vw,6rem)/1.3 "Space Grotesk","Segoe UI",sans-serif;letter-spacing:-.055em;text-align:center;text-shadow:0 0 16px color-mix(in srgb,var(--accent) 20%,transparent);white-space:pre}
.glyph{transform-origin:50% 100%}
[data-effect=shimmer] .sample{background:linear-gradient(105deg,var(--accent) 0%,var(--accent) 40%,#fff 50%,var(--accent) 60%,var(--accent) 100%);background-size:240% 100%;background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:transparent;animation:shimmer var(--text-duration,3.8s) ease-in-out infinite alternate}
@keyframes shimmer{to{background-position:100% 0}}
[data-effect=pulse] .sample{animation:pulse var(--text-duration,3s) ease-in-out infinite}@keyframes pulse{0%,100%{opacity:.65;transform:scale(.98)}50%{opacity:1;transform:scale(1);text-shadow:0 0 24px var(--accent)}}
[data-effect=reveal] .sample{clip-path:inset(0 100% 0 0);animation:reveal var(--text-duration,4.4s) cubic-bezier(.7,0,.3,1) infinite}@keyframes reveal{0%,8%{clip-path:inset(0 100% 0 0)}40%,68%{clip-path:inset(0)}88%,100%{clip-path:inset(0 0 0 100%)}}
[data-effect=cascade] .glyph{display:inline-block;opacity:0;filter:blur(4px);transform:translateY(.45em) rotateX(30deg);animation:settle var(--text-duration,4.2s) cubic-bezier(.2,.75,.25,1) infinite;animation-delay:calc(var(--i)*var(--glyph-delay,38ms))}@keyframes settle{0%,8%{opacity:0;filter:blur(4px);transform:translateY(.45em) rotateX(30deg)}23%,74%{opacity:1;filter:blur(0);transform:translateY(0) rotateX(0)}90%,100%{opacity:0;filter:blur(3px);transform:translateY(-.15em)}}
[data-effect=wave] .glyph{display:inline-block;animation:wave var(--text-duration,1.6s) ease-in-out infinite;animation-delay:calc(var(--i)*var(--glyph-delay,65ms))}@keyframes wave{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
[data-effect=focus] .sample{animation:focus var(--text-duration,4.4s) ease-in-out infinite}@keyframes focus{0%,10%{opacity:0;filter:blur(12px);transform:scale(1.04)}30%,70%{opacity:1;filter:blur(0);transform:scale(1)}90%,100%{opacity:0;filter:blur(8px);transform:scale(.98)}}
[data-effect=rise] .sample{animation:rise var(--text-duration,4.4s) cubic-bezier(.22,1,.36,1) infinite}@keyframes rise{0%,8%{opacity:0;transform:translateY(35px)}30%,70%{opacity:1;transform:translateY(0)}90%,100%{opacity:0;transform:translateY(-15px)}}
[data-effect=outline] .sample{-webkit-text-stroke:1px var(--accent);paint-order:stroke fill;animation:outline var(--text-duration,4.4s) ease-in-out infinite}@keyframes outline{0%,12%{color:transparent;text-shadow:none}35%,70%{color:var(--accent)}90%,100%{color:transparent;text-shadow:none}}
[data-effect=flip] .sample{animation:flip var(--text-duration,4.6s) cubic-bezier(.22,1,.36,1) infinite}@keyframes flip{0%,8%{opacity:0;transform:rotateX(-75deg) translateY(.25em)}32%,70%{opacity:1;transform:rotateX(0) translateY(0)}90%,100%{opacity:0;transform:rotateX(60deg) translateY(-.15em)}}
[data-effect=echo] .sample{animation:echo var(--text-duration,4s) ease-in-out infinite}@keyframes echo{0%,100%{text-shadow:0 0 16px color-mix(in srgb,var(--accent) 20%,transparent)}50%{text-shadow:-.08em 0 color-mix(in srgb,var(--accent) 35%,transparent),.08em 0 color-mix(in srgb,var(--accent) 35%,transparent)}}
[data-effect=scatter] .glyph{display:inline-block;opacity:0;animation:scatter var(--text-duration,4.6s) cubic-bezier(.22,1,.36,1) infinite;animation-delay:calc(var(--i)*var(--glyph-delay,35ms))}[data-effect=scatter] .glyph:nth-child(even){animation-name:scatter-even}@keyframes scatter{0%,8%{opacity:0;transform:translateY(-.6em) rotate(-12deg)}30%,70%{opacity:1;transform:translateY(0) rotate(0)}90%,100%{opacity:0;transform:translateY(.4em) rotate(8deg)}}@keyframes scatter-even{0%,8%{opacity:0;transform:translateY(.6em) rotate(12deg)}30%,70%{opacity:1;transform:translateY(0) rotate(0)}90%,100%{opacity:0;transform:translateY(-.4em) rotate(-8deg)}}
[data-effect=type-on] .sample{animation:type-on var(--text-duration,4.8s) steps(var(--steps,1),end) infinite}@keyframes type-on{0%,8%{clip-path:inset(0 100% 0 0)}55%,75%{clip-path:inset(0)}100%{clip-path:inset(0 100% 0 0)}}
[data-background-motion=off] .widget-art,[data-background-motion=off] .widget-art *{animation:none!important}[data-background-motion=off] .panel-border{stroke-dasharray:none;opacity:.5}
@media(prefers-reduced-motion:reduce){.stage *{animation:none!important}.panel-border{stroke-dasharray:none;opacity:.5}[data-effect=reveal] .sample{clip-path:none}[data-effect=cascade] .glyph,[data-effect=scatter] .glyph{opacity:1;filter:none;transform:none}}
`;

export const widgetScript = `(() => {
  const stage = document.querySelector('.stage');
  const sample = stage.querySelector('.sample');
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  function fit() {
    sample.style.fontSize = '';
    if (sample.clientWidth && sample.scrollWidth > sample.clientWidth) {
      sample.style.fontSize = (parseFloat(getComputedStyle(sample).fontSize) * sample.clientWidth / sample.scrollWidth) + 'px';
    }
  }
  const durations = ${JSON.stringify(effectDurations)}, speeds = ${JSON.stringify(textSpeeds)}, delays = { cascade: 38, wave: 65, scatter: 35 };
  const effects = ${JSON.stringify(effects)}, backgrounds = ${JSON.stringify(backgroundStyles)};
  window.parseWidgetSettings = params => {
    const color = params.get('color'), backgroundColor = params.get('bgcolor'), rate = Number(params.get('speed'));
    return {
      channel: params.get('channel') || '',
      text: (params.has('text') ? params.get('text') : 'Subs: <subs_total>').slice(0, 120),
      effect: effects.includes(params.get('effect')) ? params.get('effect') : 'shimmer',
      background: backgrounds.includes(params.get('background')) ? params.get('background') : 'none',
      color: /^[0-9a-f]{6}$/i.test(color || '') ? color : '39ff14',
      backgroundColor: /^[0-9a-f]{6}$/i.test(backgroundColor || '') ? backgroundColor : '',
      animateBackground: params.get('bgmotion') !== '0',
      speed: speeds.includes(rate) ? rate : 1
    };
  };
  window.renderWidget = (text, effect, background = 'none', animateBackground = true, speed = 1) => {
    const rate = speeds.includes(Number(speed)) ? Number(speed) : 1;
    stage.dataset.backgroundMotion = animateBackground ? 'on' : 'off';
    stage.style.setProperty('--text-duration', ((durations[effect] || durations.shimmer) / rate) + 's');
    stage.style.setProperty('--glyph-delay', ((delays[effect] || 0) / rate) + 'ms');
    if (stage.dataset.effect === effect && stage.dataset.background === background && sample.dataset.text === text) return;
    stage.dataset.effect = effect;
    stage.dataset.background = background;
    sample.dataset.text = text;
    stage.setAttribute('aria-label', text || 'Empty text');
    const chars = segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);
    if (['cascade', 'wave', 'scatter'].includes(effect)) {
      sample.replaceChildren();
      chars.forEach((char, i) => {
        const glyph = document.createElement('span');
        glyph.className = 'glyph';
        glyph.style.setProperty('--i', i);
        glyph.textContent = char;
        sample.append(glyph);
      });
    } else {
      sample.textContent = text;
      sample.style.setProperty('--steps', Math.max(1, chars.length));
    }
    fit();
  };
  window.addEventListener('resize', fit);
  document.fonts.ready.then(fit);
})();`;
