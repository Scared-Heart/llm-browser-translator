import { buildCacheKey, TranslationLRUCache } from '../shared/cache';
import {
  LuminaError,
  testConnection,
  translateBatch,
  translateSubtitleBatch,
  translateText,
} from '../shared/llm-client';
import {
  isDomainAlwaysTranslated,
  isDomainBlocked,
  loadSettings,
  sanitizeSettings,
  saveSettings,
} from '../shared/storage';
import {
  STREAM_PORT_NAME,
  type ContentScriptMessage,
  type ExtensionSettings,
  type PageTranslationStatus,
  type RuntimeRequest,
  type RuntimeResponse,
  type StreamPortClientMessage,
  type StreamPortServerMessage,
  type TargetLanguageCode,
  type TranslationStyle,
} from '../shared/types';

const MENU_TRANSLATE_SELECTION = 'translate-selection';
const MENU_TOGGLE_PAGE_TRANSLATE = 'toggle-page-translate';
const CACHE_STORAGE_KEY = 'lumina_translate_cache_v1';
const CACHE_PERSIST_DEBOUNCE_MS = 400;

const translationCache = new TranslationLRUCache(600);
/** 在途字幕批次：requestId -> AbortController，切视频/关闭字幕时由内容脚本取消 */
const subtitleControllers = new Map<string, AbortController>();
let cacheHydrated = false;
let cacheHydratePromise: Promise<void> | null = null;
let cachePersistTimer: ReturnType<typeof setTimeout> | null = null;

async function ensureCacheHydrated(): Promise<void> {
  if (cacheHydrated) return;
  if (!cacheHydratePromise) {
    cacheHydratePromise = (async () => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const stored = await chrome.storage.local.get(CACHE_STORAGE_KEY);
          const entries = stored?.[CACHE_STORAGE_KEY];
          if (entries) {
            translationCache.hydrate(entries);
          }
        }
      } catch {
        // Ignore storage read errors
      } finally {
        cacheHydrated = true;
      }
    })();
  }
  await cacheHydratePromise;
}

function scheduleCachePersist(): void {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  if (cachePersistTimer !== null) {
    clearTimeout(cachePersistTimer);
  }
  cachePersistTimer = setTimeout(() => {
    cachePersistTimer = null;
    void chrome.storage.local
      .set({ [CACHE_STORAGE_KEY]: translationCache.serialize(600) })
      .catch(() => {});
  }, CACHE_PERSIST_DEBOUNCE_MS);
}

async function clearPersistedCache(): Promise<void> {
  if (cachePersistTimer !== null) {
    clearTimeout(cachePersistTimer);
    cachePersistTimer = null;
  }
  translationCache.clear();
  cacheHydrated = true;
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.remove(CACHE_STORAGE_KEY).catch(() => {});
  }
}

function getCacheKeyFor(
  settings: ExtensionSettings,
  text: string,
  targetLang?: TargetLanguageCode,
  style?: TranslationStyle,
): string {
  return buildCacheKey({
    provider: settings.provider,
    model: settings.model,
    targetLang: targetLang ?? settings.targetLang,
    style: style ?? settings.style,
    customPrompt: settings.customPrompt,
    glossary: settings.glossary,
    text,
  });
}

async function resolveTargetTabId(explicitTabId?: number): Promise<number> {
  if (typeof explicitTabId === 'number') return explicitTabId;
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (!activeTab?.id) {
    throw new Error('未找到当前活动标签页。');
  }
  return activeTab.id;
}

async function sendMessageToTab<T>(
  tabId: number,
  message: ContentScriptMessage,
  frameId?: number,
): Promise<T> {
  const send = (): Promise<T> =>
    (typeof frameId === 'number'
      ? chrome.tabs.sendMessage(tabId, message, { frameId })
      : chrome.tabs.sendMessage(tabId, message)) as Promise<T>;

  try {
    return await send();
  } catch {
    // Content script may not be injected yet (e.g. tab existed before install)
    const tab = await chrome.tabs.get(tabId);
    const url = tab.url ?? '';
    if (
      url.startsWith('chrome://') ||
      url.startsWith('edge://') ||
      url.startsWith('about:') ||
      url.startsWith('chrome-extension://')
    ) {
      throw new Error('浏览器内置页面不支持注入翻译脚本，请在普通网页中使用。');
    }
    const target: chrome.scripting.InjectionTarget =
      typeof frameId === 'number'
        ? { tabId, frameIds: [frameId] }
        : { tabId };
    try {
      await chrome.scripting
        .insertCSS({
          target,
          files: ['content.css'],
        })
        .catch(() => {});
      await chrome.scripting.executeScript({
        target,
        files: ['content.js'],
      });
      return await send();
    } catch {
      throw new Error('当前页面无法注入翻译脚本，请刷新页面后重试。');
    }
  }
}

