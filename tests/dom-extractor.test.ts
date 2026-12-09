// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  extractBlockText,
  extractTranslatableBlocks,
  findNearestTranslatableBlock,
  hasExcludedAncestor,
  isAlreadyInTargetLanguage,
  isVideoPlayerElement,
  isTranslatableText,
  resolveExtractionRoot,
} from '../src/content/dom-extractor';

describe('isAlreadyInTargetLanguage & isTranslatableText', () => {
  it('detects Chinese, Japanese, Korean, and English heuristics accurately', () => {
    expect(isAlreadyInTargetLanguage('这是一段纯中文的测试段落。', 'zh-CN')).toBe(true);
    expect(isAlreadyInTargetLanguage('Large language models translate text.', 'zh-CN')).toBe(false);
    // Japanese text with Kanji + Hiragana must NOT be mistaken for Chinese
    expect(
      isAlreadyInTargetLanguage('良い翻訳ツールは文脈を橋渡しします。', 'zh-CN'),
    ).toBe(false);
    expect(
      isAlreadyInTargetLanguage('良い翻訳ツールは文脈を橋渡しします。', 'ja'),
    ).toBe(true);
    expect(isAlreadyInTargetLanguage('안녕하세요 번역 테스트입니다.', 'ko')).toBe(true);
    expect(
      isAlreadyInTargetLanguage('This sentence is written in English.', 'en'),
    ).toBe(true);
  });

  it('skips URLs, emails, pure numbers, and symbols', () => {
    expect(isTranslatableText('https://example.com/docs', 'zh-CN')).toBe(false);
    expect(isTranslatableText('hello@example.com', 'zh-CN')).toBe(false);
    expect(isTranslatableText('2026-12-08 14:30:00 ($99.50)', 'zh-CN')).toBe(false);
    expect(isTranslatableText('A', 'zh-CN')).toBe(false);
    expect(isTranslatableText('Hello world!', 'zh-CN')).toBe(true);
  });
});

