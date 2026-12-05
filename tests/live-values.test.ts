import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLiveValues, type LiveState } from '../src/browser/live-values';

interface Seen {
  values: Record<string, string | number>;
  state: LiveState;
  stale: string[];
  unavailable: string[];
}

class MockSocket {
  static all: MockSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  constructor(public url: string) {
    MockSocket.all.push(this);
  }

  close(): void {
    this.closed = true;
    this.onclose?.();
  }

  emit(): void {
    this.onmessage?.({ data: 'update' });
  }
}

function harness(start: number, storage = new Map<string, string>(), blocked = false) {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  MockSocket.all = [];
  let body: Record<string, unknown> = { connected: true, active: 10, today: 3, stream: 4, live: true };
  let mode: 'ok' | 'fail' | 'hang' = 'ok';
  const warnings: Array<Record<string, unknown>> = [];

  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal('location', { href: 'https://example.com/', protocol: 'https:' });
  vi.stubGlobal('localStorage', {
    getItem(key: string) {
      if (blocked) throw new Error('storage blocked');
      return storage.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (blocked) throw new Error('storage blocked');
      storage.set(key, value);
    },
    removeItem(key: string) {
      if (blocked) throw new Error('storage blocked');
      storage.delete(key);
    },
  });
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (mode === 'hang') {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('PRIVATE_TIMEOUT')));
      });
    }
    if (mode === 'fail') throw new Error('PRIVATE_RESPONSE');
    return Response.json(body);
  });
  vi.spyOn(console, 'warn').mockImplementation(value => {
    warnings.push(value as Record<string, unknown>);
  });

  const seen: Seen[] = [];
  const create = () =>
    createLiveValues((values, state, details) => {
      seen.push({ values: { ...values }, state, stale: [...details.stale], unavailable: [...details.unavailable] });
    });

  return {
    create,
    seen,
    warnings,
    sockets: MockSocket.all,
    storage,
    setTime: (value: number) => vi.setSystemTime(value),
    setBody: (value: Record<string, unknown>) => {
      body = value;
    },
    setMode: (value: 'ok' | 'fail' | 'hang') => {
      mode = value;
    },
  };
}

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const noon = new Date(2030, 0, 1, 12, 0, 0).getTime();

it('retains per-channel counts across refresh for at most 60 seconds and recovers', async () => {
  const h = harness(noon);
  const live = h.create();
  live.set('streamer');
  await flush();
  expect(h.seen.at(-1)).toMatchObject({ state: 'connected', values: { '<subs_total>': 10 } });
  expect(h.storage.has('kickwidgets:counts:streamer')).toBe(true);

  h.setTime(noon + 10_000);
  h.setMode('fail');
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)).toMatchObject({
    state: 'stale',
    values: { '<subs_total>': 10 },
    stale: ['<subs_total>', '<subs_today>', '<subs_stream>'],
  });
  expect(h.warnings.at(-1)?.reason).toBe('network');
  expect(JSON.stringify(h.warnings)).not.toContain('PRIVATE_RESPONSE');

  live.stop();
  const reloaded = h.create();
  reloaded.set('streamer');
  expect(h.seen.at(-1)?.state).toBe('stale');
  expect(h.seen.at(-1)?.values['<subs_stream>']).toBe(4);
  await flush();

  h.setTime(noon + 60_001);
  await vi.advanceTimersByTimeAsync(50_000);
  expect(h.seen.at(-1)?.state).toBe('error');
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe('—');
  expect(h.seen.at(-1)?.stale).toEqual([]);
  expect(h.storage.has('kickwidgets:counts:streamer')).toBe(false);

  h.setMode('ok');
  h.setBody({ connected: true, active: 11, today: 4, stream: 5, live: true });
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)).toMatchObject({ state: 'connected', values: { '<subs_total>': 11 }, stale: [] });

  reloaded.set('other');
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe('—');
});

it('logs timeouts without sensitive details and retains recent counts', async () => {
  const h = harness(noon);
  const live = h.create();
  live.set('streamer');
  await flush();

  h.setTime(noon + 10_000);
  h.setMode('hang');
  h.sockets.at(-1)!.emit();
  await vi.advanceTimersByTimeAsync(10_000);

  expect(h.seen.at(-1)).toMatchObject({ state: 'stale', values: { '<subs_total>': 10 } });
  expect(h.warnings.at(-1)?.reason).toBe('timeout');
  expect(JSON.stringify(h.warnings)).not.toContain('PRIVATE_TIMEOUT');
});

it('preserves only missing fields and never carries today across midnight', async () => {
  const start = new Date(2030, 0, 1, 23, 59, 50).getTime();
  const h = harness(start);
  const live = h.create();
  live.set('streamer');
  await flush();

  h.setTime(start + 5_000);
  h.setBody({ connected: true, active: null, today: 4, stream: 5, live: true });
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)).toMatchObject({
    state: 'stale',
    values: { '<subs_total>': 10, '<subs_today>': 4, '<subs_stream>': 5 },
    stale: ['<subs_total>'],
  });

  h.setTime(start + 11_000);
  h.setMode('fail');
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)?.values).toMatchObject({ '<subs_total>': 10, '<subs_today>': '—', '<subs_stream>': 5 });
  expect(h.seen.at(-1)?.stale).toEqual(['<subs_total>', '<subs_stream>']);
});

