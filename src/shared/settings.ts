import {
  BACKGROUNDS,
  DEFAULT_COLOR,
  DEFAULT_MIN_KICKS,
  DEFAULT_TEXT,
  EVENT_TEXT,
  EVENT_TYPES,
  EFFECTS,
  FONT_PRESETS,
  SPEEDS,
  emptyMessages,
  type Background,
  type Effect,
  type EventType,
  type FontPreset,
  type Speed,
  type WidgetSettings,
} from './types';

const HEX = /^[0-9a-f]{6}$/i;
const FONTS: Record<string, string> = {
  grotesk: '"Space Grotesk", "Segoe UI", sans-serif',
  system: 'system-ui, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
};
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export const isHexColor = (value: string | null | undefined): value is string => HEX.test(value ?? '');
export const isChannelSlug = (value: string | null | undefined): value is string => /^[a-z0-9_-]{1,25}$/i.test(value ?? '');

function cleanText(value: string | null | undefined, max = 120): string {
  return typeof value === 'string' ? value.replace(CONTROL_CHARS, '').slice(0, max) : '';
}

export function fontFamily(value: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw.startsWith('custom:')) {
    const family = cleanText(raw.slice(7), 120).trim();
    return family || FONTS.grotesk;
  }
  return FONTS[raw] || FONTS.grotesk;
}

export function parseWidgetSettings(params: URLSearchParams): WidgetSettings {
  const color = params.get('color');
  const backgroundColor = params.get('bgcolor');
  const effect = params.get('effect');
  const background = params.get('background');
  const kind = params.get('kind') === 'event' ? 'event' : 'text';
  const rate = Number(params.get('speed'));
  const messages = emptyMessages();
  for (const key of EVENT_TYPES) {
    messages[key] = cleanText(params.get(`${key}msg`));
  }
  const selected = (params.get('events') || '')
    .split(',')
    .map(value => value.trim())
    .filter((value): value is EventType => EVENT_TYPES.includes(value as EventType));
  const legacy = params.get('event');
  const events = selected.length
    ? EVENT_TYPES.filter(type => selected.includes(type))
    : legacy && EVENT_TYPES.includes(legacy as EventType)
      ? [legacy as EventType]
      : [...EVENT_TYPES];
  const kicksMin = Number(params.get('kicksmin'));
  const font = (params.get('font') || 'grotesk').slice(0, 130);
  return {
    channel: params.get('channel') || '',
    text: kind === 'event' ? EVENT_TEXT : (params.has('text') ? (params.get('text') as string) : DEFAULT_TEXT).slice(0, 120),
    effect: EFFECTS.includes(effect as Effect) ? (effect as Effect) : 'shimmer',
    background: BACKGROUNDS.includes(background as Background) ? (background as Background) : 'none',
    color: isHexColor(color) ? color : DEFAULT_COLOR,
    backgroundColor: isHexColor(backgroundColor) ? backgroundColor : '',
    animateBackground: params.get('bgmotion') !== '0',
    smallFirst: params.get('small') === '1',
    bump: params.get('bump') === '1',
    font: font.startsWith('custom:') || FONT_PRESETS.includes(font as FontPreset) ? font : 'grotesk',
    kind,
    events,
    minKicks: Number.isSafeInteger(kicksMin) && kicksMin >= 1 ? kicksMin : DEFAULT_MIN_KICKS,
    messages,
    speed: SPEEDS.includes(rate as Speed) ? (rate as Speed) : 1,
  };
}

/** Serializes only the settings that differ from the overlay defaults, in a stable order. */
export function widgetSearchParams(settings: WidgetSettings): URLSearchParams {
  const params = new URLSearchParams();
  if (settings.channel) params.set('channel', settings.channel);
  if (settings.kind === 'event') params.set('kind', 'event');
  if (settings.background !== 'none') {
    params.set('background', settings.background);
    if (settings.backgroundColor) params.set('bgcolor', settings.backgroundColor);
    if (!settings.animateBackground) params.set('bgmotion', '0');
  }
  if (settings.speed !== 1) params.set('speed', String(settings.speed));
  if (settings.smallFirst) params.set('small', '1');
  if (settings.bump) params.set('bump', '1');
  if (settings.kind === 'event' && settings.events.length < EVENT_TYPES.length) {
    params.set('events', settings.events.join(','));
  }
  if (settings.kind === 'event' && settings.events.includes('kicks') && settings.minKicks !== DEFAULT_MIN_KICKS) {
    params.set('kicksmin', String(settings.minKicks));
  }
  if (settings.font !== 'grotesk' && settings.font !== 'custom:') params.set('font', settings.font);
  for (const key of EVENT_TYPES) {
    const message = settings.messages[key].trim();
    if (message) params.set(`${key}msg`, message);
  }
  params.set('color', settings.color);
  params.set('effect', settings.effect);
  if (settings.kind === 'text') params.set('text', settings.text);
  return params;
}