async function broadcastSettingsUpdate(settings: ExtensionSettings): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({});
    const msg: ContentScriptMessage = {
      type: 'SETTINGS_UPDATED',
      payload: settings,
    };
    await Promise.allSettled(
      tabs
        .filter((tab): tab is chrome.tabs.Tab & { id: number } => typeof tab.id === 'number')
        .map((tab) => chrome.tabs.sendMessage(tab.id, msg)),
    );
  } catch {
    // Best-effort broadcast
  }
}

async function handleRuntimeRequest(
  request: RuntimeRequest,
): Promise<unknown> {
  switch (request.type) {
    case 'GET_SETTINGS': {
      return loadSettings();
    }

    case 'SAVE_SETTINGS': {
      const updated = await saveSettings(request.payload);
      void broadcastSettingsUpdate(updated);
      return updated;
    }

    case 'CLEAR_CACHE': {
      await clearPersistedCache();
      return { cleared: true };
    }

    case 'GET_CACHE_STATS': {
      await ensureCacheHydrated();
      return translationCache.stats();
    }

    case 'OPEN_OPTIONS': {
      await chrome.runtime.openOptionsPage();
      return { opened: true };
    }

    case 'TEST_CONNECTION': {
      const current = await loadSettings();
      const merged = request.payload
        ? sanitizeSettings({ ...current, ...request.payload })
        : current;
      return testConnection(merged);
    }

    case 'TRANSLATE_TEXT': {
      await ensureCacheHydrated();
      const settings = await loadSettings();
      const { text, targetLang, style, pageContext, bypassCache } =
        request.payload;
      const cacheKey = getCacheKeyFor(settings, text, targetLang, style);
      if (!bypassCache) {
        const cached = translationCache.get(cacheKey);
        if (cached !== undefined) {
          return { translation: cached, fromCache: true };
        }
      }
      const result = await translateText(settings, {
        text,
        targetLang,
        style,
        pageContext,
      });
      if (result.translation) {
        translationCache.set(cacheKey, result.translation);
        scheduleCachePersist();
      }
      return { translation: result.translation, fromCache: false };
    }

    case 'TRANSLATE_BATCH': {
      await ensureCacheHydrated();
      const settings = await loadSettings();
      const { texts, targetLang, style, pageContext, bypassCache } =
        request.payload;
      const output = new Array<string>(texts.length);
      const uncachedIndices: number[] = [];
      const uncachedTexts: string[] = [];

      for (let i = 0; i < texts.length; i++) {
        const item = texts[i];
        if (!item.trim()) {
          output[i] = '';
          continue;
        }
        const key = getCacheKeyFor(settings, item, targetLang, style);
        if (!bypassCache) {
          const hit = translationCache.get(key);
          if (hit !== undefined) {
            output[i] = hit;
            continue;
          }
        }
        uncachedIndices.push(i);
        uncachedTexts.push(item);
      }

      if (uncachedTexts.length > 0) {
        const batchResult = await translateBatch(settings, uncachedTexts, {
          targetLang,
          style,
          pageContext,
        });
        let cachedAny = false;
        for (let j = 0; j < uncachedIndices.length; j++) {
          const origIdx = uncachedIndices[j];
          const translated = batchResult.translations[j] ?? '';
          output[origIdx] = translated;
          if (translated) {
            const key = getCacheKeyFor(
              settings,
              uncachedTexts[j],
              targetLang,
              style,
            );
            translationCache.set(key, translated);
            cachedAny = true;
          }
        }
        if (cachedAny) {
          scheduleCachePersist();
        }
      }

      return { translations: output };
    }

    case 'TRANSLATE_SUBTITLES': {
      const settings = await loadSettings();
      const { requestId, lines, contextBefore, contextAfter, targetLang, videoTitle } =
        request.payload;
      const controller = new AbortController();
      subtitleControllers.get(requestId)?.abort();
      subtitleControllers.set(requestId, controller);
      try {
        const result = await translateSubtitleBatch(settings, {
          lines,
          contextBefore,
          contextAfter,
          targetLang,
          videoTitle,
          signal: controller.signal,
        });
        return { translations: result.translations };
      } finally {
        if (subtitleControllers.get(requestId) === controller) {
          subtitleControllers.delete(requestId);
        }
      }
    }

    case 'CANCEL_SUBTITLES': {
      let cancelled = 0;
      for (const id of request.payload.requestIds) {
        const ctrl = subtitleControllers.get(id);
        if (ctrl) {
          ctrl.abort();
          subtitleControllers.delete(id);
          cancelled++;
        }
      }
      return { cancelled };
    }

    case 'TOGGLE_PAGE_TRANSLATE': {
      const tabId = await resolveTargetTabId(request.payload?.tabId);
      return sendMessageToTab<PageTranslationStatus>(
        tabId,
        {
          type: 'TOGGLE_PAGE_TRANSLATE',
          payload: { displayMode: request.payload?.displayMode },
        },
        0,
      );
    }

    case 'SET_PAGE_DISPLAY_MODE': {
      const tabId = await resolveTargetTabId(request.payload.tabId);
      return sendMessageToTab<PageTranslationStatus>(
        tabId,
        {
          type: 'SET_PAGE_DISPLAY_MODE',
          payload: { displayMode: request.payload.displayMode },
        },
        0,
      );
    }

    case 'GET_PAGE_STATUS': {
      const tabId = await resolveTargetTabId(request.payload?.tabId);
      try {
        return await sendMessageToTab<PageTranslationStatus>(
          tabId,
          {
            type: 'GET_PAGE_STATUS',
          },
          0,
        );
      } catch {
        const tab = await chrome.tabs.get(tabId);
        let domain = '';
        try {
          domain = tab.url ? new URL(tab.url).hostname : '';
        } catch {
          domain = '';
        }
        const settings = await loadSettings();
        return {
          state: 'idle',
          displayMode: settings.displayMode,
          translated: 0,
          total: 0,
          failed: 0,
          domain,
          excluded: isDomainBlocked(domain, settings.domainBlocklist),
          alwaysTranslate: isDomainAlwaysTranslated(
            domain,
            settings.alwaysTranslateDomains,
          ),
          translationTheme: settings.translationTheme,
        } satisfies PageTranslationStatus;
      }
    }
  }
}

