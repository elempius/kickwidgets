import { useEffect, useRef } from 'preact/hooks';
import { bumpWidget, burnOldText, mountWidget, renderWidget, revealNewText } from '../../browser/render-widget';
import { COUNT_TOKENS, replaceTokens, type LiveValues } from '../../shared/tokens';
import type { WidgetSettings } from '../../shared/types';

interface Props {
  draft: WidgetSettings;
  values: LiveValues;
  stage: { current: HTMLDivElement | null };
  eventKey: string | null;
}

export function WidgetPreview({ draft, values, stage, eventKey }: Props) {
  const previous = useRef<LiveValues | null>(null);
  const previousEvent = useRef<string | null>(null);

  useEffect(() => {
    if (stage.current) mountWidget(stage.current);
  }, []);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const firstEvent = draft.kind === 'event' && previousEvent.current === null && eventKey !== null;
    if (draft.kind === 'event' && previousEvent.current !== null && eventKey !== null && eventKey !== previousEvent.current) {
      burnOldText(element);
    }
    previousEvent.current = eventKey;
    renderWidget(element, replaceTokens(draft.text, values), draft);
    if (firstEvent) revealNewText(element);
    const increased =
      previous.current !== null &&
      COUNT_TOKENS.some(
        token =>
          draft.text.includes(token) &&
          typeof values[token] === 'number' &&
          typeof previous.current![token] === 'number' &&
          values[token] > previous.current![token],
      );
    if (draft.bump && increased) bumpWidget(element);
    previous.current = { ...values };
  }, [draft, values, eventKey]);

  return <div class="stage" role="img" ref={stage} />;
}
