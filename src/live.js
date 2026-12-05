// A browser tab gets one widget, so ten sockets per IP leaves room for reloads and multiple sources.
const PER_IP_LIMIT = 10;
const clientIp = request => request.headers.get('CF-Connecting-IP') || 'unknown';
const TYPES = ['new', 'renewal', 'gifts', 'kicks'];
const TTL = 24 * 60 * 60 * 1000;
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
      const [latest, selected] = await this.readLatest(new URL(request.url).searchParams.get('type'));
      return Response.json({ latest, selected });
    }
    if (request.method === 'POST' && path === '/notify') {
      try {
        const latest = (await request.json())?.latest;
        const valid = latest && TYPES.includes(latest.type) && typeof latest.name === 'string' && latest.name.length <= 40 && Number.isFinite(latest.at);
        if (valid && this.state.storage) {
          await this.state.storage.put('latest:' + latest.type, latest);
          await this.scheduleCleanup();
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

  async readLatest(type) {
    const events = {};
    if (!this.state.storage) return [null, null];
    try {
      const legacy = await this.state.storage.get('latest');
      if (legacy) {
        if (TYPES.includes(legacy.type) && Number.isFinite(legacy.at)) await this.state.storage.put('latest:' + legacy.type, legacy);
        await this.state.storage.delete('latest');
      }
    } catch { /* Ignore unreadable legacy data. */ }
    for (const key of TYPES) {
      try {
        const stored = await this.state.storage.get('latest:' + key);
        if (!stored) continue;
        if (!Number.isFinite(stored.at) || Date.now() - stored.at >= TTL) { await this.state.storage.delete('latest:' + key); continue; }
        events[key] = stored;
      } catch { /* Skip unreadable entries. */ }
    }
    const latest = Object.values(events).sort((a, b) => b.at - a.at)[0] || null;
    return [latest, type && events[type] ? events[type] : null];
  }

  async scheduleCleanup() {
    if (!this.state.storage) return;
    let next = Infinity;
    for (const key of TYPES) {
      try {
        const stored = await this.state.storage.get('latest:' + key);
        if (stored && Number.isFinite(stored.at)) next = Math.min(next, stored.at);
      } catch { /* Ignore unreadable entries. */ }
    }
    if (Number.isFinite(next) && this.state.storage.setAlarm) await this.state.storage.setAlarm(Math.max(Date.now() + 1000, next + TTL));
  }

  async alarm() {
    if (this.state.storage) {
      await this.readLatest();
      await this.scheduleCleanup();
    }
  }

  async webSocketMessage(socket) {
    socket.close(1008, 'Read-only');
  }

  async webSocketClose(socket) {
    socket.close(1000);
  }
}
