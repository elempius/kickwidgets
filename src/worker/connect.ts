import type { Env } from './env';
import { CHANNEL_COOKIE } from './session';

const EVENTS = ['channel.subscription.new', 'channel.subscription.renewal', 'channel.subscription.gifts', 'kicks.gifted'];
const COOKIE = '__Host-kick-connect';
const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const random = (): string => b64url(crypto.getRandomValues(new Uint8Array(32)));
const cookie = (value: string): string => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`;
const clearCookie = `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;

const redirect = (url: string, cookies: string[] = []): Response => {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 302, headers });
};

export function connectionError(request: Request, reason: string): Response {
  const destination = new URL('/setup', request.url);
  destination.searchParams.set('notice', reason);
  return redirect(destination.toString(), [clearCookie]);
}

async function api<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Kick request failed (${response.status})`);
  return (await response.json()) as T;
}

interface Channel {
  broadcaster_user_id?: number;
  slug?: string;
}

interface Subscription {
  event?: string;
  version?: number;
  method?: string;
  subscription_id?: string;
  error?: unknown;
}

function readCookie(request: Request): string | undefined {
  const header = request.headers.get('Cookie');
  const parts = header ? header.split(';').map(part => part.trim()) : [];
  return parts.find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export async function connect(request: Request, env: Env): Promise<Response> {
  if (!env.KICK_CLIENT_ID || !env.KICK_CLIENT_SECRET) return connectionError(request, 'unavailable');
  const url = new URL(request.url);
  const callback = `${url.origin}/auth/callback`;

  if (url.pathname === '/auth/connect') {
    const state = random();
    const verifier = random();
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const colorParam = url.searchParams.get('color') || '';
    const color = /^[0-9a-f]{6}$/i.test(colorParam) ? colorParam : '39ff14';
    const params = new URLSearchParams({
      client_id: env.KICK_CLIENT_ID,
      redirect_uri: callback,
      response_type: 'code',
      scope: 'channel:read events:subscribe',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return redirect(`https://id.kick.com/oauth/authorize?${params}`, [cookie(`${state}.${verifier}.${color}`)]);
  }

  const [state, verifier, color] = (readCookie(request) || '').split('.');
  if (!state || !verifier || state !== url.searchParams.get('state') || !url.searchParams.get('code')) {
    return connectionError(request, 'cancelled');
  }

  const token = await api<{ access_token: string }>('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: url.searchParams.get('code')!,
      code_verifier: verifier,
      redirect_uri: callback,
      client_id: env.KICK_CLIENT_ID,
      client_secret: env.KICK_CLIENT_SECRET,
    }),
  });

  const headers = { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' };
  const channel = (await api<{ data?: Channel[] }>('https://api.kick.com/public/v1/channels', { headers })).data?.[0];
  if (!channel?.broadcaster_user_id || !/^[a-z0-9_-]{1,25}$/i.test(channel.slug || '')) {
    throw new Error('Kick did not return the authenticated channel');
  }
  const slug = channel.slug!.toLowerCase();
  const id = channel.broadcaster_user_id;

  // A renamed channel leaves its old slug behind; free it for whoever holds it now.
  await env.DB.prepare('DELETE FROM connected_channels WHERE slug = ? AND broadcaster_id != ?').bind(slug, id).run();
  await env.DB.prepare(
    'INSERT INTO connected_channels (broadcaster_id, slug, connected_at) VALUES (?, ?, ?) ON CONFLICT(broadcaster_id) DO UPDATE SET slug = excluded.slug, ready = 0',
  )
    .bind(id, slug, Date.now())
    .run();

  const current = await api<{ data?: Subscription[] }>(`https://api.kick.com/public/v1/events/subscriptions?broadcaster_user_id=${id}`, {
    headers,
  });
  const events = EVENTS.filter(
    name => !current.data?.some(event => event.event === name && event.version === 1 && event.method === 'webhook'),
  ).map(name => ({ name, version: 1 }));
  if (events.length) {
    const result = await api<{ data?: Subscription[] }>('https://api.kick.com/public/v1/events/subscriptions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ method: 'webhook', events }),
    });
    if (
      !Array.isArray(result.data) ||
      result.data.length !== events.length ||
      result.data.some(event => event.error || !event.subscription_id)
    ) {
      throw new Error('Kick did not subscribe to every event');
    }
  }

  await env.DB.prepare('UPDATE connected_channels SET ready = 1 WHERE broadcaster_id = ?').bind(id).run();

  const destination = new URL('/setup', url.origin);
  destination.searchParams.set('channel', slug);
  destination.searchParams.set('color', /^[0-9a-f]{6}$/i.test(color || '') ? color : '39ff14');
  destination.searchParams.set('connected', '1');
  const lastChannelCookie = `${CHANNEL_COOKIE}=${slug}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  return redirect(destination.toString(), [clearCookie, lastChannelCookie]);
}
