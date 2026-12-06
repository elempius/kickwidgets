import { DEFAULT_MIN_KICKS, EVENT_TYPES, type EventFilters, type EventType, type LatestEvent } from '../shared/types';

// A browser tab gets one widget, so ten sockets per IP leaves room for reloads and multiple sources.
const PER_IP_LIMIT = 10;
const TTL = 24 * 60 * 60 * 1000;
const EVENTS_KEY = 'events';
const LEGACY_LATEST_KEY = 'latest';
const EVENTS_LIMIT = 50;
const TYPES = [...EVENT_TYPES];

const clientIp = (request: Request): string => request.headers.get('CF-Connecting-IP') || 'unknown';
const socketIp = (socket: WebSocket): string => {
  try {
    const attachment = socket.deserializeAttachment() as { ip?: string } | null;
    return attachment?.ip || 'unknown';
  } catch {
    return 'unknown';
  }
};

const isEvent = (value: unknown): value is LatestEvent => {
  if (!value || typeof value !== 'object') return false;
  const event = value as LatestEvent;
  return (
    TYPES.includes(event.type) &&
    typeof event.name === 'string' &&
    event.name.length <= 40 &&
    Number.isFinite(event.at) &&
    (event.type !== 'kicks' || Number.isSafeInteger(event.amount))
  );
};

const eventKey = (event: LatestEvent): string => `${event.at}:${event.type}:${event.name}`;

const parseTypes = (value: string | null): EventType[] => {
  if (value === null) return TYPES;
  return TYPES.filter(type => value.split(',').includes(type));
};

const parseMinKicks = (value: string | null): number => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_MIN_KICKS;
};

export class LiveUpdates implements DurableObject {
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'GET' && path === '/latest') {
      const filters: EventFilters = {
        types: parseTypes(url.searchParams.get('types')),
        minKicks: parseMinKicks(url.searchParams.get('kicksmin')),
      };
      return Response.json({ latest: await this.findLatest(filters) });
    }
    if (request.method === 'POST' && path === '/notify') {
      try {
        const latest = ((await request.json()) as { latest?: unknown } | null)?.latest;
        if (isEvent(latest) && this.state.storage) await this.remember(latest);
      } catch {
        // Notifications without a body still refresh widgets.
      }
      for (const socket of this.state.getWebSockets()) {
        try {
          socket.send('update');
        } catch {
          // A disconnected client will reconnect.
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.method !== 'GET' || path !== '/api/live' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }
    // shortcut: 100 simultaneous widgets per channel, raise if a channel needs more.
    if (this.state.getWebSockets().length >= 100) return new Response('Too many connections', { status: 503 });
    const ip = clientIp(request);
    if (this.state.getWebSockets().filter(socket => socketIp(socket) === ip).length >= PER_IP_LIMIT) {
      return new Response('Too many connections', { status: 503 });
    }
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    server.serializeAttachment({ ip });
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private async readEvents(): Promise<LatestEvent[]> {
    if (!this.state.storage) return [];
    try {
      const stored = await this.state.storage.get<LatestEvent[]>(EVENTS_KEY);
      if (Array.isArray(stored) && stored.length) return stored.filter(isEvent);
      // Seed the history from the single latest event kept by the previous release.
      const legacy = await this.state.storage.get<LatestEvent>(LEGACY_LATEST_KEY);
      const events = legacy && isEvent(legacy) ? [legacy] : [];
      if (events.length) await this.state.storage.put(EVENTS_KEY, events);
      await this.state.storage.delete(LEGACY_LATEST_KEY);
      return events;
    } catch {
      return [];
    }
  }

  private async remember(event: LatestEvent): Promise<void> {
    if (!this.state.storage) return;
    try {
      const events = await this.readEvents();
      const next = [event, ...events.filter(old => eventKey(old) !== eventKey(event))]
        .filter(old => Date.now() - old.at < TTL)
        .slice(0, EVENTS_LIMIT);
      await this.state.storage.put(EVENTS_KEY, next);
    } catch {
      // A failed write only costs the widget this update.
    }
  }

  private async findLatest(filters: EventFilters): Promise<LatestEvent | null> {
    const now = Date.now();
    return (
      (await this.readEvents()).find(
        event =>
          now - event.at < TTL && filters.types.includes(event.type) && (event.type !== 'kicks' || (event.amount ?? 0) >= filters.minKicks),
      ) ?? null
    );
  }

  async webSocketMessage(socket: WebSocket): Promise<void> {
    socket.close(1008, 'Read-only');
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    socket.close(1000);
  }
}
