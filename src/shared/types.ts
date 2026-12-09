export type ProviderId =
  | 'openai'
  | 'deepseek'
  | 'anthropic'
  | 'gemini'
  | 'siliconflow'
  | 'openrouter'
  | 'zhipu'
  | 'ollama'
  | 'custom';

export type ApiProtocol = 'openai' | 'anthropic' | 'gemini';

export type TranslationStyle =
  | 'natural'
  | 'academic'
  | 'concise'
  | 'technical'
  | 'custom';

export type DisplayMode = 'bilingual' | 'replace';

export type SelectionTriggerMode = 'icon' | 'auto' | 'off';

export type TranslationTheme =
  | 'left-border'
  | 'underline'
  | 'weakened'
  | 'highlight'
  | 'paper'
  | 'mask'
  | 'minimal';

export type HoverTranslateKey = 'Alt' | 'Control' | 'Shift' | 'off';

export type InputTranslateMode = 'triple-space' | 'off';

export type TranslationScope = 'main' | 'full';

/** YouTube 字幕叠加层显示模式：双语（原文 + 译文） / 仅译文 */
export type YoutubeSubtitleDisplayMode = 'bilingual' | 'translation';

/** YouTube 字幕底色风格：半透明深色底框 / 无底框描边 */
export type YoutubeSubtitleStyle = 'box' | 'outline';

export type TargetLanguageCode =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'ru';

export interface LanguageOption {
  code: TargetLanguageCode;
  label: string;
  englishName: string;
}

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  shortName: string;
  description: string;
  protocol: ApiProtocol;
  defaultBaseUrl: string;
  defaultModel: string;
  modelPresets: string[];
  requiresApiKey: boolean;
  apiKeyPlaceholder: string;
  docsHint: string;
}

