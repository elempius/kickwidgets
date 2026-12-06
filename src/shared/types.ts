export const EFFECTS = [
  'shimmer',
  'pulse',
  'reveal',
  'cascade',
  'wave',
  'focus',
  'rise',
  'outline',
  'flip',
  'echo',
  'scatter',
  'type-on',
] as const;
export const BACKGROUNDS = ['none', 'brush', 'panel', 'ink'] as const;
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const EVENT_TYPES = ['new', 'renewal', 'gifts', 'kicks'] as const;
export const FONT_PRESETS = ['grotesk', 'system', 'serif', 'mono'] as const;

export type Effect = (typeof EFFECTS)[number];
export type Background = (typeof BACKGROUNDS)[number];
export type Speed = (typeof SPEEDS)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type WidgetKind = 'text' | 'event';
export type FontPreset = (typeof FONT_PRESETS)[number];

export const DEFAULT_COLOR = '39ff14';
export const DEFAULT_MIN_KICKS = 100;
export const DEFAULT_TEXT = 'Subs: <subs_total>';
export const EVENT_TEXT = '<last_event>';

export type Messages = Record<EventType, string>;

export const emptyMessages = (): Messages => ({ new: '', renewal: '', gifts: '', kicks: '' });

export interface EventFilters {
  types: EventType[];
  minKicks: number;
}

export interface LatestEvent {
  type: EventType;
  name: string;
  amount?: number;
  months?: number;
  at: number;
}

export interface WidgetSettings {
  channel: string;
  text: string;
  effect: Effect;
  background: Background;
  color: string;
  backgroundColor: string;
  animateBackground: boolean;
  smallFirst: boolean;
  bump: boolean;
  font: string;
  kind: WidgetKind;
  events: EventType[];
  minKicks: number;
  messages: Messages;
  speed: Speed;
}
