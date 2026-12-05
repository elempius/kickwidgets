import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../src/index.js';
import { LiveUpdates } from '../src/live.js';
import { pageScript, sourceText } from '../tools/harness.js';

const liveValuesScript = sourceText('live-values-client.js');

test('connects the owner and isolates verified events by channel', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const publicKey = Buffer.from(await crypto.subtle.exportKey('spki', keys.publicKey)).toString('base64');
  const events = new Map(), channels = new Map();
  let start = Date.now() - 60000, live = true, activeCount = 12, giftedCount = 3, picture = 'https://files.kick.com/avatar.png', notificationFails = false, tokenStatus = 200, channelStatus = 200, databaseFails = false, keyStatus = 200, keyFetches = 0, tokenFetches = 0, subscriptionFails = false;
  const db = { prepare(sql) { return { bind(...args) { return {
    async run() {
      if (sql.startsWith('INSERT INTO connected_channels')) {
        const [id, slug, connected_at] = args;
        channels.set(id, { broadcaster_id: id, slug, connected_at: channels.get(id)?.connected_at ?? connected_at, ready: 0 });
      } else if (sql.startsWith('DELETE FROM connected_channels')) {
        for (const [key, value] of channels) if (value.slug === args[0] && key !== args[1]) channels.delete(key);
      } else if (sql.startsWith('UPDATE connected_channels')) channels.get(args[0]).ready = 1;
      else if (sql.startsWith('INSERT OR IGNORE INTO channel_subscription_events')) {
        const inserted = channels.has(args[1]) && !events.has(args[0]);
        if (inserted) events.set(args[0], { id: args[1], time: args[2], amount: args[3] });
        return { meta: { changes: inserted ? 1 : 0 } };
      } else throw Error(sql);
    },
    async first() {
      if (sql.startsWith('SELECT broadcaster_id')) {
        if (databaseFails) throw new Error('PRIVATE_DATABASE_DETAIL');
        if (sql.includes('WHERE broadcaster_id')) return channels.get(args[0]);
        return [...channels.values()].find(c => c.slug === args[0]);
      }
      if (sql.includes('SUM')) return { total: [...events.values()].filter(e => e.id === args[0] && e.time >= args[1] && e.time <= args[2]).reduce((sum, e) => sum + e.amount, 0) };
      throw Error(sql);
    }
  }; } }; } };
  const notifications = [], notificationBodies = [], upgrades = [];
  let latestFixture = { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() };
  const liveBinding = { getByName(id) { return { async fetch(input, options) {
    if (input instanceof Request) { upgrades.push({ id, url: input.url }); return new Response('upgraded'); }
    if (typeof input === 'string' && input.endsWith('/latest')) return Response.json({ latest: latestFixture });
    assert.equal(options.method, 'POST');
    if (notificationFails) throw new Error('Live service unavailable');
    notifications.push(id);
    if (options.body) notificationBodies.push(JSON.parse(options.body).latest);
    return new Response(null, { status: 204 });
  } }; } };
  const env = { DB: db, LIVE: liveBinding, KICK_CLIENT_ID: 'id', KICK_CLIENT_SECRET: 'secret' };
  const originalFetch = globalThis.fetch;
  let challenge;
  globalThis.fetch = async (url, options = {}) => {
    if (url.includes('/oauth/token')) {
      tokenFetches++;
      if (tokenStatus === 0) throw new Error('PRIVATE_NETWORK_DETAIL');
      if (tokenStatus !== 200) return new Response('PRIVATE_TOKEN_RESPONSE', { status: tokenStatus });
      if (options.body.get('grant_type') === 'authorization_code') {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(options.body.get('code_verifier')));
        assert.equal(Buffer.from(digest).toString('base64url'), challenge);
      }
      return Response.json({ access_token: 'token', expires_in: 3600 });
    }
    if (url.includes('/public-key')) {
      keyFetches++;
      if (keyStatus !== 200) return new Response('PRIVATE_KEY_RESPONSE', { status: keyStatus });
      return Response.json({ data: { public_key: `-----BEGIN PUBLIC KEY-----\n${publicKey}\n-----END PUBLIC KEY-----` } });
    }
    if (url.includes('/events/subscriptions')) {
      if (options.method === 'POST' && subscriptionFails) return new Response('subscription rejected', { status: 500 });
      return Response.json({ data: options.method === 'POST' ? JSON.parse(options.body).events.map(e => ({ ...e, subscription_id: e.name })) : [] });
    }
    if (url.includes('/users?id=')) return Response.json({ data: [{ user_id: 123, profile_picture: picture }] });
    if (url.includes('/channels')) {
      if (channelStatus !== 200) return new Response('PRIVATE_CHANNEL_RESPONSE', { status: channelStatus });
      return Response.json({ data: [{ broadcaster_user_id: 123, slug: 'streamer', active_subscribers_count: activeCount, active_gifted_subscribers_count: giftedCount, stream: { is_live: live, start_time: new Date(start).toISOString() } }] });
    }
    throw Error(`Unexpected URL ${url}`);
  };
  async function send(id, type, payload, invalid = false) {
    const body = JSON.stringify(payload), timestamp = new Date().toISOString();
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
    const request = new Request('https://example.com/webhook', { method: 'POST', body: invalid ? body + ' ' : body, headers: { 'Kick-Event-Message-Id': id, 'Kick-Event-Message-Timestamp': timestamp, 'Kick-Event-Signature': Buffer.from(signature).toString('base64'), 'Kick-Event-Type': type } });
    return worker.fetch(request, env);
  }
  try {
    const anonymous = await (await worker.fetch(new Request('https://example.com/setup'), env)).text();
    assert.match(anonymous, /id="connect" class="action login"[^>]*>Log in with Kick<\/a>/);
    assert.doesNotMatch(anonymous, /id="account-photo"/);
    assert.match(anonymous, /id="channel" type="hidden" value=""/);
    assert.equal((await worker.fetch(new Request('https://example.com/backgrounds'), env)).status, 404);
    assert.match(anonymous, /<option value="none">None<\/option>/);
    assert.match(anonymous, /<option value="brush">Brush stroke<\/option>/);
    assert.match(anonymous, /id="speed" type="range" min="0.5" max="2" step="0.25"/);
    assert.ok(anonymous.indexOf('id="color-field"') < anonymous.indexOf('id="background"'));
    assert.match(anonymous, /animation:brush-paint/);
    assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/counts?channel=other'), env)).json(), { connected: false, active: null, today: null, stream: null, live: false, latest: null, selected: null });
    assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=bad%20name'), env)).status, 400);
    assert.equal((await worker.fetch(new Request('https://example.com/api/counts'), env)).status, 400);
    assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&day_start=0'), env)).status, 400);
    const page = await (await worker.fetch(new Request('https://example.com/overlay?text=%3Cscript%3Ealert(1)%3C%2Fscript%3E'), env)).text();
    assert.ok(!page.includes('<script>alert(1)</script>'));
    assert.match(page, /subs_today/);
    assert.match(page, /animation:panel-border/);
    assert.match(page, /animation:ink-spark/);
    assert.match(page, /class="panel-border" pathLength="100"/);
    assert.match(page, /@media\(prefers-reduced-motion:reduce\)/);
    const login = await worker.fetch(new Request('https://example.com/auth/connect?color=ff4ca0'), env);
    const authorization = new URL(login.headers.get('Location'));
    const state = authorization.searchParams.get('state');
    challenge = authorization.searchParams.get('code_challenge');
    const cookie = login.headers.get('Set-Cookie').split(';')[0];
    const invalid = await worker.fetch(new Request('https://example.com/auth/callback?code=x&state=bad', { headers: { Cookie: cookie } }), env);
    assert.equal(invalid.status, 302);
    assert.match(invalid.headers.get('Location'), /notice=cancelled/);
    assert.match(invalid.headers.get('Set-Cookie'), /Max-Age=0/);
    const unconfigured = await worker.fetch(new Request('https://example.com/auth/connect'), {});
    assert.equal(unconfigured.status, 302);
    assert.match(unconfigured.headers.get('Location'), /notice=unavailable/);
    channels.set(999, { broadcaster_id: 999, slug: 'streamer', connected_at: 0, ready: 1 });
    const callback = await worker.fetch(new Request(`https://example.com/auth/callback?code=x&state=${state}`, { headers: { Cookie: cookie } }), env);
    assert.equal(channels.has(999), false);
    assert.equal(channels.get(123).slug, 'streamer');
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('Location'), /channel=streamer&color=ff4ca0&connected=1/);
    const lastChannelCookie = callback.headers.getSetCookie().find(value => value.startsWith('__Host-kick-last-channel='));
    assert.match(lastChannelCookie, /__Host-kick-last-channel=streamer;.*HttpOnly/);
    const setup = await (await worker.fetch(new Request('https://example.com/', { headers: { Cookie: lastChannelCookie.split(';')[0] } }), env)).text();
    assert.match(setup, /aria-label="Last connected channel: streamer"/);
    assert.match(setup, /id="channel" type="hidden" value="streamer"/);
    assert.match(setup, /id="account-initial" aria-hidden="true">S<\/span>/);
    assert.match(setup, /id="connect" class="reconnect"[^>]*aria-label="Reconnect Kick channel"/);
    assert.equal((setup.match(/id="connect"/g) || []).length, 1);
    const avatarRequest = new Request('https://example.com/api/avatar', { headers: { Cookie: lastChannelCookie.split(';')[0] } });
    assert.deepEqual(await (await worker.fetch(avatarRequest, env)).json(), { url: 'https://files.kick.com/avatar.png' });
    picture = 'javascript:alert(1)';
    assert.deepEqual(await (await worker.fetch(avatarRequest, env)).json(), { url: null });
    picture = 'https://evil.example/avatar.png';
    assert.deepEqual(await (await worker.fetch(avatarRequest, env)).json(), { url: null });
    picture = 'https://files.kick.com/avatar.png';
    assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/avatar'), env)).json(), { url: null });
    const badCookie = await (await worker.fetch(new Request('https://example.com/', { headers: { Cookie: '__Host-kick-last-channel=<img>' } }), env)).text();
    assert.match(badCookie, /id="connect" class="action login"[^>]*>Log in with Kick<\/a>/);
    assert.match(badCookie, /id="channel" type="hidden" value=""/);
    const unknown = await (await worker.fetch(new Request('https://example.com/', { headers: { Cookie: '__Host-kick-last-channel=unknown' } }), env)).text();
    assert.match(unknown, /id="connect" class="action login"[^>]*>Log in with Kick<\/a>/);
    const payload = { broadcaster: { user_id: 123 }, subscriber: { user_id: 456, username: 'Alice' }, duration: 3, created_at: new Date(Date.now() + 20).toISOString() };
    assert.equal((await send('1', 'channel.subscription.new', payload)).status, 200);
    assert.equal(keyFetches, 1);
    assert.equal((await send('1', 'channel.subscription.new', payload)).status, 200);
    assert.equal(keyFetches, 1);
    assert.equal((await send('2', 'channel.subscription.gifts', { ...payload, giftees: [{}, {}, {}] })).status, 200);
    assert.equal((await send('3', 'channel.subscription.renewal', payload)).status, 200);
    assert.equal((await send('4', 'channel.subscription.new', payload, true)).status, 401);
    assert.equal(keyFetches, 1);
    assert.equal((await send('5', 'channel.subscription.new', { ...payload, broadcaster: { user_id: 999 } })).status, 200);
    assert.deepEqual(notifications, ['123', '123', '123']);
    assert.deepEqual(notificationBodies[0], { type: 'new', name: 'Alice', at: Date.parse(payload.created_at) });
    assert.deepEqual(notificationBodies[1], { type: 'gifts', name: 'Anonymous', amount: 3, at: Date.parse(payload.created_at) });
    assert.deepEqual(notificationBodies[2], { type: 'renewal', name: 'Alice', months: 3, at: Date.parse(payload.created_at) });
    const eventsBeforeKicks = events.size;
    assert.equal((await send('7', 'kicks.gifted', { broadcaster: { user_id: 123 }, sender: { username: 'Alice' }, gift: { amount: 500 }, created_at: new Date(Date.now() + 20).toISOString() })).status, 200);
    assert.equal(events.size, eventsBeforeKicks);
    assert.deepEqual(notificationBodies.at(-1), { type: 'kicks', name: 'Alice', amount: 500, at: notificationBodies.at(-1).at });
    assert.ok(Number.isFinite(notificationBodies.at(-1).at));
    assert.equal((await worker.fetch(new Request('https://example.com/api/live?channel=streamer'), env)).status, 426);
    assert.equal((await worker.fetch(new Request('https://example.com/api/live?channel=unknown', { headers: { Upgrade: 'websocket' } }), env)).status, 404);
    assert.equal((await worker.fetch(new Request('https://example.com/api/live?channel=Streamer', { headers: { Upgrade: 'websocket' } }), env)).status, 200);
    assert.equal(upgrades[0].id, '123');
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/counts?channel=Streamer'), env)).json(), { connected: true, active: 12, today: 5, stream: 5, live: true, latest: null, selected: null });
    const fetchesAfterFirstCounts = tokenFetches;
    assert.ok(fetchesAfterFirstCounts >= 1);
    start = Date.now() + 1000; giftedCount = undefined;
    assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json(), { connected: true, active: 12, today: 5, stream: 0, live: true, latest: null, selected: null });
    assert.equal(tokenFetches, fetchesAfterFirstCounts);
    activeCount = undefined;
    const warnings = [], originalWarn = console.warn;
    console.warn = entry => warnings.push(entry);
    try { assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json(), { connected: true, active: null, today: 5, stream: 0, live: true, latest: null, selected: null }); }
    finally { console.warn = originalWarn; }
    assert.deepEqual(warnings, [{ event: 'count_value_unavailable', channel: 'streamer', field: 'active_subscribers_count' }]);
    activeCount = 12; live = false;
    assert.deepEqual(await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json(), { connected: true, active: 12, today: 5, stream: null, live: false, latest: null, selected: null });
    const errors = [], originalError = console.error;
    console.error = entry => errors.push(entry);
    try {
      tokenStatus = 429;
      assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-429' })).status, 503);
      tokenStatus = 0;
      assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-net' })).status, 503);
      tokenStatus = 200; channelStatus = 503;
      assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-http' })).status, 503);
      channelStatus = 200; databaseFails = true;
      assert.equal((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-db' })).status, 503);
      databaseFails = false; notificationFails = true;
      assert.equal((await send('6', 'channel.subscription.new', payload)).status, 200);
    } finally { console.error = originalError; }
    assert.deepEqual(errors[0], { event: 'count_refresh_failed', channel: 'streamer', stage: 'token', reason: 'http', status: 429 });
    assert.deepEqual(errors[1], { event: 'count_refresh_failed', channel: 'streamer', stage: 'token', reason: 'network', status: null });
    assert.deepEqual(errors[2], { event: 'count_refresh_failed', channel: 'streamer', stage: 'channel', reason: 'http', status: 503 });
    assert.deepEqual(errors[3], { event: 'count_refresh_failed', channel: 'streamer', stage: 'internal', reason: 'unexpected', status: null });
    assert.ok(!JSON.stringify(errors).includes('PRIVATE_'));
    assert.ok(events.has('6'));
    const withLatest = await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&latest=1'), env)).json();
    assert.equal(withLatest.latest.name, 'Alice');
    assert.equal(withLatest.latest.amount, 2);
    assert.equal(withLatest.latest.type, 'gifts');
    latestFixture = { type: 'kicks', name: 'Alice', amount: 500, at: Date.now() };
    const withKicks = await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&latest=1'), env)).json();
    assert.equal(withKicks.latest.type, 'kicks');
    assert.equal(withKicks.latest.amount, 500);

    const logs = [], originalLog = console.log;
    console.log = entry => logs.push(entry);
    try {
      assert.equal((await send('8', 'channel.subscription.new', payload)).status, 200);
      assert.equal((await send('9', 'channel.subscription.gifts', { ...payload, giftees: [{}, {}, {}, {}, {}] })).status, 200);
      assert.equal((await send('10', 'kicks.gifted', { broadcaster: { user_id: 123 }, sender: { username: 'Alice' }, gift: { amount: 500 }, created_at: new Date(Date.now() + 20).toISOString() })).status, 200);
    } finally { console.log = originalLog; }
    assert.deepEqual(logs.map(({ type, amount }) => ({ type, amount })), [
      { type: 'channel.subscription.new', amount: 1 },
      { type: 'channel.subscription.gifts', amount: 5 },
      { type: 'kicks.gifted', amount: 500 }
    ]);
    assert.ok(!JSON.stringify(logs).includes('Alice'));

    subscriptionFails = true;
    const originalError2 = console.error;
    console.error = () => {};
    let failed;
    try {
      const again = await worker.fetch(new Request('https://example.com/auth/connect'), env);
      const authorization2 = new URL(again.headers.get('Location'));
      challenge = authorization2.searchParams.get('code_challenge');
      const state2 = authorization2.searchParams.get('state');
      const cookie2 = again.headers.get('Set-Cookie').split(';')[0];
      failed = await worker.fetch(new Request(`https://example.com/auth/callback?code=x&state=${state2}`, { headers: { Cookie: cookie2 } }), env);
    } finally { console.error = originalError2; }
    assert.equal(failed.status, 302);
    assert.match(failed.headers.get('Location'), /notice=failed/);
    assert.equal(channels.get(123).ready, 0);
    const afterFail = await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-after-fail' })).json();
    assert.equal(afterFail.connected, false);
    subscriptionFails = false;
    const healed = await worker.fetch(new Request('https://example.com/auth/connect'), env);
    const authorization3 = new URL(healed.headers.get('Location'));
    challenge = authorization3.searchParams.get('code_challenge');
    const state3 = authorization3.searchParams.get('state');
    const cookie3 = healed.headers.get('Set-Cookie').split(';')[0];
    assert.equal((await worker.fetch(new Request(`https://example.com/auth/callback?code=x&state=${state3}`, { headers: { Cookie: cookie3 } }), env)).status, 302);
    assert.equal(channels.get(123).ready, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('rejects events when Kick public key is unavailable without logging secrets', async () => {
  const originalFetch = globalThis.fetch, errors = [], originalError = console.error;
  globalThis.fetch = async url => {
    assert.match(String(url), /public-key/);
    return new Response('PRIVATE_KEY_RESPONSE', { status: 500 });
  };
  console.error = entry => errors.push(entry);
  try {
    const response = await worker.fetch(new Request('https://example.com/webhook', { method: 'POST', body: '{}', headers: {
      'Kick-Event-Message-Id': 'id', 'Kick-Event-Message-Timestamp': 'now', 'Kick-Event-Signature': 'sig'
    } }), {});
    assert.equal(response.status, 503);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
  assert.ok(errors.length >= 1);
  assert.ok(!JSON.stringify(errors).includes('PRIVATE_KEY_RESPONSE'));
});

test('renders placeholders as text, including today, without interpreting HTML', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
  const stage = { dataset: {}, style: { values: {}, setProperty(name, value) { this.values[name] = value; } }, querySelector: () => sample, setAttribute() {}, classList: { add() {}, remove() {}, contains() { return false; } } };
  const rootStyle = { values: {}, setProperty(name, value) { this.values[name] = value; } };
  const staleIndicator = { hidden: true };
  const params = new URLSearchParams({ text: '<subs_total> / <subs_today> / <subs_stream> <img>', effect: 'pulse', channel: 'test', background: 'ink', bgcolor: '123456', bgmotion: '0', speed: '2' });
  let today = 4, socket, hang = false;
  const timers = [];
  class MockWebSocket { constructor(url) { this.url = url.toString(); socket = this; } close() {} }
  const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: MockWebSocket, location: { search: `?${params}`, href: `https://example.com/overlay?${params}`, protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout(fn, delay) { timers.push({ fn, delay }); return timers.length; },
    fetch: async (_url, options) => {
      if (hang) { hang = false; return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))); }
      return Response.json({ connected: true, active: 12, today, stream: 2, live: true });
    },
    document: { querySelector: selector => selector === '.stage' ? stage : staleIndicator, fonts: { ready: Promise.resolve() }, documentElement: { style: rootStyle } },
    addEventListener() {} };
  context.window = context;
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '12 / 4 / 2 <img>');
  assert.equal(staleIndicator.hidden, true);
  assert.equal(stage.dataset.background, 'ink');
  assert.equal(stage.dataset.backgroundMotion, 'off');
  assert.equal(stage.style.values['--text-duration'], '1.5s');
  assert.equal(rootStyle.values['--background-color'], '#123456');
  assert.equal(socket.url, 'wss://example.com/api/live?channel=test');
  today = 7;
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '12 / 7 / 2 <img>');
  assert.ok(timers.some(timer => timer.delay === 5000));
  hang = true;
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  timers.filter(timer => timer.delay === 10000).at(-1).fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '12 / 7 / 2 <img>');
  assert.equal(staleIndicator.hidden, false);
  today = 8;
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '12 / 8 / 2 <img>');
  assert.equal(staleIndicator.hidden, true);
  socket.onclose();
  assert.ok(timers.some(timer => timer.delay === 1000));
});

