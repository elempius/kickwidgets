import type { WidgetKind } from '../../shared/types';

export function Faq({ kind }: { kind: WidgetKind }) {
  return (
    <section class="faq" aria-labelledby="faq-heading">
      <h2 id="faq-heading">Frequently asked questions</h2>
      <details>
        <summary>How do I add this to OBS?</summary>
        <p>
          {kind === 'event' ? 'Choose an effect and color' : 'Choose your text, effect and color'}, then copy the generated URL. In OBS, add
          a Browser Source and paste the URL. Create another URL and source for each separate widget. Copied URLs are saved under Recent
          widgets in this browser.
        </p>
      </details>
      <details>
        <summary>How do I connect the right channel?</summary>
        <p>
          Sign in to Kick as the channel owner, then select Log in with Kick and approve access. The profile photo represents the last
          channel connected in this browser, not necessarily your current Kick login. Use the reconnect button beside it to connect again.
          If the wrong channel appears, sign out of Kick, sign in to the correct account, and connect again.{' '}
          {kind === 'event'
            ? 'The Latest event widget needs a connected channel.'
            : 'Text widgets containing counts or event values do too.'}
        </p>
      </details>
      {kind === 'text' && (
        <details>
          <summary>What do the subscription values mean?</summary>
          <p>
            <code>{'<subs_total>'}</code> is active subscribers. <code>{'<subs_today>'}</code> counts new subscriptions, renewals and gifts
            today, using the OBS computer's time zone. <code>{'<subs_stream>'}</code> counts those received during the current stream.
            Counts use thousands separators.
          </p>
        </details>
      )}
      {kind === 'event' && (
        <details>
          <summary>How do I show the last subscriber or gift?</summary>
          <p>
            The Latest event widget is one per channel. It shows the latest new subscription, renewal, gifted subs, or Kicks gift. When a
            new event arrives, the previous message burns away to reveal the new one. Set the wording per event type under{' '}
            <b>Event wording</b>. Kicks gifts are not added to subscriber counts. Existing connections must reconnect once before Kick sends
            Kicks gift events.
          </p>
        </details>
      )}
      {kind === 'event' && (
        <details>
          <summary>Can I change the wording or language?</summary>
          <p>
            Yes. Edit the templates under Event wording using <code>{'{name}'}</code>, <code>{'{amount}'}</code> and{' '}
            <code>{'{months}'}</code>. Blank wording uses the English default, so you can translate each event type.
          </p>
        </details>
      )}
      <details>
        <summary>Why is a value missing or different from Kick?</summary>
        {kind === 'event' ? (
          <p>
            The widget shows the most recent subscription, renewal, or Kicks gift received since the channel connected. A dash means no
            event has arrived yet or the channel isn't connected. Events missed before connecting or during an outage can't be recovered.
            Kick controls what it sends.
          </p>
        ) : (
          <p>
            The preview shows live values for a connected channel. Daily and stream counts only include events received after connecting;
            earlier events cannot be recovered. A dash means the value is unavailable, the channel isn't connected, or a request failed. A
            stale indicator means a recent value is being shown temporarily. Kick controls the active count provided by its API.
          </p>
        )}
      </details>
      {kind === 'text' && (
        <details>
          <summary>Can I change the font or stack lines?</summary>
          <p>
            Choose a font preset or a custom family installed on the OBS computer. Press Enter in the text field to stack lines, then enable
            Small first line to shrink the label. A bump animation can play when a shown count increases.
          </p>
        </details>
      )}
      <details>
        <summary>Can I use more than one effect or text?</summary>
        <p>
          {kind === 'event'
            ? 'Each URL represents the event widget with one effect. The widget is one per channel, so another source using it shows the same current event.'
            : 'Each URL represents one text element with one effect. Create and add separate Browser Sources for additional text elements.'}
        </p>
      </details>
    </section>
  );
}
