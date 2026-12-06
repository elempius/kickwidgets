import { ArrowRight, Check, Copy, ExternalLink, Grid2x2, Moon, RotateCw, Sun } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { createLiveValues, type LiveDetails, type LiveState, type LiveSubscription } from '../browser/live-values';
import { applyTheme } from '../browser/render-widget';
import { isChannelSlug, isHexColor, parseWidgetSettings } from '../shared/settings';
import { emptyValues, usesCounts, usesLatest, usesLive, type LiveValues } from '../shared/tokens';
import {
  BACKGROUNDS,
  EFFECTS,
  EVENT_TYPES,
  EVENT_TEXT,
  type Background,
  type Effect,
  type EventType,
  type Speed,
  type WidgetKind,
  type WidgetSettings,
} from '../shared/types';
import { ColorField } from './components/ColorField';
import { Faq } from './components/Faq';
import { Toast, type ToastState } from './components/Toast';
import { WidgetPreview } from './components/WidgetPreview';
import {
  NOTICES,
  bootstrap,
  clearRecent,
  readRecent,
  recentLabel,
  saveBeforeConnect,
  saveRecent,
  validateWidgetUrl,
  widgetUrl,
  type Drafts,
} from './state';

const TOKEN_BUTTONS: [string, string][] = [
  ['<subs_total>', 'Active subscribers'],
  ['<subs_today>', 'Today'],
  ['<subs_stream>', 'This stream'],
];

const PREVIEW_BACKDROPS = [
  { value: 'dark' as const, label: 'Dark preview', Icon: Moon },
  { value: 'light' as const, label: 'Light preview', Icon: Sun },
  { value: 'checker' as const, label: 'Checker preview', Icon: Grid2x2 },
];

const EVENT_LABELS: Record<EventType, string> = {
  new: 'New subscribers',
  renewal: 'Renewals',
  gifts: 'Gifted subscriptions',
  kicks: 'Kicks gifts',
};

const MESSAGE_FIELDS: [EventType, string, string][] = [
  ['new', 'New subscriber', '{name} subscribed'],
  ['renewal', 'Renewal', '{name} resubbed for {months} months'],
  ['gifts', 'Gifted subs', '{name} gifted {amount} subs'],
  ['kicks', 'Kicks gift', '{name} gifted {amount} kicks'],
];

const effectLabel = (effect: Effect): string => (effect === 'wave' ? 'Soft wave' : effect.replace(/^./, char => char.toUpperCase()));

