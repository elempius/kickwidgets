import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const liveValuesScript = readFileSync(new URL('../src/live-values-client.js', import.meta.url), 'utf8');

function harness(initialTime, storage = new Map(), blocked = false) {
  let now = initialTime, response = { connected: true, active: 10, today: 3, stream: 4, live: true }, fail = false, hang = false;
  const timers = [], sockets = [], warnings = [];
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  class Socket { constructor() { sockets.push(this); } close() { this.closed = true; } }
  const localStorage = {
    getItem(key) { if (blocked) throw new Error('storage blocked'); return storage.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw new Error('storage blocked'); storage.set(key, value); },
    removeItem(key) { if (blocked) throw new Error('storage blocked'); storage.delete(key); }
  };
  const context = { URL, Date: Clock, AbortController, WebSocket: Socket, localStorage, console: { warn: value => warnings.push(value) },
    location: { href: 'https://example.com/', protocol: 'https:' },
    setTimeout(fn, delay) { const timer = { fn, delay, kind: 'timeout', cleared: false }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    setInterval(fn, delay) { const timer = { fn, delay, kind: 'interval', cleared: false }; timers.push(timer); return timer; },
    clearInterval(timer) { if (timer) timer.cleared = true; },
    fetch: async (_url, options) => { if (hang) return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('PRIVATE_TIMEOUT')))); if (fail) throw new Error('PRIVATE_RESPONSE'); return Response.json(response); } };
  context.window = context;
  vm.runInNewContext(liveValuesScript, context);
  const seen = [];
  const create = () => context.createLiveValues((values, state, details) => seen.push({ values: { ...values }, state, stale: Array.from(details.stale), unavailable: Array.from(details.unavailable) }));
  return { create, seen, timers, sockets, storage, warnings, setTime(value) { now = value; }, setResponse(value) { response = value; }, setFailure(value) { fail = value; }, setHang(value) { hang = value; } };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('retains per-channel counts across refresh for at most 60 seconds and recovers', async () => {
  const start = new Date(2030, 0, 1, 12, 0, 0).getTime();
  const h = harness(start), first = h.create();
  first.set('streamer');
  await flush();
  assert.equal(h.seen.at(-1).state, 'connected');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.ok(h.storage.has('kickwidgets:counts:streamer'));
  h.setTime(start + 10000); h.setFailure(true);
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'stale');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.deepEqual(h.seen.at(-1).stale, ['<subs_total>', '<subs_today>', '<subs_stream>']);
  assert.equal(h.warnings.at(-1).reason, 'network');
  assert.ok(!JSON.stringify(h.warnings).includes('PRIVATE_RESPONSE'));
  first.set('', false);
  const reloaded = h.create();
  reloaded.set('streamer');
  assert.equal(h.seen.at(-1).state, 'stale');
  assert.equal(h.seen.at(-1).values['<subs_stream>'], 4);
  await flush();
  h.setTime(start + 60001);
  const expiry = h.timers.filter(timer => timer.kind === 'timeout' && timer.delay === 50000 && !timer.cleared).at(-1);
  assert.ok(expiry);
  expiry.fn();
  assert.equal(h.seen.at(-1).state, 'error');
  assert.equal(h.seen.at(-1).values['<subs_total>'], '—');
  assert.deepEqual(h.seen.at(-1).stale, []);
  h.setFailure(false);
  h.setResponse({ connected: true, active: 11, today: 4, stream: 5, live: true });
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'connected');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 11);
  assert.deepEqual(h.seen.at(-1).stale, []);
  reloaded.set('other');
  assert.equal(h.seen.at(-1).values['<subs_total>'], '—');
});