chrome.runtime.onMessage.addListener(
  (
    request: RuntimeRequest,
    _sender,
    sendResponse: (response: RuntimeResponse) => void,
  ) => {
    if (!request || typeof request.type !== 'string') return false;

    handleRuntimeRequest(request)
      .then((data) => {
        sendResponse({ ok: true, data });
      })
      .catch((err: unknown) => {
        if (err instanceof LuminaError) {
          sendResponse({ ok: false, error: err.message, code: err.code });
        } else if (err instanceof Error) {
          sendResponse({ ok: false, error: err.message });
        } else {
          sendResponse({ ok: false, error: '发生未知错误' });
        }
      });

    return true;
  },
);

/* ---------------- Streaming Port Handler ---------------- */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== STREAM_PORT_NAME) return;

  const controllers = new Map<string, AbortController>();
  let disconnected = false;

  const safePost = (msg: StreamPortServerMessage) => {
    if (disconnected) return;
    try {
      port.postMessage(msg);
    } catch {
      disconnected = true;
    }
  };

  port.onDisconnect.addListener(() => {
    disconnected = true;
    for (const controller of controllers.values()) {
      controller.abort();
    }
    controllers.clear();
  });

  port.onMessage.addListener((message: StreamPortClientMessage) => {
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'ABORT') {
      const ctrl = controllers.get(message.requestId);
      if (ctrl) {
        ctrl.abort();
        controllers.delete(message.requestId);
      }
      return;
    }

    if (message.type === 'TRANSLATE_STREAM') {
      const { requestId, text, targetLang, style, pageContext, bypassCache } =
        message;
      const controller = new AbortController();
      controllers.set(requestId, controller);

      (async () => {
        try {
          await ensureCacheHydrated();
          const settings = await loadSettings();
          const cacheKey = getCacheKeyFor(settings, text, targetLang, style);
          if (!bypassCache) {
            const cached = translationCache.get(cacheKey);
            if (cached !== undefined) {
              safePost({
                type: 'DELTA',
                requestId,
                delta: cached,
                fullText: cached,
              });
              safePost({
                type: 'DONE',
                requestId,
                text: cached,
                fromCache: true,
              });
              return;
            }
          }

          const result = await translateText(settings, {
            text,
            targetLang,
            style,
            pageContext,
            signal: controller.signal,
            onDelta: (delta, fullText) => {
              safePost({ type: 'DELTA', requestId, delta, fullText });
            },
          });

          if (result.translation) {
            translationCache.set(cacheKey, result.translation);
            scheduleCachePersist();
          }

          safePost({
            type: 'DONE',
            requestId,
            text: result.translation,
            fromCache: false,
          });
        } catch (err: unknown) {
          if (controller.signal.aborted) return;
          if (err instanceof LuminaError) {
            safePost({
              type: 'ERROR',
              requestId,
              error: err.message,
              code: err.code,
            });
          } else if (err instanceof Error) {
            safePost({
              type: 'ERROR',
              requestId,
              error: err.message,
            });
          } else {
            safePost({
              type: 'ERROR',
              requestId,
              error: '流式翻译失败，请重试。',
            });
          }
        } finally {
          controllers.delete(requestId);
        }
      })();
    }
  });
});

