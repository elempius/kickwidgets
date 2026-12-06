import type { EventFilters, LatestEvent } from '../shared/types';
import type { Env } from './env';
import { timed } from './http';
import { KickRequestError, kickChannel } from './kick';

interface ChannelConnection {
  broadcaster_id: number;
  connected_at: number;
  ready: number;
}

interface Counts {
  connected: boolean;
  active: number | null;
  today: number | null;
  stream: number | null;
  live: boolean;
  latest: LatestEvent | null;
}

export const channelConnection = (env: Env, slug: string): Promise<ChannelConnection | null> =>
  env.DB.prepare('SELECT broadcaster_id, connected_at, ready FROM connected_channels WHERE slug = ?').bind(slug).first<ChannelConnection>();

const emptyCounts = (): Counts => ({
  connected: false,
  active: null,
  today: null,
  stream: null,
  live: false,
  latest: null,
});

export async function counts(env: Env, slug: string, dayStart: number, includeLatest = false, filters?: EventFilters): Promise<Counts> {
  const connection = await channelConnection(env, slug);
  if (!connection?.ready) return emptyCounts();

  const channel = await kickChannel(env, slug);
  if (channel.broadcaster_user_id !== connection.broadcaster_id) throw new KickRequestError('channel', 'identity_mismatch');
  const active = Number.isInteger(channel.active_subscribers_count) ? channel.active_subscribers_count! : null;
  if (active === null) console.warn({ event: 'count_value_unavailable', channel: slug, field: 'active_subscribers_count' });

  const now = Date.now();
  const query =
    'SELECT COALESCE(SUM(amount), 0) AS total FROM channel_subscription_events WHERE broadcaster_id = ? AND occurred_at >= ? AND occurred_at <= ?';
  const today = (await env.DB.prepare(query)
    .bind(connection.broadcaster_id, Math.max(dayStart, connection.connected_at), now)
    .first<{ total: number }>())!.total;

  let stream: number | null = null;
  if (channel.stream?.is_live) {
    const start = Date.parse(channel.stream.start_time ?? '');
    if (Number.isFinite(start)) {
      const result = await env.DB.prepare(query)
        .bind(connection.broadcaster_id, Math.max(start, connection.connected_at), now)
        .first<{ total: number }>();
      stream = result!.total;
    } else {
      console.warn({ event: 'count_value_unavailable', channel: slug, field: 'stream_start_time' });
    }
  }

  let latest: LatestEvent | null = null;
  if (includeLatest) {
    try {
      const query = filters ? `?types=${encodeURIComponent(filters.types.join(','))}&kicksmin=${filters.minKicks}` : '';
      const response = await env.LIVE.getByName(String(connection.broadcaster_id)).fetch(`https://live.internal/latest${query}`, {
        signal: timed(),
      });
      if (response.ok) {
        const body = (await response.json()) as { latest?: LatestEvent | null };
        latest = body.latest || null;
      }
    } catch {
      console.error({ event: 'latest_event_lookup_failed', channel: slug });
    }
  }

  return { connected: true, active, today, stream, live: !!channel.stream?.is_live, latest };
}
