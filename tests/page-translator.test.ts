// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageTranslator } from '../src/content/page-translator';
import { createDefaultSettings } from '../src/shared/storage';
import type { LuminaTransport } from '../src/shared/transport';
import type {
  ExtensionSettings,
  PageTranslationStatus,
} from '../src/shared/types';

function createMockTransport(
  impl?: (texts: string[]) => Promise<string[]>,
): LuminaTransport {
  const settings = createDefaultSettings();
  const idleStatus: PageTranslationStatus = {
    state: 'idle',
    displayMode: 'bilingual',
    translated: 0,
    total: 0,
    failed: 0,
    domain: 'x.com',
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
      translation: `译:${text}`,
      fromCache: false,
    })),
    translateBatch: vi.fn(async ({ texts }) => ({
      translations: impl
        ? await impl(texts)
        : texts.map((t: string) => `【中文】${t}`),
    })),
    translateStream: vi.fn(() => ({ abort: () => {} })),
    togglePageTranslate: vi.fn(async () => idleStatus),
    setPageDisplayMode: vi.fn(async () => idleStatus),
    getPageStatus: vi.fn(async () => idleStatus),
  };
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for condition');
}

describe('PageTranslator (React-safe non-reparenting & MutationObserver)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('lumina-status-host')?.remove();
  });

  it('never reparents existing children inside tweetText during bilingual, replace, and restore', async () => {
    document.body.innerHTML = `
      <main id="timeline">
        <article data-testid="tweet">
          <div data-testid="tweetText" lang="en" dir="auto" style="font-size: 15px; line-height: 20px; color: rgb(15, 20, 25);">
            <span id="orig-span">Hello X timeline with </span>
            <a id="orig-link" href="https://x.com/hashtag/ai">#AI</a>
            <img id="orig-emoji" alt="🤓" src="nerd.svg" />
          </div>
        </article>
      </main>
    `;

    const root = document.getElementById('timeline')!;
    const tweetText = root.querySelector<HTMLElement>('[data-testid="tweetText"]')!;
    const origSpan = document.getElementById('orig-span')!;
    const origLink = document.getElementById('orig-link')!;
    const origEmoji = document.getElementById('orig-emoji')!;

    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport();
    const translator = new PageTranslator({
      root,
      domain: 'x.com',
      transport,
      getSettings: () => settings,
    });

    await translator.start('bilingual');
    await waitFor(() => translator.getStatus().state === 'done');

    // React-safe assertion: zero reparenting, zero [data-lumina-orig] wrappers
    expect(tweetText.querySelector('[data-lumina-orig]')).toBeNull();
    expect(origSpan.parentElement).toBe(tweetText);
    expect(origLink.parentElement).toBe(tweetText);
    expect(origEmoji.parentElement).toBe(tweetText);

    const translationEl = tweetText.querySelector('lumina-translation');
    expect(translationEl).not.toBeNull();
    expect(translationEl?.getAttribute('data-state')).toBe('done');
    expect(translationEl?.textContent).toContain('【中文】');
    expect(translationEl?.textContent).toContain('🤓');

    // Switch to replace mode: still zero reparenting
    translator.setDisplayMode('replace');
    expect(tweetText.getAttribute('data-lumina-mode')).toBe('replace');
    expect(origSpan.parentElement).toBe(tweetText);
    expect(origLink.parentElement).toBe(tweetText);
    expect(tweetText.style.getPropertyValue('--lumina-fs')).toBe('15px');

    // Restore: cleans up translation element, attributes, and CSS custom props without touching children
    translator.restore();
    expect(tweetText.querySelector('lumina-translation')).toBeNull();
    expect(tweetText.hasAttribute('data-lumina-block')).toBe(false);
    expect(tweetText.hasAttribute('data-lumina-mode')).toBe(false);
    expect(tweetText.style.getPropertyValue('--lumina-fs')).toBe('');
    expect(tweetText.style.getPropertyValue('--lumina-lh')).toBe('');
    expect(tweetText.style.getPropertyValue('--lumina-color')).toBe('');
    expect(origSpan.parentElement).toBe(tweetText);
    expect(origLink.parentElement).toBe(tweetText);
    expect(origEmoji.parentElement).toBe(tweetText);

    translator.destroy();
  });

  it('automatically discovers and translates dynamically appended tweets via MutationObserver', async () => {
    document.body.innerHTML = `
      <main id="feed">
        <article data-testid="tweet">
          <div data-testid="tweetText" lang="en" dir="auto"><span>Initial tweet on timeline.</span></div>
        </article>
      </main>
    `;

    const feed = document.getElementById('feed')!;
    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport();
    const translator = new PageTranslator({
      root: feed,
      domain: 'x.com',
      transport,
      getSettings: () => settings,
    });

    await translator.start('bilingual');
    await waitFor(() => translator.getStatus().state === 'done');
    expect(translator.getStatus().translated).toBe(1);

    // Simulate infinite scroll appending 2 new tweets dynamically
    const t2 = document.createElement('article');
    t2.setAttribute('data-testid', 'tweet');
    t2.innerHTML = `<div data-testid="tweetText" lang="en" dir="auto"><span>Second dynamically loaded tweet.</span></div>`;

    const t3 = document.createElement('article');
    t3.setAttribute('data-testid', 'tweet');
    t3.innerHTML = `<div data-testid="tweetText" lang="en" dir="auto"><span>Third dynamically loaded tweet.</span></div>`;

    feed.appendChild(t2);
    feed.appendChild(t3);

    await waitFor(
      () =>
        translator.getStatus().state === 'done' &&
        translator.getStatus().translated === 3,
    );

    const translations = Array.from(
      feed.querySelectorAll('lumina-translation[data-state="done"]'),
    );
    expect(translations).toHaveLength(3);
    expect(translations[1].textContent).toBe(
      '【中文】Second dynamically loaded tweet.',
    );
    expect(translations[2].textContent).toBe(
      '【中文】Third dynamically loaded tweet.',
    );

    // Verify original children of dynamically appended tweets were not reparented
    const span2 = t2.querySelector('span')!;
    expect(span2.parentElement).toBe(t2.querySelector('[data-testid="tweetText"]'));

    translator.destroy();
  });

  it('prunes unmounted virtualized tweets cleanly without stalling status', async () => {
    document.body.innerHTML = `
      <main id="virtual-feed">
        <article id="tweet-1" data-testid="tweet">
          <div data-testid="tweetText" lang="en" dir="auto"><span>First virtualized tweet.</span></div>
        </article>
        <article id="tweet-2" data-testid="tweet">
          <div data-testid="tweetText" lang="en" dir="auto"><span>Second virtualized tweet.</span></div>
        </article>
      </main>
    `;

    const feed = document.getElementById('virtual-feed')!;
    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport();
    const translator = new PageTranslator({
      root: feed,
      domain: 'x.com',
      transport,
      getSettings: () => settings,
    });

    await translator.start('bilingual');
    await waitFor(() => translator.getStatus().state === 'done');
    expect(translator.getStatus().total).toBe(2);

    // Simulate X virtualizer unmounting tweet-1
    document.getElementById('tweet-1')!.remove();
    expect(translator.getStatus().total).toBe(1);
    expect(translator.getStatus().translated).toBe(1);

    translator.destroy();
  });

  it('supports instant theme switching via setTheme(), single-paragraph hover toggle, and document.title translation/restore', async () => {
    document.title = 'Engineering Notes on Resilient Interfaces';
    document.body.innerHTML = `
      <main id="article">
        <p id="para-1"><span id="para-1-span">First English paragraph for hover test.</span></p>
        <p id="para-2">Second English paragraph stays untouched during single hover.</p>
      </main>
    `;

    const settings: ExtensionSettings = createDefaultSettings();
    const transport = createMockTransport();
    const translator = new PageTranslator({
      domain: 'blog.example.com',
      transport,
      getSettings: () => settings,
    });

    // Hover-toggle ONLY para-1
    const toggledOn = await translator.toggleBlockAtElement(
      document.getElementById('para-1-span'),
    );
    expect(toggledOn).toBe(true);
    expect(
      document.querySelector('#para-1 lumina-translation[data-state="done"]')
        ?.textContent,
    ).toBe('译:First English paragraph for hover test.');
    expect(document.querySelector('#para-2 lumina-translation')).toBeNull();

    // Live theme switch updates existing single-hover block immediately
    translator.setTheme('mask');
    expect(
      document.querySelector('#para-1 lumina-translation')?.getAttribute('data-theme'),
    ).toBe('mask');

    // Hover-toggle para-1 again -> removes ONLY para-1 translation
    const toggledOff = await translator.toggleBlockAtElement(
      document.getElementById('para-1-span'),
    );
    expect(toggledOff).toBe(true);
    expect(document.querySelector('#para-1 lumina-translation')).toBeNull();

    // Full-page translation also translates document.title and restores it cleanly
    await translator.start('bilingual');
    await waitFor(
      () =>
        translator.getStatus().state === 'done' &&
        document.title.includes('译:Engineering Notes on Resilient Interfaces'),
    );
    expect(document.title).toBe(
      '译:Engineering Notes on Resilient Interfaces | Engineering Notes on Resilient Interfaces',
    );

    translator.restore();
    expect(document.title).toBe('Engineering Notes on Resilient Interfaces');
    expect(document.querySelectorAll('lumina-translation')).toHaveLength(0);

    translator.destroy();
  });
});
