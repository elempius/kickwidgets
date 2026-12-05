(() => {
  const stage = document.querySelector('.stage');
  const sample = stage.querySelector('.sample');
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  function fit() {
    sample.style.fontSize = '';
    if (sample.clientWidth && sample.scrollWidth > sample.clientWidth) {
      sample.style.fontSize = (parseFloat(getComputedStyle(sample).fontSize) * sample.clientWidth / sample.scrollWidth) + 'px';
    }
  }
  const durations = __WIDGET_DURATIONS__, speeds = __WIDGET_SPEEDS__, delays = { cascade: 38, wave: 65, scatter: 35 };
  const effects = __WIDGET_EFFECTS__, backgrounds = __WIDGET_BACKGROUNDS__;
  const fonts = {
    grotesk: '"Space Grotesk", "Segoe UI", sans-serif',
    system: 'system-ui, "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "SFMono-Regular", Menlo, monospace'
  };
  window.fontFamily = value => {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (raw.startsWith('custom:')) {
      const family = raw.slice(7).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120).trim();
      return family || fonts.grotesk;
    }
    return fonts[raw] || fonts.grotesk;
  };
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
      smallFirst: params.get('small') === '1',
      bump: params.get('bump') === '1',
      font: (params.get('font') || 'grotesk').slice(0, 130),
      event: ['new', 'renewal', 'gifts', 'kicks'].includes(params.get('event')) ? params.get('event') : '',
      messages: Object.fromEntries(['new', 'renewal', 'gifts', 'kicks'].map(key => {
        const raw = params.get(key + 'msg');
        return [key, typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) : ''];
      })),
      speed: speeds.includes(rate) ? rate : 1
    };
  };
  window.formatValue = value => typeof value === 'number' ? value.toLocaleString('en-US') : value;
  window.renderWidget = (text, effect, background = 'none', animateBackground = true, speed = 1, smallFirst = false) => {
    const rate = speeds.includes(Number(speed)) ? Number(speed) : 1, small = smallFirst ? 'on' : 'off';
    const layoutChanged = stage.dataset.smallFirst !== small;
    stage.dataset.backgroundMotion = animateBackground ? 'on' : 'off';
    stage.dataset.smallFirst = small;
    stage.style.setProperty('--text-duration', ((durations[effect] || durations.shimmer) / rate) + 's');
    stage.style.setProperty('--glyph-delay', ((delays[effect] || 0) / rate) + 'ms');
    if (!layoutChanged && stage.dataset.effect === effect && stage.dataset.background === background && sample.dataset.text === text) return;
    stage.dataset.effect = effect;
    stage.dataset.background = background;
    sample.dataset.text = text;
    stage.setAttribute('aria-label', text || 'Empty text');
    const chars = segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);
    if (['cascade', 'wave', 'scatter'].includes(effect) || smallFirst) {
      sample.replaceChildren();
      let i = 0;
      for (const line of text.split('\n')) {
        const row = document.createElement('span');
        row.className = 'line';
        if (['cascade', 'wave', 'scatter'].includes(effect)) {
          const lineChars = segmenter ? Array.from(segmenter.segment(line), part => part.segment) : Array.from(line);
          for (const char of lineChars) {
            const glyph = document.createElement('span');
            glyph.className = 'glyph';
            glyph.style.setProperty('--i', i++);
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
    sample.style.setProperty('--steps', Math.max(1, chars.length));
    fit();
  };
  window.addEventListener('resize', fit);
  document.fonts.ready.then(fit);
})();