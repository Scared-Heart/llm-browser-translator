import { DEFAULT_CUSTOM_PROMPT } from './prompts';
import { createDefaultProfiles, getProviderPreset, PROVIDER_PRESETS } from './providers';
import type {
  DisplayMode,
  ExtensionSettings,
  HoverTranslateKey,
  InputTranslateMode,
  ProviderId,
  ProviderProfile,
  SelectionTriggerMode,
  TargetLanguageCode,
  TranslationScope,
  TranslationStyle,
  TranslationTheme,
  YoutubeSubtitleDisplayMode,
  YoutubeSubtitleStyle,
} from './types';

export const SETTINGS_STORAGE_KEY = 'lumina_translate_settings_v1';
export const CURRENT_SETTINGS_VERSION = 1;

const VALID_PROVIDERS = new Set<ProviderId>(
  Object.keys(PROVIDER_PRESETS) as ProviderId[],
);
const VALID_STYLES = new Set<TranslationStyle>([
  'natural',
  'academic',
  'concise',
  'technical',
  'custom',
]);
const VALID_DISPLAY_MODES = new Set<DisplayMode>(['bilingual', 'replace']);
const VALID_SELECTION_MODES = new Set<SelectionTriggerMode>([
  'icon',
  'auto',
  'off',
]);
const VALID_THEMES = new Set<TranslationTheme>([
  'left-border',
  'underline',
  'weakened',
  'highlight',
  'paper',
  'mask',
  'minimal',
]);
const VALID_HOVER_KEYS = new Set<HoverTranslateKey>([
  'Alt',
  'Control',
  'Shift',
  'off',
]);
const VALID_INPUT_MODES = new Set<InputTranslateMode>(['triple-space', 'off']);
const VALID_SCOPES = new Set<TranslationScope>(['main', 'full']);
const VALID_YT_DISPLAY_MODES = new Set<YoutubeSubtitleDisplayMode>([
  'bilingual',
  'translation',
]);
const VALID_YT_STYLES = new Set<YoutubeSubtitleStyle>(['box', 'outline']);
export const DEFAULT_YOUTUBE_TRANSLATION_COLOR = '#ffe08a';

/** 规整颜色值：仅接受 #RGB / #RRGGBB，空串表示复用主题配色 */
export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '') return '';
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return fallback;
}

const VALID_LANGS = new Set<TargetLanguageCode>([
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'ru',
]);

export function createDefaultSettings(): ExtensionSettings {
  const defaultProvider: ProviderId = 'openai';
  const preset = getProviderPreset(defaultProvider);
  return {
    version: CURRENT_SETTINGS_VERSION,
    provider: defaultProvider,
    baseUrl: preset.defaultBaseUrl,
    apiKey: '',
    model: preset.defaultModel,
    profiles: createDefaultProfiles(),
    temperature: 0.2,
    targetLang: 'zh-CN',
    displayMode: 'bilingual',
    style: 'natural',
    customPrompt: DEFAULT_CUSTOM_PROMPT,
    glossary: '',
    selectionMode: 'icon',
    concurrency: 3,
    batchSize: 6,
    domainBlocklist: [],
    translationTheme: 'left-border',
    showFloatingBall: true,
    floatingBallY: 58,
    hoverTranslateKey: 'Alt',
    inputTranslateMode: 'triple-space',
    inputTargetLang: 'en',
    translationScope: 'main',
    translatePageTitle: true,
    alwaysTranslateDomains: [],
    youtubeEnabled: true,
    youtubeAutoEnable: true,
    youtubeDisplayMode: 'bilingual',
    youtubeFontScale: 100,
    youtubeTranslationColor: DEFAULT_YOUTUBE_TRANSLATION_COLOR,
    youtubeSubtitleStyle: 'box',
    youtubeBottomOffset: 12,
  };
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeDomainRule(rule: string): string {
  const trimmed = rule.trim().toLowerCase();
  if (!trimmed) return '';
  // Strip protocol & path if user pasted a full URL
  const withoutProto = trimmed.replace(/^https?:\/\//, '');
  const hostOnly = withoutProto.split('/')[0]?.split('?')[0]?.split('#')[0] ?? '';
  return hostOnly.replace(/:\d+$/, '').trim();
}

export function sanitizeDomainList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const rule = normalizeDomainRule(item);
    if (!rule || seen.has(rule)) continue;
    seen.add(rule);
    cleaned.push(rule);
  }
  return cleaned;
}