/* ---------------- Context Menus & Keyboard Shortcuts ---------------- */

let menuSetupChain: Promise<void> = Promise.resolve();

function registerContextMenus(): Promise<void> {
  menuSetupChain = menuSetupChain
    .catch(() => {})
    .then(
      () =>
        new Promise<void>((resolve) => {
          chrome.contextMenus.removeAll(() => {
            // Drain any runtime.lastError from removeAll
            void chrome.runtime.lastError;
            let pending = 2;
            const onCreated = () => {
              void chrome.runtime.lastError;
              pending--;
              if (pending === 0) resolve();
            };
            chrome.contextMenus.create(
              {
                id: MENU_TRANSLATE_SELECTION,
                title: 'Lumina：翻译选中文本',
                contexts: ['selection'],
              },
              onCreated,
            );
            chrome.contextMenus.create(
              {
                id: MENU_TOGGLE_PAGE_TRANSLATE,
                title: 'Lumina：沉浸式双语翻译 / 恢复原文',
                contexts: ['all'],
              },
              onCreated,
            );
          });
        }),
    );
  return menuSetupChain;
}

chrome.runtime.onInstalled.addListener(() => {
  void registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  void registerContextMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === MENU_TRANSLATE_SELECTION) {
    void sendMessageToTab(
      tab.id,
      {
        type: 'TRANSLATE_SELECTION_TEXT',
        payload: { text: info.selectionText },
      },
      info.frameId ?? 0,
    ).catch(() => {});
  } else if (info.menuItemId === MENU_TOGGLE_PAGE_TRANSLATE) {
    void sendMessageToTab(
      tab.id,
      {
        type: 'TOGGLE_PAGE_TRANSLATE',
      },
      0,
    ).catch(() => {});
  }
});

chrome.commands.onCommand.addListener((command) => {
  void (async () => {
    try {
      const tabId = await resolveTargetTabId();
      if (command === 'toggle-page-translate') {
        await sendMessageToTab(tabId, { type: 'TOGGLE_PAGE_TRANSLATE' }, 0);
      } else if (command === 'translate-selection') {
        await sendMessageToTab(tabId, { type: 'TRANSLATE_SELECTION_TEXT' }, 0);
      }
    } catch {
      // Ignore command errors on restricted tabs
    }
  })();
});
