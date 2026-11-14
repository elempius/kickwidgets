export class LiveUpdates {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'POST' && path === '/notify') {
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
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket) {
    socket.close(1008, 'Read-only');
  }

  async webSocketClose(socket) {
    socket.close(1000);
  }
}
