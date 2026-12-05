# Builder rewrite spec

## Goal

Replace the string-template builder with a Preact app, one widget per tab, while keeping the overlay dependency-free.

## Decisions

- Preact + Vite for the builder only.
- Each tab is an independent widget: own text, event type, effect/style settings, URL.
- Tabs: Text, Latest event.
- Latest event: pick one type (new, renewal, gifts, kicks); text is freely editable with `{name}`, `{amount}`, `{months}`.
- Text tab keeps the count placeholders and drops the `<last_*>` tokens from its UI. Existing URLs using them still render.
- Switch tabs without losing drafts.
- One shared recent-widgets list.
- Store the latest event per type in the Durable Object, 24-hour expiry each.
- Overlay API gains `event=<type>` and returns the selected event alongside the most recent.
- Keep current overlay URL parameters working.
- Deploy workflow runs the Vite build before `wrangler deploy`; overlay assets stay unbundled.
- Tests cover per-type storage, expiry, tab URL generation, and the selected-event overlay.

## Order

1. Per-type storage and API.
2. Vite + Preact scaffold; move builder markup/state.
3. Tabs and per-tab settings.
4. Tests, docs, deploy workflow.
