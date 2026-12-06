import { expect, it } from 'vitest';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { LiveUpdates } from '../src/worker/live-updates';
import type { LatestEvent } from '../src/shared/types';

interface ChannelRow {
  broadcaster_id: number;
  slug: string;
  connected_at: number;
  ready: number;
}

interface EventRow {
  id: number;
  time: number;
  amount: number;
}

it('connects the owner and isolates verified events by channel', async () => {
  const keys = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const publicKey = Buffer.from(await crypto.subtle.exportKey('spki', keys.publicKey)).toString('base64');

  const events = new Map<string, EventRow>();
  const channels = new Map<number, ChannelRow>();
  let start = Date.now() - 60_000;
  let live = true;
  let activeCount: number | undefined = 12;
  let picture = 'https://files.kick.com/avatar.png';
  let notificationFails = false;
  let tokenStatus = 200;
  let channelStatus = 200;
  let databaseFails = false;
  const keyStatus = 200;
  let keyFetches = 0;
  let tokenFetches = 0;
  let subscriptionFails = false;

  const db = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async run() {
              if (sql.startsWith('INSERT INTO connected_channels')) {
                const [id, slug, connectedAt] = args;
                channels.set(id, {
                  broadcaster_id: id,
                  slug,
                  connected_at: channels.get(id)?.connected_at ?? connectedAt,
                  ready: 0,
                });
              } else if (sql.startsWith('DELETE FROM connected_channels')) {
                for (const [key, value] of channels) {
                  if (value.slug === args[0] && key !== args[1]) channels.delete(key);
                }
              } else if (sql.startsWith('UPDATE connected_channels')) {
                channels.get(args[0])!.ready = 1;
              } else if (sql.startsWith('INSERT OR IGNORE INTO channel_subscription_events')) {
                const inserted = channels.has(args[1]) && !events.has(args[0]);
                if (inserted) events.set(args[0], { id: args[1], time: args[2], amount: args[3] });
                return { meta: { changes: inserted ? 1 : 0 } };
              } else {
                throw new Error(sql);
              }
            },
            async first() {
              if (sql.startsWith('SELECT broadcaster_id')) {
                if (databaseFails) throw new Error('PRIVATE_DATABASE_DETAIL');
                if (sql.includes('WHERE broadcaster_id')) return channels.get(args[0]);
                return [...channels.values()].find(channel => channel.slug === args[0]);
              }
              if (sql.includes('SUM')) {
                return {
                  total: [...events.values()]
                    .filter(event => event.id === args[0] && event.time >= args[1] && event.time <= args[2])
                    .reduce((sum, event) => sum + event.amount, 0),
                };
              }
              throw new Error(sql);
            },
          };
        },
      };
    },
  };

  const notifications: string[] = [];
  const notificationBodies: LatestEvent[] = [];
  const upgrades: Array<{ id: string; url: string }> = [];
  const latestCalls: string[] = [];
  let latestFixture: LatestEvent = { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() };
  const liveBinding = {
    getByName(id: string) {
      return {
        async fetch(input: Request | string, options?: RequestInit) {
          if (input instanceof Request) {
            upgrades.push({ id, url: input.url });
            return new Response('upgraded');
          }
          const url = new URL(input);
          if (url.pathname === '/latest') {
            latestCalls.push(url.search);
            return Response.json({ latest: latestFixture });
          }
          expect(options?.method).toBe('POST');
          if (notificationFails) throw new Error('Live service unavailable');
          notifications.push(id);
          if (options?.body) notificationBodies.push(JSON.parse(String(options.body)).latest);
          return new Response(null, { status: 204 });
        },
      };
    },
  };

  const assets = {
    fetched: [] as string[],
    async fetch(input: Request | string | URL) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      assets.fetched.push(url);
      const overlay = url.endsWith('/overlay.html');
      return new Response(`<!doctype html><title>${overlay ? 'overlay' : 'setup'}</title>`, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };

  const env = { DB: db, LIVE: liveBinding, ASSETS: assets, KICK_CLIENT_ID: 'id', KICK_CLIENT_SECRET: 'secret' } as unknown as Env;
  const originalFetch = globalThis.fetch;
  let challenge: string | null = null;
  globalThis.fetch = (async (input: Request | string | URL, options: RequestInit = {}) => {
    const url = String(input);
    if (url.includes('/oauth/token')) {
      tokenFetches++;
      if (tokenStatus === 0) throw new Error('PRIVATE_NETWORK_DETAIL');
      if (tokenStatus !== 200) return new Response('PRIVATE_TOKEN_RESPONSE', { status: tokenStatus });
      const body = options.body as URLSearchParams;
      if (body.get('grant_type') === 'authorization_code') {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.get('code_verifier')!));
        expect(Buffer.from(digest).toString('base64url')).toBe(challenge);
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
      return Response.json({
        data:
          options.method === 'POST'
            ? JSON.parse(String(options.body)).events.map((event: object) => ({
                ...event,
                subscription_id: (event as { name: string }).name,
              }))
            : [],
      });
    }
    if (url.includes('/users?id=')) return Response.json({ data: [{ user_id: 123, profile_picture: picture }] });
    if (url.includes('/channels')) {
      if (channelStatus !== 200) return new Response('PRIVATE_CHANNEL_RESPONSE', { status: channelStatus });
      return Response.json({
        data: [
          {
            broadcaster_user_id: 123,
            slug: 'streamer',
            active_subscribers_count: activeCount,
            active_gifted_subscribers_count: 3,
            stream: { is_live: live, start_time: new Date(start).toISOString() },
          },
        ],
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  }) as typeof fetch;

  async function send(id: string, type: string, payload: unknown, invalid = false) {
    const body = JSON.stringify(payload);
    const timestamp = new Date().toISOString();
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      keys.privateKey,
      new TextEncoder().encode(`${id}.${timestamp}.${body}`),
    );
    const request = new Request('https://example.com/webhook', {
      method: 'POST',
      body: invalid ? `${body} ` : body,
      headers: {
        'Kick-Event-Message-Id': id,
        'Kick-Event-Message-Timestamp': timestamp,
        'Kick-Event-Signature': Buffer.from(signature).toString('base64'),
        'Kick-Event-Type': type,
      },
    });
    return worker.fetch(request, env);
  }

  try {
    expect(await (await worker.fetch(new Request('https://example.com/setup'), env)).text()).toContain('setup');
    expect(await (await worker.fetch(new Request('https://example.com/overlay?text=Hello'), env)).text()).toContain('overlay');
    expect(assets.fetched).toEqual(['https://example.com/index.html', 'https://example.com/overlay.html']);
    expect((await worker.fetch(new Request('https://example.com/backgrounds'), env)).status).toBe(404);
    expect((await (await worker.fetch(new Request('https://example.com/api/session'), env)).json()) as any).toEqual({ channel: null });

    expect((await (await worker.fetch(new Request('https://example.com/api/counts?channel=other'), env)).json()) as any).toEqual({
      connected: false,
      active: null,
      today: null,
      stream: null,
      live: false,
      latest: null,
    });
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=bad%20name'), env)).status).toBe(400);
    expect((await worker.fetch(new Request('https://example.com/api/counts'), env)).status).toBe(400);
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&day_start=0'), env)).status).toBe(400);
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&event=gifts'), env)).status).toBe(200);

    const login = await worker.fetch(new Request('https://example.com/auth/connect?color=ff4ca0'), env);
    const authorization = new URL(login.headers.get('Location')!);
    const state = authorization.searchParams.get('state');
    challenge = authorization.searchParams.get('code_challenge');
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0];

    const invalid = await worker.fetch(
      new Request('https://example.com/auth/callback?code=x&state=bad', { headers: { Cookie: cookie } }),
      env,
    );
    expect(invalid.status).toBe(302);
    expect(invalid.headers.get('Location')).toMatch(/notice=cancelled/);
    expect(invalid.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);

    const unconfigured = await worker.fetch(new Request('https://example.com/auth/connect'), {} as Env);
    expect(unconfigured.status).toBe(302);
    expect(unconfigured.headers.get('Location')).toMatch(/notice=unavailable/);

    channels.set(999, { broadcaster_id: 999, slug: 'streamer', connected_at: 0, ready: 1 });
    const callback = await worker.fetch(
      new Request(`https://example.com/auth/callback?code=x&state=${state}`, { headers: { Cookie: cookie } }),
      env,
    );
    expect(channels.has(999)).toBe(false);
    expect(channels.get(123)!.slug).toBe('streamer');
    expect(callback.status).toBe(302);
    expect(callback.headers.get('Location')).toMatch(/channel=streamer&color=ff4ca0&connected=1/);

    const lastChannelCookie = callback.headers.getSetCookie().find(value => value.startsWith('__Host-kick-last-channel='))!;
    expect(lastChannelCookie).toMatch(/__Host-kick-last-channel=streamer;.*HttpOnly/);
    const channelCookie = lastChannelCookie.split(';')[0];

    expect(
      (await (
        await worker.fetch(new Request('https://example.com/api/session', { headers: { Cookie: channelCookie } }), env)
      ).json()) as any,
    ).toEqual({
      channel: 'streamer',
    });

    const avatarRequest = new Request('https://example.com/api/avatar', { headers: { Cookie: channelCookie } });
    expect((await (await worker.fetch(avatarRequest, env)).json()) as any).toEqual({ url: 'https://files.kick.com/avatar.png' });
    picture = 'javascript:alert(1)';
    expect((await (await worker.fetch(avatarRequest, env)).json()) as any).toEqual({ url: null });
    picture = 'https://evil.example/avatar.png';
    expect((await (await worker.fetch(avatarRequest, env)).json()) as any).toEqual({ url: null });
    picture = 'https://files.kick.com/avatar.png';
    expect((await (await worker.fetch(new Request('https://example.com/api/avatar'), env)).json()) as any).toEqual({ url: null });

    const payload = {
      broadcaster: { user_id: 123 },
      subscriber: { user_id: 456, username: 'Alice' },
      duration: 3,
      created_at: new Date(Date.now() + 20).toISOString(),
    };
    expect((await send('1', 'channel.subscription.new', payload)).status).toBe(200);
    expect(keyFetches).toBe(1);
    expect((await send('1', 'channel.subscription.new', payload)).status).toBe(200);
    expect(keyFetches).toBe(1);
    expect((await send('2', 'channel.subscription.gifts', { ...payload, giftees: [{}, {}, {}] })).status).toBe(200);
    expect((await send('3', 'channel.subscription.renewal', payload)).status).toBe(200);
    expect((await send('4', 'channel.subscription.new', payload, true)).status).toBe(401);
    expect(keyFetches).toBe(1);
    expect((await send('5', 'channel.subscription.new', { ...payload, broadcaster: { user_id: 999 } })).status).toBe(200);

    expect(notifications).toEqual(['123', '123', '123']);
    expect(notificationBodies[0]).toMatchObject({ type: 'new', name: 'Alice' });
    expect(notificationBodies[1]).toMatchObject({ type: 'gifts', name: 'Anonymous', amount: 3 });
    expect(notificationBodies[2]).toMatchObject({ type: 'renewal', name: 'Alice', months: 3 });
    for (const body of notificationBodies) expect(Number.isFinite(body.at)).toBe(true);
    expect(notificationBodies[2].at).toBeLessThanOrEqual(Date.now());

    const eventsBeforeKicks = events.size;
    expect(
      (
        await send('7', 'kicks.gifted', {
          broadcaster: { user_id: 123 },
          sender: { username: 'Alice' },
          gift: { amount: 500 },
          created_at: new Date(Date.now() + 20).toISOString(),
        })
      ).status,
    ).toBe(200);
    expect(events.size).toBe(eventsBeforeKicks);
    expect(notificationBodies.at(-1)).toMatchObject({ type: 'kicks', name: 'Alice', amount: 500 });
    expect(Number.isFinite(notificationBodies.at(-1)!.at)).toBe(true);

    expect(
      (
        await send('11', 'kicks.gifted', {
          broadcaster: { user_id: 123 },
          sender: { username: 'Alice' },
          gift: { amount: 99 },
          created_at: new Date().toISOString(),
        })
      ).status,
    ).toBe(200);
    expect(notificationBodies.at(-1)).toMatchObject({ type: 'kicks', amount: 99 });
    expect(
      (
        await send('12', 'kicks.gifted', {
          broadcaster: { user_id: 123 },
          sender: { username: 'Alice' },
          gift: { amount: 100 },
          created_at: new Date().toISOString(),
        })
      ).status,
    ).toBe(200);
    expect(notificationBodies.at(-1)).toMatchObject({ type: 'kicks', amount: 100 });

    expect((await worker.fetch(new Request('https://example.com/api/live?channel=streamer'), env)).status).toBe(426);
    expect(
      (await worker.fetch(new Request('https://example.com/api/live?channel=unknown', { headers: { Upgrade: 'websocket' } }), env)).status,
    ).toBe(404);
    expect(
      (await worker.fetch(new Request('https://example.com/api/live?channel=Streamer', { headers: { Upgrade: 'websocket' } }), env)).status,
    ).toBe(200);
    expect(upgrades[0].id).toBe('123');

    await new Promise(resolve => setTimeout(resolve, 25));
    expect((await (await worker.fetch(new Request('https://example.com/api/counts?channel=Streamer'), env)).json()) as any).toEqual({
      connected: true,
      active: 12,
      today: 5,
      stream: 5,
      live: true,
      latest: null,
    });

    const fetchesAfterFirstCounts = tokenFetches;
    expect(fetchesAfterFirstCounts).toBeGreaterThanOrEqual(1);
    start = Date.now() + 1000;
    expect((await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json()) as any).toEqual({
      connected: true,
      active: 12,
      today: 5,
      stream: 0,
      live: true,
      latest: null,
    });
    expect(tokenFetches).toBe(fetchesAfterFirstCounts);

    activeCount = undefined;
    const warnings: unknown[] = [];
    const originalWarn = console.warn;
    console.warn = entry => warnings.push(entry);
    try {
      expect((await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json()) as any).toEqual({
        connected: true,
        active: null,
        today: 5,
        stream: 0,
        live: true,
        latest: null,
      });
    } finally {
      console.warn = originalWarn;
    }
    expect(warnings).toEqual([{ event: 'count_value_unavailable', channel: 'streamer', field: 'active_subscribers_count' }]);

    activeCount = 12;
    live = false;
    expect((await (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), env)).json()) as any).toEqual({
      connected: true,
      active: 12,
      today: 5,
      stream: null,
      live: false,
      latest: null,
    });

    const errors: Array<Record<string, unknown>> = [];
    const originalError = console.error;
    console.error = entry => errors.push(entry as Record<string, unknown>);
    try {
      tokenStatus = 429;
      expect(
        (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-429' })).status,
      ).toBe(503);
      tokenStatus = 0;
      expect(
        (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-net' })).status,
      ).toBe(503);
      tokenStatus = 200;
      channelStatus = 503;
      expect(
        (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-http' })).status,
      ).toBe(503);
      channelStatus = 200;
      databaseFails = true;
      expect(
        (await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-db' })).status,
      ).toBe(503);
      databaseFails = false;
      notificationFails = true;
      expect((await send('6', 'channel.subscription.new', payload)).status).toBe(200);
    } finally {
      console.error = originalError;
    }
    expect(errors[0]).toEqual({ event: 'count_refresh_failed', channel: 'streamer', stage: 'token', reason: 'http', status: 429 });
    expect(errors[1]).toEqual({ event: 'count_refresh_failed', channel: 'streamer', stage: 'token', reason: 'network', status: null });
    expect(errors[2]).toEqual({ event: 'count_refresh_failed', channel: 'streamer', stage: 'channel', reason: 'http', status: 503 });
    expect(errors[3]).toEqual({
      event: 'count_refresh_failed',
      channel: 'streamer',
      stage: 'internal',
      reason: 'unexpected',
      status: null,
    });
    expect(JSON.stringify(errors)).not.toContain('PRIVATE_');
    expect(events.has('6')).toBe(true);

    const withLatest = (await (
      await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&latest=1'), env)
    ).json()) as any;
    expect(withLatest.latest).toMatchObject({ name: 'Alice', amount: 2, type: 'gifts' });

    const withFilters = (await (
      await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&latest=1&types=gifts,kicks&kicksmin=250'), env)
    ).json()) as any;
    expect(withFilters.latest).toMatchObject({ type: 'gifts' });
    expect(decodeURIComponent(latestCalls.at(-1)!)).toBe('?types=gifts,kicks&kicksmin=250');
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&types=bogus'), env)).status).toBe(400);
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&kicksmin=0'), env)).status).toBe(400);
    expect((await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&kicksmin=abc'), env)).status).toBe(400);

    latestFixture = { type: 'kicks', name: 'Alice', amount: 500, at: Date.now() };
    const withKicks = (await (
      await worker.fetch(new Request('https://example.com/api/counts?channel=streamer&latest=1'), env)
    ).json()) as any;
    expect(withKicks.latest).toMatchObject({ type: 'kicks', amount: 500 });

    const logs: Array<{ type?: string; amount?: number }> = [];
    const originalLog = console.log;
    console.log = entry => logs.push(entry as { type?: string; amount?: number });
    try {
      expect((await send('8', 'channel.subscription.new', payload)).status).toBe(200);
      expect((await send('9', 'channel.subscription.gifts', { ...payload, giftees: [{}, {}, {}, {}, {}] })).status).toBe(200);
      expect(
        (
          await send('10', 'kicks.gifted', {
            broadcaster: { user_id: 123 },
            sender: { username: 'Alice' },
            gift: { amount: 500 },
            created_at: new Date(Date.now() + 20).toISOString(),
          })
        ).status,
      ).toBe(200);
    } finally {
      console.log = originalLog;
    }
    expect(logs.map(({ type, amount }) => ({ type, amount }))).toEqual([
      { type: 'channel.subscription.new', amount: 1 },
      { type: 'channel.subscription.gifts', amount: 5 },
      { type: 'kicks.gifted', amount: 500 },
    ]);
    expect(JSON.stringify(logs)).not.toContain('Alice');

    subscriptionFails = true;
    const originalError2 = console.error;
    console.error = () => {};
    let failed: Response;
    try {
      const again = await worker.fetch(new Request('https://example.com/auth/connect'), env);
      const authorization2 = new URL(again.headers.get('Location')!);
      challenge = authorization2.searchParams.get('code_challenge');
      const state2 = authorization2.searchParams.get('state');
      const cookie2 = again.headers.get('Set-Cookie')!.split(';')[0];
      failed = await worker.fetch(
        new Request(`https://example.com/auth/callback?code=x&state=${state2}`, { headers: { Cookie: cookie2 } }),
        env,
      );
    } finally {
      console.error = originalError2;
    }
    expect(failed!.status).toBe(302);
    expect(failed!.headers.get('Location')).toMatch(/notice=failed/);
    expect(channels.get(123)!.ready).toBe(0);

    const afterFail = (await (
      await worker.fetch(new Request('https://example.com/api/counts?channel=streamer'), { ...env, KICK_CLIENT_ID: 'id-after-fail' })
    ).json()) as any;
    expect(afterFail.connected).toBe(false);

    subscriptionFails = false;
    const healed = await worker.fetch(new Request('https://example.com/auth/connect'), env);
    const authorization3 = new URL(healed.headers.get('Location')!);
    challenge = authorization3.searchParams.get('code_challenge');
    const state3 = authorization3.searchParams.get('state');
    const cookie3 = healed.headers.get('Set-Cookie')!.split(';')[0];
    expect(
      (await worker.fetch(new Request(`https://example.com/auth/callback?code=x&state=${state3}`, { headers: { Cookie: cookie3 } }), env))
        .status,
    ).toBe(302);
    expect(channels.get(123)!.ready).toBe(1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

it('rejects events when Kick public key is unavailable without logging secrets', async () => {
  const originalFetch = globalThis.fetch;
  const errors: unknown[] = [];
  const originalError = console.error;
  globalThis.fetch = (async (url: Request | string | URL) => {
    expect(String(url)).toMatch(/public-key/);
    return new Response('PRIVATE_KEY_RESPONSE', { status: 500 });
  }) as typeof fetch;
  console.error = entry => errors.push(entry);
  try {
    const response = await worker.fetch(
      new Request('https://example.com/webhook', {
        method: 'POST',
        body: '{}',
        headers: {
          'Kick-Event-Message-Id': 'id',
          'Kick-Event-Message-Timestamp': 'now',
          'Kick-Event-Signature': 'sig',
        },
      }),
      {} as Env,
    );
    expect(response.status).toBe(503);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
  expect(errors.length).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(errors)).not.toContain('PRIVATE_KEY_RESPONSE');
});

it('live updates broadcast to connected widgets and cap connections', async () => {
  const received: string[] = [];
  const object = new LiveUpdates({
    getWebSockets: () => [
      { send: (message: string) => received.push(message) },
      {
        send() {
          throw new Error('closed');
        },
      },
    ],
  } as unknown as DurableObjectState);
  expect((await object.fetch(new Request('https://live.internal/notify', { method: 'POST' }))).status).toBe(204);
  expect(received).toEqual(['update']);
  expect((await object.fetch(new Request('https://live.internal/notify'))).status).toBe(426);

  const full = new LiveUpdates({ getWebSockets: () => Array(100).fill({}) } as unknown as DurableObjectState);
  expect((await full.fetch(new Request('https://live.internal/api/live', { headers: { Upgrade: 'websocket' } }))).status).toBe(503);

  const socketsFrom = (ip: string) => Array(10).fill({ deserializeAttachment: () => ({ ip }) });
  const perIp = new LiveUpdates({ getWebSockets: () => socketsFrom('1.2.3.4') } as unknown as DurableObjectState);
  const upgrade = (ip: string) =>
    new Request('https://live.internal/api/live', { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
  expect((await perIp.fetch(upgrade('1.2.3.4'))).status).toBe(503);

  const accepted: unknown[] = [];
  const originalPair = (globalThis as any).WebSocketPair;
  const NativeResponse = globalThis.Response;
  (globalThis as any).WebSocketPair = class {
    0: unknown;
    1: { serializeAttachment(): void };
    constructor() {
      this[0] = {};
      this[1] = { serializeAttachment() {} };
    }
  } as unknown as typeof WebSocketPair;
  globalThis.Response = function (this: unknown, body?: BodyInit | null, init?: ResponseInit): Response {
    if (init?.status === 101) return { status: 101 } as unknown as Response;
    return new NativeResponse(body, init);
  } as unknown as typeof Response;
  try {
    const allowed = new LiveUpdates({
      getWebSockets: () => socketsFrom('1.2.3.4'),
      acceptWebSocket: (socket: unknown) => accepted.push(socket),
    } as unknown as DurableObjectState);
    expect((await allowed.fetch(upgrade('5.6.7.8'))).status).toBe(101);
    expect(accepted.length).toBe(1);
  } finally {
    globalThis.Response = NativeResponse;
    if (originalPair) (globalThis as any).WebSocketPair = originalPair;
    else delete (globalThis as any).WebSocketPair;
  }

  let closeCode: number | undefined;
  await object.webSocketClose({
    close: (code: number) => {
      closeCode = code;
    },
  } as unknown as WebSocket);
  expect(closeCode).toBe(1000);

  const storage = new Map<string, unknown>();
  const stored = new LiveUpdates({
    getWebSockets: () => [],
    storage: {
      async get(key: string) {
        return storage.get(key);
      },
      async put(key: string, value: unknown) {
        storage.set(key, value);
      },
      async delete(key: string) {
        storage.delete(key);
      },
    },
  } as unknown as DurableObjectState);
  const latest = async (query = '') => (await (await stored.fetch(new Request(`https://live.internal/latest${query}`))).json()) as any;
  const notify = (event: unknown) =>
    stored.fetch(new Request('https://live.internal/notify', { method: 'POST', body: JSON.stringify({ latest: event }) }));

  const now = Date.now();
  await notify({ type: 'gifts', name: 'Alice', amount: 2, at: now });
  expect((await latest()).latest.name).toBe('Alice');
  await stored.fetch(new Request('https://live.internal/notify', { method: 'POST', body: 'not json' }));
  expect((await latest()).latest.amount).toBe(2);

  await notify({ type: 'new', name: 'Carol', at: now + 1 });
  expect((await latest()).latest.name).toBe('Carol');
  expect((await latest('?types=gifts')).latest.name).toBe('Alice');
  expect((await latest('?types=new')).latest.name).toBe('Carol');

  await notify({ type: 'kicks', name: 'Small', amount: 1, at: now + 2 });
  expect((await latest('?types=kicks')).latest).toBe(null);
  expect((await latest('?types=kicks&kicksmin=1')).latest.name).toBe('Small');
  await notify({ type: 'kicks', name: 'Big', amount: 500, at: now + 3 });
  expect((await latest('?types=kicks')).latest.name).toBe('Big');
  expect((await latest('?types=kicks&kicksmin=501')).latest).toBe(null);
  expect((await latest()).latest.name).toBe('Big');

  storage.set('latest', { type: 'gifts', name: 'Dave', amount: 2, at: now });
  storage.delete('events');
  expect((await latest()).latest.name).toBe('Dave');
  expect(storage.get('events')).toHaveLength(1);
  expect(storage.has('latest')).toBe(false);

  storage.set('latest', { type: 'gifts', name: 'Old', amount: 1, at: now - 25 * 60 * 60 * 1000 });
  storage.delete('events');
  expect((await latest()).latest).toBe(null);
});
