export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  ADMIN_AUTH: 'access' | 'token' | 'open';
  ACCESS_AUD: string;
  ACCESS_TEAM_DOMAIN: string;
  /** Hostname reserved for the Pi agent, e.g. "ingest.example.com". Empty = no dedicated host. */
  INGEST_HOST?: string;
  /** /ingest/* on every other hostname: "allow" (default) or "gone" (410). Only read when INGEST_HOST is set. */
  INGEST_LEGACY?: string;
  INGEST_TOKEN?: string;
  ADMIN_TOKEN?: string;
  FLICKR_API_KEY?: string;
  NOTIFY_WEBHOOK?: string;
  AI_GATEWAY_URL?: string;
  AI_GATEWAY_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
  IP_SALT?: string;
  /** Decimal places of lat/lon in public responses (default 2, about 1 km). */
  COORD_DECIMALS?: string;
}

/** Per-request values set by middleware. */
export interface Vars {
  station: string;
  admin: boolean;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
