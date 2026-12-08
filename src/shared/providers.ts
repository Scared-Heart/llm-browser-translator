import type { LanguageOption, ProviderId, ProviderPreset, ProviderProfile } from './types';

export const TARGET_LANGUAGES: LanguageOption[] = [
  { code: 'zh-CN', label: '简体中文', englishName: 'Simplified Chinese' },
  { code: 'zh-TW', label: '繁體中文', englishName: 'Traditional Chinese' },
  { code: 'en', label: 'English', englishName: 'English' },
  { code: 'ja', label: '日本語', englishName: 'Japanese' },
  { code: 'ko', label: '한국어', englishName: 'Korean' },
  { code: 'fr', label: 'Français', englishName: 'French' },
  { code: 'de', label: 'Deutsch', englishName: 'German' },
  { code: 'es', label: 'Español', englishName: 'Spanish' },
  { code: 'ru', label: 'Русский', englishName: 'Russian' },
];

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    description: '官方 Chat Completions 接口，速度快、翻译稳定',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelPresets: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsHint: '在 platform.openai.com 获取 API Key',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    description: '高性价比中英互译模型，自然流畅',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    modelPresets: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsHint: '在 platform.deepseek.com 获取 API Key',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    shortName: 'Claude',
    description: 'Messages API 原生接入，细腻语感与长文理解',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    modelPresets: [
      'claude-3-5-haiku-latest',
      'claude-3-7-sonnet-latest',
      'claude-sonnet-4-20250514',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-ant-...',
    docsHint: '在 console.anthropic.com 获取 API Key',
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    description: 'Gemini 原生流式接口，多语言低延迟响应',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    modelPresets: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'AIza...',
    docsHint: '在 aistudio.google.com 获取 API Key',
  },
  siliconflow: {
    id: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    shortName: '硅基流动',
    description: '国内高速推理平台，聚合 Qwen 与 DeepSeek 开源大模型',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    modelPresets: [
      'Qwen/Qwen2.5-7B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-...',
    docsHint: '在 cloud.siliconflow.cn 获取 API Key',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    description: '一站式聚合 OpenAI / Claude / Gemini / DeepSeek 多模型路由',
    protocol: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    modelPresets: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'google/gemini-2.0-flash-001',
      'deepseek/deepseek-chat',
    ],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-or-v1-...',
    docsHint: '在 openrouter.ai/keys 获取 API Key',
  },
  zhipu: {
    id: 'zhipu',
    name: '智谱 GLM',
    shortName: '智谱 GLM',
    description: '国产智谱清言开放平台，GLM-4-Flash 极速低成本翻译',
    protocol: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    modelPresets: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
    requiresApiKey: true,
    apiKeyPlaceholder: '输入智谱 API Key',
    docsHint: '在 open.bigmodel.cn 获取 API Key',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama Local',
    shortName: 'Ollama',
    description: '本地私有部署，零成本、数据完全不出本机',
    protocol: 'openai',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    modelPresets: ['qwen2.5:7b', 'qwen2.5:14b', 'llama3.1:8b', 'gemma3:12b'],
    requiresApiKey: false,
    apiKeyPlaceholder: '本地 Ollama 通常无需填写 Key',
    docsHint: '请确认本地 Ollama 服务已运行（默认端口 11434）',
  },
  custom: {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    shortName: '自定义接口',
    description: '兼容 OpenAI 格式的任意中转 / vLLM / OneAPI 服务',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelPresets: ['gpt-4o-mini', 'deepseek-chat', 'Qwen/Qwen2.5-72B-Instruct'],
    requiresApiKey: false,
    apiKeyPlaceholder: 'sk-...（视服务端要求填写）',
    docsHint: '填写兼容 /chat/completions 的 Base URL 与模型名称',
  },
};

export const PROVIDER_LIST: ProviderPreset[] = [
  PROVIDER_PRESETS.openai,
  PROVIDER_PRESETS.deepseek,
  PROVIDER_PRESETS.anthropic,
  PROVIDER_PRESETS.gemini,
  PROVIDER_PRESETS.siliconflow,
  PROVIDER_PRESETS.openrouter,
  PROVIDER_PRESETS.zhipu,
  PROVIDER_PRESETS.ollama,
  PROVIDER_PRESETS.custom,
];

export function getProviderPreset(provider: ProviderId): ProviderPreset {
  return PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.openai;
}

export function getLanguageOption(code: string): LanguageOption {
  return (
    TARGET_LANGUAGES.find((lang) => lang.code === code) ?? TARGET_LANGUAGES[0]
  );
}

export function createDefaultProfiles(): Record<ProviderId, ProviderProfile> {
  return {
    openai: {
      baseUrl: PROVIDER_PRESETS.openai.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.openai.defaultModel,
    },
    deepseek: {
      baseUrl: PROVIDER_PRESETS.deepseek.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.deepseek.defaultModel,
    },
    anthropic: {
      baseUrl: PROVIDER_PRESETS.anthropic.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.anthropic.defaultModel,
    },
    gemini: {
      baseUrl: PROVIDER_PRESETS.gemini.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.gemini.defaultModel,
    },
    siliconflow: {
      baseUrl: PROVIDER_PRESETS.siliconflow.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.siliconflow.defaultModel,
    },
    openrouter: {
      baseUrl: PROVIDER_PRESETS.openrouter.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.openrouter.defaultModel,
    },
    zhipu: {
      baseUrl: PROVIDER_PRESETS.zhipu.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.zhipu.defaultModel,
    },
    ollama: {
      baseUrl: PROVIDER_PRESETS.ollama.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.ollama.defaultModel,
    },
    custom: {
      baseUrl: PROVIDER_PRESETS.custom.defaultBaseUrl,
      apiKey: '',
      model: PROVIDER_PRESETS.custom.defaultModel,
    },
  };
}
