import type { Env } from './env';
import { timed } from './http';

export class KickRequestError extends Error {
  stage: string;
  reason: string;
  status: number | null;

  constructor(stage: string, reason: string, status: number | null = null) {
    super('Kick request failed');
    this.stage = stage;
    this.reason = reason;
    this.status = status;
  }
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();
const keyCache = new Map<string, { key: CryptoKey; at: number }>();

const appKey = (env: Env): string => env.KICK_CLIENT_ID || 'default';
export const clearToken = (env: Env): void => {
  tokenCache.delete(appKey(env));
};

async function kickJson<T>(url: string, options: RequestInit, stage: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...options, signal: timed() });
  } catch {
    throw new KickRequestError(stage, 'network');
  }
  if (!response.ok) throw new KickRequestError(stage, 'http', response.status);
  try {
    return (await response.json()) as T;
  } catch {
    throw new KickRequestError(stage, 'invalid_json');
  }
}

interface TokenResponse {
  access_token?: unknown;
  expires_in?: unknown;
}

export async function kickToken(env: Env): Promise<string> {
  const cached = tokenCache.get(appKey(env));
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  if (!env.KICK_CLIENT_ID || !env.KICK_CLIENT_SECRET) throw new KickRequestError('token', 'unavailable');
  const data = await kickJson<TokenResponse>(
    'https://id.kick.com/oauth/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: env.KICK_CLIENT_ID,
        client_secret: env.KICK_CLIENT_SECRET,
      }),
    },
    'token',
  );
  if (typeof data?.access_token !== 'string' || !data.access_token) {
    throw new KickRequestError('token', 'missing_token');
  }
  const seconds = Number(data.expires_in);
  if (Number.isFinite(seconds) && seconds > 120) {
    tokenCache.set(appKey(env), { token: data.access_token, expiresAt: Date.now() + (seconds - 60) * 1000 });
  }
  return data.access_token;
}

interface KickChannel {
  broadcaster_user_id?: number;
  slug?: string;
  active_subscribers_count?: number;
  stream?: { is_live?: boolean; start_time?: string };
}

interface ChannelResponse {
  data?: KickChannel[];
}

export async function kickChannel(env: Env, slug: string): Promise<KickChannel> {
  const accessToken = await kickToken(env);
  const data = await kickJson<ChannelResponse>(
    `https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(slug)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    'channel',
  );
  const channel = data?.data?.[0];
  if (!channel) throw new KickRequestError('channel', 'not_found');
  return channel;
}

const decode64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

interface PublicKeyResponse {
  data?: { public_key?: unknown };
}

async function publicKey(env: Env): Promise<{ key: CryptoKey; at: number; cached: boolean }> {
  const cached = keyCache.get(appKey(env));
  if (cached && Date.now() - cached.at < 3_600_000) return { key: cached.key, at: cached.at, cached: true };
  const response = await fetch('https://api.kick.com/public/v1/public-key', { signal: timed() });
  if (!response.ok) throw new Error('Kick public key request failed');
  const { data } = (await response.json()) as PublicKeyResponse;
  if (typeof data?.public_key !== 'string') throw new Error('Kick public key missing');
  const pem = data.public_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('spki', decode64(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const at = Date.now();
  keyCache.set(appKey(env), { key, at });
  return { key, at, cached: false };
}

async function signatureMatches(key: CryptoKey, request: Request, body: string): Promise<boolean> {
  const id = request.headers.get('Kick-Event-Message-Id')!;
  const timestamp = request.headers.get('Kick-Event-Message-Timestamp')!;
  const signature = request.headers.get('Kick-Event-Signature')!;
  try {
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      decode64(signature),
      new TextEncoder().encode(`${id}.${timestamp}.${body}`),
    );
  } catch {
    return false;
  }
}

export async function verify(request: Request, body: string, env: Env): Promise<boolean> {
  if (!['Kick-Event-Message-Id', 'Kick-Event-Message-Timestamp', 'Kick-Event-Signature'].every(name => request.headers.get(name))) {
    return false;
  }
  const first = await publicKey(env);
  if (await signatureMatches(first.key, request, body)) return true;
  // Only suspect rotation for a cache older than five minutes, so forged posts cannot force refetches.
  if (!first.cached || Date.now() - first.at < 300_000) return false;
  keyCache.delete(appKey(env));
  const second = await publicKey(env);
  return await signatureMatches(second.key, request, body);
}
