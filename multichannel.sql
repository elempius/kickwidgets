CREATE TABLE IF NOT EXISTS connected_channels (
  broadcaster_id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  connected_at INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS channel_subscription_events (
  id TEXT PRIMARY KEY,
  broadcaster_id INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL,
  amount INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS channel_events_time ON channel_subscription_events (broadcaster_id, occurred_at);
