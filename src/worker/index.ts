import { accountAvatar } from './account';
import { connect, connectionError } from './connect';
import { channelConnection, counts } from './counts';
import type { Env } from './env';
import { json } from './http';
import { KickRequestError, clearToken } from './kick';
import { DEFAULT_MIN_KICKS, EVENT_TYPES, type EventFilters } from '../shared/types';
import { lastChannel } from './session';
import { webhook } from './webhook';

export { LiveUpdates } from './live-updates';

const PAGE_ASSETS: Record<string, string> = { '/setup': '/index.html', '/overlay': '/overlay.html' };
const SLUG = /^[a-z0-9_-]{1,25}$/;

async function session(request: Request, env: Env): Promise<{ channel: string | null }> {
  const slug = lastChannel(request);
  if (!slug) return { channel: null };
  try {
    const connection = await channelConnection(env, slug);
    return { channel: connection?.ready ? slug : null };
  } catch {
    console.error({ event: 'account_lookup_failed' });
    return { channel: null };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && PAGE_ASSETS[url.pathname]) {
      return env.ASSETS.fetch(new URL(PAGE_ASSETS[url.pathname], url.origin));
    }
    try {
      if (request.method === 'GET' && url.pathname === '/api/session') {
        return json(await session(request, env));
      }
      if (request.method === 'GET' && (url.pathname === '/auth/connect' || url.pathname === '/auth/callback')) {
        try {
          return await connect(request, env);
        } catch {
          console.error({ event: 'kick_connection_failed' });
          return connectionError(request, 'failed');
        }
      }
      if (request.method === 'GET' && url.pathname === '/api/avatar') {
        return json(await accountAvatar(request, env));
      }
      if (request.method === 'GET' && url.pathname === '/api/live') {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', { status: 426 });
        const slug = (url.searchParams.get('channel') || '').toLowerCase();
        if (!SLUG.test(slug)) return new Response('Invalid channel', { status: 400 });
        const connection = await channelConnection(env, slug);
        if (!connection?.ready) return new Response('Channel not connected', { status: 404 });
        return await env.LIVE.getByName(String(connection.broadcaster_id)).fetch(request);
      }
      if (request.method === 'GET' && url.pathname === '/api/counts') {
        const slug = (url.searchParams.get('channel') || '').toLowerCase();
        if (!SLUG.test(slug)) return json({ error: 'Invalid channel' }, 400);
        const now = Date.now();
        const dayStart = url.searchParams.has('day_start')
          ? Number(url.searchParams.get('day_start'))
          : new Date(new Date(now).toISOString().slice(0, 10)).getTime();
        if (!Number.isSafeInteger(dayStart) || dayStart > now || dayStart < now - 26 * 60 * 60 * 1000) {
          return json({ error: 'Invalid day start' }, 400);
        }
        const typesParam = url.searchParams.get('types');
        const requestedTypes = typesParam === null ? null : EVENT_TYPES.filter(type => typesParam.split(',').includes(type));
        if (typesParam !== null && !requestedTypes?.length) return json({ error: 'Invalid event types' }, 400);
        const kicksParam = url.searchParams.get('kicksmin');
        const minKicks = kicksParam === null ? undefined : Number(kicksParam);
        if (minKicks !== undefined && (!Number.isSafeInteger(minKicks) || minKicks < 1)) {
          return json({ error: 'Invalid Kicks minimum' }, 400);
        }
        const filters: EventFilters | undefined =
          requestedTypes || minKicks !== undefined
            ? { types: requestedTypes ?? [...EVENT_TYPES], minKicks: minKicks ?? DEFAULT_MIN_KICKS }
            : undefined;
        try {
          return json(await counts(env, slug, dayStart, url.searchParams.get('latest') === '1', filters));
        } catch (error) {
          if (error instanceof KickRequestError && error.status === 401) clearToken(env);
          const detail =
            error instanceof KickRequestError
              ? { stage: error.stage, reason: error.reason, status: error.status }
              : { stage: 'internal', reason: 'unexpected', status: null };
          console.error({ event: 'count_refresh_failed', channel: slug, ...detail });
          return json({ error: 'Service unavailable' }, 503);
        }
      }
      if (request.method === 'POST' && url.pathname === '/webhook') return await webhook(request, env);
      return new Response('Not found', { status: 404 });
    } catch {
      console.error({ event: 'worker_request_failed', path: url.pathname });
      return json({ error: 'Service unavailable' }, 503);
    }
  },
};