describe('extractTranslatableBlocks', () => {
  it('skips code, pre, script, style, notranslate, hidden, contenteditable, and already-target-lang blocks', () => {
    document.body.innerHTML = `
      <main id="root">
        <h1>Welcome to Lumina Translate</h1>
        <p>This English paragraph should be extracted cleanly.</p>
        <p>这段文字本身已经是简体中文，不需要重复翻译。</p>
        <p>Use <code>chrome.runtime.connect</code> to stream tokens in real time.</p>
        <p><code>onlyInlineCode()</code></p>
        <pre><code>const x = "never translate code blocks";</code></pre>
        <script>console.log("ignore script");</script>
        <style>.ignored { color: red; }</style>
        <p class="notranslate">Do not translate this class-marked block.</p>
        <p translate="no">Do not translate this attribute-marked block.</p>
        <p hidden>Hidden paragraph must be ignored.</p>
        <p style="display: none">Display none paragraph must be ignored.</p>
        <div contenteditable="true"><p>Editable editor text should be ignored.</p></div>
        <lumina-translation data-lumina-owned="true">已有译文节点</lumina-translation>
      </main>
    `;

    const root = document.getElementById('root')!;
    const blocks = extractTranslatableBlocks(root, 'zh-CN');
    const texts = blocks.map((b) => b.text);

    expect(texts).toEqual([
      'Welcome to Lumina Translate',
      'This English paragraph should be extracted cleanly.',
      'Use chrome.runtime.connect to stream tokens in real time.',
    ]);
  });

  it('avoids duplicating nested candidate blocks such as blockquote > p and li > p', () => {
    document.body.innerHTML = `
      <section id="nested">
        <blockquote>
          <p>Quoted insight inside a paragraph.</p>
        </blockquote>
        <ul>
          <li><p>First list item wrapped in paragraph.</p></li>
          <li>Second direct list item.</li>
        </ul>
      </section>
    `;

    const root = document.getElementById('nested')!;
    const blocks = extractTranslatableBlocks(root, 'zh-CN');

    expect(blocks.map((b) => ({ tag: b.element.tagName, text: b.text }))).toEqual([
      { tag: 'P', text: 'Quoted insight inside a paragraph.' },
      { tag: 'P', text: 'First list item wrapped in paragraph.' },
      { tag: 'LI', text: 'Second direct list item.' },
    ]);
  });

  it('extracts X/Twitter tweetText with inline spans, links, and emoji <img alt>, plus bio, quote tweet, and link cards', () => {
    document.body.innerHTML = `
      <main id="x-root">
        <div data-testid="UserDescription" dir="auto"><span>Open-source builder working on browser extensions.</span></div>

        <article data-testid="tweet">
          <div data-testid="User-Name">
            <a href="/alice"><span>Alice Dev</span><span>@alice_dev</span></a>
            <time>2h</time>
          </div>
          <div data-testid="tweetText" lang="en" dir="auto"><span>Testing X translation with </span><a href="/hashtag/ai">#AI</a><span> and emoji </span><img alt="🤓" src="emoji.svg" /><span> right now!</span></div>

          <div role="link" tabindex="0">
            <div data-testid="tweetText" lang="ja" dir="auto"><span>引用ポストも自然な日本語から翻訳されるべきです。</span></div>
          </div>

          <div data-testid="card.wrapper">
            <div data-testid="card.layoutSmall.detail">
              <div>github.com</div>
              <div dir="auto"><span>Lumina Translate: React-safe MV3 Extension</span></div>
            </div>
          </div>

          <div role="group">
            <div role="button" data-testid="reply"><span>42</span></div>
            <div role="button" data-testid="like"><span>1.2K</span></div>
          </div>
        </article>
      </main>
    `;

    const root = document.getElementById('x-root')!;
    const blocks = extractTranslatableBlocks(root, 'zh-CN');
    const texts = blocks.map((b) => b.text);

    expect(texts).toEqual([
      'Open-source builder working on browser extensions.',
      'Testing X translation with #AI and emoji 🤓 right now!',
      '引用ポストも自然な日本語から翻訳されるべきです。',
      'Lumina Translate: React-safe MV3 Extension',
    ]);
  });

  it('preserves short emoji <img alt> and ignores long descriptive image alt text in extractBlockText', () => {
    document.body.innerHTML = `
      <div id="t1"><span>Launch day </span><img alt="🚀" src="r.png" /><span> feels great</span><img alt="A full screenshot of dashboard" src="s.png" /></div>
    `;
    const el = document.getElementById('t1')!;
    expect(extractBlockText(el)).toBe('Launch day 🚀 feels great');
  });

  it('skips 2-char Chinese tweets/replies like "可以" or "好的" when targetLang is zh-CN', () => {
    expect(isAlreadyInTargetLanguage('可以', 'zh-CN')).toBe(true);
    expect(isAlreadyInTargetLanguage('好的', 'zh-CN')).toBe(true);
    expect(isAlreadyInTargetLanguage('可以', 'zh-TW')).toBe(true);
    expect(isTranslatableText('可以', 'zh-CN')).toBe(false);
    expect(isTranslatableText('好的', 'zh-CN')).toBe(false);
    // Still translates into English
    expect(isTranslatableText('可以', 'en')).toBe(true);

    document.body.innerHTML = `
      <main id="zh-replies">
        <article data-testid="tweet">
          <div data-testid="tweetText" lang="zh" dir="auto"><span>可以</span></div>
        </article>
        <article data-testid="tweet">
          <div data-testid="tweetText" lang="zh" dir="auto"><span>好的</span></div>
        </article>
        <article data-testid="tweet">
          <div data-testid="tweetText" lang="en" dir="auto"><span>Sounds good!</span></div>
        </article>
      </main>
    `;

    const blocks = extractTranslatableBlocks(
      document.getElementById('zh-replies')!,
      'zh-CN',
    );
    expect(blocks.map((b) => b.text)).toEqual(['Sounds good!']);
  });

  it('skips already-translated [data-lumina-block="true"] elements and avoids re-wrapping parents on incremental scans', () => {
    document.body.innerHTML = `
      <main id="inc">
        <article data-testid="tweet">
          <div class="wrapper">
            <div data-testid="tweetText" data-lumina-block="true" lang="en" dir="auto">
              <span>Already translated tweet text.</span>
              <lumina-translation data-lumina-owned="true" data-state="done">已翻译的推文文本。</lumina-translation>
            </div>
          </div>
        </article>
        <article data-testid="tweet">
          <div class="wrapper">
            <div data-testid="tweetText" lang="en" dir="auto">
              <span>Brand new dynamically appended tweet.</span>
            </div>
          </div>
        </article>
      </main>
    `;

    const blocks = extractTranslatableBlocks(
      document.getElementById('inc')!,
      'zh-CN',
    );
    expect(blocks.map((b) => b.text)).toEqual([
      'Brand new dynamically appended tweet.',
    ]);
  });

  it('supports generic SPA fallback divs inside <article>/<main> while skipping chrome, handles, timestamps, and metrics', () => {
    document.body.innerHTML = `
      <main id="spa-generic">
        <nav><div dir="auto">Navigation menu should never translate here.</div></nav>
        <article>
          <div dir="auto">@handle_only</div>
          <div dir="auto">2h</div>
          <div dir="auto">Dec 8</div>
          <div dir="auto">1.2K</div>
          <div dir="auto">Follow</div>
          <div role="button"><div dir="auto">Click this button label</div></div>
          <div lang="en">Generic SPA post content rendered inside a plain div with lang attribute.</div>
        </article>
      </main>
    `;

    const blocks = extractTranslatableBlocks(
      document.getElementById('spa-generic')!,
      'zh-CN',
    );
    expect(blocks.map((b) => b.text)).toEqual([
      'Generic SPA post content rendered inside a plain div with lang attribute.',
    ]);
  });

  it('treats an element excluded itself safely in hasExcludedAncestor', () => {
    document.body.innerHTML = `
      <div id="excluded-self" class="notranslate">Do not translate me</div>
    `;
    const el = document.getElementById('excluded-self')!;
    expect(hasExcludedAncestor(el, el)).toBe(true);
  });

  it('scopes extraction to primary content regions in main mode and falls back gracefully when main has no translatable blocks', () => {
    document.body.innerHTML = `
      <div id="page">
        <header><p>Site header announcement banner.</p></header>
        <aside><p>Related sidebar widget links.</p></aside>
        <main>
          <article>
            <h1>Primary Article Headline</h1>
            <p>Main article body paragraph that should be translated.</p>
          </article>
        </main>
        <footer><p>Copyright footer legal notice.</p></footer>
      </div>
    `;

    const page = document.getElementById('page')!;
    const mainRoots = resolveExtractionRoot(page, 'main');
    expect(mainRoots).toHaveLength(1);
    expect(mainRoots[0].tagName).toBe('MAIN');

    const mainBlocks = extractTranslatableBlocks(page, 'zh-CN', 'main');
    expect(mainBlocks.map((b) => b.text)).toEqual([
      'Primary Article Headline',
      'Main article body paragraph that should be translated.',
    ]);

    const fullBlocks = extractTranslatableBlocks(page, 'zh-CN', 'full');
    expect(fullBlocks.map((b) => b.text)).toEqual([
      'Site header announcement banner.',
      'Related sidebar widget links.',
      'Primary Article Headline',
      'Main article body paragraph that should be translated.',
      'Copyright footer legal notice.',
    ]);

    // Fallback test: empty <main> with prose outside should fall back to full root
    document.body.innerHTML = `
      <div id="fallback-page">
        <main></main>
        <section><p>Fallback body paragraph outside empty main.</p></section>
      </div>
    `;
    const fallbackBlocks = extractTranslatableBlocks(
      document.getElementById('fallback-page')!,
      'zh-CN',
      'main',
    );
    expect(fallbackBlocks.map((b) => b.text)).toEqual([
      'Fallback body paragraph outside empty main.',
    ]);
  });

  it('resolves the nearest translatable block (and existing translated block for toggle-off) in findNearestTranslatableBlock', () => {
    document.body.innerHTML = `
      <main id="hover-root">
        <p id="p1">Hovering inside <strong id="p1-strong">this paragraph</strong> should resolve to p1.</p>
        <article data-testid="tweet">
          <div id="t1" data-testid="tweetText" lang="en" dir="auto"><span id="t1-span">Single tweet hover translation test.</span></div>
        </article>
        <p id="p2" data-lumina-block="true">Already translated paragraph.<lumina-translation id="p2-tr" data-lumina-owned="true">已翻译段落。</lumina-translation></p>
      </main>
    `;

    const root = document.getElementById('hover-root')!;
    const hitP = findNearestTranslatableBlock(
      document.getElementById('p1-strong'),
      root,
      'zh-CN',
    );
    expect(hitP?.element.id).toBe('p1');

    const hitTweet = findNearestTranslatableBlock(
      document.getElementById('t1-span'),
      root,
      'zh-CN',
    );
    expect(hitTweet?.element.id).toBe('t1');

    // Hovering over <lumina-translation> resolves to parent [data-lumina-block] for toggle-off
    const hitExisting = findNearestTranslatableBlock(
      document.getElementById('p2-tr'),
      root,
      'zh-CN',
    );
    expect(hitExisting?.element.id).toBe('p2');
  });
});

