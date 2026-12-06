import { latestValues } from '../shared/events';
import { COUNT_TOKENS, emptyValues, type CountToken, type LiveValues } from '../shared/tokens';
import type { EventFilters, LatestEvent, Messages } from '../shared/types';

const TTL = 60_000;

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

export type LiveState = 'idle' | 'loading' | 'connected' | 'stale' | 'partial' | 'error' | 'unconnected';
export type LiveDetails = { stale: CountToken[]; unavailable: CountToken[]; latest: LatestEvent | null };

interface CacheEntry {
  value: string | number;
  at: number;
  day: number;
}
type Fields = Partial<Record<CountToken, CacheEntry>>;

interface CountsResponse {
  connected: boolean;
  active?: unknown;
  today?: unknown;
  stream?: unknown;
  live?: boolean;
  latest?: unknown;
}

interface Session {
  channel: string;
  key: string;
  includeLatest: boolean;
  filters?: EventFilters;
  messages: Messages;
  latest: unknown;
  fields: Fields;
  missing: Set<CountToken>;
  mode: LiveState;
  stopped: boolean;
  updating: boolean;
  pending: boolean;
  retryDelay: number;
  unconnected: boolean;
  socket: WebSocket | null;
  interval?: ReturnType<typeof setInterval>;
  reconnect?: ReturnType<typeof setTimeout>;
  followup?: ReturnType<typeof setTimeout>;
  timeout?: ReturnType<typeof setTimeout>;
  staleTimer?: ReturnType<typeof setTimeout>;
  controller?: AbortController;
  republish?: () => void;
}

const startOfDay = (time: number): number => {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};

const nextDay = (time: number): number => {
  const day = new Date(time);
  day.setHours(24, 0, 0, 0);
  return day.getTime();
};

function validEntry(token: CountToken, entry: CacheEntry | undefined, now: number): entry is CacheEntry {
  if (!entry || !Number.isSafeInteger(entry.at) || entry.at > now || now - entry.at >= TTL) return false;
  if (token === '<subs_today>' && entry.day !== startOfDay(now)) return false;
  return isCount(entry.value) || (token === '<subs_stream>' && entry.value === 'Offline');
}

function readCache(key: string): Fields {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 4096) return {};
    const cached = JSON.parse(raw);
    const now = Date.now();
    const fields: Fields = {};
    if (cached?.version !== 1 || !cached.fields || typeof cached.fields !== 'object') return fields;
    for (const token of COUNT_TOKENS) {
      if (validEntry(token, cached.fields[token], now)) fields[token] = cached.fields[token];
    }
    return fields;
  } catch {
    return {};
  }
}

function saveCache(session: Session): void {
  try {
    if (Object.keys(session.fields).length) {
      localStorage.setItem(session.key, JSON.stringify({ version: 1, fields: session.fields }));
    } else {
      localStorage.removeItem(session.key);
    }
  } catch {
    // Browsers with storage disabled keep the in-memory session only.
  }
}

export interface LiveSubscription {
  set(channel: string, enabled?: boolean, includeLatest?: boolean, messages?: Messages, filters?: EventFilters): void;
  stop(): void;
}

