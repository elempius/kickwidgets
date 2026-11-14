import { connect, connectionError } from './connect.js';
import { lastChannel, setupPage } from './setup.js';
import { backgroundStyles, effects, textSpeeds, widgetArt, widgetCss, widgetScript } from './widget.js';
import { liveValuesScript } from './live-values.js';
export { LiveUpdates } from './live.js';

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

async function kickToken(env) {
  const tokenResponse = await fetch('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.KICK_CLIENT_ID, client_secret: env.KICK_CLIENT_SECRET })
  });
  if (!tokenResponse.ok) throw new Error('Kick token request failed');
  const { access_token } = await tokenResponse.json();
  return access_token;
}

async function kickChannel(env, slug) {
  const access_token = await kickToken(env);
  const response = await fetch(`https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(slug)}`, {
    headers: { Authorization: `Bearer ${access_token}` }
  });
  if (!response.ok) throw new Error('Kick channel request failed');
  const { data } = await response.json();
  if (!data?.[0]) throw new Error('Kick channel not found');
  return data[0];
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
  const response = await fetch(`https://api.kick.com/public/v1/users?id=${connection.broadcaster_id}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('Kick user request failed');
  const user = (await response.json()).data?.[0];
  if (user?.user_id !== connection.broadcaster_id || typeof user.profile_picture !== 'string' || user.profile_picture.length > 2048) return { url: null };
  try {
    const url = new URL(user.profile_picture);
    return { url: url.protocol === 'https:' && !url.username && !url.password ? url.href : null };
  } catch { return { url: null }; }
}

function decode64(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

async function verify(request, body) {
  const id = request.headers.get('Kick-Event-Message-Id');
  const timestamp = request.headers.get('Kick-Event-Message-Timestamp');
  const signature = request.headers.get('Kick-Event-Signature');
  if (!id || !timestamp || !signature) return false;
  const response = await fetch('https://api.kick.com/public/v1/public-key');
  if (!response.ok) throw new Error('Kick public key request failed');
  const { data } = await response.json();
  const pem = data.public_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('spki', decode64(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  try {
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode64(signature), new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  } catch {
    return false;
  }
}

async function webhook(request, env) {
  if (Number(request.headers.get('content-length')) > 65536) return new Response('Too large', { status: 413 });
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return new Response('Too large', { status: 413 });
  if (!await verify(request, body)) return new Response('Invalid signature', { status: 401 });
  let payload;
  try { payload = JSON.parse(body); } catch { return new Response('Invalid JSON', { status: 400 }); }
  const broadcasterId = payload.broadcaster?.user_id;
  if (!Number.isSafeInteger(broadcasterId) || broadcasterId < 1) return new Response('Invalid channel', { status: 400 });
  const type = request.headers.get('Kick-Event-Type');
  let amount;
  if ((type === 'channel.subscription.new' || type === 'channel.subscription.renewal') && payload.subscriber?.user_id) amount = 1;
  else if (type === 'channel.subscription.gifts' && Array.isArray(payload.giftees)) amount = payload.giftees.length;
  else return new Response('Unsupported event', { status: 400 });
  const occurred = Date.parse(payload.created_at);
  if (!Number.isFinite(occurred) || amount < 1) return new Response('Invalid event', { status: 400 });
  const result = await env.DB.prepare('INSERT OR IGNORE INTO channel_subscription_events (id, broadcaster_id, occurred_at, amount) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM connected_channels WHERE broadcaster_id = ?)')
    .bind(request.headers.get('Kick-Event-Message-Id'), broadcasterId, occurred, amount, broadcasterId).run();
  if (result.meta.changes > 0) {
    try {
      const response = await env.LIVE.getByName(String(broadcasterId)).fetch('https://live.internal/notify', { method: 'POST' });
      if (!response.ok) throw new Error('Live notification failed');
    } catch (error) { console.error(error); }
  }
  return new Response('OK');
}

async function counts(env, slug, dayStart) {
  const connection = await channelConnection(env, slug);
  if (!connection?.ready) return { connected: false, active: null, today: null, stream: null, live: false };
  const channel = await kickChannel(env, slug);
  if (channel.broadcaster_user_id !== connection.broadcaster_id) throw new Error('Kick channel no longer matches connection');
  const active = Number.isInteger(channel.active_subscribers_count) ? channel.active_subscribers_count : null;
  const now = Date.now();
  const query = 'SELECT COALESCE(SUM(amount), 0) AS total FROM channel_subscription_events WHERE broadcaster_id = ? AND occurred_at >= ? AND occurred_at <= ?';
  const today = (await env.DB.prepare(query).bind(connection.broadcaster_id, Math.max(dayStart, connection.connected_at), now).first()).total;
  let stream = null;
  if (channel.stream?.is_live) {
    const start = Date.parse(channel.stream.start_time);
    if (Number.isFinite(start)) {
      const result = await env.DB.prepare(query).bind(connection.broadcaster_id, Math.max(start, connection.connected_at), now).first();
      stream = result.total;
    }
  }
  return { connected: true, active, today, stream, live: !!channel.stream?.is_live };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/setup')) {
        let channel = lastChannel(request);
        if (channel) {
          try { if (!(await channelConnection(env, channel))?.ready) channel = null; }
          catch (error) { console.error(error); channel = null; }
        }
        return new Response(setupPage(channel), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (request.method === 'GET' && (url.pathname === '/auth/connect' || url.pathname === '/auth/callback')) {
        try { return await connect(request, env); }
        catch (error) { console.error(error); return connectionError(request, 'failed'); }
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
        return json(await counts(env, slug, dayStart));
      }
      if (request.method === 'POST' && url.pathname === '/webhook') return await webhook(request, env);
      return new Response('Not found', { status: 404 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Service unavailable' }, 503);
    }
  }
};

const overlay = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>KickWidgets</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
<style>:root{--accent:#39ff14}*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;background:transparent}.stage{width:100%;height:100%;padding:8px}${widgetCss}</style></head><body><main class="stage" role="img">${widgetArt}</main><script>${widgetScript}${liveValuesScript}
const params=new URLSearchParams(location.search),channel=params.get('channel')||'',color=params.get('color'),bgColor=params.get('bgcolor'),text=(params.has('text')?params.get('text'):'Subs: <subs_total>').slice(0,120),effect=${JSON.stringify(effects)}.includes(params.get('effect'))?params.get('effect'):'shimmer',background=${JSON.stringify(backgroundStyles)}.includes(params.get('background'))?params.get('background'):'none',animateBackground=params.get('bgmotion')!=='0',speed=${JSON.stringify(textSpeeds)}.includes(Number(params.get('speed')))?Number(params.get('speed')):1;
if(/^[0-9a-f]{6}$/i.test(color||''))document.documentElement.style.setProperty('--accent','#'+color);if(/^[0-9a-f]{6}$/i.test(bgColor||''))document.documentElement.style.setProperty('--background-color','#'+bgColor);
let values={'<subs_total>':'—','<subs_today>':'—','<subs_stream>':'—'};
function show(){renderWidget(text.replace(/<subs_(?:total|today|stream)>/g,t=>values[t]),effect,background,animateBackground,speed)}
const live=createLiveValues(next=>{values=next;show()});show();live.set(channel,/<subs_(?:total|today|stream)>/.test(text));
</script></body></html>`;
