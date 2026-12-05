# Deployment

KickWidgets runs on Cloudflare Workers, D1, and Durable Objects. You'll need a Cloudflare account, a [Kick developer application](https://kick.com/settings/developer), and Node.js **22.12 or newer**.

> **Before deploying:** `wrangler.toml` contains the name and D1 database ID for the existing hosted instance. For your own deployment, change the Worker name and database binding values as appropriate. Deploying unchanged to the same account can update the existing production Worker.

## Self-hosting

1. Log in to Cloudflare and create a D1 database:

   ```bash
   npx wrangler@4 login
   npx wrangler@4 d1 create kickwidgets
   ```

2. Put the returned database ID into `wrangler.toml`. If you used another database name, update `database_name` and the commands below to match. Keep the Durable Object binding and migration in the config.

3. Initialize the database and deploy:

   ```bash
   npx wrangler@4 d1 execute kickwidgets --remote --file=multichannel.sql
   npm run deploy
   ```

   `npm run deploy` runs the Vite build and then `wrangler deploy`. Note the Worker URL printed by Wrangler.

4. In your Kick developer app settings, set the following using your Worker URL, and enable webhooks:
   - Redirect URI: `https://<your-worker>/auth/callback`
   - Webhook URL: `https://<your-worker>/webhook`

   Channel owners will be asked to grant `channel:read` and `events:subscribe` when connecting.

5. Store the Kick app credentials as Cloudflare secrets. Each command prompts for its value:

   ```bash
   npx wrangler@4 secret put KICK_CLIENT_ID
   npx wrangler@4 secret put KICK_CLIENT_SECRET
   ```

   Never commit credentials or paste them into public issues or chat. The repo's `.gitignore` excludes common local secret files and Wrangler state.

6. Open your Worker URL and connect a channel from the builder. A real Kick webhook requires a publicly reachable HTTPS URL.

## GitHub Actions

The [workflow](../.github/workflows/deploy.yml) runs type checks and tests on pull requests targeting `main` and on pushes to `main`. A successful push to `main` builds the Vite output and deploys the Worker configured in `wrangler.toml`; pull requests never deploy.

In the repository's **Settings → Secrets and variables → Actions**, add these repository secrets:

- `CLOUDFLARE_API_TOKEN` — a Cloudflare API token with permission to deploy Workers and access the required resources. Cloudflare's [Edit Cloudflare Workers](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/#1-authentication) template is a starting point; restrict it to the intended account.
- `CLOUDFLARE_ACCOUNT_ID` — the account ID for that deployment.

The Kick client secrets stay in Cloudflare; they aren't needed in GitHub. Initialize the D1 schema separately before the first deployment. The workflow does not run `multichannel.sql` or apply database changes automatically.

## Local development

```bash
npm install
npx wrangler@4 d1 execute kickwidgets --local --file=multichannel.sql
npm run dev
```

`npm run dev` starts Vite with the Cloudflare plugin, so the Preact builder has hot reload and the Worker, D1, and Durable Object bindings run in the local Workers runtime. Plain-text widgets can be developed locally. Testing real Kick authorization and webhooks also requires a properly configured public HTTPS callback and webhook endpoint.

```bash
npm test        # Vitest
npm run lint    # Biome
npm run format  # apply Biome formatting
npm run check   # format check, lint, type checks and tests
npm run build   # Worker and client build output in dist/
npm run preview # run the build in the local Workers runtime
```

## Source layout

- `src/worker/` — TypeScript Worker: routing, Kick OAuth and API calls, webhook verification, counts, the `LiveUpdates` Durable Object.
- `src/builder/` — Preact builder UI and its styles.
- `src/overlay/` — dependency-free overlay entry; renders widget text and subscribes to live values.
- `src/shared/` — settings, tokens and event wording used by both the Worker and the browser.
- `src/browser/` — browser-only helpers: the live-values state machine and widget rendering.
- `index.html` and `overlay.html` — Vite entries, deployed as Workers Static Assets.

Vite builds the Worker and both browser entries. The `/setup` and `/overlay` routes serve the built HTML through the `ASSETS` binding, while hashed scripts and styles are served directly by Workers Static Assets.

## Operational notes

- A channel owner authorizes the app. The Worker subscribes to Kick's new-subscription, renewal, and gift events, and verifies incoming webhook signatures.
- Durable Objects store one latest event per channel for 24 hours and replace it with each accepted webhook, so every event widget for a channel shows the same current event. They also send updates to open widgets and previews. Up to 100 simultaneous live connections are supported per channel; additional connections use the 30-second fallback.
- Cloudflare free-tier limits apply. If Kick disables a subscription after repeated delivery failures, resolve the failure and reconnect the channel.
- The Worker caches its Kick app token until shortly before expiry and caches Kick's public signing key for an hour, so a burst of requests does not multiply calls to Kick. All Kick requests time out after 5 seconds.
- Widget live connections are capped at 10 per IP address and 100 per channel; extra connections fall back to 30-second polling.
- Account avatars are only passed to browsers when Kick hosts them on `kick.com`.
- Workers Logs are enabled for all invocations. Accepted webhooks log the event type and amount (never usernames), which helps spot duplicate gift events. Query strings are redacted to avoid retaining OAuth codes and widget text. Count failures log the channel, failure stage, reason, and HTTP status when available; they do not log credentials or response bodies. Browser-side timeouts also appear in the browser console and may not reach Workers Logs. View logs under the Worker's **Observability** tab or with `npx wrangler@4 tail`. Cloudflare log limits and pricing apply.
