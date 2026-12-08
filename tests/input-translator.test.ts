// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputTranslator } from '../src/content/input-translator';
import { createDefaultSettings } from '../src/shared/storage';
import type { LuminaTransport } from '../src/shared/transport';
import type {
  ExtensionSettings,
  PageTranslationStatus,
} from '../src/shared/types';

function createMockTransport(
  translateImpl?: (text: string) => Promise<string>,
): LuminaTransport {
  const settings = createDefaultSettings();
  const idleStatus: PageTranslationStatus = {
    state: 'idle',
    displayMode: 'bilingual',
    translated: 0,
    total: 0,
    failed: 0,
    domain: 'example.com',
    excluded: false,
    alwaysTranslate: false,
    translationTheme: 'left-border',
  };
  return {
    getSettings: vi.fn(async () => settings),
    saveSettings: vi.fn(async (partial) => ({ ...settings, ...partial })),
    testConnection: vi.fn(async () => ({ ok: true, latencyMs: 5 })),
    clearCache: vi.fn(async () => {}),
    getCacheStats: vi.fn(async () => ({
      size: 0,
      maxSize: 600,
      hits: 0,
      misses: 0,
    })),
    openOptions: vi.fn(async () => {}),
    translateText: vi.fn(async ({ text }) => ({
      translation: translateImpl ? await translateImpl(text) : `EN:${text}`,
      fromCache: false,
    })),
    translateBatch: vi.fn(async ({ texts }) => ({
      translations: texts.map((t: string) => `EN:${t}`),
    })),
    translateStream: vi.fn(() => ({ abort: () => {} })),
    togglePageTranslate: vi.fn(async () => idleStatus),
    setPageDisplayMode: vi.fn(async () => idleStatus),
    getPageStatus: vi.fn(async () => idleStatus),
  };
}

function pressSpace(el: HTMLElement): void {
  el.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    }),
  );
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for condition');
}

describe('InputTranslator (triple-space translation & undo)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('lumina-input-toast-host')?.remove();
  });

  it('translates textarea on 3 rapid Space presses and restores original text via Undo button', async () => {
    const textarea = document.createElement('textarea');
    textarea.value = '你好世界  ';
    document.body.appendChild(textarea);

    let inputEvents = 0;
    textarea.addEventListener('input', () => {
      inputEvents++;
    });

    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport(async () => 'Hello world');
    const inputTranslator = new InputTranslator({
      domain: 'example.com',
      transport,
      getSettings: () => settings,
    });

    pressSpace(textarea);
    pressSpace(textarea);
    pressSpace(textarea);

    await waitFor(() => textarea.value === 'Hello world');
    expect(transport.translateText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: '你好世界',
        targetLang: 'en',
      }),
    );
    expect(inputEvents).toBeGreaterThanOrEqual(2);

    const toastHost = document.getElementById('lumina-input-toast-host');
    expect(toastHost).not.toBeNull();
    const undoBtn = toastHost?.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[data-action="undo"]',
    );
    expect(undoBtn).not.toBeNull();

    // Clicking Undo restores exact pre-translation Chinese text without trailing spaces
    undoBtn!.click();
    expect(textarea.value).toBe('你好世界');
    expect(document.getElementById('lumina-input-toast-host')).toBeNull();

    inputTranslator.destroy();
  });

  it('translates contenteditable elements on triple-space and skips password inputs or disabled mode', async () => {
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.textContent = '欢迎使用流式翻译  ';
    document.body.appendChild(editable);

    const password = document.createElement('input');
    password.type = 'password';
    password.value = '密码测试  ';
    document.body.appendChild(password);

    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport(async () => 'Welcome to streaming translation');
    const inputTranslator = new InputTranslator({
      domain: 'example.com',
      transport,
      getSettings: () => settings,
    });

    // Password field must never trigger
    pressSpace(password);
    pressSpace(password);
    pressSpace(password);
    await new Promise((r) => setTimeout(r, 40));
    expect(transport.translateText).not.toHaveBeenCalled();

    // Contenteditable triggers cleanly
    pressSpace(editable);
    pressSpace(editable);
    pressSpace(editable);
    await waitFor(() => editable.textContent === 'Welcome to streaming translation');

    // Disabled mode does not trigger
    settings.inputTranslateMode = 'off';
    editable.textContent = '再次测试  ';
    pressSpace(editable);
    pressSpace(editable);
    pressSpace(editable);
    await new Promise((r) => setTimeout(r, 40));
    expect(editable.textContent).toBe('再次测试  ');

    inputTranslator.destroy();
  });
});
