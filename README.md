# KickWidgets

Animated widgets for Kick streams. Add your own text with live subscription counts, or show the latest subscription or Kicks gift, and use the result as a transparent OBS Browser Source.

**[Open the builder](https://kickwidgets.elempius.workers.dev/)**

## Features

- Separate text and latest-event widgets
- Live subscription counts and preview
- Text effects with adjustable speed and color
- Font presets, plus any font family installed on the OBS computer
- Bump animation when a shown count increases (opt-in; preview it with the play icon)
- Optional animated or static backgrounds with their own color
- Shareable URLs for OBS Browser Sources
- Reduced-motion support

## Get started

1. Open the [builder](https://kickwidgets.elempius.workers.dev/) and choose **Text** or **Latest event**. Log in with Kick for subscription counts or an event widget; plain text doesn't require a login.
2. Write your text and choose an effect, colors, and an optional background. Press Enter to stack lines, for example a label above a number, then enable **Small first line** to shrink the label. Custom fonts must already be installed on the computer running OBS.
3. Copy the generated URL into a **Browser Source** in OBS. Adjust the source dimensions to fit.

Create a separate URL for each widget. To edit one later, open **Edit an existing widget** in the builder and paste its OBS URL, or pick it from **Recent widgets** (saved only in that browser). For subscription widgets, connect the same Kick channel first. After changing settings, copy the new URL into OBS.

Widget URLs contain your text and settings, so don't put secrets in them.

## Subscription values

Use these placeholders anywhere in your text:

| Placeholder     | Shows                                                                    |
| --------------- | ------------------------------------------------------------------------ |
| `<subs_total>`  | Active subscribers, including gifted subscriptions, as reported by Kick. |
| `<subs_today>`  | New subscriptions, renewals, and individual gifts received today.        |
| `<subs_stream>` | The same events received during the current stream.                      |

The **Latest event** widget is one per channel. It shows the latest new subscription, renewal, gifted subs, or Kicks gift. Kicks gifts below 100 are ignored. When a new event arrives, the previous message burns away to reveal the new one. Its wording is set per event type under **Event wording**; each field accepts `{name}`, `{amount}`, and `{months}`. Blank uses the English default, for example `{name} regaló {amount} subs`. Plural wording is literal — use `{amount} sub(s)` if you want to avoid picking one form.

Text and event widgets are independent: their text, settings, and URLs don't affect each other. Older URLs that use `<last_event>`, `<last_name>`, `<last_amount>`, or `<last_months>` still render, but the builder no longer offers those placeholders.

For example: `Subs: <subs_total> · This stream: <subs_stream>`

Counts are shown with thousands separators, such as `1,234`. The preview shows live values for your connected channel. Today uses the browser or OBS computer's time zone; the stream count shows `Offline` when Kick reports the channel is offline. A dash (`—`) means a value is unavailable. During a brief failure, recent values may remain visible for up to 60 seconds and are marked **Stale**.

Daily and stream counts start when the channel is connected. Events missed before connection or during an outage can't be reconstructed. Kick's active total may lag or differ from its dashboard.

## Development and deployment

KickWidgets is TypeScript throughout: a Preact builder, a dependency-free overlay, and the Worker itself. Vite builds the Worker and both browser entries; Cloudflare's Vite plugin runs the local Workers runtime. Node.js **22.12 or newer** is required for Wrangler.

```bash
npm install
npm run dev    # local Worker, D1 and Durable Object bindings
npm test       # Vitest
npm run lint   # Biome
npm run format # apply Biome formatting
npm run check  # format check, lint, type checks and tests
npm run deploy # Vite build, then wrangler deploy
```

See the [deployment guide](docs/deployment.md) for self-hosting and GitHub Actions setup.

## Data

The service stores connected channel IDs, slugs and connection times, plus subscription event IDs, timestamps, and quantities. Existing connections must be reconnected once to start receiving Kicks gift events. The most recent event of each type, including its public Kick username, is kept only in that channel's Durable Object and removed after 24 hours; older names are not stored. Kick user access and refresh tokens are never stored. Other records remain until the service operator deletes them. Recent counts are cached in browser storage for up to 60 seconds during failures; the last event is never cached.
