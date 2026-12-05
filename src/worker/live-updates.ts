import { EVENT_TYPES, MIN_KICKS_GIFT, type LatestEvent } from '../shared/types';

// A browser tab gets one widget, so ten sockets per IP leaves room for reloads and multiple sources.
const PER_IP_LIMIT = 10;
const TTL = 24 * 60 * 60 * 1000;
const LATEST_KEY = 'latest';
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

const isLatest = (value: unknown): value is LatestEvent => {
  if (!value || typeof value !== 'object') return false;
  const event = value as LatestEvent;
  return (
    TYPES.includes(event.type) &&
    typeof event.name === 'string' &&
    event.name.length <= 40 &&
    Number.isFinite(event.at) &&
    (event.type !== 'kicks' || (event.amount ?? 0) >= MIN_KICKS_GIFT)
  );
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
      return Response.json({ latest: await this.readLatest() });
    }
    if (request.method === 'POST' && path === '/notify') {
      try {
        const latest = ((await request.json()) as { latest?: unknown } | null)?.latest;
        if (isLatest(latest) && this.state.storage) {
          await this.state.storage.put(LATEST_KEY, latest);
          await this.scheduleCleanup();
        }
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

  private async readLatest(): Promise<LatestEvent | null> {
    if (!this.state.storage) return null;
    try {
      const stored = await this.state.storage.get<LatestEvent>(LATEST_KEY);
      if (stored) {
        if (isLatest(stored) && Date.now() - stored.at < TTL) return stored;
        await this.state.storage.delete(LATEST_KEY);
        return null;
      }
      // Collapse the per-type keys kept by the previous release into one latest event.
      let newest: LatestEvent | null = null;
      for (const type of TYPES) {
        const legacy = await this.state.storage.get<LatestEvent>(`latest:${type}`);
        if (!legacy) continue;
        await this.state.storage.delete(`latest:${type}`);
        if (isLatest(legacy) && Date.now() - legacy.at < TTL && (!newest || legacy.at > newest.at)) {
          newest = legacy;
        }
      }
      if (newest) await this.state.storage.put(LATEST_KEY, newest);
      return newest;
    } catch {
      return null;
    }
  }

  private async scheduleCleanup(): Promise<void> {
    if (!this.state.storage) return;
    try {
      const stored = await this.state.storage.get<LatestEvent>(LATEST_KEY);
      if (stored && Number.isFinite(stored.at) && this.state.storage.setAlarm) {
        await this.state.storage.setAlarm(Math.max(Date.now() + 1000, stored.at + TTL));
      }
    } catch {}
  }

  async alarm(): Promise<void> {
    if (this.state.storage) {
      await this.readLatest();
      await this.scheduleCleanup();
    }
  }

  async webSocketMessage(socket: WebSocket): Promise<void> {
    socket.close(1008, 'Read-only');
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    socket.close(1000);
  }
}
