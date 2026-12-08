import type {
  CacheEntry,
  CacheKeyParams,
  CacheStats,
  SerializedCacheEntry,
} from './types';

export const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/** Fast deterministic FNV-1a 32-bit hash for compact cache key isolation */
export function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function buildCacheKey(params: CacheKeyParams): string {
  const normalizedText = params.text.trim();
  const promptHash =
    params.style === 'custom' ? hashString(params.customPrompt.trim()) : 'std';
  const glossaryHash = params.glossary.trim()
    ? hashString(params.glossary.trim())
    : 'nog';
  const textHash = hashString(normalizedText);
  return [
    params.provider,
    params.model.trim(),
    params.targetLang,
    params.style,
    promptHash,
    glossaryHash,
    normalizedText.length,
    textHash,
    normalizedText.slice(0, 64),
  ].join('|');
}

export class TranslationLRUCache {
  private readonly maxSize: number;
  private readonly store = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;

  constructor(maxSize = 500) {
    this.maxSize = Math.max(1, maxSize);
  }

  get(key: string): string | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    // Refresh recency by reinserting at tail of Map
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits++;
    return entry.translation;
  }

  set(key: string, translation: string): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      translation,
      createdAt: Date.now(),
    });
  }

  has(key: string): boolean {
    return this.store.has(key);
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  get size(): number {
    return this.store.size;
  }

  stats(): CacheStats {
    return {
      size: this.store.size,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
    };
  }

  /** Serializes LRU entries in oldest-to-newest order (bounded to maxEntries). */
  serialize(maxEntries = this.maxSize): SerializedCacheEntry[] {
    const limit = Math.max(1, Math.min(maxEntries, this.maxSize));
    const entries = Array.from(this.store.entries());
    const sliced = entries.length > limit ? entries.slice(entries.length - limit) : entries;
    return sliced.map(([key, entry]) => [
      key,
      { translation: entry.translation, createdAt: entry.createdAt },
    ]);
  }

  /** Hydrates previously serialized entries, pruning invalid or expired ones. */
  hydrate(
    entries: unknown,
    ttlMs = DEFAULT_CACHE_TTL_MS,
    now = Date.now(),
  ): number {
    if (!Array.isArray(entries)) return 0;
    let loaded = 0;

    for (const item of entries) {
      if (!Array.isArray(item) || item.length !== 2) continue;
      const [key, entry] = item as [unknown, unknown];
      if (typeof key !== 'string' || !key) continue;
      if (!entry || typeof entry !== 'object') continue;

      const rec = entry as Partial<CacheEntry>;
      if (typeof rec.translation !== 'string' || !rec.translation) continue;
      const createdAt =
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : now;
      if (ttlMs > 0 && now - createdAt > ttlMs) continue;

      if (this.store.has(key)) {
        this.store.delete(key);
      } else if (this.store.size >= this.maxSize) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
      this.store.set(key, { translation: rec.translation, createdAt });
      loaded++;
    }

    return loaded;
  }
}
