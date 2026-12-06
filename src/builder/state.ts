import { isChannelSlug, isHexColor, parseWidgetSettings, widgetSearchParams } from '../shared/settings';
import { usesLatest, usesLive } from '../shared/tokens';
import {
  BACKGROUNDS,
  DEFAULT_COLOR,
  DEFAULT_MIN_KICKS,
  DEFAULT_TEXT,
  EFFECTS,
  EVENT_TYPES,
  EVENT_TEXT,
  FONT_PRESETS,
  SPEEDS,
  emptyMessages,
  type Background,
  type Effect,
  type Speed,
  type WidgetKind,
  type WidgetSettings,
} from '../shared/types';

const SAVED_KEY = 'kickwidgets';
const RECENT_KEY = 'kickwidgets:recent';
const RECENT_LIMIT = 8;

export const NOTICES: Record<string, string> = {
  unavailable: 'Kick connection is not configured. Please contact the site owner.',
  cancelled: 'Kick connection was cancelled or expired. Please try again.',
  failed: 'Could not connect to Kick. Please try again.',
};

const initialSettings = (kind: WidgetKind = 'text'): WidgetSettings => ({
  channel: '',
  text: kind === 'event' ? EVENT_TEXT : DEFAULT_TEXT,
  effect: 'shimmer',
  background: 'none',
  color: DEFAULT_COLOR,
  backgroundColor: '',
  animateBackground: true,
  smallFirst: false,
  bump: false,
  font: 'grotesk',
  kind,
  events: [...EVENT_TYPES],
  minKicks: DEFAULT_MIN_KICKS,
  messages: emptyMessages(),
  speed: 1,
});

export type Drafts = Record<WidgetKind, WidgetSettings>;

interface Bootstrap {
  drafts: Drafts;
  tab: WidgetKind;
  notice: string;
  connected: boolean;
}

function readSaved(): WidgetSettings | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SAVED_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const draft = initialSettings(raw.kind === 'event' ? 'event' : 'text');
    if (draft.kind === 'text' && typeof raw.text === 'string') draft.text = raw.text;
    if (EFFECTS.includes(raw.effect as Effect)) draft.effect = raw.effect;
    if (SPEEDS.includes(Number(raw.speed) as Speed)) draft.speed = Number(raw.speed) as Speed;
    if (BACKGROUNDS.includes(raw.background as Background)) draft.background = raw.background;
    draft.animateBackground = raw.animateBackground !== false;
    draft.smallFirst = raw.smallFirst === true;
    draft.bump = raw.bump === true;
    if (raw.font === 'custom') {
      const family = typeof raw.customFont === 'string' ? raw.customFont.trim() : '';
      draft.font = family ? `custom:${family}` : 'grotesk';
    } else if (FONT_PRESETS.includes(raw.font)) {
      draft.font = raw.font;
    }
    if (typeof raw.color === 'string' && isHexColor(raw.color.replace(/^#/, ''))) {
      draft.color = raw.color.replace(/^#/, '');
    }
    if (typeof raw.backgroundColor === 'string') {
      draft.backgroundColor = raw.backgroundColor.replace(/^#/, '');
    }
    if (Array.isArray(raw.events)) draft.events = EVENT_TYPES.filter(type => raw.events.includes(type));
    if (Number.isSafeInteger(raw.minKicks) && raw.minKicks >= 1) draft.minKicks = raw.minKicks;
    for (const key of Object.keys(draft.messages) as (keyof typeof draft.messages)[]) {
      if (typeof raw.messages?.[key] === 'string') draft.messages[key] = raw.messages[key];
    }
    return draft;
  } catch {
    return null;
  }
}

/** Applies the OAuth round-trip state, but never the URL's own channel parameter. */
export function bootstrap(): Bootstrap {
  const params = new URLSearchParams(location.search);
  const color = params.get('color');
  const notice = params.get('notice') ?? '';
  const connected = params.get('connected') === '1';
  const drafts: Drafts = { text: initialSettings(), event: initialSettings('event') };
  let tab: WidgetKind = 'text';
  if (isHexColor(color)) drafts.text.color = color;

  if (connected || notice) {
    const saved = readSaved();
    if (saved) {
      drafts[saved.kind] = { ...saved, channel: '' };
      tab = saved.kind;
      if (connected) drafts[saved.kind].color = isHexColor(color) ? color : saved.color;
    }
    try {
      sessionStorage.removeItem(SAVED_KEY);
    } catch {}
    params.delete('connected');
    params.delete('notice');
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
    return { drafts, tab, notice: NOTICES[notice] ? notice : '', connected };
  }
  return { drafts, tab, notice: '', connected: false };
}

export function saveBeforeConnect(draft: WidgetSettings): void {
  const fontChoice = draft.font.startsWith('custom:') ? 'custom' : draft.font;
  try {
    sessionStorage.setItem(
      SAVED_KEY,
      JSON.stringify({
        kind: draft.kind,
        text: draft.text,
        effect: draft.effect,
        speed: String(draft.speed),
        background: draft.background,
        backgroundColor: draft.backgroundColor ? `#${draft.backgroundColor}` : '',
        animateBackground: draft.animateBackground,
        smallFirst: draft.smallFirst,
        bump: draft.bump,
        font: fontChoice,
        customFont: draft.font.startsWith('custom:') ? draft.font.slice(7) : '',
        messages: draft.messages,
        events: draft.events,
        minKicks: draft.minKicks,
        color: `#${draft.color}`,
      }),
    );
  } catch {
    // Losing the draft is better than blocking the login redirect.
  }
}

export function validateWidgetUrl(value: string): URL | null {
  if (value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.origin !== location.origin || url.pathname !== '/overlay' || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function widgetUrl(draft: WidgetSettings, channel: string): string {
  if (!isHexColor(draft.color)) return '';
  if (draft.background !== 'none' && draft.backgroundColor && !isHexColor(draft.backgroundColor)) return '';
  if (draft.kind === 'event' && draft.events.length === 0) return '';
  if (draft.kind === 'event' && draft.events.includes('kicks') && draft.minKicks < 1) return '';
  if (usesLive(draft.text) && !isChannelSlug(channel)) return '';
  const url = new URL('/overlay', location.origin);
  url.search = widgetSearchParams({ ...draft, channel: channel.toLowerCase() }).toString();
  return url.toString();
}

export function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter((item): item is string => {
        if (typeof item !== 'string' || item.length > 2048) return false;
        try {
          const url = new URL(item);
          return url.origin === location.origin && url.pathname === '/overlay';
        } catch {
          return false;
        }
      })
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

export function saveRecent(url: string): string[] {
  const list = readRecent().filter(item => item !== url);
  list.unshift(url);
  const trimmed = list.slice(0, RECENT_LIMIT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(trimmed));
  } catch {
    // Recent widgets are a convenience; ignore storage failures.
  }
  return trimmed;
}

export function clearRecent(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {}
}

export function recentLabel(url: string): string {
  const params = new URL(url).searchParams;
  const settings = parseWidgetSettings(params);
  if (settings.kind === 'event' || params.has('event') || usesLatest(settings.text)) return 'Latest event';
  return settings.text.replace(/\n+/g, ' · ') || 'Untitled widget';
}
