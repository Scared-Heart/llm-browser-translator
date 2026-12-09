import {
  STREAM_PORT_NAME,
  type CacheStats,
  type ConnectionTestResult,
  type DisplayMode,
  type ExtensionSettings,
  type PageTranslationStatus,
  type RuntimeRequest,
  type RuntimeResponse,
  type StreamPortClientMessage,
  type StreamPortServerMessage,
  type TargetLanguageCode,
  type TranslationStyle,
} from './types';

export interface StreamHandle {
  abort: () => void;
}

export interface StreamCallbacks {
  onDelta: (delta: string, fullText: string) => void;
  onDone: (text: string, fromCache: boolean) => void;
  onError: (error: string, code?: string) => void;
}

export interface LuminaTransport {
  getSettings(): Promise<ExtensionSettings>;
  saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings>;
  translateText(params: {
    text: string;
    targetLang?: TargetLanguageCode;
    style?: TranslationStyle;
    pageContext?: string;
    bypassCache?: boolean;
  }): Promise<{ translation: string; fromCache?: boolean }>;
  translateBatch(params: {
    texts: string[];
    targetLang?: TargetLanguageCode;
    style?: TranslationStyle;
    pageContext?: string;
    bypassCache?: boolean;
  }): Promise<{ translations: string[] }>;
  translateStream(
    params: {
      text: string;
      targetLang?: TargetLanguageCode;
      style?: TranslationStyle;
      pageContext?: string;
      bypassCache?: boolean;
    },
    callbacks: StreamCallbacks,
  ): StreamHandle;
  testConnection(
    override?: Partial<ExtensionSettings>,
  ): Promise<ConnectionTestResult>;
  clearCache(): Promise<void>;
  getCacheStats(): Promise<CacheStats>;
  togglePageTranslate(displayMode?: DisplayMode): Promise<PageTranslationStatus>;
  setPageDisplayMode(displayMode: DisplayMode): Promise<PageTranslationStatus>;
  getPageStatus(): Promise<PageTranslationStatus>;
  openOptions(): Promise<void>;
  /** 视频字幕批量翻译（带语境），requestId 用于取消 */
  translateSubtitles?(params: {
    requestId: string;
    lines: string[];
    contextBefore?: string[];
    contextAfter?: string[];
    targetLang?: TargetLanguageCode;
    videoTitle?: string;
  }): Promise<{ translations: string[] }>;
  cancelSubtitles?(requestIds: string[]): Promise<void>;
  onSettingsUpdated?(cb: (settings: ExtensionSettings) => void): () => void;
}

async function sendRuntimeMessage<T>(request: RuntimeRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as RuntimeResponse<T>;
  if (!response) {
    throw new Error('扩展后台服务未响应，请刷新页面后重试。');
  }
  if (!response.ok) {
    const err = new Error(response.error) as Error & { code?: string };
    err.code = response.code;
    throw err;
  }
  return response.data;
}

export function createChromeTransport(): LuminaTransport {
  let reqCounter = 0;

  return {
    getSettings: () => sendRuntimeMessage<ExtensionSettings>({ type: 'GET_SETTINGS' }),

    saveSettings: (patch) =>
      sendRuntimeMessage<ExtensionSettings>({
        type: 'SAVE_SETTINGS',
        payload: patch,
      }),

    translateText: (params) =>
      sendRuntimeMessage<{ translation: string; fromCache?: boolean }>({
        type: 'TRANSLATE_TEXT',
        payload: params,
      }),

    translateBatch: (params) =>
      sendRuntimeMessage<{ translations: string[] }>({
        type: 'TRANSLATE_BATCH',
        payload: params,
      }),

    translateStream: (params, callbacks) => {
      const requestId = `req_${Date.now()}_${++reqCounter}`;
      let closed = false;
      let port: chrome.runtime.Port;

      try {
        port = chrome.runtime.connect({ name: STREAM_PORT_NAME });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : '无法连接扩展后台服务，请刷新当前页面后重试。';
        queueMicrotask(() => callbacks.onError(message, 'DISCONNECTED'));
        return { abort: () => {} };
      }

      const cleanup = () => {
        if (closed) return;
        closed = true;
        try {
          port.disconnect();
        } catch {
          // Ignore already disconnected port
        }
      };

      port.onMessage.addListener((msg: StreamPortServerMessage) => {
        if (!msg || msg.requestId !== requestId) return;
        if (msg.type === 'DELTA') {
          callbacks.onDelta(msg.delta, msg.fullText);
        } else if (msg.type === 'DONE') {
          cleanup();
          callbacks.onDone(msg.text, msg.fromCache);
        } else if (msg.type === 'ERROR') {
          cleanup();
          callbacks.onError(msg.error, msg.code);
        }
      });

      port.onDisconnect.addListener(() => {
        if (!closed) {
          closed = true;
          callbacks.onError('与翻译后台的连接意外断开，请重试。', 'DISCONNECTED');
        }
      });

      const startMsg: StreamPortClientMessage = {
        type: 'TRANSLATE_STREAM',
        requestId,
        text: params.text,
        targetLang: params.targetLang,
        style: params.style,
        pageContext: params.pageContext,
        bypassCache: params.bypassCache,
      };
      port.postMessage(startMsg);

      return {
        abort: () => {
          if (closed) return;
          try {
            const abortMsg: StreamPortClientMessage = {
              type: 'ABORT',
              requestId,
            };
            port.postMessage(abortMsg);
          } catch {
            // Ignore postMessage failures during disconnect
          }
          cleanup();
        },
      };
    },

    testConnection: (override) =>
      sendRuntimeMessage<ConnectionTestResult>({
        type: 'TEST_CONNECTION',
        payload: override,
      }),

    clearCache: async () => {
      await sendRuntimeMessage<{ cleared: boolean }>({ type: 'CLEAR_CACHE' });
    },

    getCacheStats: () =>
      sendRuntimeMessage<CacheStats>({ type: 'GET_CACHE_STATS' }),

    togglePageTranslate: (displayMode) =>
      sendRuntimeMessage<PageTranslationStatus>({
        type: 'TOGGLE_PAGE_TRANSLATE',
        payload: { displayMode },
      }),

    setPageDisplayMode: (displayMode) =>
      sendRuntimeMessage<PageTranslationStatus>({
        type: 'SET_PAGE_DISPLAY_MODE',
        payload: { displayMode },
      }),

    getPageStatus: () =>
      sendRuntimeMessage<PageTranslationStatus>({
        type: 'GET_PAGE_STATUS',
      }),

    openOptions: async () => {
      await sendRuntimeMessage<{ opened: boolean }>({ type: 'OPEN_OPTIONS' });
    },

    translateSubtitles: (params) =>
      sendRuntimeMessage<{ translations: string[] }>({
        type: 'TRANSLATE_SUBTITLES',
        payload: params,
      }),

    cancelSubtitles: async (requestIds) => {
      if (requestIds.length === 0) return;
      await sendRuntimeMessage<{ cancelled: number }>({
        type: 'CANCEL_SUBTITLES',
        payload: { requestIds },
      }).catch(() => {});
    },
  };
}