test('overlay marks stale only when the displayed value is stale', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
  const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add() {}, remove() {}, contains() { return false; } } };
  const indicator = { hidden: true };
  let active = 10, socket;
  class MockWebSocket { constructor() { socket = this; } close() {} }
  const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: MockWebSocket, location: { search: '?text=<subs_today>&channel=test&bump=1', href: 'https://example.com/overlay', protocol: 'https:' }, addEventListener() {},
    setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
    fetch: async () => Response.json({ connected: true, active, today: 5, stream: null, live: false }),
    document: { querySelector: selector => selector === '.stage' ? stage : indicator, fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } } };
  context.window = context;
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  active = null;
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '5');
  assert.equal(indicator.hidden, true);
});

test('renders stacked text one block per line', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const [effect, expected] of [['wave', 2], ['shimmer', null]]) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, children: [], textContent: '', replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
    const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {} };
    const context = { URL, URLSearchParams, Intl, Date, location: { search: `?text=${encodeURIComponent('SUBS\n12')}&effect=${effect}` }, addEventListener() {}, document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, createElement: () => ({ style: { setProperty() {} }, children: [], append(child) { this.children.push(child); } }), fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } } };
    context.window = context;
    vm.runInNewContext(script, context);
    if (expected === null) {
      assert.equal(sample.textContent, 'SUBS\n12');
    } else {
      assert.equal(sample.children.length, expected);
      assert.equal(sample.children[0].children.length, 4);
      assert.equal(sample.children[1].children.length, 2);
    }
  }
});

