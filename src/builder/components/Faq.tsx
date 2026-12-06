import type { WidgetKind } from '../../shared/types';

export function Faq({ kind }: { kind: WidgetKind }) {
  const text = kind === 'text';
  return (
    <section class="faq" aria-labelledby="faq-heading">
      <h2 id="faq-heading">{text ? 'Text widget FAQ' : 'Latest event FAQ'}</h2>
      <details>
        <summary>How do I add this to OBS?</summary>
        <p>
          {text ? 'Choose your text, effect and color' : 'Choose an effect and color'}, then copy the generated URL. In OBS, add a Browser
          Source and paste the URL. Create another URL and source for each separate widget. Copied URLs are saved under Recent widgets in
          this browser.
        </p>
      </details>
      {text ? (
        <>
          <details>
            <summary>What do the subscription values mean?</summary>
            <p>
              <code>{'<subs_total>'}</code> is active subscribers. <code>{'<subs_today>'}</code> counts new subscriptions, renewals and
              gifts today, using the OBS computer's time zone. <code>{'<subs_stream>'}</code> counts those received during the current
              stream. Counts use thousands separators.
            </p>
          </details>
          <details>
            <summary>Why is a count missing or different from Kick?</summary>
            <p>
              Counts start when the channel is connected, so earlier events can't be recovered. Today follows the OBS computer's clock. A
              dash means the value is unavailable or the channel isn't connected. A stale marker means a recent value is being shown
              temporarily during a failure. Kick controls the active count provided by its API.
            </p>
          </details>
          <details>
            <summary>How do I stack lines or change the font?</summary>
            <p>
              Press Enter in the text field to stack lines, then enable <b>Small first line</b> to shrink the label. Choose a font preset,
              or a custom family installed on the OBS computer. A bump animation plays automatically when a shown count increases.
            </p>
          </details>
          <details>
            <summary>Why do counts need a Kick login?</summary>
            <p>
              Sign in to Kick as the channel owner, then select Log in with Kick and approve access. The profile photo represents the last
              channel connected in this browser, not necessarily your current Kick login. Use the reconnect button beside it if needed.
              Plain text without count placeholders needs no login.
            </p>
          </details>
          <details>
            <summary>Can I show more than one text?</summary>
            <p>
              Each URL represents one text element with one effect. Create a separate URL and Browser Source for every additional text
              element.
            </p>
          </details>
        </>
      ) : (
        <>
          <details>
            <summary>How does the Latest event widget work?</summary>
            <p>
              It shows the newest event matching the types selected under <b>Show events for</b>: new subscription, renewal, gifted subs, or
              Kicks gift. Each URL can use different filters. When a new event arrives, the previous message burns away to reveal it. Kicks
              gifts below the widget's <b>Minimum Kicks gift</b> are ignored.
            </p>
          </details>
          <details>
            <summary>Can I change the wording or language?</summary>
            <p>
              Yes. Edit the templates under Event wording using <code>{'{name}'}</code>, <code>{'{amount}'}</code> and{' '}
              <code>{'{months}'}</code>. Blank wording uses the English default, so you can translate each event type. Plural wording is
              literal, so use <code>{'{amount} sub(s)'}</code> if you want to avoid choosing a form.
            </p>
          </details>
          <details>
            <summary>Why is an event missing?</summary>
            <p>
              A dash means no matching event has arrived yet, or the channel isn't connected. Events received before connecting or during an
              outage can't be recovered. The widget shows one event at a time, from the last 24 hours.
            </p>
          </details>
          <details>
            <summary>Why didn't it update or burn?</summary>
            <p>
              Reload the Browser Source after changing settings. The widget only reacts to the newest event matching its filters, so a later
              gift or resub can replace an earlier one. Check <b>Show events for</b>, the Kicks minimum, and that the same channel is
              connected in the builder.
            </p>
          </details>
          <details>
            <summary>How do I connect the right channel?</summary>
            <p>
              Sign in to Kick as the channel owner, then select Log in with Kick and approve access. The profile photo represents the last
              channel connected in this browser, not necessarily your current Kick login. Use the reconnect button beside it to connect
              again.
            </p>
          </details>
          <details>
            <summary>Can I show only gifts or only resubs?</summary>
            <p>
              Yes. Use <b>Show events for</b> to select the event types for that URL. Create another URL and Browser Source if you want a
              different selection.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