it('expires a stale daily value at local midnight', async () => {
  const start = new Date(2030, 0, 1, 23, 59, 50).getTime();
  const h = harness(start);
  const live = h.create();
  live.set('streamer');
  await flush();

  h.setTime(start + 5_000);
  h.setMode('fail');
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)?.values['<subs_today>']).toBe(3);

  await vi.advanceTimersByTimeAsync(5_000);
  expect(h.seen.at(-1)?.values['<subs_today>']).toBe('—');
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe(10);
  expect(h.seen.at(-1)?.stale).toEqual(['<subs_total>', '<subs_stream>']);
});

it('retains values in memory when browser storage is unavailable', async () => {
  const h = harness(noon, new Map(), true);
  const first = h.create();
  first.set('streamer');
  await flush();

  h.setTime(noon + 10_000);
  h.setMode('fail');
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)).toMatchObject({ state: 'stale', values: { '<subs_total>': 10 } });

  first.stop();
  h.create().set('streamer');
  expect(h.seen.at(-1)?.state).toBe('loading');
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe('—');
});

it('ignores invalid cache entries and clears cached counts when disconnected', async () => {
  const storage = new Map<string, string>();
  storage.set(
    'kickwidgets:counts:streamer',
    JSON.stringify({
      version: 1,
      fields: {
        '<subs_total>': { value: '<img>', at: noon },
        '<subs_today>': { value: 99, at: noon + 1 },
        '<subs_stream>': { value: -3, at: noon },
      },
    }),
  );
  const h = harness(noon, storage);
  h.setMode('fail');
  const live = h.create();
  live.set('streamer');
  expect(h.seen.at(-1)?.state).toBe('loading');
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe('—');
  await flush();

  h.setMode('ok');
  h.setBody({ connected: true, active: 10, today: 3, stream: 4, live: true });
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)?.state).toBe('connected');

  h.setBody({ connected: false });
  h.sockets.at(-1)!.emit();
  await flush();
  expect(h.seen.at(-1)?.state).toBe('unconnected');
  expect(h.storage.has('kickwidgets:counts:streamer')).toBe(false);
  expect(h.seen.at(-1)?.values['<subs_total>']).toBe('—');
});

it('live values ignore stale channels and update on webhook notifications', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(noon);
  MockSocket.all = [];
  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal('location', { href: 'https://example.com/', protocol: 'https:' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });

  let resolveAlpha: ((response: Response) => void) | undefined;
  let betaCount = 20;
  let calls = 0;
  let unknownConnected = false;
  vi.stubGlobal('fetch', async (input: string) => {
    calls++;
    const channel = new URL(input, 'https://example.com').searchParams.get('channel');
    if (channel === 'alpha') return new Promise<Response>(resolve => (resolveAlpha = resolve));
    if (channel === 'beta') return Response.json({ connected: true, active: betaCount, today: 2, stream: 1, live: true });
    if (unknownConnected) return Response.json({ connected: true, active: 4, today: 0, stream: null, live: false });
    return Response.json({ connected: false });
  });

  const seen: Array<{ total: string | number; state: LiveState }> = [];
  const live = createLiveValues((values, state) => {
    seen.push({ total: values['<subs_total>'], state });
  });

  live.set('alpha');
  expect(seen.at(-1)?.state).toBe('loading');
  live.set('beta');
  expect(MockSocket.all[0].closed).toBe(true);
  await flush();
  expect(seen.at(-1)).toEqual({ total: 20, state: 'connected' });

  resolveAlpha!(Response.json({ connected: true, active: 999, today: 0, stream: 0, live: true }));
  await flush();
  expect(seen.at(-1)).toEqual({ total: 20, state: 'connected' });

  const beforeOpen = calls;
  MockSocket.all[1].onopen!();
  await flush();
  expect(calls).toBe(beforeOpen + 1);

  const priorCalls = calls;
  live.set('BETA');
  expect(calls).toBe(priorCalls);

  betaCount = 21;
  MockSocket.all[1].emit();
  await flush();
  expect(seen.at(-1)).toEqual({ total: 21, state: 'connected' });

  live.set('unknown');
  await flush();
  expect(seen.at(-1)).toEqual({ total: '—', state: 'unconnected' });
  expect(MockSocket.all.at(-1)!.closed).toBe(true);

  const beforeReconnect = MockSocket.all.length;
  unknownConnected = true;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(seen.at(-1)).toEqual({ total: 4, state: 'connected' });
  expect(MockSocket.all.length).toBe(beforeReconnect + 1);

  live.set('', false);
  expect(seen.at(-1)?.state).toBe('idle');
  expect(MockSocket.all.at(-1)!.closed).toBe(true);
});