test('formats thousands and bumps only on increases when enabled', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const [query, expectBump] of [['', false], ['&bump=1', true]]) {
    const classes = new Set();
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
    const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) }, get offsetWidth() { return 0; } };
    let socket, active = 1234;
    class MockWebSocket { constructor() { socket = this; } close() {} }
    const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: MockWebSocket, location: { search: '?text=Subs: <subs_total>&channel=test' + query, href: 'https://example.com/overlay', protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
      fetch: async () => Response.json({ connected: true, active, today: 0, stream: null, live: false }),
      document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } }, addEventListener() {} };
    context.window = context;
    vm.runInNewContext(script, context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sample.textContent, 'Subs: 1,234');
    assert.equal(classes.has('bump'), false);
    active = 1240;
    socket.onmessage({ data: 'update' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sample.textContent, 'Subs: 1,240');
    assert.equal(classes.has('bump'), expectBump);
    classes.delete('bump');
    socket.onmessage({ data: 'update' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(classes.has('bump'), false);
  }
});

test('renders a smaller first line when enabled', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const [search, rows] of [['?text=SUBS%0A123&small=1', 2], ['?text=SUBS%0A123', 0]]) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, children: [], textContent: '', replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
    const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add() {}, remove() {}, contains() { return false; } } };
    const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: class { close() {} }, location: { search, href: 'https://example.com/overlay', protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
      fetch: async () => Response.json({ connected: false }), document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, createElement: () => ({ style: { setProperty() {} }, children: [], append(child) { this.children.push(child); } }), fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } }, addEventListener() {} };
    context.window = context;
    vm.runInNewContext(script, context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stage.dataset.smallFirst, rows ? 'on' : 'off');
    assert.equal(sample.children.length, rows);
    if (rows) {
      assert.equal(sample.children[0].className, 'line');
      assert.equal(sample.children[0].textContent, 'SUBS');
      assert.equal(sample.children[1].textContent, '123');
    } else {
      assert.equal(sample.textContent, 'SUBS\n123');
    }
  }
});

