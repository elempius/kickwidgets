import { connect, connectionError } from './connect.js';
import { lastChannel, setupPage } from './setup.js';
import overlayCss from './overlay.css';
import overlayClient from './overlay-client.js';
import { widgetArt, widgetCss, widgetScript } from './widget.js';
import liveValuesClient from './live-values-client.js';
export { LiveUpdates } from './live.js';

const liveValuesScript = liveValuesClient.trimEnd();

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const REQUEST_TIMEOUT_MS = 5000;
const tokenCache = new Map();
const keyCache = new Map();
const appKey = env => env.KICK_CLIENT_ID || 'default';
const timed = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);

class KickRequestError extends Error {
  constructor(stage, reason, status = null) {
    super('Kick request failed');
    this.stage = stage;
    this.reason = reason;
    this.status = status;
  }
}

async function kickJson(url, options, stage) {
  let response;
  try { response = await fetch(url, { ...options, signal: timed() }); }
  catch { throw new KickRequestError(stage, 'network'); }
  if (!response.ok) throw new KickRequestError(stage, 'http', response.status);
  try { return await response.json(); }
  catch { throw new KickRequestError(stage, 'invalid_json'); }
}

async function kickToken(env) {
  const cached = tokenCache.get(appKey(env));
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const data = await kickJson('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.KICK_CLIENT_ID, client_secret: env.KICK_CLIENT_SECRET })
  }, 'token');
  if (typeof data?.access_token !== 'string' || !data.access_token) throw new KickRequestError('token', 'missing_token');
  const seconds = Number(data.expires_in);
  if (Number.isFinite(seconds) && seconds > 120) tokenCache.set(appKey(env), { token: data.access_token, expiresAt: Date.now() + (seconds - 60) * 1000 });
  return data.access_token;
}

async function kickChannel(env, slug) {
  const access_token = await kickToken(env);
  const data = await kickJson(`https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(slug)}`, {
    headers: { Authorization: `Bearer ${access_token}` }
  }, 'channel');
  if (!data?.data?.[0]) throw new KickRequestError('channel', 'not_found');
  return data.data[0];
}

function channelConnection(env, slug) {
  return env.DB.prepare('SELECT broadcaster_id, connected_at, ready FROM connected_channels WHERE slug = ?').bind(slug).first();
}

async function accountAvatar(request, env) {
  const slug = lastChannel(request);
  if (!slug) return { url: null };
  const connection = await channelConnection(env, slug);
  if (!connection?.ready) return { url: null };
  const token = await kickToken(env);
  const response = await fetch(`https://api.kick.com/public/v1/users?id=${connection.broadcaster_id}`, { headers: { Authorization: `Bearer ${token}` }, signal: timed() });
  if (!response.ok) throw new Error('Kick user request failed');
  const user = (await response.json()).data?.[0];
  if (user?.user_id !== connection.broadcaster_id || typeof user.profile_picture !== 'string' || user.profile_picture.length > 2048) return { url: null };
  try {
    const url = new URL(user.profile_picture);
    const kickHost = url.hostname === 'kick.com' || url.hostname.endsWith('.kick.com');
    return { url: url.protocol === 'https:' && !url.username && !url.password && kickHost ? url.href : null };
  } catch { return { url: null }; }
}

