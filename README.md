# KickWidgets

Animated text widgets for Kick streams. Add your own text, include live subscription counts, and use the result as a transparent OBS Browser Source.

**[Open the builder](https://kickwidgets.elempius.workers.dev/)**

## Features

- Live subscription counts and preview
- Text effects with adjustable speed and color
- Font presets, plus any font family installed on the OBS computer
- Bump animation when a shown count increases (opt-in; preview it with the play icon)
- Optional animated or static backgrounds with their own color
- Shareable URLs for OBS Browser Sources
- Reduced-motion support

## Get started

1. Open the [builder](https://kickwidgets.elempius.workers.dev/) and log in with Kick if you want subscription values. Plain text doesn't require a login.
2. Write your text and choose an effect, colors, and an optional background. Press Enter to stack lines, for example a label above a number, then enable **Small first line** to shrink the label. Custom fonts must already be installed on the computer running OBS.
3. Copy the generated URL into a **Browser Source** in OBS. Adjust the source dimensions to fit.

Create a separate URL for each text element. To edit one later, open **Edit an existing widget** in the builder and paste its OBS URL, or pick it from **Recent widgets** (saved only in that browser). For subscription widgets, connect the same Kick channel first. After changing settings, copy the new URL into OBS.

Widget URLs contain your text and settings, so don't put secrets in them.

## Subscription values

Use these placeholders anywhere in your text:

| Placeholder | Shows |
| --- | --- |
| `<subs_total>` | Active subscribers, including gifted subscriptions, as reported by Kick. |
| `<subs_today>` | New subscriptions, renewals, and individual gifts received today. |
| `<subs_stream>` | The same events received during the current stream. |
| `<last_event>` | A ready-made sentence for the latest subscription or Kicks event, for example `Alice gifted 2 subs`. |
| `<last_name>` | Username from the latest event. |
| `<last_amount>` | Subscriptions or Kicks from the latest event, or `—` for other events. |
| `<last_months>` | Renewal length in months, or `—` for other events. |

Use the **Latest event** tab to show one event type on its own widget: new subscriber, renewal, gifted subs, or Kicks gift. Its text is editable like any other widget; the default uses the fields above, for example `<last_name> gifted <last_amount> subs`. Add one Browser Source per type to show a gift and a subscription side by side. The **Text** tab keeps the counts. Compose the wording yourself to translate it, for example `<last_name> regaló <last_amount> subs`.

You can also edit the ready-made `<last_event>` sentence under **Last event wording**. Each field accepts `{name}`, `{amount}`, and `{months}`; blank uses the English default, for example `{name} regaló {amount} subs`. Plural wording is literal — use `{amount} sub(s)` if you want to avoid picking one form.

For example: `Subs: <subs_total> · This stream: <subs_stream>`

Counts are shown with thousands separators, such as `1,234`. The preview shows live values for your connected channel. Today uses the browser or OBS computer's time zone; the stream count shows `Offline` when Kick reports the channel is offline. A dash (`—`) means a value is unavailable. During a brief failure, recent values may remain visible for up to 60 seconds and are marked **Stale**.

Daily and stream counts start when the channel is connected. Events missed before connection or during an outage can't be reconstructed. Kick's active total may lag or differ from its dashboard.

## Development and deployment

KickWidgets runs on Cloudflare Workers, D1, and Durable Objects. Node.js **22.12 or newer** is required for Wrangler.

```bash
npm test
```

See the [deployment guide](docs/deployment.md) for local development, self-hosting, and GitHub Actions setup.

## Data

The service stores connected channel IDs, slugs and connection times, plus subscription event IDs, timestamps, and quantities. Existing connections must be reconnected once to start receiving Kicks gift events. The most recent event of each type, including its public Kick username, is kept only in that channel's Durable Object and removed after 24 hours; older names are not stored. Kick user access and refresh tokens are never stored. Other records remain until the service operator deletes them. Recent counts are cached in browser storage for up to 60 seconds during failures; the last event is never cached.
