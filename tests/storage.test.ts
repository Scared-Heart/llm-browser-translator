import { describe, expect, it } from 'vitest';
import { PROVIDER_LIST, PROVIDER_PRESETS } from '../src/shared/providers';
import {
  createDefaultSettings,
  exportSettingsJson,
  isDomainAlwaysTranslated,
  isDomainBlocked,
  isDomainMatched,
  parseImportedSettingsJson,
  sanitizeSettings,
} from '../src/shared/storage';

describe('providers & sanitizeSettings defaults', () => {
  it('exposes all 9 provider presets including SiliconFlow, OpenRouter, and Zhipu', () => {
    expect(PROVIDER_LIST).toHaveLength(9);
    expect(PROVIDER_PRESETS.siliconflow.defaultBaseUrl).toBe(
      'https://api.siliconflow.cn/v1',
    );
    expect(PROVIDER_PRESETS.openrouter.defaultBaseUrl).toBe(
      'https://openrouter.ai/api/v1',
    );
    expect(PROVIDER_PRESETS.zhipu.defaultBaseUrl).toBe(
      'https://open.bigmodel.cn/api/paas/v4',
    );
    const defaults = createDefaultSettings();
    expect(Object.keys(defaults.profiles)).toHaveLength(9);
    expect(defaults.profiles.siliconflow.model).toBe('Qwen/Qwen2.5-7B-Instruct');
    expect(defaults.profiles.openrouter.model).toBe('openai/gpt-4o-mini');
    expect(defaults.profiles.zhipu.model).toBe('glm-4-flash');
  });

  it('provides sensible defaults and clamps out-of-range numeric values including immersive UX fields', () => {
    const defaults = createDefaultSettings();
    expect(defaults.provider).toBe('openai');
    expect(defaults.targetLang).toBe('zh-CN');
    expect(defaults.displayMode).toBe('bilingual');
    expect(defaults.concurrency).toBe(3);
    expect(defaults.batchSize).toBe(6);
    expect(defaults.translationTheme).toBe('left-border');
    expect(defaults.showFloatingBall).toBe(true);
    expect(defaults.floatingBallY).toBe(58);
    expect(defaults.hoverTranslateKey).toBe('Alt');
    expect(defaults.inputTranslateMode).toBe('triple-space');
    expect(defaults.inputTargetLang).toBe('en');
    expect(defaults.translationScope).toBe('main');
    expect(defaults.translatePageTitle).toBe(true);
    expect(defaults.alwaysTranslateDomains).toEqual([]);

    const sanitized = sanitizeSettings({
      concurrency: 99,
      batchSize: -5,
      temperature: 8,
      floatingBallY: 120,
      translationTheme: 'mask',
      hoverTranslateKey: 'Control',
      inputTranslateMode: 'off',
      inputTargetLang: 'ja',
      translationScope: 'full',
      translatePageTitle: false,
      showFloatingBall: false,
      domainBlocklist: ['https://GitHub.com/user/repo', '*.Example.com', 'github.com'],
      alwaysTranslateDomains: ['https://X.com/home', 'news.ycombinator.com'],
    });
    expect(sanitized.concurrency).toBe(6);
    expect(sanitized.batchSize).toBe(1);
    expect(sanitized.temperature).toBe(1.5);
    expect(sanitized.floatingBallY).toBe(90);
    expect(sanitized.translationTheme).toBe('mask');
    expect(sanitized.hoverTranslateKey).toBe('Control');
    expect(sanitized.inputTranslateMode).toBe('off');
    expect(sanitized.inputTargetLang).toBe('ja');
    expect(sanitized.translationScope).toBe('full');
    expect(sanitized.translatePageTitle).toBe(false);
    expect(sanitized.showFloatingBall).toBe(false);
    expect(sanitized.domainBlocklist).toEqual(['github.com', '*.example.com']);
    expect(sanitized.alwaysTranslateDomains).toEqual([
      'x.com',
      'news.ycombinator.com',
    ]);
  });
});

describe('isDomainMatched / isDomainBlocked / isDomainAlwaysTranslated', () => {
  const rules = ['github.com', '*.internal.corp', '*staging*.demo.io'];

  it('matches exact domains, subdomains, wildcard prefixes, and glob patterns', () => {
    expect(isDomainMatched('github.com', rules)).toBe(true);
    expect(isDomainBlocked('github.com', rules)).toBe(true);
    expect(isDomainAlwaysTranslated('docs.github.com', rules)).toBe(true);
    expect(isDomainBlocked('https://api.github.com/repos', rules)).toBe(true);
    expect(isDomainBlocked('notgithub.com', rules)).toBe(false);

    expect(isDomainBlocked('wiki.internal.corp', rules)).toBe(true);
    expect(isDomainBlocked('internal.corp', rules)).toBe(true);

    expect(isDomainBlocked('us-staging-01.demo.io', rules)).toBe(true);
    expect(isDomainBlocked('prod.demo.io', rules)).toBe(false);
  });
});

describe('exportSettingsJson & parseImportedSettingsJson', () => {
  it('strips API keys by default on export and preserves existing keys on import', () => {
    const current = sanitizeSettings({
      ...createDefaultSettings(),
      provider: 'openai',
      apiKey: 'sk-existing-secret',
      model: 'gpt-4o',
    });

    const redacted = exportSettingsJson(current, false);
    expect(redacted).not.toContain('sk-existing-secret');

    const withKey = exportSettingsJson(current, true);
    expect(withKey).toContain('sk-existing-secret');

    const imported = parseImportedSettingsJson(
      JSON.stringify({
        provider: 'openai',
        model: 'gpt-4.1-mini',
        targetLang: 'ja',
        apiKey: '',
      }),
      current,
    );
    expect(imported.model).toBe('gpt-4.1-mini');
    expect(imported.targetLang).toBe('ja');
    // Preserves existing local key when imported JSON omitted it
    expect(imported.apiKey).toBe('sk-existing-secret');
  });
});