function decode64(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

async function publicKey(env) {
  const cached = keyCache.get(appKey(env));
  if (cached && Date.now() - cached.at < 3600_000) return { key: cached.key, at: cached.at, cached: true };
  const response = await fetch('https://api.kick.com/public/v1/public-key', { signal: timed() });
  if (!response.ok) throw new Error('Kick public key request failed');
  const { data } = await response.json();
  if (typeof data?.public_key !== 'string') throw new Error('Kick public key missing');
  const pem = data.public_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('spki', decode64(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const at = Date.now();
  keyCache.set(appKey(env), { key, at });
  return { key, at, cached: false };
}

async function signatureMatches(key, request, body) {
  const id = request.headers.get('Kick-Event-Message-Id');
  const timestamp = request.headers.get('Kick-Event-Message-Timestamp');
  const signature = request.headers.get('Kick-Event-Signature');
  try {
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode64(signature), new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  } catch {
    return false;
  }
}

async function verify(request, body, env) {
  if (!['Kick-Event-Message-Id', 'Kick-Event-Message-Timestamp', 'Kick-Event-Signature'].every(name => request.headers.get(name))) return false;
  const first = await publicKey(env);
  if (await signatureMatches(first.key, request, body)) return true;
  // Only suspect rotation for a cache older than five minutes, so forged posts cannot force refetches.
  if (!first.cached || Date.now() - first.at < 300_000) return false;
  keyCache.delete(appKey(env));
  const second = await publicKey(env);
  return await signatureMatches(second.key, request, body);
}

const cleanName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '';

function latestEvent(type, payload, occurred) {
  if (type === 'channel.subscription.gifts') {
    return { type: 'gifts', name: cleanName(payload.gifter?.username) || 'Anonymous', amount: payload.giftees.length, at: occurred };
  }
  const name = cleanName(payload.subscriber?.username);
  if (!name) return null;
  if (type === 'channel.subscription.renewal') {
    const months = Number(payload.duration);
    return { type: 'renewal', name, months: Number.isSafeInteger(months) && months > 0 ? months : 1, at: occurred };
  }
  return { type: 'new', name, at: occurred };
}

function describeLatest(event) {
  if (!event) return null;
  if (event.type === 'gifts') return `${event.name} gifted ${event.amount} ${event.amount === 1 ? 'sub' : 'subs'}`;
  if (event.type === 'kicks') return `${event.name} gifted ${event.amount} ${event.amount === 1 ? 'kick' : 'kicks'}`;
  if (event.type === 'renewal') return `${event.name} resubbed for ${event.months} ${event.months === 1 ? 'month' : 'months'}`;
  return `${event.name} subscribed`;
}

async function webhook(request, env) {
  if (Number(request.headers.get('content-length')) > 65536) return new Response('Too large', { status: 413 });
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return new Response('Too large', { status: 413 });
  if (!await verify(request, body, env)) return new Response('Invalid signature', { status: 401 });
  let payload;
  try { payload = JSON.parse(body); } catch { return new Response('Invalid JSON', { status: 400 }); }
  const broadcasterId = payload.broadcaster?.user_id;
  if (!Number.isSafeInteger(broadcasterId) || broadcasterId < 1) return new Response('Invalid channel', { status: 400 });
  const type = request.headers.get('Kick-Event-Type');
  if (type === 'kicks.gifted') {
    const amount = Number(payload.gift?.amount), occurred = Date.parse(payload.created_at);
    if (!Number.isSafeInteger(amount) || amount < 1 || !Number.isFinite(occurred)) return new Response('Invalid event', { status: 400 });
    const connected = await env.DB.prepare('SELECT broadcaster_id FROM connected_channels WHERE broadcaster_id = ?').bind(broadcasterId).first();
    if (!connected) return new Response('OK');
    console.log({ event: 'webhook_event', type: 'kicks.gifted', amount, broadcaster_id: broadcasterId });
    const latest = { type: 'kicks', name: cleanName(payload.sender?.username) || 'Anonymous', amount, at: occurred };
    try {
      const response = await env.LIVE.getByName(String(broadcasterId)).fetch('https://live.internal/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ latest }), signal: timed() });
      if (!response.ok) throw new Error('Live notification failed');
    } catch { console.error({ event: 'live_notification_failed', broadcaster_id: broadcasterId }); }
    return new Response('OK');
  }
  let amount;
  if ((type === 'channel.subscription.new' || type === 'channel.subscription.renewal') && payload.subscriber?.user_id) amount = 1;
  else if (type === 'channel.subscription.gifts' && Array.isArray(payload.giftees)) amount = payload.giftees.length;
  else return new Response('Unsupported event', { status: 400 });
  const occurred = Date.parse(payload.created_at);
  if (!Number.isFinite(occurred) || amount < 1) return new Response('Invalid event', { status: 400 });
  const result = await env.DB.prepare('INSERT OR IGNORE INTO channel_subscription_events (id, broadcaster_id, occurred_at, amount) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM connected_channels WHERE broadcaster_id = ?)')
    .bind(request.headers.get('Kick-Event-Message-Id'), broadcasterId, occurred, amount, broadcasterId).run();
  if (result.meta.changes > 0) {
    console.log({ event: 'webhook_event', type, amount, broadcaster_id: broadcasterId });
    try {
      const latest = latestEvent(type, payload, occurred);
      const response = await env.LIVE.getByName(String(broadcasterId)).fetch('https://live.internal/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ latest }), signal: timed() });
      if (!response.ok) throw new Error('Live notification failed');
    } catch { console.error({ event: 'live_notification_failed', broadcaster_id: broadcasterId }); }
  }
  return new Response('OK');
}

async function counts(env, slug, dayStart, includeLatest = false) {
  const connection = await channelConnection(env, slug);
  if (!connection?.ready) return { connected: false, active: null, today: null, stream: null, live: false, latest: null };
  const channel = await kickChannel(env, slug);
  if (channel.broadcaster_user_id !== connection.broadcaster_id) throw new KickRequestError('channel', 'identity_mismatch');
  const active = Number.isInteger(channel.active_subscribers_count) ? channel.active_subscribers_count : null;
  if (active === null) console.warn({ event: 'count_value_unavailable', channel: slug, field: 'active_subscribers_count' });
  const now = Date.now();
  const query = 'SELECT COALESCE(SUM(amount), 0) AS total FROM channel_subscription_events WHERE broadcaster_id = ? AND occurred_at >= ? AND occurred_at <= ?';
  const today = (await env.DB.prepare(query).bind(connection.broadcaster_id, Math.max(dayStart, connection.connected_at), now).first()).total;
  let stream = null;
  if (channel.stream?.is_live) {
    const start = Date.parse(channel.stream.start_time);
    if (Number.isFinite(start)) {
      const result = await env.DB.prepare(query).bind(connection.broadcaster_id, Math.max(start, connection.connected_at), now).first();
      stream = result.total;
    } else console.warn({ event: 'count_value_unavailable', channel: slug, field: 'stream_start_time' });
  }
  let latest = null;
  if (includeLatest) {
    try {
      const response = await env.LIVE.getByName(String(connection.broadcaster_id)).fetch('https://live.internal/latest', { signal: timed() });
      if (response.ok) latest = describeLatest((await response.json()).latest);
    } catch { console.error({ event: 'latest_event_lookup_failed', channel: slug }); }
  }
  return { connected: true, active, today, stream, live: !!channel.stream?.is_live, latest };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/setup')) {
        let channel = lastChannel(request);
        if (channel) {
          try { if (!(await channelConnection(env, channel))?.ready) channel = null; }
          catch { console.error({ event: 'account_lookup_failed' }); channel = null; }
        }
        return new Response(setupPage(channel), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (request.method === 'GET' && (url.pathname === '/auth/connect' || url.pathname === '/auth/callback')) {
        try { return await connect(request, env); }
        catch { console.error({ event: 'kick_connection_failed' }); return connectionError(request, 'failed'); }
      }
      if (request.method === 'GET' && url.pathname === '/overlay') return new Response(overlay, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      if (request.method === 'GET' && url.pathname === '/api/avatar') return json(await accountAvatar(request, env));
      if (request.method === 'GET' && url.pathname === '/api/live') {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', { status: 426 });
        const slug = (url.searchParams.get('channel') || '').toLowerCase();
        if (!/^[a-z0-9_-]{1,25}$/.test(slug)) return new Response('Invalid channel', { status: 400 });
        const connection = await channelConnection(env, slug);
        if (!connection?.ready) return new Response('Channel not connected', { status: 404 });
        return await env.LIVE.getByName(String(connection.broadcaster_id)).fetch(request);
      }
      if (request.method === 'GET' && url.pathname === '/api/counts') {
        const slug = (url.searchParams.get('channel') || '').toLowerCase();
        if (!/^[a-z0-9_-]{1,25}$/.test(slug)) return json({ error: 'Invalid channel' }, 400);
        const now = Date.now();
        const dayStart = url.searchParams.has('day_start') ? Number(url.searchParams.get('day_start')) : new Date(new Date(now).toISOString().slice(0, 10)).getTime();
        if (!Number.isSafeInteger(dayStart) || dayStart > now || dayStart < now - 26 * 60 * 60 * 1000) return json({ error: 'Invalid day start' }, 400);
        try { return json(await counts(env, slug, dayStart, url.searchParams.get('latest') === '1')); }
        catch (error) {
          if (error instanceof KickRequestError && error.status === 401) tokenCache.delete(appKey(env));
          const detail = error instanceof KickRequestError ? { stage: error.stage, reason: error.reason, status: error.status } : { stage: 'internal', reason: 'unexpected', status: null };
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
  }
};

const overlay = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>KickWidgets</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
<style>:root{--accent:#39ff14}*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;background:transparent}.stage{width:100%;height:100%;padding:8px}${overlayCss}${widgetCss}</style></head><body><main class="stage" role="img">${widgetArt}</main><span id="stale-indicator" class="stale-indicator" role="status" aria-live="polite" hidden>Stale</span><script>${widgetScript}${liveValuesScript}
${overlayClient.trimEnd()}
</script></body></html>`;