export function sanitizeSettings(
  raw: Partial<ExtensionSettings> | null | undefined,
): ExtensionSettings {
  const defaults = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;

  const provider: ProviderId =
    raw.provider && VALID_PROVIDERS.has(raw.provider)
      ? raw.provider
      : defaults.provider;

  const profiles: Record<ProviderId, ProviderProfile> = createDefaultProfiles();
  if (raw.profiles && typeof raw.profiles === 'object') {
    for (const pid of VALID_PROVIDERS) {
      const incoming = raw.profiles[pid];
      if (incoming && typeof incoming === 'object') {
        profiles[pid] = {
          baseUrl:
            typeof incoming.baseUrl === 'string' && incoming.baseUrl.trim()
              ? incoming.baseUrl.trim()
              : profiles[pid].baseUrl,
          apiKey: typeof incoming.apiKey === 'string' ? incoming.apiKey.trim() : '',
          model:
            typeof incoming.model === 'string' && incoming.model.trim()
              ? incoming.model.trim()
              : profiles[pid].model,
        };
      }
    }
  }

  const preset = getProviderPreset(provider);
  const baseUrl =
    typeof raw.baseUrl === 'string' && raw.baseUrl.trim()
      ? raw.baseUrl.trim()
      : profiles[provider].baseUrl || preset.defaultBaseUrl;
  const apiKey =
    typeof raw.apiKey === 'string' ? raw.apiKey.trim() : profiles[provider].apiKey;
  const model =
    typeof raw.model === 'string' && raw.model.trim()
      ? raw.model.trim()
      : profiles[provider].model || preset.defaultModel;

  // Keep active provider profile in sync
  profiles[provider] = { baseUrl, apiKey, model };

  return {
    version: CURRENT_SETTINGS_VERSION,
    provider,
    baseUrl,
    apiKey,
    model,
    profiles,
    temperature: Math.round(clampNumber(raw.temperature, 0, 1.5, defaults.temperature) * 100) / 100,
    targetLang:
      raw.targetLang && VALID_LANGS.has(raw.targetLang)
        ? raw.targetLang
        : defaults.targetLang,
    displayMode:
      raw.displayMode && VALID_DISPLAY_MODES.has(raw.displayMode)
        ? raw.displayMode
        : defaults.displayMode,
    style: raw.style && VALID_STYLES.has(raw.style) ? raw.style : defaults.style,
    customPrompt:
      typeof raw.customPrompt === 'string'
        ? raw.customPrompt
        : defaults.customPrompt,
    glossary: typeof raw.glossary === 'string' ? raw.glossary : defaults.glossary,
    selectionMode:
      raw.selectionMode && VALID_SELECTION_MODES.has(raw.selectionMode)
        ? raw.selectionMode
        : defaults.selectionMode,
    concurrency: Math.round(clampNumber(raw.concurrency, 1, 6, defaults.concurrency)),
    batchSize: Math.round(clampNumber(raw.batchSize, 1, 12, defaults.batchSize)),
    domainBlocklist: sanitizeDomainList(raw.domainBlocklist),
    translationTheme:
      raw.translationTheme && VALID_THEMES.has(raw.translationTheme)
        ? raw.translationTheme
        : defaults.translationTheme,
    showFloatingBall:
      typeof raw.showFloatingBall === 'boolean'
        ? raw.showFloatingBall
        : defaults.showFloatingBall,
    floatingBallY: Math.round(
      clampNumber(raw.floatingBallY, 10, 90, defaults.floatingBallY),
    ),
    hoverTranslateKey:
      raw.hoverTranslateKey && VALID_HOVER_KEYS.has(raw.hoverTranslateKey)
        ? raw.hoverTranslateKey
        : defaults.hoverTranslateKey,
    inputTranslateMode:
      raw.inputTranslateMode && VALID_INPUT_MODES.has(raw.inputTranslateMode)
        ? raw.inputTranslateMode
        : defaults.inputTranslateMode,
    inputTargetLang:
      raw.inputTargetLang && VALID_LANGS.has(raw.inputTargetLang)
        ? raw.inputTargetLang
        : defaults.inputTargetLang,
    translationScope:
      raw.translationScope && VALID_SCOPES.has(raw.translationScope)
        ? raw.translationScope
        : defaults.translationScope,
    translatePageTitle:
      typeof raw.translatePageTitle === 'boolean'
        ? raw.translatePageTitle
        : defaults.translatePageTitle,
    alwaysTranslateDomains: sanitizeDomainList(raw.alwaysTranslateDomains),
    youtubeEnabled:
      typeof raw.youtubeEnabled === 'boolean' ? raw.youtubeEnabled : defaults.youtubeEnabled,
    youtubeAutoEnable:
      typeof raw.youtubeAutoEnable === 'boolean'
        ? raw.youtubeAutoEnable
        : defaults.youtubeAutoEnable,
    youtubeDisplayMode:
      raw.youtubeDisplayMode && VALID_YT_DISPLAY_MODES.has(raw.youtubeDisplayMode)
        ? raw.youtubeDisplayMode
        : defaults.youtubeDisplayMode,
    youtubeFontScale: Math.round(
      clampNumber(raw.youtubeFontScale, 60, 200, defaults.youtubeFontScale),
    ),
    youtubeTranslationColor: sanitizeHexColor(
      raw.youtubeTranslationColor,
      defaults.youtubeTranslationColor,
    ),
    youtubeSubtitleStyle:
      raw.youtubeSubtitleStyle && VALID_YT_STYLES.has(raw.youtubeSubtitleStyle)
        ? raw.youtubeSubtitleStyle
        : defaults.youtubeSubtitleStyle,
    youtubeBottomOffset:
      Math.round(clampNumber(raw.youtubeBottomOffset, 2, 80, defaults.youtubeBottomOffset) * 10) /
      10,
  };
}

