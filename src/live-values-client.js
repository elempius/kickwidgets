(() => {
  const tokens = ['<subs_total>', '<subs_today>', '<subs_stream>'];
  const ttl = 60000;
  const extra = ['<last_event>', '<last_name>', '<last_amount>', '<last_months>'];
  const empty = () => Object.fromEntries([...tokens, ...extra].map(token => [token, '—']));
  const isCount = value => Number.isSafeInteger(value) && value >= 0;
  function startOfDay(time) { const day = new Date(time); day.setHours(0, 0, 0, 0); return day.getTime(); }
  function nextDay(time) { const day = new Date(time); day.setHours(24, 0, 0, 0); return day.getTime(); }
  function validEntry(token, entry, now) {
    if (!entry || !Number.isSafeInteger(entry.at) || entry.at > now || now - entry.at >= ttl) return false;
    if (token === '<subs_today>' && entry.day !== startOfDay(now)) return false;
    return isCount(entry.value) || (token === '<subs_stream>' && entry.value === 'Offline');
  }
  function readCache(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw.length > 4096) return {};
      const cached = JSON.parse(raw), now = Date.now(), fields = {};
      if (cached?.version !== 1 || !cached.fields || typeof cached.fields !== 'object') return fields;
      for (const token of tokens) if (validEntry(token, cached.fields[token], now)) fields[token] = cached.fields[token];
      return fields;
    } catch { return {}; }
  }
  function saveCache(session) {
    try {
      if (Object.keys(session.fields).length) localStorage.setItem(session.key, JSON.stringify({ version: 1, fields: session.fields }));
      else localStorage.removeItem(session.key);
    } catch {}
  }
  function defaultMessage(event, name) {
    if (event.type === 'gifts' && Number.isInteger(event.amount)) return `${name} gifted ${event.amount} ${event.amount === 1 ? 'sub' : 'subs'}`;
    if (event.type === 'kicks' && Number.isInteger(event.amount)) return `${name} gifted ${event.amount} ${event.amount === 1 ? 'kick' : 'kicks'}`;
    if (event.type === 'renewal' && Number.isInteger(event.months)) return `${name} resubbed for ${event.months} ${event.months === 1 ? 'month' : 'months'}`;
    return `${name} subscribed`;
  }
  function messageText(event, messages) {
    if (!event || typeof event !== 'object') return '—';
    const name = typeof event.name === 'string' && event.name ? event.name : 'Someone';
    const template = messages && messages[event.type];
    if (!template) return defaultMessage(event, name);
    return template.replace(/\{(name|amount|months)\}/g, (_match, field) => {
      if (field === 'name') return name;
      const value = event[field];
      return Number.isInteger(value) ? String(value) : '—';
    });
  }
  function latestValues(event, messages) {
    return {
      '<last_event>': messageText(event, messages),
      '<last_name>': event && typeof event.name === 'string' && event.name ? event.name : '—',
      '<last_amount>': event && Number.isInteger(event.amount) ? String(event.amount) : '—',
      '<last_months>': event && Number.isInteger(event.months) ? String(event.months) : '—'
    };
  }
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
      clearTimeout(session.staleTimer);
      session.controller?.abort();
      closeSocket(session);
    }
    function set(channel, enabled = true, includeLatest = false, messages = {}, selected = '') {
      const slug = enabled && /^[a-z0-9_-]{1,25}$/i.test(channel) ? channel.toLowerCase() : '';
      if (current?.channel === slug && current.includeLatest === includeLatest && current.selected === selected && JSON.stringify(current.messages) === JSON.stringify(messages)) return;
      stop();
      if (!slug) { onChange(empty(), 'idle', { stale: [], unavailable: [] }); return; }
      const key = 'kickwidgets:counts:' + slug;
      const session = current = { channel: slug, key, includeLatest, messages, selected, latest: null, selectedEvent: null, fields: readCache(key), missing: new Set(tokens), mode: 'loading', stopped: false, updating: false, pending: false, retryDelay: 1000, unconnected: false };
      function publish() {
        if (session.stopped) return;
        clearTimeout(session.staleTimer);
        const now = Date.now(), values = empty(), stale = [], unavailable = [];
        let expiry = Infinity, changed = false;
        for (const token of tokens) {
          const entry = session.fields[token];
          if (!session.missing.has(token)) { if (entry) values[token] = entry.value; continue; }
          if (validEntry(token, entry, now)) {
            values[token] = entry.value;
            stale.push(token);
            expiry = Math.min(expiry, entry.at + ttl, token === '<subs_today>' ? nextDay(now) : Infinity);
          } else {
            if (entry) { delete session.fields[token]; changed = true; }
            unavailable.push(token);
          }
        }
        Object.assign(values, latestValues(session.selected ? session.selectedEvent : session.latest, session.messages));
        if (changed) saveCache(session);
        onChange(values, stale.length ? 'stale' : session.mode, { stale, unavailable });
        if (Number.isFinite(expiry)) session.staleTimer = setTimeout(publish, Math.max(1, expiry - now));
      }
      publish();
      async function update() {
        if (session.stopped) return;
        if (session.updating) { session.pending = true; return; }
        session.updating = true;
        do {
          session.pending = false;
          const controller = session.controller = new AbortController();
          session.timeout = setTimeout(() => controller.abort(), 10000);
          let reason = 'network';
          try {
            const requestedDay = startOfDay(Date.now());
            const response = await fetch('/api/counts?channel=' + encodeURIComponent(slug) + '&day_start=' + requestedDay + (session.includeLatest ? '&latest=1' : '') + (session.selected ? '&event=' + encodeURIComponent(session.selected) : ''), { cache: 'no-store', signal: controller.signal });
            if (!response.ok) { reason = 'http_' + response.status; throw new Error(); }
            reason = 'invalid_response';
            const data = await response.json();
            if (typeof data.connected !== 'boolean') throw new Error();
            if (!session.stopped) {
              if (!data.connected) {
                session.unconnected = true;
                clearTimeout(session.reconnect);
                closeSocket(session);
                session.fields = {};
                session.missing = new Set(tokens);
                session.latest = null;
                session.selectedEvent = null;
                session.mode = 'unconnected';
              } else {
                if (session.unconnected) { session.unconnected = false; connect(); }
                const now = Date.now(), today = startOfDay(now);
                const fresh = {
                  '<subs_total>': isCount(data.active) ? data.active : null,
                  '<subs_today>': requestedDay === today && isCount(data.today) ? data.today : null,
                  '<subs_stream>': data.live === false ? 'Offline' : data.live === true && isCount(data.stream) ? data.stream : null
                };
                if (requestedDay !== today) session.pending = true;
                for (const token of tokens) {
                  if (fresh[token] === null) session.missing.add(token);
                  else { session.fields[token] = { value: fresh[token], at: now, day: today }; session.missing.delete(token); }
                }
                session.latest = session.includeLatest && data.latest && typeof data.latest === 'object' ? data.latest : null;
                session.selectedEvent = session.selected && data.selected && typeof data.selected === 'object' ? data.selected : null;
                session.mode = session.missing.size ? 'partial' : 'connected';
              }
              saveCache(session);
              publish();
            }
          } catch {
            if (!session.stopped) {
              console.warn({ event: 'count_refresh_failed', channel: slug, reason: controller.signal.aborted ? 'timeout' : reason });
              session.missing = new Set(tokens);
              session.mode = 'error';
              publish();
            }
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
})();