export interface ProviderProfile {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface GlossaryEntry {
  term: string;
  translation: string;
}

export interface ExtensionSettings {
  version: number;
  provider: ProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Per-provider saved credentials & endpoints so switching providers does not lose input */
  profiles: Record<ProviderId, ProviderProfile>;
  temperature: number;
  targetLang: TargetLanguageCode;
  displayMode: DisplayMode;
  style: TranslationStyle;
  customPrompt: string;
  glossary: string;
  selectionMode: SelectionTriggerMode;
  concurrency: number;
  batchSize: number;
  domainBlocklist: string[];
  translationTheme: TranslationTheme;
  showFloatingBall: boolean;
  floatingBallY: number;
  hoverTranslateKey: HoverTranslateKey;
  inputTranslateMode: InputTranslateMode;
  inputTargetLang: TargetLanguageCode;
  translationScope: TranslationScope;
  translatePageTitle: boolean;
  alwaysTranslateDomains: string[];
  /** 是否在 YouTube 启用双语字幕功能（注入控制栏按钮与叠加层） */
  youtubeEnabled: boolean;
  /** 打开视频时自动开启双语字幕 */
  youtubeAutoEnable: boolean;
  youtubeDisplayMode: YoutubeSubtitleDisplayMode;
  /** 字幕字号缩放百分比（随播放器尺寸自适应的基础上再缩放） */
  youtubeFontScale: number;
  /** 译文颜色（#RRGGBB）；空字符串表示复用当前译文主题配色 */
  youtubeTranslationColor: string;
  youtubeSubtitleStyle: YoutubeSubtitleStyle;
  /** 字幕距播放器底部的百分比位置，拖拽调整后持久化 */
  youtubeBottomOffset: number;
}

export interface CacheKeyParams {
  provider: ProviderId;
  model: string;
  targetLang: TargetLanguageCode;
  style: TranslationStyle;
  customPrompt: string;
  glossary: string;
  text: string;
}

export interface CacheEntry {
  translation: string;
  createdAt: number;
}

export type SerializedCacheEntry = [string, CacheEntry];

export interface CacheStats {
  size: number;
  maxSize: number;
  hits: number;
  misses: number;
}

export interface TranslateRequestOptions {
  text: string;
  targetLang?: TargetLanguageCode;
  style?: TranslationStyle;
  pageContext?: string;
  signal?: AbortSignal;
  onDelta?: (delta: string, fullText: string) => void;
}

export interface TranslateResult {
  translation: string;
  fromCache?: boolean;
}

export interface BatchTranslateResult {
  translations: string[];
  usedFallback?: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  preview?: string;
  error?: string;
}

export type PageTranslationState = 'idle' | 'translating' | 'paused' | 'done';

export interface PageTranslationStatus {
  state: PageTranslationState;
  displayMode: DisplayMode;
  translated: number;
  total: number;
  failed: number;
  domain: string;
  excluded: boolean;
  alwaysTranslate: boolean;
  translationTheme: TranslationTheme;
}

/* ---------------- Runtime Message Protocol ---------------- */

export type RuntimeRequest =
  | {
      type: 'TRANSLATE_TEXT';
      payload: {
        text: string;
        targetLang?: TargetLanguageCode;
        style?: TranslationStyle;
        pageContext?: string;
        bypassCache?: boolean;
      };
    }
  | {
      type: 'TRANSLATE_BATCH';
      payload: {
        texts: string[];
        targetLang?: TargetLanguageCode;
        style?: TranslationStyle;
        pageContext?: string;
        bypassCache?: boolean;
      };
    }
  | {
      type: 'TEST_CONNECTION';
      payload?: Partial<ExtensionSettings>;
    }
  | { type: 'GET_SETTINGS' }
  | {
      type: 'SAVE_SETTINGS';
      payload: Partial<ExtensionSettings>;
    }
  | { type: 'CLEAR_CACHE' }
  | { type: 'GET_CACHE_STATS' }
  | {
      type: 'TOGGLE_PAGE_TRANSLATE';
      payload?: { tabId?: number; displayMode?: DisplayMode };
    }
  | {
      type: 'SET_PAGE_DISPLAY_MODE';
      payload: { tabId?: number; displayMode: DisplayMode };
    }
  | {
      type: 'GET_PAGE_STATUS';
      payload?: { tabId?: number };
    }
  | { type: 'OPEN_OPTIONS' }
  | {
      type: 'TRANSLATE_SUBTITLES';
      payload: {
        requestId: string;
        lines: string[];
        contextBefore?: string[];
        contextAfter?: string[];
        targetLang?: TargetLanguageCode;
        videoTitle?: string;
      };
    }
  | {
      type: 'CANCEL_SUBTITLES';
      payload: { requestIds: string[] };
    };

export type RuntimeResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export type ContentScriptMessage =
  | { type: 'TOGGLE_PAGE_TRANSLATE'; payload?: { displayMode?: DisplayMode } }
  | { type: 'SET_PAGE_DISPLAY_MODE'; payload: { displayMode: DisplayMode } }
  | { type: 'GET_PAGE_STATUS' }
  | { type: 'TRANSLATE_SELECTION_TEXT'; payload?: { text?: string } }
  | { type: 'SETTINGS_UPDATED'; payload: ExtensionSettings };

/* ---------------- Streaming Port Protocol ---------------- */

export const STREAM_PORT_NAME = 'llm-translate-stream';

export type StreamPortClientMessage =
  | {
      type: 'TRANSLATE_STREAM';
      requestId: string;
      text: string;
      targetLang?: TargetLanguageCode;
      style?: TranslationStyle;
      pageContext?: string;
      bypassCache?: boolean;
    }
  | {
      type: 'ABORT';
      requestId: string;
    };

export type StreamPortServerMessage =
  | {
      type: 'DELTA';
      requestId: string;
      delta: string;
      fullText: string;
    }
  | {
      type: 'DONE';
      requestId: string;
      text: string;
      fromCache: boolean;
    }
  | {
      type: 'ERROR';
      requestId: string;
      error: string;
      code?: string;
    };
