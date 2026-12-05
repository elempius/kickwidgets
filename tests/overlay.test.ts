// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
    this.onclose?.();
  }

  emit(): void {
    this.onmessage?.({ data: 'update' });
  }
}

let body: Record<string, unknown> = { connected: true, active: 12, today: 4, stream: 2, live: true };
let failing = false;

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

async function mount(search: string): Promise<void> {
  document.body.innerHTML =
    '<main class="stage" role="img"></main><span id="stale-indicator" class="stale-indicator" role="status" aria-live="polite" hidden>Stale</span>';
  document.documentElement.removeAttribute('style');
  window.history.replaceState(null, '', `/overlay${search}`);
  localStorage.clear();
  vi.resetModules();
  await import('../src/overlay/main');
  await flush();
}

const stage = (): HTMLElement => document.querySelector<HTMLElement>('.stage')!;
const sample = (): HTMLElement => document.querySelector<HTMLElement>('.sample')!;

beforeEach(() => {
  MockSocket.all = [];
  body = { connected: true, active: 12, today: 4, stream: 2, live: true };
  failing = false;
  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal('fetch', async () => {
    if (failing) throw new Error('offline');
    return Response.json(body);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('renders live values, theme and updates on webhook notifications', async () => {
  await mount(
    '?text=%3Csubs_total%3E%20%2F%20%3Csubs_today%3E%20%2F%20%3Csubs_stream%3E%20%3Cimg%3E&effect=pulse&channel=test&background=ink&bgcolor=123456&bgmotion=0&speed=2',
  );

  expect(sample().textContent).toBe('12 / 4 / 2 <img>');
  expect(document.querySelector<HTMLElement>('#stale-indicator')!.hidden).toBe(true);
  expect(stage().dataset.background).toBe('ink');
  expect(stage().dataset.backgroundMotion).toBe('off');
  expect(stage().style.getPropertyValue('--text-duration')).toBe('1.5s');
  expect(document.documentElement.style.getPropertyValue('--background-color')).toBe('#123456');
  const socket = MockSocket.all.at(-1)!;
  expect(new URL(socket.url).protocol).toBe(location.protocol === 'https:' ? 'wss:' : 'ws:');
  expect(new URL(socket.url).searchParams.get('channel')).toBe('test');

  body = { ...body, today: 7 };
  socket.emit();
  await flush();
  expect(sample().textContent).toBe('12 / 7 / 2 <img>');

  failing = true;
  socket.emit();
  await flush();
  expect(sample().textContent).toBe('12 / 7 / 2 <img>');
  expect(document.querySelector<HTMLElement>('#stale-indicator')!.hidden).toBe(false);

  failing = false;
  body = { ...body, today: 8 };
  socket.emit();
  await flush();
  expect(sample().textContent).toBe('12 / 8 / 2 <img>');
  expect(document.querySelector<HTMLElement>('#stale-indicator')!.hidden).toBe(true);
});

it('marks stale only when the displayed value is stale', async () => {
  await mount('?text=%3Csubs_today%3E&channel=test');
  expect(sample().textContent).toBe('4');

  body = { connected: true, active: null, today: 5, stream: null, live: false };
  MockSocket.all.at(-1)!.emit();
  await flush();
  expect(sample().textContent).toBe('5');
  expect(document.querySelector<HTMLElement>('#stale-indicator')!.hidden).toBe(true);
});

it('renders stacked text one block per line', async () => {
  await mount('?text=SUBS%0A12&effect=wave');
  expect(sample().children.length).toBe(2);
  expect(sample().children[0].children.length).toBe(4);
  expect(sample().children[1].children.length).toBe(2);

  await mount('?text=SUBS%0A12&effect=shimmer');
  expect(sample().textContent).toBe('SUBS\n12');

  await mount('?text=SUBS%0A123&small=1');
  expect(stage().dataset.smallFirst).toBe('on');
  expect(sample().children.length).toBe(2);
  expect(sample().children[0].textContent).toBe('SUBS');
  expect(sample().children[1].textContent).toBe('123');
});

it('formats thousands and bumps only on increases when enabled', async () => {
  for (const [query, expectBump] of [
    ['', false],
    ['&bump=1', true],
  ] as const) {
    body = { connected: true, active: 1234, today: 0, stream: null, live: false };
    await mount(`?text=Subs:%20%3Csubs_total%3E&channel=test${query}`);
    expect(sample().textContent).toBe('Subs: 1,234');
    expect(stage().classList.contains('bump')).toBe(false);

    body = { ...body, active: 1240 };
    MockSocket.all.at(-1)!.emit();
    await flush();
    expect(sample().textContent).toBe('Subs: 1,240');
    expect(stage().classList.contains('bump')).toBe(expectBump);

    stage().classList.remove('bump');
    MockSocket.all.at(-1)!.emit();
    await flush();
    expect(stage().classList.contains('bump')).toBe(false);
  }
});

it('bumps only for values the widget actually shows', async () => {
  await mount('?text=%3Csubs_today%3E&channel=test&bump=1');
  expect(sample().textContent).toBe('4');

  body = { connected: true, active: 11, today: 4, stream: null, live: false };
  MockSocket.all.at(-1)!.emit();
  await flush();
  expect(stage().classList.contains('bump')).toBe(false);

  body = { connected: true, active: 11, today: 5, stream: null, live: false };
  MockSocket.all.at(-1)!.emit();
  await flush();
  expect(stage().classList.contains('bump')).toBe(true);
});

it('applies preset and custom fonts and rejects unknown settings', async () => {
  for (const [search, expected] of [
    ['?text=A', 'Space Grotesk'],
    ['?text=A&font=serif', 'Georgia'],
    ['?text=A&font=custom:Bebas%20Neue', 'Bebas Neue'],
  ] as const) {
    await mount(search);
    expect(document.documentElement.style.getPropertyValue('--font')).toContain(expected);
  }

  await mount('?text=Hello&background=invalid&speed=-5&bgcolor=bad&bgmotion=invalid');
  expect(stage().dataset.background).toBe('none');
  expect(stage().dataset.backgroundMotion).toBe('on');
  expect(stage().style.getPropertyValue('--text-duration')).toBe('3.8s');
});

it('shows the latest event for an event widget and replaces it', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (input: string) => {
    urls.push(String(input));
    return Response.json(body);
  });
  body = {
    connected: true,
    active: 1,
    today: 1,
    stream: null,
    live: false,
    latest: { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() },
  };
  await mount(`?kind=event&channel=test&kicksmsg=${encodeURIComponent('{name} sent {amount} kicks')}`);
  expect(sample().textContent).toBe('Alice gifted 2 subs');
  expect(urls.some(url => url.includes('latest=1'))).toBe(true);
  expect(urls.some(url => url.includes('event='))).toBe(false);

  body = { ...body, latest: { type: 'kicks', name: 'Bea', amount: 500, at: Date.now() } };
  MockSocket.all.at(-1)!.emit();
  await flush();
  expect(sample().textContent).toBe('Bea sent 500 kicks');
  expect(document.querySelector('.burn-ghost')?.textContent).toContain('Alice gifted 2 subs');
  expect(stage().classList.contains('burning')).toBe(true);

  await new Promise(resolve => setTimeout(resolve, 1250));
  expect(stage().classList.contains('burning')).toBe(false);
});

it('burns for legacy event URLs', async () => {
  body = {
    connected: true,
    active: 1,
    today: 1,
    stream: null,
    live: false,
    latest: { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() },
  };
  await mount('?text=%3Clast_event%3E&channel=test');
  expect(sample().textContent).toBe('Alice gifted 2 subs');

  body = { ...body, latest: { type: 'kicks', name: 'Bea', amount: 500, at: Date.now() } };
  MockSocket.all.at(-1)!.emit();
  await flush();
  expect(sample().textContent).toBe('Bea gifted 500 kicks');
  expect(document.querySelector('.burn-ghost')?.textContent).toContain('Alice gifted 2 subs');
});

it('shows the last event only when the text asks for it', async () => {
  const cases = [
    ['?text=Last:%20%3Clast_event%3E&channel=test', 'Last: Alice gifted 2 subs', true],
    [
      `?text=Last:%20%3Clast_event%3E&channel=test&giftsmsg=${encodeURIComponent('{name} gave {amount} gifts')}`,
      'Last: Alice gave 2 gifts',
      true,
    ],
    ['?text=%3Clast_name%3E%20gave%20%3Clast_amount%3E&channel=test', 'Alice gave 2', true],
    ['?text=Plain&channel=test', 'Plain', false],
  ] as const;
  for (const [search, expected, wantsLatest] of cases) {
    const urls: string[] = [];
    body = {
      connected: true,
      active: 1,
      today: 1,
      stream: null,
      live: false,
      latest: { type: 'gifts', name: 'Alice', amount: 2, at: Date.now() },
    };
    const fetchSpy = vi.fn(async (input: string) => {
      urls.push(String(input));
      return Response.json(body);
    });
    vi.stubGlobal('fetch', fetchSpy);
    await mount(search);
    expect(sample().textContent).toBe(expected);
    expect(urls.some(url => url.includes('latest=1'))).toBe(wantsLatest);
  }
});