export function App() {
  const [boot] = useState(bootstrap);
  const [session, setSession] = useState<{ channel: string | null } | null>(null);
  const [tab, setTab] = useState<WidgetKind>(boot.tab);
  const [drafts, setDrafts] = useState<Drafts>(() => boot.drafts);
  const [toast, setToast] = useState<ToastState | null>(() => (boot.notice ? { message: NOTICES[boot.notice], kind: 'error' } : null));
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [existingUrl, setExistingUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [previewBackdrop, setPreviewBackdrop] = useState<'dark' | 'light' | 'checker'>('dark');
  const [preview, setPreview] = useState<{ values: LiveValues; state: LiveState; details: LiveDetails }>(() => ({
    values: emptyValues(),
    state: 'idle',
    details: { stale: [], unavailable: [], latest: null },
  }));

  const stage = useRef<HTMLDivElement | null>(null);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const urlOutput = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef<LiveSubscription | null>(null);
  const lastPreviewChannel = useRef<string | null>(null);
  const connectedNoticeShown = useRef(false);

  const draft = drafts[tab];
  const channel = session?.channel ?? '';

  const notify = (message: string, isError = false): void => {
    clearTimeout(toastTimer.current);
    setToast({ message, kind: isError ? 'error' : 'info' });
    if (!isError) toastTimer.current = setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/session')
      .then(response => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((data: unknown) => {
        if (cancelled) return;
        const value = data && typeof data === 'object' ? (data as { channel?: unknown }).channel : null;
        setSession({ channel: isChannelSlug(value as string) ? (value as string).toLowerCase() : null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!boot.connected || !session || connectedNoticeShown.current) return;
    connectedNoticeShown.current = true;
    if (session.channel) notify(`Connected to ${session.channel}.`);
    else notify('Enable cookies and reconnect to use subscription values.', true);
  }, [session]);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      clearTimeout(copyTimer.current);
      live.current?.stop();
    },
    [],
  );

  useEffect(() => {
    applyTheme(draft);
  }, [draft]);

  const update = (patch: Partial<WidgetSettings>): void => {
    setDrafts(previous => ({ ...previous, [tab]: { ...previous[tab], ...patch } }));
  };

  const wantsLive = usesLive(draft.text);
  const wantsLatest = usesLatest(draft.text);
  const messagesJson = JSON.stringify(draft.messages);
  const filtersJson = draft.kind === 'event' ? JSON.stringify({ types: draft.events, minKicks: draft.minKicks }) : '';

  useEffect(() => {
    if (!live.current) {
      live.current = createLiveValues((values, state, details) => {
        setPreview({ values, state, details });
      });
    }
    const subscription = live.current;
    const validFilters = draft.kind !== 'event' || (draft.events.length > 0 && (!draft.events.includes('kicks') || draft.minKicks >= 1));
    if (!channel || !wantsLive || !validFilters) {
      subscription.set('', false);
      lastPreviewChannel.current = channel || null;
      return;
    }
    const filters = draft.kind === 'event' ? { types: draft.events, minKicks: draft.minKicks } : undefined;
    const start = (): void => subscription.set(channel, true, wantsLatest, draft.messages, filters);
    if (lastPreviewChannel.current === channel) {
      start();
      return;
    }
    lastPreviewChannel.current = channel;
    setPreview(previous => ({ ...previous, state: 'loading' }));
    const timer = setTimeout(start, 400);
    return () => clearTimeout(timer);
  }, [channel, wantsLive, wantsLatest, messagesJson, filtersJson]);

  const status = ((): string => {
    if (!wantsLive || session === null) return '';
    if (!isChannelSlug(channel)) return 'Log in with Kick to see live values.';
    if (preview.state === 'loading') return 'Loading live values…';
    if (preview.state === 'unconnected') return 'Channel not connected. Its owner must connect it with Kick.';
    if (preview.state === 'error') return 'Live values are unavailable. Retrying…';
    if (preview.state === 'stale' || preview.state === 'partial') {
      if (preview.details.stale.some(token => draft.text.includes(token))) return 'Showing recent values (up to 60 seconds old).';
      if (preview.details.unavailable.some(token => draft.text.includes(token))) return 'Some live values are unavailable. Retrying…';
    }
    return '';
  })();

  const url = widgetUrl(draft, channel);
  const urlHint = url
    ? ''
    : !isHexColor(draft.color)
      ? 'Enter a valid text color.'
      : draft.background !== 'none' && draft.backgroundColor && !isHexColor(draft.backgroundColor)
        ? 'Enter a valid background color.'
        : draft.kind === 'event' && draft.events.length === 0
          ? 'Select at least one event type.'
          : draft.kind === 'event' && draft.events.includes('kicks') && draft.minKicks < 1
            ? 'Enter a Kicks minimum of 1 or more.'
            : usesLive(draft.text) && session === null
              ? 'Checking your Kick connection…'
              : usesLive(draft.text) && !isChannelSlug(channel)
                ? 'Log in with Kick to generate a live URL.'
                : 'Adjust the settings to generate a URL.';
  useEffect(() => {
    setCopied(false);
  }, [url]);
  const fontChoice = draft.font.startsWith('custom:') ? 'custom' : draft.font;
  const customFont = draft.font.startsWith('custom:') ? draft.font.slice(7) : '';
  const connectHref = `/auth/connect?color=${encodeURIComponent(isHexColor(draft.color) ? draft.color : '39ff14')}`;

  const toggleEventType = (type: EventType, checked: boolean): void => {
    const selected = checked ? [...draft.events, type] : draft.events.filter(value => value !== type);
    update({ events: EVENT_TYPES.filter(value => selected.includes(value)) });
  };

  const insertToken = (token: string): void => {
    const element = textarea.current;
    if (!element) return;
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    const next = element.value.slice(0, start) + token + element.value.slice(end);
    if (next.length > element.maxLength) {
      notify('Widget text is too long.', true);
      return;
    }
    element.value = next;
    element.focus();
    update({ text: next });
  };

  const copy = async (): Promise<void> => {
    if (!url) return;
    setRecent(saveRecent(url));
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1600);
      notify('URL copied.');
    } catch {
      urlOutput.current?.select();
      notify('Clipboard unavailable. Copy the selected URL above.', true);
    }
  };

  const loadWidget = (value = existingUrl.trim()): void => {
    const parsed = validateWidgetUrl(value);
    if (!parsed) {
      notify('Enter a valid widget URL from this site.', true);
      return;
    }
    const settings = parseWidgetSettings(parsed.searchParams);
    const kind = settings.kind === 'event' || parsed.searchParams.has('event') || usesLatest(settings.text) ? 'event' : 'text';
    const loaded: WidgetSettings = { ...settings, kind, text: kind === 'event' ? EVENT_TEXT : settings.text };
    if (usesLive(loaded.text)) {
      if (!isChannelSlug(settings.channel)) {
        notify('This widget URL has no valid Kick channel.', true);
        return;
      }
      if (!isChannelSlug(channel)) {
        notify('Log in to the widget’s Kick channel before loading it.', true);
        return;
      }
      if (settings.channel.toLowerCase() !== channel.toLowerCase()) {
        notify('This widget belongs to another Kick channel. Reconnect that account first.', true);
        return;
      }
    }
    setDrafts(previous => ({ ...previous, [kind]: loaded }));
    setTab(kind);
    setRecent(saveRecent(parsed.toString()));
    notify('Widget loaded. After editing, copy the new URL into OBS.');
  };

  return (
    <main>
      <header class="page-header">
        <h1>KickWidgets</h1>
        <div class="header-actions">
          <a
            class="icon-button"
            href="https://github.com/elempius/kickwidgets"
            aria-label="KickWidgets on GitHub"
            title="KickWidgets on GitHub"
            target="_blank"
            rel="noreferrer"
          >
            <GitHubMark />
          </a>
          <AccountControls
            channel={session?.channel ?? null}
            loading={session === null}
            connectHref={connectHref}
            onConnect={() => saveBeforeConnect(draft)}
          />
        </div>
      </header>
      <p class="page-intro">
        Create an animated text widget or a latest-event widget. Add live values where they apply, then copy its URL into an OBS Browser
        Source.
      </p>

      <details class="import-widget">
        <summary>Edit an existing widget</summary>
        <label for="existing-url">Existing OBS Browser Source URL</label>
        <div class="url-row">
          <input
            id="existing-url"
            type="url"
            maxLength={2048}
            placeholder="https://…/overlay?…"
            autocomplete="off"
            spellcheck={false}
            value={existingUrl}
            onInput={event => setExistingUrl(event.currentTarget.value)}
          />
          <button
            id="load-widget"
            class="icon-button"
            type="button"
            aria-label="Load widget"
            title="Load widget"
            onClick={() => loadWidget()}
          >
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      </details>

      <div class="tabs" role="tablist" aria-label="Widget type">
        <button class="tab" id="tab-text" type="button" role="tab" aria-selected={tab === 'text'} onClick={() => setTab('text')}>
          Text
        </button>
        <button class="tab" id="tab-event" type="button" role="tab" aria-selected={tab === 'event'} onClick={() => setTab('event')}>
          Latest event
        </button>
      </div>

      <div class="builder-grid">
        <section class="controls" aria-label="Widget settings">
          {tab === 'text' && (
            <>
              <label for="text">
                Widget text
                <textarea
                  id="text"
                  ref={textarea}
                  maxLength={120}
                  rows={2}
                  spellcheck={false}
                  value={draft.text}
                  onInput={event => update({ text: event.currentTarget.value })}
                />
              </label>

              <fieldset class="tokens" aria-label="Insert subscription value">
                {TOKEN_BUTTONS.map(([token, label]) => (
                  <button class="token" type="button" onClick={() => insertToken(token)}>
                    {label}
                  </button>
                ))}
              </fieldset>
              {usesCounts(draft.text) && (
                <p class="hint">Counts start when the channel is connected. Today uses this computer's time zone.</p>
              )}
            </>
          )}

          <label for="effect">
            Text effect
            <select id="effect" value={draft.effect} onChange={event => update({ effect: event.currentTarget.value as Effect })}>
              {EFFECTS.map(effect => (
                <option value={effect}>{effectLabel(effect)}</option>
              ))}
            </select>
          </label>

          <label for="font">
            Font
            <select
              id="font"
              value={fontChoice}
              onChange={event => {
                const value = event.currentTarget.value;
                if (value === 'custom') update({ font: draft.font.startsWith('custom:') ? draft.font : 'custom:' });
                else update({ font: value });
              }}
            >
              <option value="grotesk">Space Grotesk</option>
              <option value="system">System</option>
              <option value="serif">Serif</option>
              <option value="mono">Monospace</option>
              <option value="custom">Custom…</option>
            </select>
          </label>

          <label for="custom-font" id="custom-font-row" hidden={fontChoice !== 'custom'}>
            Custom font family
            <input
              id="custom-font"
              maxLength={120}
              placeholder="Bebas Neue, sans-serif"
              autocomplete="off"
              spellcheck={false}
              value={customFont}
              onInput={event => update({ font: `custom:${event.currentTarget.value}` })}
            />
          </label>

          <label for="speed">
            <span class="speed-heading">
              Text animation speed{' '}
              <output id="speed-value" for="speed">
                {draft.speed}×
              </output>
            </span>
            <input
              id="speed"
              type="range"
              min="0.5"
              max="2"
              step="0.25"
              value={String(draft.speed)}
              aria-valuetext={draft.speed === 1 ? 'Normal speed' : `${draft.speed} times speed`}
              onInput={event => update({ speed: Number(event.currentTarget.value) as Speed })}
            />
          </label>

          {tab === 'text' && (
            <fieldset class="option-grid">
              <legend>Options</legend>
              <label class="option">
                <input
                  id="small-first"
                  type="checkbox"
                  checked={draft.smallFirst}
                  onInput={event => update({ smallFirst: event.currentTarget.checked })}
                />
                Small first line
              </label>
              <label class="option">
                <input id="bump" type="checkbox" checked={draft.bump} onInput={event => update({ bump: event.currentTarget.checked })} />
                Bump when a count increases
              </label>
            </fieldset>
          )}

          {tab === 'event' && (
            <fieldset class="messages">
              <legend>Event wording</legend>
              <p class="hint">
                Use <code>{'{name}'}</code>, <code>{'{amount}'}</code>, and <code>{'{months}'}</code>. Leave blank for the English default.
              </p>
              {MESSAGE_FIELDS.map(([key, label, placeholder]) => (
                <label for={`${key}-msg`}>
                  {label}
                  <input
                    id={`${key}-msg`}
                    maxLength={120}
                    placeholder={placeholder}
                    autocomplete="off"
                    spellcheck={false}
                    value={draft.messages[key]}
                    onInput={event => update({ messages: { ...draft.messages, [key]: event.currentTarget.value } })}
                  />
                </label>
              ))}
            </fieldset>
          )}

          {tab === 'event' && (
            <>
              <fieldset class="option-grid">
                <legend>Show events for</legend>
                {EVENT_TYPES.map(type => (
                  <label class="option">
                    <input
                      type="checkbox"
                      checked={draft.events.includes(type)}
                      onInput={event => toggleEventType(type, event.currentTarget.checked)}
                    />
                    {EVENT_LABELS[type]}
                  </label>
                ))}
              </fieldset>
              {draft.events.includes('kicks') && (
                <label for="kicks-min">
                  Minimum Kicks gift
                  <input
                    id="kicks-min"
                    type="number"
                    min="1"
                    max="1000000"
                    step="1"
                    inputMode="numeric"
                    value={draft.minKicks || ''}
                    onInput={event => {
                      const value = Number(event.currentTarget.value);
                      update({ minKicks: Number.isSafeInteger(value) && value >= 1 ? value : 0 });
                    }}
                  />
                </label>
              )}
            </>
          )}

          <ColorField prefix="" label="Text color" value={draft.color} onChange={color => update({ color })} />

          <label for="background">
            Background
            <select
              id="background"
              value={draft.background}
              onChange={event => update({ background: event.currentTarget.value as Background })}
            >
              {BACKGROUNDS.map(background => (
                <option value={background}>
                  {{ none: 'None', brush: 'Brush stroke', panel: 'Angled panel', ink: 'Ink splatter' }[background]}
                </option>
              ))}
            </select>
          </label>

          <div id="background-settings" class="background-settings" hidden={draft.background === 'none'}>
            <label class="checkbox">
              <input
                id="animate-background"
                type="checkbox"
                checked={draft.animateBackground}
                onInput={event => update({ animateBackground: event.currentTarget.checked })}
              />
              Animate background
            </label>
            <ColorField
              prefix="bg-"
              label="Background color"
              value={draft.backgroundColor}
              onChange={color => update({ backgroundColor: color })}
            />
            <p class="hint">Leave the hex field empty to match the text color.</p>
          </div>
        </section>

        <aside class="sidebar" aria-label="Preview and URL">
          <article class="preview-panel">
            <div class="preview-header">
              <h2>Preview</h2>
              <fieldset class="preview-backdrop" aria-label="Preview background">
                {PREVIEW_BACKDROPS.map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    title={label}
                    aria-pressed={previewBackdrop === value}
                    onClick={() => setPreviewBackdrop(value)}
                  >
                    <Icon size={15} aria-hidden="true" />
                  </button>
                ))}
              </fieldset>
            </div>
            <div class="preview-shell" data-preview={previewBackdrop}>
              <WidgetPreview
                draft={draft}
                values={preview.values}
                stage={stage}
                eventKey={
                  preview.details.latest
                    ? `${preview.details.latest.at}:${preview.details.latest.type}:${preview.details.latest.name}`
                    : null
                }
              />
            </div>
            <p id="preview-status" class="hint" role="status" hidden={!status}>
              {status}
            </p>
          </article>

          <label for="url">OBS Browser Source URL</label>
          <div class="url-row">
            <input
              id="url"
              ref={urlOutput}
              readonly
              value={url}
              placeholder="Your widget URL appears here"
              aria-describedby={urlHint ? 'url-hint' : undefined}
            />
            <button
              class="icon-button"
              id="copy"
              type="button"
              disabled={!url}
              aria-label={copied ? 'Copied' : 'Copy URL'}
              title={copied ? 'Copied' : 'Copy URL'}
              onClick={() => void copy()}
            >
              {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
            </button>
            {url ? (
              <a class="icon-button" href={url} target="_blank" rel="noreferrer" aria-label="Open preview" title="Open preview">
                <ExternalLink size={18} aria-hidden="true" />
              </a>
            ) : null}
          </div>
          <p id="url-hint" class="hint" hidden={!urlHint}>
            {urlHint}
          </p>
          <section id="recent-widgets" class="recent-widgets" hidden={!recent.length}>
            <h3>Recent widgets</h3>
            <ul id="recent-list">
              {recent.map(item => (
                <li>
                  <button class="recent-widget" type="button" title="Load this widget" onClick={() => loadWidget(item)}>
                    {recentLabel(item)}
                  </button>
                </li>
              ))}
            </ul>
            <button
              id="clear-recent"
              class="link"
              type="button"
              onClick={() => {
                clearRecent();
                setRecent([]);
              }}
            >
              Clear recent widgets
            </button>
          </section>
        </aside>
      </div>

      <Faq kind={tab} />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </main>
  );
}

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function AccountControls({
  channel,
  loading,
  connectHref,
  onConnect,
}: {
  channel: string | null;
  loading: boolean;
  connectHref: string;
  onConnect(): void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);

  useEffect(() => {
    if (!channel) return;
    let cancelled = false;
    fetch('/api/avatar')
      .then(response => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        if (cancelled) return;
        const value = data && typeof data === 'object' ? (data as { url?: unknown }).url : null;
        if (typeof value === 'string' && value) setPhoto(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [channel]);

  if (loading) return <div class="account-controls" />;
  if (!channel) {
    return (
      <div class="account-controls">
        <a id="connect" class="action login" href={connectHref} onClick={onConnect}>
          Log in with Kick
        </a>
      </div>
    );
  }
  return (
    <div class="account-controls">
      <span class="account-avatar" role="img" title={`Last connected: ${channel}`} aria-label={`Last connected channel: ${channel}`}>
        <span id="account-initial" aria-hidden="true" hidden={showPhoto}>
          {channel[0]?.toUpperCase()}
        </span>
        {photo ? (
          <img
            id="account-photo"
            alt=""
            src={photo}
            referrerpolicy="no-referrer"
            hidden={!showPhoto}
            onLoad={() => setShowPhoto(true)}
            onError={() => setShowPhoto(false)}
          />
        ) : null}
      </span>
      <a
        id="connect"
        class="reconnect"
        href={connectHref}
        aria-label="Reconnect Kick channel"
        title="Reconnect Kick channel"
        onClick={onConnect}
      >
        <span class="visually-hidden">Reconnect Kick channel</span>
        <RotateCw size={18} aria-hidden="true" />
      </a>
    </div>
  );
}
