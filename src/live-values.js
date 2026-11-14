export const liveValuesScript = `(() => {
  const empty = () => ({ '<subs_total>': '—', '<subs_today>': '—', '<subs_stream>': '—' });
  window.createLiveValues = onChange => {
    let current = null;
    function closeSocket(session) {
      const socket = session.socket;
      session.socket = null;
      if (!socket) return;
      socket.onclose = null;
      socket.onerror = null;
      try { socket.close(1000); } catch {}
    }
    function stop() {
      if (!current) return;
      const session = current;
      current = null;
      session.stopped = true;
      clearInterval(session.interval);
      clearTimeout(session.reconnect);
      clearTimeout(session.followup);
      clearTimeout(session.timeout);
      session.controller?.abort();
      closeSocket(session);
    }
    function set(channel, enabled = true) {
      const slug = enabled && /^[a-z0-9_-]{1,25}$/i.test(channel) ? channel.toLowerCase() : '';
      if (current?.channel === slug) return;
      stop();
      if (!slug) { onChange(empty(), 'idle'); return; }
      const session = current = { channel: slug, stopped: false, updating: false, pending: false, retryDelay: 1000, unconnected: false };
      onChange(empty(), 'loading');
      async function update() {
        if (session.stopped) return;
        if (session.updating) { session.pending = true; return; }
        session.updating = true;
        do {
          session.pending = false;
          const controller = session.controller = new AbortController();
          session.timeout = setTimeout(() => controller.abort(), 10000);
          try {
            const day = new Date();
            day.setHours(0, 0, 0, 0);
            const response = await fetch('/api/counts?channel=' + encodeURIComponent(slug) + '&day_start=' + day.getTime(), { cache: 'no-store', signal: controller.signal });
            if (!response.ok) throw new Error('Counts unavailable');
            const data = await response.json();
            if (!session.stopped) {
              if (!data.connected) {
                session.unconnected = true;
                clearTimeout(session.reconnect);
                closeSocket(session);
              } else if (session.unconnected) {
                session.unconnected = false;
                connect();
              }
              onChange({ '<subs_total>': data.active ?? '—', '<subs_today>': data.today ?? '—', '<subs_stream>': !data.connected ? '—' : data.live ? (data.stream ?? '—') : 'Offline' }, data.connected ? 'connected' : 'unconnected');
            }
          } catch {
            if (!session.stopped) onChange(empty(), 'error');
          } finally {
            clearTimeout(session.timeout);
            session.controller = null;
          }
        } while (session.pending && !session.stopped);
        session.updating = false;
      }
      function connect() {
        if (session.stopped || session.unconnected) return;
        try {
          const url = new URL('/api/live', location.href);
          url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
          url.searchParams.set('channel', slug);
          const socket = session.socket = new WebSocket(url);
          socket.onopen = () => {
            if (session.stopped || session.unconnected || session.socket !== socket) return;
            session.retryDelay = 1000;
            update();
          };
          socket.onmessage = event => {
            if (session.stopped || session.unconnected || session.socket !== socket || event.data !== 'update') return;
            update();
            clearTimeout(session.followup);
            session.followup = setTimeout(update, 5000);
          };
          socket.onerror = () => socket.close();
          socket.onclose = () => {
            if (session.socket === socket) session.socket = null;
            if (session.stopped || session.unconnected) return;
            session.reconnect = setTimeout(connect, session.retryDelay);
            session.retryDelay = Math.min(session.retryDelay * 2, 30000);
          };
        } catch {
          session.reconnect = setTimeout(connect, session.retryDelay);
          session.retryDelay = Math.min(session.retryDelay * 2, 30000);
        }
      }
      update();
      connect();
      session.interval = setInterval(update, 30000);
    }
    return { set };
  };
})();`;