test('bumps only for values the widget actually shows', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  const classes = new Set();
  const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
  const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) } };
  let socket, counts = { active: 10, today: 5, stream: null };
  class MockWebSocket { constructor() { socket = this; } close() {} }
  const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: MockWebSocket, location: { search: '?text=<subs_today>&channel=test&bump=1', href: 'https://example.com/overlay', protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
    fetch: async () => Response.json({ connected: true, active: counts.active, today: counts.today, stream: counts.stream, live: false }),
    document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } }, addEventListener() {} };
  context.window = context;
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '5');
  counts = { active: 11, today: 5, stream: null };
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(classes.has('bump'), false);
  counts = { active: 11, today: 6, stream: null };
  socket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(classes.has('bump'), true);
});

test('applies preset and custom fonts', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const [search, expected] of [['?text=A', 'Space Grotesk'], ['?text=A&font=serif', 'Georgia'], ['?text=A&font=custom:Bebas%20Neue', 'Bebas Neue']]) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
    const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add() {}, remove() {}, contains() { return false; } } };
    const rootStyle = { values: {}, setProperty(name, value) { this.values[name] = value; } };
    const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: class { close() {} }, location: { search, href: 'https://example.com/overlay', protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
      fetch: async () => Response.json({ connected: false }), document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, fonts: { ready: Promise.resolve() }, documentElement: { style: rootStyle } }, addEventListener() {} };
    context.window = context;
    vm.runInNewContext(script, context);
    assert.ok(rootStyle.values['--font'].includes(expected), `${search} did not apply ${expected}`);
  }
});

test('shows the last event only when the text asks for it', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const [textValue, expected, wantsLatest, extra] of [['Last: <last_event>', 'Last: Alice gifted 2 subs', true, ''], ['Last: <last_event>', 'Last: Alice gave 2 gifts', true, '&giftsmsg=' + encodeURIComponent('{name} gave {amount} gifts')], ['<last_name> gave <last_amount>', 'Alice gave 2', true, ''], ['Plain', 'Plain', false, '']]) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
    const stage = { dataset: {}, style: { setProperty() {} }, querySelector: () => sample, setAttribute() {}, classList: { add() {}, remove() {}, contains() { return false; } } };
    const urls = [];
    const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: class { constructor() { queueMicrotask(() => this.onopen?.()); } close() {} }, location: { search: `?text=${encodeURIComponent(textValue)}&channel=test${extra}`, href: 'https://example.com/overlay', protocol: 'https:' }, setInterval() {}, clearTimeout() {}, setTimeout() { return 1; },
      fetch: async url => { urls.push(String(url)); return Response.json({ connected: true, active: 1, today: 1, stream: null, live: false, latest: { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() } }); },
      document: { querySelector: selector => selector === '.stage' ? stage : { hidden: true }, fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } }, addEventListener() {} };
    context.window = context;
    vm.runInNewContext(script, context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sample.textContent, expected);
    assert.equal(urls.some(url => url.includes('latest=1')), wantsLatest);
  }
});

