export interface Env {
  DB: D1Database;
  LIVE: DurableObjectNamespace;
  ASSETS: Fetcher;
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
}
