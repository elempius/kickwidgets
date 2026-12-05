export const CHANNEL_COOKIE = '__Host-kick-last-channel';

export function lastChannel(request: Request): string | null {
  const prefix = `${CHANNEL_COOKIE}=`;
  const value = request.headers
    .get('Cookie')
    ?.split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(prefix))
    ?.slice(prefix.length);
  return /^[a-z0-9_-]{1,25}$/i.test(value || '') ? value!.toLowerCase() : null;
}