/**
 * Checks whether a hostname/URL matches any domain rule in a list.
 * Supports:
 * - exact match (`github.com` also matches `sub.github.com`)
 * - wildcard prefix (`*.example.com` matches `a.example.com` and `example.com`)
 * - arbitrary glob wildcards (`*internal*.corp.net`)
 */
export function isDomainMatched(
  hostnameOrUrl: string,
  rules: string[],
): boolean {
  if (!hostnameOrUrl || !rules || rules.length === 0) return false;

  const host = extractHostname(hostnameOrUrl);
  if (!host) return false;

  for (const rawRule of rules) {
    const rule = normalizeDomainRule(rawRule);
    if (!rule) continue;

    if (rule.startsWith('*.')) {
      const suffix = rule.slice(2);
      if (host === suffix || host.endsWith(`.${suffix}`)) return true;
      continue;
    }

    if (rule.includes('*')) {
      const escaped = rule
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`, 'i').test(host)) return true;
      continue;
    }

    if (host === rule || host.endsWith(`.${rule}`)) {
      return true;
    }
  }

  return false;
}

export function isDomainBlocked(
  hostnameOrUrl: string,
  blocklist: string[],
): boolean {
  return isDomainMatched(hostnameOrUrl, blocklist);
}

export function isDomainAlwaysTranslated(
  hostnameOrUrl: string,
  alwaysList: string[],
): boolean {
  return isDomainMatched(hostnameOrUrl, alwaysList);
}

export function extractHostname(hostnameOrUrl: string): string {
  const trimmed = hostnameOrUrl.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.toLowerCase();
    }
    return new URL(`https://${trimmed}`).hostname.toLowerCase();
  } catch {
    return normalizeDomainRule(trimmed);
  }
}

export function isProviderConfigured(settings: ExtensionSettings): boolean {
  const preset = getProviderPreset(settings.provider);
  if (!settings.baseUrl.trim() || !settings.model.trim()) return false;
  if (preset.requiresApiKey && !settings.apiKey.trim()) return false;
  return true;
}

export function exportSettingsJson(
  settings: ExtensionSettings,
  includeApiKey = false,
): string {
  const clone: ExtensionSettings = structuredClone(settings);
  if (!includeApiKey) {
    clone.apiKey = '';
    for (const key of Object.keys(clone.profiles) as ProviderId[]) {
      clone.profiles[key].apiKey = '';
    }
  }
  return JSON.stringify(clone, null, 2);
}

export function parseImportedSettingsJson(
  jsonText: string,
  currentSettings: ExtensionSettings,
): ExtensionSettings {
  const parsed = JSON.parse(jsonText) as Partial<ExtensionSettings>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('无效的配置文件格式：根节点必须是 JSON 对象');
  }

  // Preserve existing API keys if imported JSON left them blank
  const mergedProfiles = structuredClone(currentSettings.profiles);
  if (parsed.profiles && typeof parsed.profiles === 'object') {
    for (const pid of VALID_PROVIDERS) {
      const inc = parsed.profiles[pid];
      if (inc && typeof inc === 'object') {
        mergedProfiles[pid] = {
          baseUrl: inc.baseUrl?.trim() || mergedProfiles[pid].baseUrl,
          model: inc.model?.trim() || mergedProfiles[pid].model,
          apiKey: inc.apiKey?.trim() || mergedProfiles[pid].apiKey,
        };
      }
    }
  }

  const nextProvider =
    parsed.provider && VALID_PROVIDERS.has(parsed.provider)
      ? parsed.provider
      : currentSettings.provider;

  const preservedApiKey =
    typeof parsed.apiKey === 'string' && parsed.apiKey.trim()
      ? parsed.apiKey.trim()
      : mergedProfiles[nextProvider]?.apiKey ?? '';

  return sanitizeSettings({
    ...currentSettings,
    ...parsed,
    apiKey: preservedApiKey,
    profiles: mergedProfiles,
  });
}