test('overlay defaults to no background and rejects unknown styles', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const search of ['?text=Hello', '?text=Hello&background=invalid&speed=-5&bgcolor=bad&bgmotion=invalid']) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, textContent: '' };
    const stage = { dataset: {}, style: { values: {}, setProperty(name, value) { this.values[name] = value; } }, querySelector: () => sample, setAttribute() {} };
    const indicator = { hidden: true };
    const context = { URL, URLSearchParams, Intl, Date, location: { search }, addEventListener() {}, document: { querySelector: selector => selector === '.stage' ? stage : indicator, fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } } };
    context.window = context;
    vm.runInNewContext(script, context);
    assert.equal(stage.dataset.background, 'none');
    assert.equal(stage.dataset.backgroundMotion, 'on');
    assert.equal(stage.style.values['--text-duration'], '3.8s');
  }
});

test('text speed scales both animation duration and glyph delay', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/overlay'), {})).text();
  const script = pageScript(page);
  for (const rate of [2, 1.75]) {
    const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, replaceChildren() {}, append() {} };
    const stage = { dataset: {}, style: { values: {}, setProperty(name, value) { this.values[name] = value; } }, querySelector: () => sample, setAttribute() {} };
    const indicator = { hidden: true };
    const context = { URL, URLSearchParams, Intl, Date, location: { search: `?text=Hello&effect=wave&speed=${rate}` }, addEventListener() {}, document: { querySelector: selector => selector === '.stage' ? stage : indicator, createElement: () => ({ style: { setProperty() {} }, children: [], append(child) { this.children.push(child); } }), fonts: { ready: Promise.resolve() }, documentElement: { style: { setProperty() {} } } } };
    context.window = context;
    vm.runInNewContext(script, context);
    assert.equal(parseFloat(stage.style.values['--text-duration']), 1.6 / rate);
    assert.equal(parseFloat(stage.style.values['--glyph-delay']), 65 / rate);
  }
});

test('live values ignore stale channels and update on webhook notifications', async () => {
  const seen = [], sockets = [], timers = [];
  let resolveAlpha, betaCount = 20, calls = 0, unknownConnected = false;
  class MockWebSocket { constructor(url) { this.url = url.toString(); sockets.push(this); } close() { this.closed = true; } }
  const context = { URL, Date, AbortController, WebSocket: MockWebSocket, location: { href: 'https://example.com/', protocol: 'https:' },
    setTimeout(fn, delay) { const timer = { fn, delay }; timers.push(timer); return timer; }, clearTimeout(timer) { if (timer) timer.cleared = true; },
    setInterval(fn, delay) { const timer = { fn, delay }; timers.push(timer); return timer; }, clearInterval(timer) { if (timer) timer.cleared = true; },
    fetch: async url => {
      calls++;
      const channel = new URL(url, 'https://example.com').searchParams.get('channel');
      if (channel === 'alpha') return new Promise(resolve => { resolveAlpha = resolve; });
      if (channel === 'beta') return Response.json({ connected: true, active: betaCount, today: 2, stream: 1, live: true });
      if (unknownConnected) return Response.json({ connected: true, active: 4, today: 0, stream: null, live: false });
      return Response.json({ connected: false });
    } };
  context.window = context;
  vm.runInNewContext(liveValuesScript, context);
  const live = context.createLiveValues((values, state) => seen.push({ total: values['<subs_total>'], state }));
  live.set('alpha');
  assert.equal(seen.at(-1).state, 'loading');
  live.set('beta');
  assert.equal(sockets[0].closed, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen.at(-1), { total: 20, state: 'connected' });
  resolveAlpha(Response.json({ connected: true, active: 999, today: 0, stream: 0, live: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen.at(-1), { total: 20, state: 'connected' });
  const beforeOpen = calls;
  sockets[1].onopen();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, beforeOpen + 1);
  const priorCalls = calls;
  live.set('BETA');
  assert.equal(calls, priorCalls);
  betaCount = 21;
  sockets[1].onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen.at(-1), { total: 21, state: 'connected' });
  assert.ok(timers.some(timer => timer.delay === 5000 && !timer.cleared));
  live.set('unknown');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen.at(-1), { total: '—', state: 'unconnected' });
  assert.equal(sockets.at(-1).closed, true);
  const beforeReconnect = sockets.length;
  unknownConnected = true;
  timers.filter(timer => timer.delay === 30000 && !timer.cleared).at(-1).fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen.at(-1), { total: 4, state: 'connected' });
  assert.equal(sockets.length, beforeReconnect + 1);
  live.set('', false);
  assert.equal(seen.at(-1).state, 'idle');
  assert.equal(sockets.at(-1).closed, true);
});

test('live updates broadcast to connected widgets and cap connections', async () => {
  const received = [];
  const object = new LiveUpdates({ getWebSockets: () => [{ send: message => received.push(message) }, { send() { throw Error('closed'); } }] });
  assert.equal((await object.fetch(new Request('https://live.internal/notify', { method: 'POST' }))).status, 204);
  assert.deepEqual(received, ['update']);
  assert.equal((await object.fetch(new Request('https://live.internal/notify'))).status, 426);
  const full = new LiveUpdates({ getWebSockets: () => Array(100).fill({}) });
  assert.equal((await full.fetch(new Request('https://live.internal/api/live', { headers: { Upgrade: 'websocket' } }))).status, 503);
  const socketsFrom = ip => Array(10).fill({ deserializeAttachment: () => ({ ip }) });
  const perIp = new LiveUpdates({ getWebSockets: () => socketsFrom('1.2.3.4') });
  const upgrade = ip => new Request('https://live.internal/api/live', { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
  assert.equal((await perIp.fetch(upgrade('1.2.3.4'))).status, 503);
  const accepted = [];
  const originalPair = globalThis.WebSocketPair, NativeResponse = globalThis.Response;
  globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = { serializeAttachment() {} }; } };
  globalThis.Response = class extends NativeResponse { constructor(body, init) { if (init?.status === 101) return { status: 101 }; super(body, init); } };
  try {
    const allowed = new LiveUpdates({ getWebSockets: () => socketsFrom('1.2.3.4'), acceptWebSocket: socket => accepted.push(socket) });
    assert.equal((await allowed.fetch(upgrade('5.6.7.8'))).status, 101);
    assert.equal(accepted.length, 1);
  } finally {
    globalThis.Response = NativeResponse;
    if (originalPair) globalThis.WebSocketPair = originalPair; else delete globalThis.WebSocketPair;
  }
  let closeCode;
  await object.webSocketClose({ close: code => { closeCode = code; } }, 1005);
  assert.equal(closeCode, 1000);
  const storage = new Map();
  const stored = new LiveUpdates({ getWebSockets: () => [], storage: { async get(key) { return storage.get(key); }, async put(key, value) { storage.set(key, value); }, async delete(key) { storage.delete(key); }, async setAlarm() {} } });
  const notify = latest => stored.fetch(new Request('https://live.internal/notify', { method: 'POST', body: JSON.stringify({ latest }) }));
  await notify({ type: 'gifts', name: 'Alice', amount: 2, at: Date.now() });
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest'))).json()).latest.name, 'Alice');
  await stored.fetch(new Request('https://live.internal/notify', { method: 'POST', body: 'not json' }));
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest'))).json()).latest.amount, 2);
  storage.set('latest:new', { type: 'new', name: 'Bob', at: Date.now() - 25 * 60 * 60 * 1000 });
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest'))).json()).latest.name, 'Alice');
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest?type=new'))).json()).selected, null);
  await notify({ type: 'new', name: 'Carol', at: Date.now() });
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest'))).json()).latest.name, 'Carol');
  await stored.alarm();
  assert.equal((await (await stored.fetch(new Request('https://live.internal/latest'))).json()).latest.name, 'Carol');
});