export function createLiveValues(onChange: (values: LiveValues, state: LiveState, details: LiveDetails) => void): LiveSubscription {
  let current: Session | null = null;

  function closeSocket(session: Session): void {
    const socket = session.socket;
    session.socket = null;
    if (!socket) return;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(1000);
    } catch {}
  }

  function stop(): void {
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

  function set(
    channel: string,
    enabled = true,
    includeLatest = false,
    messages: Messages | undefined = undefined,
    filters: EventFilters | undefined = undefined,
  ): void {
    const template = messages ?? ({ new: '', renewal: '', gifts: '', kicks: '' } as Messages);
    const slug = enabled && /^[a-z0-9_-]{1,25}$/i.test(channel) ? channel.toLowerCase() : '';
    if (
      current?.channel === slug &&
      current.includeLatest === includeLatest &&
      JSON.stringify(current.filters) === JSON.stringify(filters)
    ) {
      if (JSON.stringify(current.messages) !== JSON.stringify(template)) {
        current.messages = template;
        current.republish?.();
      }
      return;
    }
    stop();
    if (!slug) {
      onChange(emptyValues(), 'idle', { stale: [], unavailable: [], latest: null });
      return;
    }

    const key = `kickwidgets:counts:${slug}`;
    const session: Session = {
      channel: slug,
      key,
      includeLatest,
      filters,
      messages: template,
      latest: null,
      fields: readCache(key),
      missing: new Set(COUNT_TOKENS),
      mode: 'loading',
      stopped: false,
      updating: false,
      pending: false,
      retryDelay: 1000,
      unconnected: false,
      socket: null,
    };
    current = session;
    session.republish = publish;
    publish();

    function publish(): void {
      if (session.stopped) return;
      clearTimeout(session.staleTimer);
      const now = Date.now();
      const values = emptyValues();
      const stale: CountToken[] = [];
      const unavailable: CountToken[] = [];
      let expiry = Infinity;
      let changed = false;
      for (const token of COUNT_TOKENS) {
        const entry = session.fields[token];
        if (!session.missing.has(token)) {
          if (entry) values[token] = entry.value;
          continue;
        }
        if (validEntry(token, entry, now)) {
          values[token] = entry.value;
          stale.push(token);
          expiry = Math.min(expiry, entry.at + TTL, token === '<subs_today>' ? nextDay(now) : Infinity);
        } else {
          if (entry) {
            delete session.fields[token];
            changed = true;
          }
          unavailable.push(token);
        }
      }
      Object.assign(values, latestValues(session.latest, session.messages));
      if (changed) saveCache(session);
      const latest = session.latest && typeof session.latest === 'object' ? (session.latest as LatestEvent) : null;
      onChange(values, stale.length ? 'stale' : session.mode, { stale, unavailable, latest });
      if (Number.isFinite(expiry)) session.staleTimer = setTimeout(publish, Math.max(1, expiry - now));
    }

    async function update(): Promise<void> {
      if (session.stopped) return;
      if (session.updating) {
        session.pending = true;
        return;
      }
      session.updating = true;
      do {
        session.pending = false;
        const controller = new AbortController();
        session.controller = controller;
        session.timeout = setTimeout(() => controller.abort(), 10_000);
        let reason = 'network';
        try {
          const requestedDay = startOfDay(Date.now());
          const query = `/api/counts?channel=${encodeURIComponent(slug)}&day_start=${requestedDay}${session.includeLatest ? '&latest=1' : ''}`;
          const response = await fetch(query, { cache: 'no-store', signal: controller.signal });
          if (!response.ok) {
            reason = `http_${response.status}`;
            throw new Error('Unavailable');
          }
          reason = 'invalid_response';
          const data = (await response.json()) as CountsResponse;
          if (typeof data.connected !== 'boolean') throw new Error('Unexpected response');
          if (session.stopped) continue;
          if (!data.connected) {
            session.unconnected = true;
            clearTimeout(session.reconnect);
            closeSocket(session);
            session.fields = {};
            session.missing = new Set(COUNT_TOKENS);
            session.latest = null;
            session.mode = 'unconnected';
          } else {
            if (session.unconnected) {
              session.unconnected = false;
              connect();
            }
            const now = Date.now();
            const today = startOfDay(now);
            const fresh: Record<CountToken, string | number | null> = {
              '<subs_total>': isCount(data.active) ? data.active : null,
              '<subs_today>': requestedDay === today && isCount(data.today) ? data.today : null,
              '<subs_stream>': data.live === false ? 'Offline' : data.live === true && isCount(data.stream) ? data.stream : null,
            };
            if (requestedDay !== today) session.pending = true;
            for (const token of COUNT_TOKENS) {
              const value = fresh[token];
              if (value === null) session.missing.add(token);
              else {
                session.fields[token] = { value, at: now, day: today };
                session.missing.delete(token);
              }
            }
            session.latest = session.includeLatest && data.latest && typeof data.latest === 'object' ? data.latest : null;
            session.mode = session.missing.size ? 'partial' : 'connected';
          }
          saveCache(session);
          publish();
        } catch {
          if (!session.stopped) {
            console.warn({
              event: 'count_refresh_failed',
              channel: slug,
              reason: controller.signal.aborted ? 'timeout' : reason,
            });
            session.missing = new Set(COUNT_TOKENS);
            session.mode = 'error';
            publish();
          }
        } finally {
          clearTimeout(session.timeout);
          session.timeout = undefined;
          session.controller = undefined;
        }
      } while (session.pending && !session.stopped);
      session.updating = false;
    }

    function connect(): void {
      if (session.stopped || session.unconnected) return;
      try {
        const url = new URL('/api/live', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('channel', slug);
        const socket = new WebSocket(url);
        session.socket = socket;
        socket.onopen = () => {
          if (session.stopped || session.unconnected || session.socket !== socket) return;
          session.retryDelay = 1000;
          void update();
        };
        socket.onmessage = event => {
          if (session.stopped || session.unconnected || session.socket !== socket || event.data !== 'update') return;
          void update();
          clearTimeout(session.followup);
          session.followup = setTimeout(update, 5000);
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          if (session.socket === socket) session.socket = null;
          if (session.stopped || session.unconnected) return;
          session.reconnect = setTimeout(connect, session.retryDelay);
          session.retryDelay = Math.min(session.retryDelay * 2, 30_000);
        };
      } catch {
        session.reconnect = setTimeout(connect, session.retryDelay);
        session.retryDelay = Math.min(session.retryDelay * 2, 30_000);
      }
    }

    void update();
    connect();
    session.interval = setInterval(update, 30_000);
  }

  return { set, stop };
}
