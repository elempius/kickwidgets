# KickWidgets

Animated widgets for Kick streams, made for OBS Browser Sources. Use free text with live subscription counts, or show the latest subscriber, resub, gifted sub, or Kicks gift.

**[Open the builder](https://kickwidgets.elempius.workers.dev/)**

## Widgets

- **Text** — your own text with live subscription counts. Plain text needs no login.
- **Latest event** — shows the newest subscription or Kicks event. Choose which event types it watches and its own Kicks minimum (default 100); each new event burns the previous message away.

Both support effects, fonts, colors, optional animated backgrounds, and reduced motion.

## Use it

1. Open the [builder](https://kickwidgets.elempius.workers.dev/) and choose **Text** or **Latest event**. Log in with Kick for live values.
2. Write your text, or set the wording for each event type. Choose an effect, colors, and an optional background.
3. Copy the URL into an OBS **Browser Source** and size the source to fit.

Press Enter in the text field to stack lines, then enable **Small first line** to shrink the label. Custom fonts must already be installed on the computer running OBS.

Each widget has its own URL. To edit one later, use **Edit an existing widget** or **Recent widgets** in the builder, then copy the updated URL into OBS. Widget URLs contain your text and settings, so don't put secrets in them.

## Text placeholders

| Placeholder     | Shows                                                                    |
| --------------- | ------------------------------------------------------------------------ |
| `<subs_total>`  | Active subscribers, including gifted subscriptions, as reported by Kick. |
| `<subs_today>`  | New subscriptions, renewals, and individual gifts received today.        |
| `<subs_stream>` | The same events received during the current stream.                      |

Example: `Subs: <subs_total> · This stream: <subs_stream>`

Counts use thousands separators (`1,234`). Today follows the OBS computer's time zone; the stream count shows `Offline` when Kick reports the channel as offline. A dash (`—`) means a value is unavailable. During a brief failure, recent counts stay visible for up to 60 seconds and are marked **Stale**.

Counts start when the channel is connected. Events missed before that, or during an outage, can't be recovered. Kick's active total may differ from its dashboard.

## Latest event wording

Set the sentence for each event type under **Event wording**. Each field accepts `{name}`, `{amount}`, and `{months}`; blank uses the English default. For example, `{name} regaló {amount} subs`. Plural wording is literal, so use `{amount} sub(s)` if you want to avoid choosing a form.

Under **Show events for**, choose which event types the widget watches. **Minimum Kicks gift** sets the Kicks threshold for that widget. Different event URLs can use different filters.

Text and event widgets are independent: their settings and URLs don't affect each other. Older URLs containing `<last_event>`, `<last_name>`, `<last_amount>`, or `<last_months>` still render, but the builder no longer offers those placeholders.

## Development

KickWidgets is TypeScript: a Preact builder, a dependency-free overlay, and a Cloudflare Worker. Vite handles the build and local Workers runtime. Node.js **22.12 or newer** is required.

```bash
npm install
npx wrangler@4 d1 execute kickwidgets --local --file=multichannel.sql
npm run dev    # local Worker, D1 and Durable Object bindings
npm test       # Vitest
npm run check  # format, lint, types and tests
npm run deploy # build, then wrangler deploy
```

### Self-hosting

Change the Worker name and D1 database ID in `wrangler.toml` for your own deployment, then create the database and schema:

```bash
npx wrangler@4 login
npx wrangler@4 d1 create kickwidgets
npx wrangler@4 d1 execute kickwidgets --remote --file=multichannel.sql
npm run deploy
```

In your [Kick developer app](https://kick.com/settings/developer), set the redirect URI to `https://<your-worker>/auth/callback` and the webhook URL to `https://<your-worker>/webhook`. Add the credentials as Worker secrets:

```bash
npx wrangler@4 secret put KICK_CLIENT_ID
npx wrangler@4 secret put KICK_CLIENT_SECRET
```

For GitHub Actions deploys, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets. The workflow runs `npm run check`, builds, and deploys on pushes to `main`.

## Data

The service stores connected channel IDs, slugs, and connection times; subscription event timestamps and quantities; and up to 50 recent events per channel, including public Kick usernames, used for up to 24 hours. Kick access tokens are never stored. Browser counts cache for up to 60 seconds during failures.