test('logs timeouts without sensitive details and retains recent counts', async () => {
  const start = new Date(2030, 0, 1, 12, 0, 0).getTime();
  const h = harness(start), live = h.create();
  live.set('streamer');
  await flush();
  h.setTime(start + 10000); h.setHang(true);
  h.sockets.at(-1).onmessage({ data: 'update' });
  const timeout = h.timers.filter(timer => timer.kind === 'timeout' && timer.delay === 10000 && !timer.cleared).at(-1);
  assert.ok(timeout);
  timeout.fn();
  await flush();
  assert.equal(h.seen.at(-1).state, 'stale');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.equal(h.warnings.at(-1).reason, 'timeout');
  assert.ok(!JSON.stringify(h.warnings).includes('PRIVATE_TIMEOUT'));
});

test('preserves only missing fields and never carries today across midnight', async () => {
  const start = new Date(2030, 0, 1, 23, 59, 50).getTime();
  const h = harness(start), live = h.create();
  live.set('streamer');
  await flush();
  h.setTime(start + 5000);
  h.setResponse({ connected: true, active: null, today: 4, stream: 5, live: true });
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'stale');
  assert.deepEqual(h.seen.at(-1).stale, ['<subs_total>']);
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.equal(h.seen.at(-1).values['<subs_today>'], 4);
  assert.equal(h.seen.at(-1).values['<subs_stream>'], 5);
  h.setTime(start + 11000); h.setFailure(true);
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.equal(h.seen.at(-1).values['<subs_today>'], '—');
  assert.equal(h.seen.at(-1).values['<subs_stream>'], 5);
  assert.deepEqual(h.seen.at(-1).stale, ['<subs_total>', '<subs_stream>']);
});

test('expires a stale daily value at local midnight', async () => {
  const start = new Date(2030, 0, 1, 23, 59, 50).getTime();
  const h = harness(start), live = h.create();
  live.set('streamer');
  await flush();
  h.setTime(start + 5000); h.setFailure(true);
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).values['<subs_today>'], 3);
  const midnight = h.timers.filter(timer => timer.kind === 'timeout' && timer.delay === 5000 && !timer.cleared).at(-1);
  assert.ok(midnight);
  h.setTime(start + 10000);
  midnight.fn();
  assert.equal(h.seen.at(-1).values['<subs_today>'], '—');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  assert.deepEqual(h.seen.at(-1).stale, ['<subs_total>', '<subs_stream>']);
});

test('retains values in memory when browser storage is unavailable', async () => {
  const now = new Date(2030, 0, 1, 12, 0, 0).getTime();
  const h = harness(now, new Map(), true), first = h.create();
  first.set('streamer');
  await flush();
  h.setTime(now + 10000); h.setFailure(true);
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'stale');
  assert.equal(h.seen.at(-1).values['<subs_total>'], 10);
  first.set('', false);
  h.create().set('streamer');
  assert.equal(h.seen.at(-1).state, 'loading');
  assert.equal(h.seen.at(-1).values['<subs_total>'], '—');
});

test('ignores invalid cache entries and clears cached counts when disconnected', async () => {
  const now = new Date(2030, 0, 1, 12, 0, 0).getTime(), storage = new Map();
  storage.set('kickwidgets:counts:streamer', JSON.stringify({ version: 1, fields: { '<subs_total>': { value: '<img>', at: now }, '<subs_today>': { value: 99, at: now + 1 }, '<subs_stream>': { value: -3, at: now } } }));
  const h = harness(now, storage), live = h.create();
  h.setFailure(true);
  live.set('streamer');
  assert.equal(h.seen.at(-1).state, 'loading');
  assert.equal(h.seen.at(-1).values['<subs_total>'], '—');
  await flush();
  h.setFailure(false);
  h.setResponse({ connected: true, active: 10, today: 3, stream: 4, live: true });
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'connected');
  h.setResponse({ connected: false });
  h.sockets.at(-1).onmessage({ data: 'update' });
  await flush();
  assert.equal(h.seen.at(-1).state, 'unconnected');
  assert.equal(h.storage.has('kickwidgets:counts:streamer'), false);
  assert.equal(h.seen.at(-1).values['<subs_total>'], '—');
});
