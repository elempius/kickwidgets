import type { LastToken } from './tokens';
import type { EventType, LatestEvent, Messages } from './types';

const eventName = (event: LatestEvent): string => (typeof event.name === 'string' && event.name ? event.name : 'Someone');

function defaultMessage(event: LatestEvent, name: string): string {
  if (event.type === 'gifts' && Number.isInteger(event.amount)) {
    return `${name} gifted ${event.amount} ${event.amount === 1 ? 'sub' : 'subs'}`;
  }
  if (event.type === 'kicks' && Number.isInteger(event.amount)) {
    return `${name} gifted ${event.amount} ${event.amount === 1 ? 'kick' : 'kicks'}`;
  }
  if (event.type === 'renewal' && Number.isInteger(event.months)) {
    return `${name} resubbed for ${event.months} ${event.months === 1 ? 'month' : 'months'}`;
  }
  return `${name} subscribed`;
}

function messageText(event: unknown, messages: Messages | undefined): string {
  if (!event || typeof event !== 'object') return '—';
  const latest = event as LatestEvent;
  const name = eventName(latest);
  const template = messages?.[latest.type as EventType]?.trim();
  if (!template) return defaultMessage(latest, name);
  return template.replace(/\{(name|amount|months)\}/g, (_match, field: 'name' | 'amount' | 'months') => {
    if (field === 'name') return name;
    const value = latest[field];
    return Number.isInteger(value) ? String(value) : '—';
  });
}

export function latestValues(event: unknown, messages: Messages | undefined): Record<LastToken, string> {
  const latest = event && typeof event === 'object' ? (event as LatestEvent) : null;
  return {
    '<last_event>': messageText(latest, messages),
    '<last_name>': latest && typeof latest.name === 'string' && latest.name ? latest.name : '—',
    '<last_amount>': latest && Number.isInteger(latest.amount) ? String(latest.amount) : '—',
    '<last_months>': latest && Number.isInteger(latest.months) ? String(latest.months) : '—',
  };
}
