import { useEffect, useRef, useState } from 'preact/hooks';
import { createLiveValues, type LiveDetails, type LiveState, type LiveSubscription } from '../browser/live-values';
import { applyTheme, bumpWidget } from '../browser/render-widget';
import { isChannelSlug, isHexColor, parseWidgetSettings } from '../shared/settings';
import { emptyValues, usesLatest, usesLive, type LiveValues } from '../shared/tokens';
import {
  BACKGROUNDS,
  EFFECTS,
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

  useEffect(() => {
    if (!live.current) {
      live.current = createLiveValues((values, state, details) => {
        setPreview({ values, state, details });
      });
    }
    const subscription = live.current;
    if (!channel || !wantsLive) {
      subscription.set('', false);
      lastPreviewChannel.current = channel || null;
      return;
    }
    const start = (): void => subscription.set(channel, true, wantsLatest, draft.messages);
    if (lastPreviewChannel.current === channel) {
      start();
      return;
    }
    lastPreviewChannel.current = channel;
    setPreview(previous => ({ ...previous, state: 'loading' }));
    const timer = setTimeout(start, 400);
    return () => clearTimeout(timer);
  }, [channel, wantsLive, wantsLatest, messagesJson]);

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
        <AccountControls
          channel={session?.channel ?? null}
          loading={session === null}
          connectHref={connectHref}
          onConnect={() => saveBeforeConnect(draft)}
        />
      </header>
      <p class="page-intro">
        Create an animated text widget or a latest-event widget. Add live values where they apply, then copy its URL into an OBS Browser
        Source.
      </p>

      <details class="import-widget">
        <summary>Edit an existing widget</summary>
        <label for="existing-url">
          Existing OBS Browser Source URL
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
        </label>
        <button id="load-widget" class="action" type="button" onClick={() => loadWidget()}>
          Load widget
        </button>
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
                  <button class="action" type="button" onClick={() => insertToken(token)}>
                    {label}
                  </button>
                ))}
              </fieldset>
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
              <div class="preview-controls">
                {tab === 'text' && (
                  <button
                    id="preview-bump"
                    class="bump-preview"
                    type="button"
                    aria-label="Preview bump"
                    title="Preview bump"
                    onClick={() => {
                      if (stage.current) bumpWidget(stage.current);
                    }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M8 5v14l11-7z" fill="currentColor" />
                    </svg>
                  </button>
                )}
                <fieldset class="preview-backdrop" aria-label="Preview background">
                  {(['dark', 'light', 'checker'] as const).map(value => (
                    <button type="button" aria-pressed={previewBackdrop === value} onClick={() => setPreviewBackdrop(value)}>
                      {value === 'checker' ? 'Checker' : value[0].toUpperCase() + value.slice(1)}
                    </button>
                  ))}
                </fieldset>
              </div>
            </div>
            <div class="preview-shell" data-preview={previewBackdrop}>
              <WidgetPreview
                draft={draft}
                values={preview.values}
                stage={stage}
                eventKey={preview.details.latest ? `${preview.details.latest.at}:${preview.details.latest.type}` : null}
              />
            </div>
            <p id="preview-status" class="hint" role="status" hidden={!status}>
              {status}
            </p>
          </article>

          <label for="url">
            OBS Browser Source URL
            <input
              id="url"
              ref={urlOutput}
              readonly
              value={url}
              placeholder="Your widget URL appears here"
              aria-describedby={urlHint ? 'url-hint' : undefined}
            />
          </label>
          <p id="url-hint" class="hint" hidden={!urlHint}>
            {urlHint}
          </p>
          <div class="actions">
            <button class="action" id="copy" type="button" disabled={!url} onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy URL'}
            </button>
            {url ? (
              <a class="action" href={url} target="_blank" rel="noreferrer">
                Open preview
              </a>
            ) : null}
          </div>
          {url ? (
            <p class="hint">
              {tab === 'event'
                ? 'The event widget shows the latest subscription or Kicks gift for its channel; each new event replaces the previous one.'
                : 'Log in with Kick to use subscription values. Today means the calendar day on your OBS computer. Counts start when the channel is connected.'}
            </p>
          ) : null}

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
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 11a8 8 0 0 0-14-5L4 8m0-4v4h4M4 13a8 8 0 0 0 14 5l2-2m0 4v-4h-4" />
        </svg>
      </a>
    </div>
  );
}
