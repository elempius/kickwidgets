// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/builder/App';

class MockSocket {
  static all: MockSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  constructor(public url: string) {
    MockSocket.all.push(this);
  }

  close(): void {
    this.closed = true;
  }

  emit(): void {
    this.onmessage?.({ data: 'update' });
  }
}

const writeText = vi.fn().mockResolvedValue(undefined);

interface MountOptions {
  channel?: string | null;
  history?: string;
  counts?: Record<string, unknown>;
  avatar?: string | null;
  failCounts?: boolean;
}

async function mount(options: MountOptions = {}) {
  const channel = options.channel ?? null;
  MockSocket.all = [];
  const counts = options.counts ?? { connected: true, active: 42, today: 1, stream: 0, live: true };
  const fetchMock = vi.fn(async (input: string) => {
    const url = String(input);
    if (url === '/api/session') return Response.json({ channel });
    if (url === '/api/avatar') return Response.json({ url: options.avatar ?? null });
    if (url.startsWith('/api/counts')) {
      if (options.failCounts) throw new Error('offline');
      return Response.json(counts);
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', MockSocket);

  history.replaceState(null, '', options.history ?? '/');
  render(<App />);
  if (channel) {
    await waitFor(() => expect(screen.queryByLabelText(`Last connected channel: ${channel}`)).toBeTruthy());
  } else {
    await waitFor(() => expect(screen.queryByText('Log in with Kick')).toBeTruthy());
  }
  return { fetchMock, sockets: MockSocket.all };
}

const text = (): HTMLTextAreaElement => screen.getByLabelText('Widget text') as HTMLTextAreaElement;
const output = (): HTMLInputElement => screen.getByLabelText('OBS Browser Source URL') as HTMLInputElement;
const copyButton = (): HTMLButtonElement => screen.getByRole('button', { name: /^(Copy URL|Copied)$/ }) as HTMLButtonElement;
const url = (): URL => new URL(output().value);
const fieldset = (name: string): HTMLElement => screen.getByRole('group', { name });
const type = (value: string): void => {
  fireEvent.input(text(), { target: { value } });
};
const select = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const check = (label: string, checked: boolean): void => {
  fireEvent.input(screen.getByLabelText(label), { target: { checked } });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('builds plain text URLs and keeps recent widgets', async () => {
  await mount();
  expect(text().value).toBe('Subs: <subs_total>');
  expect(output().value).toBe('');
  expect(document.querySelector('.sample')!.textContent).toBe('Subs: —');
  expect(screen.getByRole('link', { name: 'KickWidgets on GitHub' }).getAttribute('href')).toBe('https://github.com/elempius/kickwidgets');
  expect(screen.getByText('Log in with Kick to see live values.')).toBeTruthy();
  expect(copyButton().disabled).toBe(true);
  expect(screen.getByText('Log in with Kick to generate a live URL.')).toBeTruthy();

  type('Hello');
  expect(copyButton().disabled).toBe(false);
  const openPreview = screen.getByRole('link', { name: 'Open preview' });
  expect(openPreview.getAttribute('href')).toBe(output().value);
  fireEvent.click(screen.getByRole('button', { name: 'Light preview' }));
  expect(document.querySelector<HTMLElement>('.preview-shell')!.dataset.preview).toBe('light');
  fireEvent.click(screen.getByRole('button', { name: 'Checker preview' }));
  expect(document.querySelector<HTMLElement>('.preview-shell')!.dataset.preview).toBe('checker');
  fireEvent.click(screen.getByRole('button', { name: 'Dark preview' }));
  expect(url().searchParams.get('text')).toBe('Hello');
  expect(url().searchParams.has('channel')).toBe(false);
  expect(url().searchParams.has('kind')).toBe(false);
  expect(url().searchParams.has('background')).toBe(false);
  expect(url().searchParams.has('speed')).toBe(false);

  fireEvent.click(copyButton());
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  expect(screen.getByText('URL copied.')).toBeTruthy();
  await waitFor(() => expect(copyButton().getAttribute('aria-label')).toBe('Copied'));
  expect(document.querySelector<HTMLElement>('#recent-widgets')!.hidden).toBe(false);
  expect(screen.getByRole('button', { name: 'Hello' })).toBeTruthy();

  type('Changed');
  fireEvent.click(screen.getByRole('button', { name: 'Hello' }));
  expect(text().value).toBe('Hello');
  expect(screen.getByText('Widget loaded. After editing, copy the new URL into OBS.')).toBeTruthy();

  for (let index = 0; index < 10; index++) {
    type(`Widget ${index}`);
    fireEvent.click(copyButton());
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(index + 2));
  }
  const recent = JSON.parse(localStorage.getItem('kickwidgets:recent')!);
  expect(recent.length).toBe(8);
  expect(recent[0]).toBe(output().value);

  fireEvent.click(screen.getByRole('button', { name: 'Clear recent widgets' }));
  expect(document.querySelector<HTMLElement>('#recent-widgets')!.hidden).toBe(true);
});

it('keeps the text and event widgets fully separate', async () => {
  await mount({ channel: 'streamer' });
  expect(screen.getByText('What do the subscription values mean?')).toBeTruthy();
  expect(screen.queryByText('Can I change the wording or language?')).toBeNull();
  type('Hello');
  select('Text effect', 'pulse');
  select('Background', 'panel');

  fireEvent.click(screen.getByRole('tab', { name: 'Latest event' }));
  expect(screen.queryByLabelText('Widget text')).toBeNull();
  expect(screen.queryByLabelText('Small first line')).toBeNull();
  expect((screen.getByLabelText('Text effect') as HTMLSelectElement).value).toBe('shimmer');
  expect((screen.getByLabelText('Background') as HTMLSelectElement).value).toBe('none');
  expect(url().searchParams.get('kind')).toBe('event');
  expect(url().searchParams.has('text')).toBe(false);
  expect(url().searchParams.get('channel')).toBe('streamer');
  expect(screen.queryByText('What do the subscription values mean?')).toBeNull();
  expect(screen.getByText('Can I change the wording or language?')).toBeTruthy();

  fireEvent.click(screen.getByRole('tab', { name: 'Text' }));
  expect(text().value).toBe('Hello');
  expect((screen.getByLabelText('Text effect') as HTMLSelectElement).value).toBe('pulse');
  expect((screen.getByLabelText('Background') as HTMLSelectElement).value).toBe('panel');

  fireEvent.click(screen.getByRole('tab', { name: 'Latest event' }));
});

it('filters event types and the Kicks minimum', async () => {
  await mount({ channel: 'streamer' });
  fireEvent.click(screen.getByRole('tab', { name: 'Latest event' }));
  const group = screen.getByRole('group', { name: 'Show events for' });
  for (const label of ['New subscribers', 'Renewals', 'Gifted subscriptions', 'Kicks gifts']) {
    expect((within(group).getByLabelText(label) as HTMLInputElement).checked).toBe(true);
  }
  expect(url().searchParams.has('events')).toBe(false);
  expect(url().searchParams.has('kicksmin')).toBe(false);

  fireEvent.input(within(group).getByLabelText('Gifted subscriptions'), { target: { checked: false } });
  expect(url().searchParams.get('events')).toBe('new,renewal,kicks');
  fireEvent.input(screen.getByLabelText('Minimum Kicks gift'), { target: { value: '500' } });
  expect(url().searchParams.get('kicksmin')).toBe('500');

  fireEvent.input(within(group).getByLabelText('Kicks gifts'), { target: { checked: false } });
  expect(url().searchParams.get('events')).toBe('new,renewal');
  expect(url().searchParams.has('kicksmin')).toBe(false);
  expect(screen.queryByLabelText('Minimum Kicks gift')).toBeNull();

  for (const label of ['New subscribers', 'Renewals']) {
    fireEvent.input(within(group).getByLabelText(label), { target: { checked: false } });
  }
  expect(output().value).toBe('');
  expect(screen.getByText('Select at least one event type.')).toBeTruthy();
  expect(copyButton().disabled).toBe(true);
});

it('shows the latest event and replaces it with the next one', async () => {
  const { sockets } = await mount({
    channel: 'streamer',
    counts: {
      connected: true,
      active: 1,
      today: 1,
      stream: 0,
      live: false,
      latest: { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() },
    },
  });
  fireEvent.click(screen.getByRole('tab', { name: 'Latest event' }));
  await waitFor(() => expect(document.querySelector('.sample')!.textContent).toBe('Alice gifted 2 subs'), { timeout: 1500 });

  fireEvent.input(screen.getByLabelText('Kicks gift'), { target: { value: '{name} sent {amount} kicks' } });
  expect(document.querySelector('.sample')!.textContent).toBe('Alice gifted 2 subs');
  expect(document.querySelector('.burn-ghost')).toBeNull();

  vi.stubGlobal('fetch', async (input: string) => {
    if (String(input) === '/api/session') return Response.json({ channel: 'streamer' });
    if (String(input).startsWith('/api/counts')) {
      return Response.json({
        connected: true,
        active: 1,
        today: 1,
        stream: 0,
        live: false,
        latest: { type: 'kicks', name: 'Bea', amount: 500, at: Date.now() },
      });
    }
    return Response.json({});
  });
  sockets.at(-1)!.emit();
  await waitFor(() => expect(document.querySelector('.sample')!.textContent).toBe('Bea sent 500 kicks'));
  expect(document.querySelector('.burn-ghost')?.textContent).toContain('Alice gifted 2 subs');
});

it('loads event URLs, including legacy per-type URLs', async () => {
  await mount({ channel: 'streamer' });
  const existing = screen.getByLabelText('Existing OBS Browser Source URL');
  const eventUrl = new URL('/overlay', location.origin);
  for (const [key, value] of Object.entries({
    kind: 'event',
    channel: 'STREAMER',
    color: 'abcdef',
    giftsmsg: '{name} gave {amount}',
  })) {
    eventUrl.searchParams.set(key, value);
  }
  fireEvent.input(existing, { target: { value: eventUrl.toString() } });
  fireEvent.click(screen.getByRole('button', { name: 'Load widget' }));

  expect(screen.getByRole('tab', { name: 'Latest event' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByLabelText('Gifted subs') as HTMLInputElement).value).toBe('{name} gave {amount}');
  expect(url().searchParams.get('kind')).toBe('event');
  expect(url().searchParams.has('text')).toBe(false);
  expect((screen.getByLabelText('Text color in hex format') as HTMLInputElement).value).toBe('#abcdef');

  const legacy = new URL('/overlay', location.origin);
  for (const [key, value] of Object.entries({
    channel: 'streamer',
    event: 'gifts',
    text: '<last_name> gave <last_amount>',
    giftsmsg: '{name} sent {amount}',
  })) {
    legacy.searchParams.set(key, value);
  }
  fireEvent.input(existing, { target: { value: legacy.toString() } });
  fireEvent.click(screen.getByRole('button', { name: 'Load widget' }));

  expect(screen.getByRole('tab', { name: 'Latest event' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByLabelText('Gifted subs') as HTMLInputElement).value).toBe('{name} sent {amount}');
  expect(url().searchParams.get('kind')).toBe('event');
  expect(url().searchParams.has('event')).toBe(false);
});

it('serializes every widget option into the URL', async () => {
  await mount({ channel: 'streamer' });

  select('Background', 'brush');
  expect(url().searchParams.get('background')).toBe('brush');
  expect(document.querySelector<HTMLElement>('#background-settings')!.hidden).toBe(false);

  check('Animate background', false);
  const backgroundField = fieldset('Background color');
  fireEvent.input(within(backgroundField).getByLabelText('Background color in hex format'), { target: { value: '#ff0000' } });
  expect(url().searchParams.get('bgcolor')).toBe('ff0000');
  expect(url().searchParams.get('bgmotion')).toBe('0');
  expect(document.documentElement.style.getPropertyValue('--background-color')).toBe('#ff0000');

  const speed = screen.getByRole('slider', { name: /Text animation speed/ });
  fireEvent.input(speed, { target: { value: '1.75' } });
  expect(screen.getByText('1.75×')).toBeTruthy();
  expect(speed.getAttribute('aria-valuetext')).toBe('1.75 times speed');
  expect(url().searchParams.get('speed')).toBe('1.75');

  check('Small first line', true);
  check('Bump when a count increases', true);
  expect(url().searchParams.get('small')).toBe('1');
  expect(url().searchParams.get('bump')).toBe('1');

  select('Text effect', 'pulse');
  expect(url().searchParams.get('effect')).toBe('pulse');

  const colorField = fieldset('Text color');
  fireEvent.click(within(colorField).getByRole('button', { name: 'Cyan' }));
  expect(url().searchParams.get('color')).toBe('00d9ff');
  fireEvent.input(within(colorField).getByLabelText('Hue'), { target: { value: '0' } });
  fireEvent.input(within(colorField).getByLabelText('Saturation'), { target: { value: '100' } });
  fireEvent.input(within(colorField).getByLabelText('Brightness'), { target: { value: '100' } });
  expect((within(colorField).getByLabelText('Text color in hex format') as HTMLInputElement).value).toBe('#ff0000');

  select('Font', 'custom');
  expect(document.querySelector<HTMLElement>('#custom-font-row')!.hidden).toBe(false);
  fireEvent.input(screen.getByLabelText('Custom font family'), { target: { value: 'Bebas Neue, sans-serif' } });
  expect(url().searchParams.get('font')).toBe('custom:Bebas Neue, sans-serif');

  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  expect(text().value).toContain('<subs_today>');

  select('Background', 'none');
  expect(url().searchParams.has('background')).toBe(false);
  expect(url().searchParams.has('bgcolor')).toBe(false);
});

it('loads an existing widget and rejects foreign URLs', async () => {
  await mount({ channel: 'streamer' });
  const saved = new URL('/overlay', location.origin);
  for (const [key, value] of Object.entries({
    channel: 'STREAMER',
    text: 'Today <subs_today> & <script>',
    effect: 'pulse',
    speed: '1.75',
    background: 'ink',
    bgcolor: '123456',
    bgmotion: '0',
    small: '1',
    bump: '1',
    font: 'serif',
    giftsmsg: '{name} gave {amount}',
    color: 'abcdef',
  })) {
    saved.searchParams.set(key, value);
  }

  const existing = screen.getByLabelText('Existing OBS Browser Source URL');
  fireEvent.input(existing, { target: { value: saved.toString() } });
  fireEvent.click(screen.getByRole('button', { name: 'Load widget' }));

  expect(text().value).toBe('Today <subs_today> & <script>');
  expect((screen.getByLabelText('Text effect') as HTMLSelectElement).value).toBe('pulse');
  expect((screen.getByLabelText('Font') as HTMLSelectElement).value).toBe('serif');
  expect((screen.getByRole('slider', { name: /Text animation speed/ }) as HTMLInputElement).value).toBe('1.75');
  expect((screen.getByLabelText('Small first line') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Bump when a count increases') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Background') as HTMLSelectElement).value).toBe('ink');
  expect((screen.getByLabelText('Background color in hex format') as HTMLInputElement).value).toBe('#123456');
  expect((screen.getByLabelText('Animate background') as HTMLInputElement).checked).toBe(false);
  expect(url().searchParams.get('channel')).toBe('streamer');
  expect(url().searchParams.get('bgcolor')).toBe('123456');
  expect(url().searchParams.get('bgmotion')).toBe('0');

  saved.searchParams.set('channel', 'other');
  fireEvent.input(existing, { target: { value: saved.toString() } });
  fireEvent.click(screen.getByRole('button', { name: 'Load widget' }));
  expect(screen.getByText('This widget belongs to another Kick channel. Reconnect that account first.')).toBeTruthy();
  expect(text().value).toBe('Today <subs_today> & <script>');

  fireEvent.input(existing, { target: { value: 'https://evil.example/overlay?text=changed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Load widget' }));
  expect(screen.getByText('Enter a valid widget URL from this site.')).toBeTruthy();
  expect(text().value).toBe('Today <subs_today> & <script>');
});

it('restores a draft around the Kick redirect and shows notices', async () => {
  sessionStorage.setItem(
    'kickwidgets',
    JSON.stringify({
      text: 'Saved',
      effect: 'pulse',
      speed: '1.5',
      background: 'panel',
      backgroundColor: '#123456',
      animateBackground: false,
      smallFirst: true,
      bump: true,
      font: 'system',
      customFont: '',
      messages: { gifts: '{name} gave {amount}' },
      color: '#abcdef',
    }),
  );

  await mount({ channel: 'streamer', history: '/setup?notice=failed' });
  expect(screen.getByText('Could not connect to Kick. Please try again.')).toBeTruthy();
  expect(text().value).toBe('Saved');
  expect((screen.getByLabelText('Background') as HTMLSelectElement).value).toBe('panel');
  expect(document.querySelector('.stage')!.getAttribute('data-background')).toBe('panel');
  expect((screen.getByLabelText('Background color in hex format') as HTMLInputElement).value).toBe('#123456');
  expect((screen.getByLabelText('Animate background') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Bump when a count increases') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Font') as HTMLSelectElement).value).toBe('system');
  expect((screen.getByRole('slider', { name: /Text animation speed/ }) as HTMLInputElement).value).toBe('1.5');
  expect((screen.getByLabelText('Text color in hex format') as HTMLInputElement).value).toBe('#abcdef');
  expect(location.search).toBe('');
});

it('shows the connection notice and keeps the color from the Kick redirect', async () => {
  await mount({ channel: 'streamer', history: '/?connected=1&color=abcdef' });
  expect(await screen.findByText('Connected to streamer.')).toBeTruthy();
  expect((screen.getByLabelText('Text color in hex format') as HTMLInputElement).value).toBe('#abcdef');
  expect(location.search).toBe('?color=abcdef');
});

it('shows the last connected channel and its avatar', async () => {
  const { fetchMock } = await mount({ channel: 'streamer', avatar: 'https://files.kick.com/avatar.png' });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/avatar'));
  await waitFor(() => expect(document.querySelector('#account-photo')?.getAttribute('src')).toBe('https://files.kick.com/avatar.png'));
  const photo = document.querySelector<HTMLImageElement>('#account-photo')!;
  expect(photo.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('#account-initial')!.hidden).toBe(false);

  fireEvent.load(photo);
  expect(photo.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>('#account-initial')!.hidden).toBe(true);

  fireEvent.error(photo);
  expect(photo.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('#account-initial')!.hidden).toBe(false);
  expect(screen.getByLabelText('Reconnect Kick channel')).toBeTruthy();
});

it('previews live values, marks stale data and bumps on increases', async () => {
  const { sockets } = await mount({ channel: 'streamer' });
  await waitFor(() => expect(document.querySelector('.sample')!.textContent).toBe('Subs: 42'), { timeout: 1500 });
  expect(screen.queryByText('Loading live values…')).toBeNull();

  check('Bump when a count increases', true);
  const counts = { connected: true, active: 43, today: 1, stream: 0, live: true };
  vi.stubGlobal('fetch', async (input: string) => {
    if (String(input) === '/api/session') return Response.json({ channel: 'streamer' });
    if (String(input).startsWith('/api/counts')) return Response.json(counts);
    return Response.json({});
  });
  await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
  sockets.at(-1)!.emit();
  await waitFor(() => expect(document.querySelector('.sample')!.textContent).toBe('Subs: 43'));
  expect(document.querySelector('.stage')!.classList.contains('bump')).toBe(true);

  vi.stubGlobal('fetch', async () => {
    throw new Error('offline');
  });
  sockets.at(-1)!.emit();
  await waitFor(() => expect(screen.getByText('Showing recent values (up to 60 seconds old).')).toBeTruthy());
  expect(document.querySelector('.sample')!.textContent).toBe('Subs: 43');
});
