// A browser tab gets one widget, so ten sockets per IP leaves room for reloads and multiple sources.
const PER_IP_LIMIT = 10;
const clientIp = request => request.headers.get('CF-Connecting-IP') || 'unknown';
const socketIp = socket => {
  try { return socket.deserializeAttachment()?.ip || 'unknown'; } catch { return 'unknown'; }
};

export class LiveUpdates {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/latest') {
      let latest = null;
      if (this.state.storage) {
        try {
          const stored = await this.state.storage.get('latest');
          if (stored && Number.isFinite(stored.at) && Date.now() - stored.at < 24 * 60 * 60 * 1000) latest = stored;
          else if (stored) await this.state.storage.delete('latest');
        } catch { /* Treat an unreadable value as no event. */ }
      }
      return Response.json({ latest });
    }
    if (request.method === 'POST' && path === '/notify') {
      try {
        const latest = (await request.json())?.latest;
        const valid = latest && ['new', 'renewal', 'gifts', 'kicks'].includes(latest.type) && typeof latest.name === 'string' && latest.name.length <= 40 && Number.isFinite(latest.at);
        if (valid && this.state.storage) {
          await this.state.storage.put('latest', latest);
          if (this.state.storage.setAlarm) await this.state.storage.setAlarm(latest.at + 24 * 60 * 60 * 1000);
        }
      } catch { /* Notifications without a body still refresh widgets. */ }
      for (const socket of this.state.getWebSockets()) {
        try { socket.send('update'); } catch { /* A disconnected client will reconnect. */ }
      }
      return new Response(null, { status: 204 });
    }
    if (request.method !== 'GET' || path !== '/api/live' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }
    // shortcut: 100 simultaneous widgets per channel, raise if a channel needs more.
    if (this.state.getWebSockets().length >= 100) return new Response('Too many connections', { status: 503 });
    const ip = clientIp(request);
    if (this.state.getWebSockets().filter(socket => socketIp(socket) === ip).length >= PER_IP_LIMIT) return new Response('Too many connections', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    server.serializeAttachment({ ip });
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    if (this.state.storage) await this.state.storage.delete('latest');
  }

  async webSocketMessage(socket) {
    socket.close(1008, 'Read-only');
  }

  async webSocketClose(socket) {
    socket.close(1000);
  }
}