test('builder uses the connected channel only for subscription values', async () => {
  const page = await (await worker.fetch(new Request('https://example.com/'), {})).text();
  const script = pageScript(page);
  const element = value => ({ value, listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute(name, value) { this[name] = value; } });
  const elements = { '#channel': element(''), '#tab-text': element(''), '#tab-event': element(''), '#event': element('gifts'), '#event-settings': { hidden: true }, '#text': element('Subs: <subs_total>'), '#effect': element('shimmer'), '#speed': element('1'), '#speed-value': element(''), '#background': element('none'), '#background-settings': { hidden: true }, '#preview-status': element(''), '#animate-background': { ...element(''), checked: true }, '#preview-bump': element(''), '#small-first': { ...element(''), checked: false }, '#bump': { ...element(''), checked: false }, '#font': element('grotesk'), '#custom-font': element(''), '#custom-font-row': { hidden: true }, '#new-msg': element(''), '#renewal-msg': element(''), '#gifts-msg': element(''), '#kicks-msg': element(''), '#color': element('#39ff14'), '#hue': element('110'), '#saturation': element('92'), '#brightness': element('100'), '#bg-color': element(''), '#bg-hue': element('110'), '#bg-saturation': element('92'), '#bg-brightness': element('100'), '#url': element(''), '#existing-url': element(''), '#load-widget': element(''), '#recent-widgets': { hidden: true }, '#clear-recent': element(''), '#connect': element(''), '#toast': element(''), '#toast-message': element(''), '#toast-dismiss': element(''), '#copy': element(''), '#account-photo': { dataset: { connected: '0' }, hidden: true }, '#account-initial': { hidden: false } };
  elements['#color-field'] = { querySelectorAll: () => [] };
  elements['#bg-color-field'] = { querySelectorAll: () => [] };
  elements['#toast'].dataset = {};
  elements['#toast'].setAttribute = function(name, value) { this[name] = value; };
  elements['#color-square'] = { ...element(''), style: { setProperty() {} }, setPointerCapture() {}, hasPointerCapture() { return true; }, getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; } };
  elements['#color-marker'] = { style: {} };
  elements['#bg-color-square'] = { ...element(''), style: { setProperty() {} }, setPointerCapture() {}, hasPointerCapture() { return true; }, getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; } };
  elements['#bg-color-marker'] = { style: {} };
  elements['#recent-list'] = { children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
  const sample = { dataset: {}, style: { setProperty() {} }, clientWidth: 0, children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
  const bumped = new Set();
  const stage = { dataset: {}, style: { values: {}, setProperty(name, value) { this.values[name] = value; } }, querySelector: () => sample, setAttribute() {}, classList: { add: name => bumped.add(name), remove: name => bumped.delete(name), contains: name => bumped.has(name) } };
  const rootStyle = { values: {}, setProperty(name, value) { this.values[name] = value; }, removeProperty(name) { delete this.values[name]; } };
  const timers = [];
  let previewCount = 42, previewSocket;
  class PreviewWebSocket { constructor() { previewSocket = this; } close() {} }
  const stored = new Map();
  const localStorage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) };
  const context = { URL, URLSearchParams, Intl, Date, AbortController, WebSocket: PreviewWebSocket, localStorage, location: { origin: 'https://example.com', href: 'https://example.com/', protocol: 'https:', search: '' }, addEventListener() {},
    setTimeout(fn, delay) { const timer = { fn, delay }; timers.push(timer); return timer; }, clearTimeout(timer) { if (timer) timer.cleared = true; },
    setInterval(fn, delay) { const timer = { fn, delay }; timers.push(timer); return timer; }, clearInterval(timer) { if (timer) timer.cleared = true; },
    fetch: async () => Response.json({ connected: true, active: previewCount, today: 1, stream: 0, live: true }), navigator: { clipboard: { async writeText() {} } },
    document: { querySelector: selector => selector === '.stage' ? stage : elements[selector], querySelectorAll: () => [], createElement: tag => ({ tag, children: [], listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; }, append(child) { this.children.push(child); } }), fonts: { ready: Promise.resolve() }, documentElement: { style: rootStyle } } };
  context.window = context;
  vm.runInNewContext(script, context);
  elements['#tab-event'].listeners.click();
  assert.equal(elements['#text'].value, '<last_name> gifted <last_amount> subs');
  assert.equal(elements['#event-settings'].hidden, false);
  assert.equal(elements['#text'].value, '<last_name> gifted <last_amount> subs');
  elements['#event'].value = 'kicks';
  elements['#event'].listeners.change();
  assert.equal(elements['#text'].value, '<last_name> gifted <last_amount> kicks');
  elements['#tab-text'].listeners.click();
  assert.equal(elements['#text'].value, 'Subs: <subs_total>');
  assert.equal(elements['#event-settings'].hidden, true);
  assert.equal(elements['#url'].value, '');
  assert.match(elements['#preview-status'].textContent, /Log in with Kick/);
  assert.equal(sample.textContent, 'Subs: —');
  await elements['#copy'].listeners.click();
  assert.equal(elements['#toast'].dataset.kind, 'error');
  assert.match(elements['#toast-message'].textContent, /Log in with Kick/);
  assert.equal(elements['#toast'].role, 'alert');
  assert.equal(elements['#toast'].hidden, false);
  elements['#text'].value = 'Hello';
  elements['#text'].listeners.input();
  let url = new URL(elements['#url'].value);
  assert.equal(url.searchParams.get('text'), 'Hello');
  assert.equal(url.searchParams.has('channel'), false);
  assert.equal(url.searchParams.has('background'), false);
  assert.equal(url.searchParams.has('speed'), false);
  assert.equal(stage.dataset.background, 'none');
  assert.equal(stage.dataset.backgroundMotion, 'on');
  assert.equal(elements['#background-settings'].hidden, true);
  for (const style of ['brush', 'panel', 'ink']) {
    elements['#background'].value = style;
    elements['#background'].listeners.input();
    assert.equal(new URL(elements['#url'].value).searchParams.get('background'), style);
    assert.equal(stage.dataset.background, style);
    assert.equal(elements['#background-settings'].hidden, false);
  }
  elements['#background'].value = 'none';
  elements['#background'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.has('background'), false);
  await elements['#copy'].listeners.click();
  assert.equal(elements['#toast-message'].textContent, 'URL copied.');
  assert.equal(elements['#toast'].dataset.kind, 'info');
  assert.equal(elements['#recent-widgets'].hidden, false);
  assert.equal(elements['#recent-list'].children.length, 1);
  assert.equal(elements['#recent-list'].children[0].children[0].textContent, 'Hello');
  elements['#text'].value = 'Changed';
  elements['#text'].listeners.input();
  elements['#recent-list'].children[0].children[0].listeners.click();
  assert.equal(elements['#text'].value, 'Hello');
  elements['#text'].value = 'SUBS\n12';
  elements['#text'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('text'), 'SUBS\n12');
  await elements['#copy'].listeners.click();
  assert.equal(elements['#recent-list'].children[0].children[0].textContent, 'SUBS · 12');
  for (let i = 0; i < 10; i++) {
    elements['#text'].value = 'Widget ' + i;
    elements['#text'].listeners.input();
    await elements['#copy'].listeners.click();
  }
  assert.equal(JSON.parse(stored.get('kickwidgets:recent')).length, 8);
  assert.equal(JSON.parse(stored.get('kickwidgets:recent'))[0], elements['#url'].value);
  const reload = { ...context };
  reload.window = reload;
  vm.runInNewContext(script, reload);
  assert.equal(elements['#recent-widgets'].hidden, false);
  assert.equal(elements['#recent-list'].children.length, 8);
  elements['#clear-recent'].listeners.click();
  assert.equal(elements['#recent-widgets'].hidden, true);
  assert.equal(elements['#recent-list'].children.length, 0);
  elements['#toast-dismiss'].listeners.click();
  assert.equal(elements['#toast'].hidden, true);
  elements['#hue'].value = '0';
  elements['#saturation'].value = '100';
  elements['#brightness'].value = '100';
  elements['#hue'].listeners.input();
  assert.equal(elements['#color'].value, '#ff0000');
  assert.equal(new URL(elements['#url'].value).searchParams.get('color'), 'ff0000');
  elements['#color'].value = '#abcdef';
  elements['#color'].listeners.input();
  assert.equal(Number(elements['#hue'].value), 210);
  elements['#color-square'].listeners.pointerdown({ button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  assert.equal(elements['#color'].value, '#ffffff');
  elements['#color-square'].listeners.pointerdown({ button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  assert.equal(elements['#color'].value, '#000000');
  assert.equal(Number(elements['#saturation'].value), 100);
  elements['#color'].value = '#abcdef';
  elements['#color'].listeners.input();
  elements['#background'].value = 'panel';
  elements['#background'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.has('bgcolor'), false);
  elements['#bg-hue'].value = '0';
  elements['#bg-saturation'].value = '100';
  elements['#bg-brightness'].value = '100';
  elements['#bg-hue'].listeners.input();
  assert.equal(elements['#bg-color'].value, '#ff0000');
  assert.equal(elements['#color'].value, '#abcdef');
  assert.equal(rootStyle.values['--background-color'], '#ff0000');
  elements['#animate-background'].checked = false;
  elements['#animate-background'].listeners.input();
  elements['#speed'].value = '1.75';
  elements['#speed'].listeners.input();
  assert.equal(elements['#speed-value'].textContent, '1.75×');
  assert.equal(elements['#speed']['aria-valuetext'], '1.75 times speed');
  assert.equal(new URL(elements['#url'].value).searchParams.get('speed'), '1.75');
  elements['#speed'].value = '2';
  elements['#speed'].listeners.input();
  const customized = new URL(elements['#url'].value);
  assert.equal(customized.searchParams.get('bgcolor'), 'ff0000');
  assert.equal(customized.searchParams.get('bgmotion'), '0');
  assert.equal(customized.searchParams.get('speed'), '2');
  assert.equal(customized.searchParams.has('bump'), false);
  assert.equal(url.searchParams.has('bump'), false);
  assert.equal(bumped.has('bump'), false);
  elements['#preview-bump'].listeners.click();
  assert.equal(bumped.has('bump'), true);
  assert.equal(new URL(elements['#url'].value).searchParams.has('small'), false);
  assert.equal(new URL(elements['#url'].value).searchParams.has('bump'), false);
  assert.equal(new URL(elements['#url'].value).searchParams.has('font'), false);
  elements['#font'].value = 'system';
  elements['#font'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('font'), 'system');
  elements['#font'].value = 'custom';
  elements['#custom-font'].value = 'Bebas Neue, sans-serif';
  elements['#custom-font'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('font'), 'custom:Bebas Neue, sans-serif');
  assert.equal(elements['#custom-font-row'].hidden, false);
  elements['#font'].value = 'grotesk';
  elements['#custom-font'].value = '';
  elements['#custom-font'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.has('font'), false);
  assert.equal(elements['#custom-font-row'].hidden, true);
  assert.equal(new URL(elements['#url'].value).searchParams.has('giftsmsg'), false);
  elements['#gifts-msg'].value = '{name} gave {amount}';
  elements['#gifts-msg'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('giftsmsg'), '{name} gave {amount}');
  elements['#gifts-msg'].value = '';
  elements['#gifts-msg'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.has('giftsmsg'), false);
  elements['#bump'].checked = true;
  elements['#bump'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('bump'), '1');
  elements['#bump'].checked = false;
  elements['#bump'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.has('bump'), false);
  elements['#small-first'].checked = true;
  elements['#small-first'].listeners.input();
  assert.equal(new URL(elements['#url'].value).searchParams.get('small'), '1');
  assert.equal(stage.dataset.smallFirst, 'on');
  assert.equal(sample.children.length, 1);
  elements['#small-first'].checked = false;
  elements['#small-first'].listeners.input();
  assert.equal(stage.dataset.smallFirst, 'off');
  assert.equal(stage.dataset.backgroundMotion, 'off');
  assert.equal(stage.style.values['--text-duration'], '1.9s');
  elements['#bg-color'].value = '#invalid';
  elements['#bg-color'].listeners.input();
  assert.equal(elements['#url'].value, '');
  elements['#bg-color'].value = '';
  elements['#bg-color'].listeners.input();
  assert.equal(rootStyle.values['--background-color'], undefined);
  assert.equal(new URL(elements['#url'].value).searchParams.has('bgcolor'), false);
  elements['#channel'].value = 'streamer';
  elements['#text'].value = '<subs_total>';
  elements['#text'].listeners.input();
  url = new URL(elements['#url'].value);
  assert.equal(url.searchParams.get('channel'), 'streamer');
  assert.match(elements['#preview-status'].textContent, /Loading/);
  timers.filter(timer => timer.delay === 400 && !timer.cleared).at(-1).fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '42');
  assert.equal(elements['#preview-status'].hidden, true);
  previewCount = 43;
  previewSocket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '43');
  previewCount = null;
  previewSocket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sample.textContent, '43');
  assert.match(elements['#preview-status'].textContent, /up to 60 seconds old/);
  elements['#text'].value = '<subs_today>';
  elements['#text'].listeners.input();
  assert.equal(sample.textContent, '1');
  assert.equal(elements['#preview-status'].hidden, true);
  previewCount = 43;
  previewSocket.onmessage({ data: 'update' });
  await new Promise(resolve => setImmediate(resolve));
  const savedWidget = new URL('https://example.com/overlay');
  for (const [key, value] of Object.entries({ channel: 'STREAMER', text: 'Today <subs_today> & <script>', effect: 'pulse', speed: '1.75', background: 'ink', bgcolor: '123456', bgmotion: '0', small: '1', bump: '1', font: 'serif', giftsmsg: '{name} gave {amount}', color: 'abcdef' })) savedWidget.searchParams.set(key, value);
  elements['#existing-url'].value = savedWidget.toString();
  elements['#load-widget'].listeners.click();
  assert.equal(elements['#text'].value, 'Today <subs_today> & <script>');
  assert.equal(elements['#effect'].value, 'pulse');
  assert.equal(elements['#speed'].value, '1.75');
  assert.equal(elements['#small-first'].checked, true);
  assert.equal(elements['#bump'].checked, true);
  assert.equal(elements['#font'].value, 'serif');
  assert.equal(elements['#gifts-msg'].value, '{name} gave {amount}');
  assert.equal(elements['#background'].value, 'ink');
  assert.equal(elements['#bg-color'].value, '#123456');
  assert.equal(elements['#animate-background'].checked, false);
  assert.equal(elements['#color'].value, '#abcdef');
  assert.match(elements['#toast-message'].textContent, /Widget loaded/);
  const restored = new URL(elements['#url'].value);
  assert.equal(restored.searchParams.get('channel'), 'streamer');
  assert.equal(restored.searchParams.get('text'), 'Today <subs_today> & <script>');
  assert.equal(restored.searchParams.get('bgcolor'), '123456');
  assert.equal(restored.searchParams.get('speed'), '1.75');
  assert.equal(restored.searchParams.get('bgmotion'), '0');
  savedWidget.searchParams.set('channel', 'other');
  elements['#existing-url'].value = savedWidget.toString();
  elements['#load-widget'].listeners.click();
  assert.equal(elements['#toast'].dataset.kind, 'error');
  assert.match(elements['#toast-message'].textContent, /another Kick channel/);
  assert.equal(elements['#channel'].value, 'streamer');
  assert.equal(elements['#text'].value, 'Today <subs_today> & <script>');
  elements['#existing-url'].value = 'https://evil.example/overlay?text=changed';
  elements['#load-widget'].listeners.click();
  assert.match(elements['#toast-message'].textContent, /valid widget URL/);
  assert.equal(elements['#text'].value, 'Today <subs_today> & <script>');
  elements['#channel'].value = '';
  savedWidget.searchParams.set('channel', 'streamer');
  elements['#existing-url'].value = savedWidget.toString();
  elements['#load-widget'].listeners.click();
  assert.match(elements['#toast-message'].textContent, /Log in/);
  elements['#existing-url'].value = 'https://example.com/overlay?text=Plain&channel=other';
  elements['#load-widget'].listeners.click();
  assert.equal(elements['#text'].value, 'Plain');
  assert.equal(elements['#effect'].value, 'shimmer');
  assert.equal(elements['#speed'].value, '1');
  assert.equal(elements['#background'].value, 'none');
  assert.equal(new URL(elements['#url'].value).searchParams.has('channel'), false);
  elements['#channel'].value = 'streamer';
  let replaced;
  const retry = { ...context, location: { origin: 'https://example.com', pathname: '/setup', search: '?notice=failed', hash: '' },
    sessionStorage: { getItem: () => JSON.stringify({ text: 'Saved', effect: 'pulse', speed: '1.5', background: 'panel', backgroundColor: '#123456', animateBackground: false, bump: true, font: 'system', channel: 'spoofed', color: '#abcdef' }), removeItem() {} },
    history: { replaceState(_state, _title, url) { replaced = url; } } };
  retry.window = retry;
  vm.runInNewContext(script, retry);
  assert.equal(elements['#toast-message'].textContent, 'Could not connect to Kick. Please try again.');
  assert.equal(elements['#toast'].dataset.kind, 'error');
  assert.equal(elements['#text'].value, 'Saved');
  assert.equal(elements['#background'].value, 'panel');
  assert.equal(stage.dataset.background, 'panel');
  assert.equal(elements['#bg-color'].value, '#123456');
  assert.equal(elements['#animate-background'].checked, false);
  assert.equal(stage.dataset.backgroundMotion, 'off');
  assert.equal(elements['#bump'].checked, true);
  assert.equal(elements['#font'].value, 'system');
  assert.equal(elements['#speed'].value, '1.5');
  assert.equal(stage.style.values['--text-duration'], '2s');
  assert.equal(elements['#channel'].value, 'streamer');
  assert.equal(elements['#color'].value, '#abcdef');
  assert.equal(replaced, '/setup');
  const spoof = { ...context, location: { origin: 'https://example.com', href: 'https://example.com/?channel=other', protocol: 'https:', search: '?channel=other' } };
  spoof.window = spoof;
  vm.runInNewContext(script, spoof);
  assert.equal(elements['#channel'].value, 'streamer');
  elements['#account-photo'].dataset.connected = '1';
  const photoContext = { ...context, fetch: async () => Response.json({ url: 'https://example.com/avatar.png' }) };
  photoContext.window = photoContext;
  vm.runInNewContext(script, photoContext);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#account-photo'].src, 'https://example.com/avatar.png');
  elements['#account-photo'].onload();
  assert.equal(elements['#account-photo'].hidden, false);
  assert.equal(elements['#account-initial'].hidden, true);
  elements['#account-photo'].onerror();
  assert.equal(elements['#account-initial'].hidden, false);
});
