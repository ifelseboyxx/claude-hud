import { createHash } from 'node:crypto';

const CACHE_KEY_HEX_LEN = 16;

/** Stable, filename-safe key for a per-path Hud Home cache file. */
export function cacheKey(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, CACHE_KEY_HEX_LEN);
}
