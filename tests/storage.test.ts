import { describe, expect, it } from 'vitest';
import {
  createDefaultSettings,
  exportSettingsJson,
  isDomainBlocked,
  parseImportedSettingsJson,
  sanitizeSettings,
} from '../src/shared/storage';

describe('sanitizeSettings & defaults', () => {
  it('provides sensible defaults and clamps out-of-range numeric values', () => {
    const defaults = createDefaultSettings();
    expect(defaults.provider).toBe('openai');
    expect(defaults.targetLang).toBe('zh-CN');
    expect(defaults.displayMode).toBe('bilingual');
    expect(defaults.concurrency).toBe(3);
    expect(defaults.batchSize).toBe(6);

    const sanitized = sanitizeSettings({
      concurrency: 99,
      batchSize: -5,
      temperature: 8,
      domainBlocklist: ['https://GitHub.com/user/repo', '*.Example.com', 'github.com'],
    });
    expect(sanitized.concurrency).toBe(6);
    expect(sanitized.batchSize).toBe(1);
    expect(sanitized.temperature).toBe(1.5);
    expect(sanitized.domainBlocklist).toEqual(['github.com', '*.example.com']);
  });
});

describe('isDomainBlocked', () => {
  const rules = ['github.com', '*.internal.corp', '*staging*.demo.io'];

  it('matches exact domains, subdomains, wildcard prefixes, and glob patterns', () => {
    expect(isDomainBlocked('github.com', rules)).toBe(true);
    expect(isDomainBlocked('docs.github.com', rules)).toBe(true);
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