describe('YouTube 播放器 DOM 保护', () => {
  it('整页翻译跳过播放器内部控件、原生字幕与 Lumina 字幕叠加层', () => {
    document.body.innerHTML = `
      <div id="page">
        <ytd-player id="ytd-player">
          <div id="movie_player" class="html5-video-player">
            <div class="ytp-caption-window-container">
              <div class="caption-window"><span class="ytp-caption-segment">Native caption text in English.</span></div>
            </div>
            <div class="ytp-chrome-bottom"><div class="ytp-time-display"><span>Settings and playback speed menu</span></div></div>
            <div id="lumina-yt-subtitle-host" data-lumina-owned="true">Overlay subtitle text here.</div>
          </div>
        </ytd-player>
        <h1 id="video-title">How Large Language Models Actually Work</h1>
        <div id="description"><p>In this video we explain attention step by step.</p></div>
      </div>
    `;
    const root = document.getElementById('page')!;
    const texts = extractTranslatableBlocks(root, 'zh-CN').map((b) => b.text);
    expect(texts).toContain('How Large Language Models Actually Work');
    expect(texts).toContain('In this video we explain attention step by step.');
    expect(texts.some((t) => /Native caption|Settings and playback|Overlay subtitle/.test(t))).toBe(false);

    const segment = document.querySelector('.ytp-caption-segment')!;
    expect(hasExcludedAncestor(segment, root)).toBe(true);
  });

  it('isVideoPlayerElement 识别播放器容器标签、id 与类名', () => {
    document.body.innerHTML = `
      <ytd-player></ytd-player>
      <div id="movie_player"></div>
      <div class="ytp-chrome-top"></div>
      <div class="ytp-endscreen-content"></div>
      <div class="video-description"></div>
    `;
    const [ytdPlayer, moviePlayer, chromeTop, endscreen, desc] = Array.from(document.body.children);
    expect(isVideoPlayerElement(ytdPlayer)).toBe(true);
    expect(isVideoPlayerElement(moviePlayer)).toBe(true);
    expect(isVideoPlayerElement(chromeTop)).toBe(true);
    expect(isVideoPlayerElement(endscreen)).toBe(true);
    expect(isVideoPlayerElement(desc)).toBe(false);
  });
});

