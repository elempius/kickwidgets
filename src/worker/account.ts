import type { Env } from './env';
import { timed } from './http';
import { kickToken } from './kick';
import { lastChannel } from './session';
import { channelConnection } from './counts';

interface User {
  user_id?: number;
  profile_picture?: string;
}

export async function accountAvatar(request: Request, env: Env): Promise<{ url: string | null }> {
  const slug = lastChannel(request);
  if (!slug) return { url: null };
  const connection = await channelConnection(env, slug);
  if (!connection?.ready) return { url: null };
  const token = await kickToken(env);
  const response = await fetch(`https://api.kick.com/public/v1/users?id=${connection.broadcaster_id}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: timed(),
  });
  if (!response.ok) throw new Error('Kick user request failed');
  const user = ((await response.json()) as { data?: User[] }).data?.[0];
  if (user?.user_id !== connection.broadcaster_id || typeof user.profile_picture !== 'string' || user.profile_picture.length > 2048) {
    return { url: null };
  }
  try {
    const url = new URL(user.profile_picture);
    const kickHost = url.hostname === 'kick.com' || url.hostname.endsWith('.kick.com');
    return { url: url.protocol === 'https:' && !url.username && !url.password && kickHost ? url.href : null };
  } catch {
    return { url: null };
  }
}
