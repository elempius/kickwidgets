import '../overlay/styles.css';
import { createLiveValues } from '../browser/live-values';
import { applyTheme, bumpWidget, burnOldText, mountWidget, renderWidget, revealNewText } from '../browser/render-widget';
import { parseWidgetSettings } from '../shared/settings';
import { EVENT_TEXT } from '../shared/types';
import { COUNT_TOKENS, emptyValues, replaceTokens, usesLatest, usesLive, type LiveValues } from '../shared/tokens';

const settings = parseWidgetSettings(new URLSearchParams(location.search));
const text = settings.kind === 'event' ? EVENT_TEXT : settings.text;
const stage = document.querySelector<HTMLElement>('.stage')!;
const staleIndicator = document.querySelector<HTMLElement>('#stale-indicator')!;

applyTheme(settings);
mountWidget(stage);

let values = emptyValues();
let previous: LiveValues | null = null;
let lastEventKey: string | null = null;

function show(): void {
  renderWidget(stage, replaceTokens(text, values), settings);
  const increased =
    previous !== null &&
    COUNT_TOKENS.some(
      token =>
        text.includes(token) &&
        typeof values[token] === 'number' &&
        typeof previous![token] === 'number' &&
        values[token] > previous![token],
    );
  if (settings.bump && increased) bumpWidget(stage);
  previous = { ...values };
}

const live = createLiveValues((next, _state, details) => {
  values = next;
  staleIndicator.hidden = !details.stale.some(token => text.includes(token));
  const latest = details.latest;
  const eventKey = latest ? `${latest.at}:${latest.type}:${latest.name}` : null;
  const eventWidget = usesLatest(text);
  const firstEvent = eventWidget && lastEventKey === null && eventKey !== null;
  if (eventWidget && lastEventKey !== null && eventKey !== null && eventKey !== lastEventKey) {
    burnOldText(stage);
  }
  lastEventKey = eventKey;
  show();
  if (firstEvent) revealNewText(stage);
});

show();
const wantsLatest = usesLatest(text);
live.set(
  settings.channel,
  usesLive(text),
  wantsLatest,
  settings.messages,
  wantsLatest ? { types: settings.events, minKicks: settings.minKicks } : undefined,
);
