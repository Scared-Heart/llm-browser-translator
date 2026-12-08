import type { PageTranslator } from '../content/page-translator';
import { buildCacheKey, TranslationLRUCache } from '../shared/cache';
import {
  LuminaError,
  testConnection,
  translateBatch,
  translateText,
} from '../shared/llm-client';
import {
  createDefaultSettings,
  sanitizeSettings,
} from '../shared/storage';
import type {
  LuminaTransport,
  StreamCallbacks,
  StreamHandle,
} from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  PageTranslationStatus,
  TargetLanguageCode,
  TranslationStyle,
} from '../shared/types';
import { mockTranslateStream, mockTranslateSync } from './mock-engine';

const PREVIEW_STORAGE_KEY = 'lumina_preview_settings_v1';

export type PreviewEngineMode = 'mock' | 'real';

export interface PreviewTransportController {
  transport: LuminaTransport;
  getSettingsSync: () => ExtensionSettings;
  getEngineMode: () => PreviewEngineMode;
  setEngineMode: (mode: PreviewEngineMode) => void;
  attachPageTranslator: (translator: PageTranslator) => void;
}

export function createPreviewTransport(options: {
  onOpenOptionsTab: () => void;
  onSettingsChanged?: (settings: ExtensionSettings) => void;
}): PreviewTransportController {
  let engineMode: PreviewEngineMode = 'mock';
  let pageTranslator: PageTranslator | null = null;
  const cache = new TranslationLRUCache(300);
  const listeners = new Set<(settings: ExtensionSettings) => void>();

  let settings: ExtensionSettings = (() => {
    try {
      const raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
      if (raw) {
        return sanitizeSettings(JSON.parse(raw) as Partial<ExtensionSettings>);
      }
    } catch {
      // Ignore storage errors
    }
    return createDefaultSettings();
  })();

  const persistSettings = (next: ExtensionSettings) => {
    settings = next;
    try {
      localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
    options.onSettingsChanged?.(settings);
    for (const cb of listeners) cb(settings);
  };

  const makeKey = (
    text: string,
    targetLang?: TargetLanguageCode,
    style?: TranslationStyle,
  ) =>
    buildCacheKey({
      provider: engineMode === 'mock' ? 'custom' : settings.provider,
      model: engineMode === 'mock' ? 'mock-engine' : settings.model,
      targetLang: targetLang ?? settings.targetLang,
      style: style ?? settings.style,
      customPrompt: settings.customPrompt,
      glossary: settings.glossary,
      text,
    });

  const transport: LuminaTransport = {
    async getSettings() {
      return structuredClone(settings);
    },

    async saveSettings(patch) {
      const mergedProfiles = structuredClone(settings.profiles);
      if (patch.profiles) {
        for (const [k, v] of Object.entries(patch.profiles)) {
          if (v) {
            mergedProfiles[k as keyof typeof mergedProfiles] = {
              ...mergedProfiles[k as keyof typeof mergedProfiles],
              ...v,
            };
          }
        }
      }
      const next = sanitizeSettings({
        ...settings,
        ...patch,
        profiles: mergedProfiles,
      });
      persistSettings(next);
      return structuredClone(next);
    },

    async translateText({ text, targetLang, style, pageContext, bypassCache }) {
      const lang = targetLang ?? settings.targetLang;
      const st = style ?? settings.style;
      const key = makeKey(text, lang, st);

      if (!bypassCache) {
        const hit = cache.get(key);
        if (hit !== undefined) return { translation: hit, fromCache: true };
      }

      if (engineMode === 'mock') {
        await new Promise((r) => setTimeout(r, 180));
        const translation = mockTranslateSync({
          text,
          targetLang: lang,
          style: st,
          glossary: settings.glossary,
        });
        cache.set(key, translation);
        return { translation, fromCache: false };
      }

      const res = await translateText(settings, {
        text,
        targetLang: lang,
        style: st,
        pageContext,
      });
      if (res.translation) cache.set(key, res.translation);
      return { translation: res.translation, fromCache: false };
    },

    async translateBatch({ texts, targetLang, style, pageContext, bypassCache }) {
      const lang = targetLang ?? settings.targetLang;
      const st = style ?? settings.style;

      if (engineMode === 'mock') {
        await new Promise((r) => setTimeout(r, 320));
        const translations = texts.map((text) => {
          const key = makeKey(text, lang, st);
          if (!bypassCache) {
            const hit = cache.get(key);
            if (hit !== undefined) return hit;
          }
          const result = mockTranslateSync({
            text,
            targetLang: lang,
            style: st,
            glossary: settings.glossary,
          });
          cache.set(key, result);
          return result;
        });
        return { translations };
      }

      const out = new Array<string>(texts.length);
      const missIdx: number[] = [];
      const missTexts: string[] = [];

      texts.forEach((t, idx) => {
        const key = makeKey(t, lang, st);
        const hit = !bypassCache ? cache.get(key) : undefined;
        if (hit !== undefined) {
          out[idx] = hit;
        } else {
          missIdx.push(idx);
          missTexts.push(t);
        }
      });

      if (missTexts.length > 0) {
        const batchRes = await translateBatch(settings, missTexts, {
          targetLang: lang,
          style: st,
          pageContext,
        });
        missIdx.forEach((origIdx, j) => {
          const tr = batchRes.translations[j] ?? '';
          out[origIdx] = tr;
          if (tr) cache.set(makeKey(missTexts[j], lang, st), tr);
        });
      }

      return { translations: out };
    },

    translateStream(
      { text, targetLang, style, pageContext, bypassCache },
      callbacks: StreamCallbacks,
    ): StreamHandle {
      const lang = targetLang ?? settings.targetLang;
      const st = style ?? settings.style;
      const key = makeKey(text, lang, st);

      if (!bypassCache) {
        const hit = cache.get(key);
        if (hit !== undefined) {
          queueMicrotask(() => {
            callbacks.onDelta(hit, hit);
            callbacks.onDone(hit, true);
          });
          return { abort: () => {} };
        }
      }

      if (engineMode === 'mock') {
        return mockTranslateStream(
          {
            text,
            targetLang: lang,
            style: st,
            glossary: settings.glossary,
          },
          {
            onDelta: callbacks.onDelta,
            onDone: (finalText, fromCache) => {
              cache.set(key, finalText);
              callbacks.onDone(finalText, fromCache);
            },
          },
        );
      }

      const controller = new AbortController();
      void translateText(settings, {
        text,
        targetLang: lang,
        style: st,
        pageContext,
        signal: controller.signal,
        onDelta: callbacks.onDelta,
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.translation) cache.set(key, res.translation);
          callbacks.onDone(res.translation, false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (err instanceof LuminaError) {
            callbacks.onError(err.message, err.code);
          } else if (err instanceof Error) {
            callbacks.onError(err.message);
          } else {
            callbacks.onError('翻译失败，请重试。');
          }
        });

      return {
        abort: () => controller.abort(),
      };
    },

    async testConnection(override) {
      if (engineMode === 'mock') {
        await new Promise((r) => setTimeout(r, 240));
        return {
          ok: true,
          latencyMs: 240,
          preview: '你好，Lumina Translate 已准备就绪。（模拟引擎）',
        };
      }
      const merged = override
        ? sanitizeSettings({ ...settings, ...override })
        : settings;
      return testConnection(merged);
    },

    async clearCache() {
      cache.clear();
    },

    async getCacheStats() {
      return cache.stats();
    },

    async togglePageTranslate(displayMode?: DisplayMode) {
      if (!pageTranslator) {
        return {
          state: 'idle',
          displayMode: settings.displayMode,
          translated: 0,
          total: 0,
          failed: 0,
          domain: 'demo.lumina.dev',
          excluded: false,
          alwaysTranslate: false,
          translationTheme: settings.translationTheme,
        } satisfies PageTranslationStatus;
      }
      return pageTranslator.toggle(displayMode);
    },

    async setPageDisplayMode(displayMode: DisplayMode) {
      if (!pageTranslator) {
        return {
          state: 'idle',
          displayMode,
          translated: 0,
          total: 0,
          failed: 0,
          domain: 'demo.lumina.dev',
          excluded: false,
          alwaysTranslate: false,
          translationTheme: settings.translationTheme,
        };
      }
      return pageTranslator.setDisplayMode(displayMode);
    },

    async getPageStatus() {
      if (!pageTranslator) {
        return {
          state: 'idle',
          displayMode: settings.displayMode,
          translated: 0,
          total: 0,
          failed: 0,
          domain: 'demo.lumina.dev',
          excluded: false,
          alwaysTranslate: false,
          translationTheme: settings.translationTheme,
        };
      }
      return pageTranslator.getStatus();
    },

    async openOptions() {
      options.onOpenOptionsTab();
    },

    onSettingsUpdated(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };

  return {
    transport,
    getSettingsSync: () => settings,
    getEngineMode: () => engineMode,
    setEngineMode: (mode) => {
      engineMode = mode;
      for (const cb of listeners) cb(settings);
    },
    attachPageTranslator: (translator) => {
      pageTranslator = translator;
    },
  };
}