/* ---------------- Chrome Storage Wrappers ---------------- */

export async function loadSettings(): Promise<ExtensionSettings> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const result = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return sanitizeSettings(
      result[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined,
    );
  }
  return createDefaultSettings();
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const nextProvider = patch.provider ?? current.provider;
  const mergedProfiles = structuredClone(current.profiles);

  if (patch.profiles) {
    for (const pid of VALID_PROVIDERS) {
      if (patch.profiles[pid]) {
        mergedProfiles[pid] = {
          ...mergedProfiles[pid],
          ...patch.profiles[pid],
        };
      }
    }
  }

  // If switching provider without explicitly overriding baseUrl/apiKey/model, pull from saved profile
  const switchingProvider =
    patch.provider !== undefined && patch.provider !== current.provider;
  const nextBaseUrl =
    patch.baseUrl ??
    (switchingProvider ? mergedProfiles[nextProvider].baseUrl : current.baseUrl);
  const nextApiKey =
    patch.apiKey ??
    (switchingProvider ? mergedProfiles[nextProvider].apiKey : current.apiKey);
  const nextModel =
    patch.model ??
    (switchingProvider ? mergedProfiles[nextProvider].model : current.model);

  const sanitized = sanitizeSettings({
    ...current,
    ...patch,
    provider: nextProvider,
    baseUrl: nextBaseUrl,
    apiKey: nextApiKey,
    model: nextModel,
    profiles: mergedProfiles,
  });

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: sanitized });
  }
  return sanitized;
}
