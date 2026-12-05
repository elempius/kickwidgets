import type { LatestEvent } from '../shared/types';
import type { Env } from './env';
import { timed } from './http';
import { verify } from './kick';

interface WebhookPayload {
  broadcaster?: { user_id?: unknown };
  subscriber?: { user_id?: unknown; username?: unknown };
  gifter?: { username?: unknown };
  giftees?: unknown[];
  gift?: { amount?: unknown };
  sender?: { username?: unknown };
  duration?: unknown;
  created_at?: unknown;
}

const MIN_KICKS_GIFT = 100;

const cleanName = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, 40)
    : '';

function latestEvent(type: string, payload: WebhookPayload, at: number): LatestEvent | null {
  if (type === 'channel.subscription.gifts') {
    return {
      type: 'gifts',
      name: cleanName(payload.gifter?.username) || 'Anonymous',
      amount: Array.isArray(payload.giftees) ? payload.giftees.length : 0,
      at,
    };
  }
  const name = cleanName(payload.subscriber?.username);
  if (!name) return null;
  if (type === 'channel.subscription.renewal') {
    const months = Number(payload.duration);
    return { type: 'renewal', name, months: Number.isSafeInteger(months) && months > 0 ? months : 1, at };
  }
  return { type: 'new', name, at };
}

async function notify(env: Env, broadcasterId: number, latest: LatestEvent | null): Promise<void> {
  try {
    const response = await env.LIVE.getByName(String(broadcasterId)).fetch('https://live.internal/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ latest }),
      signal: timed(),
    });
    if (!response.ok) throw new Error('Live notification failed');
  } catch {
    console.error({ event: 'live_notification_failed', broadcaster_id: broadcasterId });
  }
}

export async function webhook(request: Request, env: Env): Promise<Response> {
  if (Number(request.headers.get('content-length')) > 65536) return new Response('Too large', { status: 413 });
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return new Response('Too large', { status: 413 });
  if (!(await verify(request, body, env))) return new Response('Invalid signature', { status: 401 });

  let payload: WebhookPayload;
  try {
    payload = JSON.parse(body) as WebhookPayload;
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const broadcasterId = payload.broadcaster?.user_id;
  if (!Number.isSafeInteger(broadcasterId) || (broadcasterId as number) < 1) return new Response('Invalid channel', { status: 400 });
  const id = broadcasterId as number;
  const type = request.headers.get('Kick-Event-Type');

  if (type === 'kicks.gifted') {
    const amount = Number(payload.gift?.amount);
    const occurred = Date.parse(String(payload.created_at));
    if (!Number.isSafeInteger(amount) || amount < 1 || !Number.isFinite(occurred)) return new Response('Invalid event', { status: 400 });
    if (amount < MIN_KICKS_GIFT) return new Response('OK');
    const connected = await env.DB.prepare('SELECT broadcaster_id FROM connected_channels WHERE broadcaster_id = ?').bind(id).first();
    if (!connected) return new Response('OK');
    console.log({ event: 'webhook_event', type: 'kicks.gifted', amount, broadcaster_id: id });
    const latest: LatestEvent = { type: 'kicks', name: cleanName(payload.sender?.username) || 'Anonymous', amount, at: Date.now() };
    await notify(env, id, latest);
    return new Response('OK');
  }

  let amount: number;
  if ((type === 'channel.subscription.new' || type === 'channel.subscription.renewal') && payload.subscriber?.user_id) amount = 1;
  else if (type === 'channel.subscription.gifts' && Array.isArray(payload.giftees)) amount = payload.giftees.length;
  else return new Response('Unsupported event', { status: 400 });

  const occurred = Date.parse(String(payload.created_at));
  if (!Number.isFinite(occurred) || amount < 1) return new Response('Invalid event', { status: 400 });

  // A renewal's created_at is the original subscription start, so count the receipt time instead.
  const receivedAt = Date.now();
  const result = await env.DB.prepare(
    'INSERT OR IGNORE INTO channel_subscription_events (id, broadcaster_id, occurred_at, amount) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM connected_channels WHERE broadcaster_id = ?)',
  )
    .bind(request.headers.get('Kick-Event-Message-Id'), id, receivedAt, amount, id)
    .run();

  if (result.meta.changes > 0 && type) {
    console.log({ event: 'webhook_event', type, amount, broadcaster_id: id });
    await notify(env, id, latestEvent(type, payload, Date.now()));
  }
  return new Response('OK');
}
