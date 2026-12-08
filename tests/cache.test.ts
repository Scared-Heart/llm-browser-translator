import { describe, expect, it } from 'vitest';
import { buildCacheKey, TranslationLRUCache } from '../src/shared/cache';

describe('TranslationLRUCache', () => {
  it('evicts the least recently used entry when capacity is exceeded', () => {
    const cache = new TranslationLRUCache(2);
    cache.set('k1', '译文 1');
    cache.set('k2', '译文 2');

    // Touch k1 so k2 becomes the least recently used
    expect(cache.get('k1')).toBe('译文 1');

    cache.set('k3', '译文 3');
    expect(cache.has('k2')).toBe(false);
    expect(cache.get('k1')).toBe('译文 1');
    expect(cache.get('k3')).toBe('译文 3');
    expect(cache.size).toBe(2);

    const stats = cache.stats();
    expect(stats.hits).toBe(3);
    expect(stats.misses).toBe(0);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get('k1')).toBeUndefined();
    expect(cache.stats().misses).toBe(1);
  });

  it('isolates cache keys across provider, model, targetLang, style, glossary, and custom prompt', () => {
    const base = {
      provider: 'openai' as const,
      model: 'gpt-4o-mini',
      targetLang: 'zh-CN' as const,
      style: 'natural' as const,
      customPrompt: '',
      glossary: '',
      text: 'Hello world',
    };

    const kBase = buildCacheKey(base);
    expect(buildCacheKey({ ...base, provider: 'deepseek' })).not.toBe(kBase);
    expect(buildCacheKey({ ...base, model: 'gpt-4o' })).not.toBe(kBase);
    expect(buildCacheKey({ ...base, targetLang: 'ja' })).not.toBe(kBase);
    expect(buildCacheKey({ ...base, style: 'academic' })).not.toBe(kBase);
    expect(buildCacheKey({ ...base, glossary: 'Hello => 哈喽' })).not.toBe(kBase);
    expect(
      buildCacheKey({ ...base, style: 'custom', customPrompt: 'Prompt A' }),
    ).not.toBe(
      buildCacheKey({ ...base, style: 'custom', customPrompt: 'Prompt B' }),
    );
  });

  it('supports serialize() and hydrate() round-trip with TTL filtering and LRU bounds', () => {
    const cacheA = new TranslationLRUCache(3);
    cacheA.set('a', '甲');
    cacheA.set('b', '乙');
    cacheA.set('c', '丙');
    // Touch 'a' so order is b, c, a
    expect(cacheA.get('a')).toBe('甲');

    const serialized = cacheA.serialize(2);
    expect(serialized).toHaveLength(2);
    expect(serialized.map(([k]) => k)).toEqual(['c', 'a']);

    const cacheB = new TranslationLRUCache(5);
    const now = Date.now();
    const expiredEntry: [string, { translation: string; createdAt: number }] = [
      'old',
      { translation: '过期', createdAt: now - 10_000 },
    ];
    const loaded = cacheB.hydrate([...serialized, expiredEntry], 5_000, now);
    expect(loaded).toBe(2);
    expect(cacheB.get('c')).toBe('丙');
    expect(cacheB.get('a')).toBe('甲');
    expect(cacheB.get('old')).toBeUndefined();
  });
});
