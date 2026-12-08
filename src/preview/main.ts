import '../content/content.css';
import '../popup/popup.css';
import '../options/options.css';
import './preview.css';

import { FloatingBall } from '../content/floating-ball';
import { InputTranslator } from '../content/input-translator';
import { PageTranslator } from '../content/page-translator';
import { SelectionPopup } from '../content/selection-popup';
import { mountOptionsApp } from '../options/options-app';
import { mountPopupApp } from '../popup/popup-app';
import { TRANSLATION_THEMES } from '../shared/prompts';
import type { TranslationTheme } from '../shared/types';
import {
  createPreviewTransport,
  type PreviewEngineMode,
} from './preview-transport';

const PRISM_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 19 2 19 12 2"/><line x1="12" y1="2" x2="12" y2="19" opacity="0.55"/></svg>`;
const EMOJI_NERD_SRC = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"><text x="2" y="18" font-size="18">🤓</text></svg>`;

const DYNAMIC_TWEETS: Array<{
  name: string;
  handle: string;
  time: string;
  lang: string;
  html: string;
  likes: string;
}> = [
  {
    name: 'Elena Vance',
    handle: '@elenavance',
    time: 'Just now',
    lang: 'en',
    html: `<span>Infinite scroll just mounted this new tweet dynamically—</span><a href="#lumina">#LuminaTranslate</a><span> detects it automatically via MutationObserver without breaking React Fiber!</span>`,
    likes: '412',
  },
  {
    name: 'Kenji Sato',
    handle: '@kenji_dev',
    time: '1m',
    lang: 'ja',
    html: `<span>タイムラインをスクロールしても新しく読み込まれたポストが自動的に翻訳されるのは快適ですね。</span>`,
    likes: '189',
  },
];

type PreviewTab = 'webpage' | 'popup' | 'options';

const root = document.getElementById('preview-app');
if (root) {
  root.innerHTML = `
    <div class="pv-root">
      <header class="pv-topbar">
        <div class="pv-brand">
          <div class="pv-brand-mark">${PRISM_SVG}</div>
          <span class="pv-brand-name">Lumina Translate</span>
          <span class="pv-brand-tag">MV3 实时体验台</span>
        </div>

        <nav class="pv-tabs" role="tablist">
          <button type="button" class="pv-tab active" data-pv-tab="webpage">1. 模拟网页体验区</button>
          <button type="button" class="pv-tab" data-pv-tab="popup">2. 插件 Popup 预览</button>
          <button type="button" class="pv-tab" data-pv-tab="options">3. 设置页预览</button>
        </nav>

        <div class="pv-engine-switch" role="group" aria-label="引擎模式">
          <button type="button" class="pv-engine-btn active" data-engine="mock">内置模拟引擎（免 Key）</button>
          <button type="button" class="pv-engine-btn" data-engine="real">真实 LLM API 模式</button>
        </div>
      </header>

      <main class="pv-content">
        <!-- Tab 1: Simulated Webpage -->
        <section class="pv-panel active" data-pv-panel="webpage">
          <div class="pv-browser">
            <div class="pv-browser-chrome">
              <div class="pv-dots">
                <span class="pv-dot" style="background:#ef4444"></span>
                <span class="pv-dot" style="background:#f59e0b"></span>
                <span class="pv-dot" style="background:#10b981"></span>
              </div>
              <div class="pv-url-bar">https://demo.lumina.dev/articles/agentic-web-interfaces</div>
              <div class="pv-browser-actions">
                <select class="pv-theme-select" data-el="pv-theme-select" title="实时切换译文样式"></select>
                <button type="button" class="pv-btn primary" data-el="pv-btn-bilingual">沉浸式双语翻译</button>
                <button type="button" class="pv-btn" data-el="pv-btn-replace">仅译文</button>
                <button type="button" class="pv-btn" data-el="pv-btn-restore">恢复原文</button>
              </div>
            </div>

            <div class="pv-tip-banner">
              <span>💡 提示：划选任意英文/日文触发流式卡片（支持 TTS 朗读）；<strong>悬停任意段落/推文按 Alt 单段翻译</strong>；点击右侧悬浮球体验快捷面板。</span>
              <span data-el="pv-engine-hint">当前：内置模拟引擎（无需配置 Key）</span>
            </div>

            <article class="pv-article" data-el="sample-article">
              <div class="pv-article-kicker notranslate">Engineering &amp; Design Essay</div>
              <h1>Designing Resilient Agentic Interfaces on the Modern Web</h1>
              <p>Large language models have quietly transformed browser workflows from passive reading into active, context-aware comprehension. Yet great translation interfaces should feel almost invisible—illuminating meaning without breaking layout rhythm or polluting the host page.</p>

              <h2>Why Shadow DOM Isolation Matters</h2>
              <p>When an extension injects floating popups or status controls into arbitrary websites, host stylesheets frequently override typography, z-index stacking, or button borders. Encapsulating every UI overlay inside an open Shadow Root prevents CSS leakage in both directions.</p>

              <blockquote>Streaming token-by-token responses reduces perceived latency by more than 60% compared with waiting for a complete JSON payload.</blockquote>

              <ul>
                <li>Viewport-first scheduling: IntersectionObserver queues visible paragraphs immediately so users never wait for off-screen sections.</li>
                <li>Smart batching &amp; concurrency: Grouping adjacent short paragraphs reduces API round-trips while protecting against rate limits.</li>
                <li>Lossless DOM restoration: Original child nodes and interactive links remain intact so toggling back to the original page is instantaneous.</li>
              </ul>

              <h2>Code &amp; Structured Blocks Stay Untouched</h2>
              <p>Technical documentation often interleaves prose with inline tokens like <code>chrome.runtime.connect</code> or full fenced code samples. A disciplined extractor translates the narrative while leaving executable snippets completely intact.</p>

              <pre><code>// This code block is automatically skipped by Lumina DOM extractor
const port = chrome.runtime.connect({ name: 'llm-translate-stream' });
port.postMessage({ type: 'TRANSLATE_STREAM', requestId: 'req_1', text });</code></pre>

              <div class="pv-notranslate-box notranslate" translate="no">
                [translate="no" / .notranslate] This block is explicitly marked non-translatable and will never be altered by Lumina Translate.
              </div>

              <h2>Provider Protocol Comparison</h2>
              <table>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Streaming Protocol</th>
                    <th>Recommended Model</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>OpenAI / DeepSeek / Ollama</td>
                    <td>Server-Sent Events (chat.completions)</td>
                    <td><code>gpt-4o-mini</code> / <code>deepseek-chat</code></td>
                  </tr>
                  <tr>
                    <td>Anthropic Claude</td>
                    <td>Messages SSE (content_block_delta)</td>
                    <td><code>claude-3-5-haiku-latest</code></td>
                  </tr>
                  <tr>
                    <td>Google Gemini</td>
                    <td>streamGenerateContent (?alt=sse)</td>
                    <td><code>gemini-2.0-flash</code></td>
                  </tr>
                </tbody>
              </table>

              <h2>日本語デザインノート：静かな知性のある翻訳体験</h2>
              <p>良い翻訳ツールは、読者の思考を中断させることなく、原文のニュアンスと文脈をそっと橋渡しします。学術論文から技術ドキュメントまで、文体に応じた自然な表現を選ぶことが重要です。</p>
              <p>さらに、専門用語集（グロッサリー）を活用することで、プロジェクト固有の概念や製品名を一貫した訳語に保つことができます。</p>

              <section class="pv-x-section" aria-label="X / Twitter 风格时间线">
                <div class="pv-x-section-head">
                  <h2 class="notranslate" style="margin:0">X / Twitter 风格时间线（SPA 无限滚动模拟）</h2>
                  <button type="button" class="pv-btn" data-el="pv-load-more-tweets">加载更多推文</button>
                </div>

                <div class="pv-x-profile">
                  <div class="pv-x-profile-name notranslate">Lumina Research · @lumina_ai</div>
                  <div data-testid="UserDescription" dir="auto"><span>Building fast, React-safe bilingual web translation for modern SPAs and knowledge workers.</span></div>
                </div>

                <div class="pv-x-feed" data-el="pv-x-feed">
                  <article data-testid="tweet" class="pv-x-tweet">
                    <div class="pv-x-tweet-meta" data-testid="User-Name">
                      <span class="pv-x-author">Alex Rivera</span>
                      <span class="pv-x-handle">@arivera_ml</span>
                      <span class="pv-x-dot">·</span>
                      <time>2h</time>
                    </div>
                    <div data-testid="tweetText" lang="en" dir="auto"><span>Just shipped non-reparenting bilingual translation for X! Inline links like </span><a href="#spa">#ReactFiber</a><span> and emoji </span><img class="pv-x-emoji" alt="🤓" src='${EMOJI_NERD_SRC}' /><span> stay completely intact.</span></div>
                    <div class="pv-x-actions" role="group">
                      <span role="button" data-testid="reply">32</span>
                      <span role="button" data-testid="retweet">128</span>
                      <span role="button" data-testid="like">1.4K</span>
                    </div>
                  </article>

                  <article data-testid="tweet" class="pv-x-tweet">
                    <div class="pv-x-tweet-meta" data-testid="User-Name">
                      <span class="pv-x-author">Haruka Mori</span>
                      <span class="pv-x-handle">@haruka_ui</span>
                      <span class="pv-x-dot">·</span>
                      <time>4h</time>
                    </div>
                    <div data-testid="tweetText" lang="ja" dir="auto"><span>ブラウザ拡張が X のタイムラインを壊さずにそのまま二言語表示してくれると、海外の一次情報を読む速度が一気に上がりますね。</span></div>
                    <div class="pv-x-actions" role="group">
                      <span role="button" data-testid="reply">14</span>
                      <span role="button" data-testid="retweet">67</span>
                      <span role="button" data-testid="like">540</span>
                    </div>
                  </article>

                  <article data-testid="tweet" class="pv-x-tweet">
                    <div class="pv-x-tweet-meta" data-testid="User-Name">
                      <span class="pv-x-author">Lin Chen</span>
                      <span class="pv-x-handle">@linchen_dev</span>
                      <span class="pv-x-dot">·</span>
                      <time>5h</time>
                    </div>
                    <div data-testid="tweetText" lang="zh" dir="auto"><span>可以</span></div>
                    <div class="pv-x-actions" role="group">
                      <span role="button" data-testid="reply">2</span>
                      <span role="button" data-testid="retweet">1</span>
                      <span role="button" data-testid="like">19</span>
                    </div>
                  </article>
                </div>

                <div class="pv-x-composer notranslate">
                  <div class="pv-x-composer-head">
                    <span>输入框翻译体验（回复此推文）</span>
                    <span class="pv-x-composer-hint">输入中文后连按 3 次空格，体验输入框实时翻译（支持一键撤销）</span>
                  </div>
                  <textarea
                    class="pv-x-reply-input"
                    data-el="pv-x-reply-input"
                    placeholder="试试输入：这个 React 零重排双语翻译太丝滑了，完全不破坏页面布局！然后连按 3 次空格…"
                  ></textarea>
                </div>
              </section>
            </article>
          </div>
        </section>

        <!-- Tab 2: Popup Preview -->
        <section class="pv-panel" data-pv-panel="popup">
          <div class="pv-popup-stage">
            <div class="pv-popup-frame" data-el="popup-mount"></div>
            <p class="pv-popup-note">
              此 Popup 与「1. 模拟网页体验区」实时联动：点击「翻译当前页面」或切换「双语对照 / 仅译文」后，切回第一个标签页即可看到同步效果；也可直接在下方输入框体验实时流式翻译。
            </p>
          </div>
        </section>

        <!-- Tab 3: Options Preview -->
        <section class="pv-panel" data-pv-panel="options">
          <div data-el="options-mount"></div>
        </section>
      </main>
    </div>
  `;

  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-pv-tab]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-pv-panel]'));
  const engineBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[data-engine]'),
  );
  const engineHint = root.querySelector<HTMLSpanElement>('[data-el="pv-engine-hint"]')!;
  const sampleArticle = root.querySelector<HTMLElement>('[data-el="sample-article"]')!;
  const themeSelect = root.querySelector<HTMLSelectElement>('[data-el="pv-theme-select"]')!;
  const btnBilingual = root.querySelector<HTMLButtonElement>('[data-el="pv-btn-bilingual"]')!;
  const btnReplace = root.querySelector<HTMLButtonElement>('[data-el="pv-btn-replace"]')!;
  const btnRestore = root.querySelector<HTMLButtonElement>('[data-el="pv-btn-restore"]')!;
  const btnLoadMoreTweets = root.querySelector<HTMLButtonElement>('[data-el="pv-load-more-tweets"]')!;
  const xFeed = root.querySelector<HTMLDivElement>('[data-el="pv-x-feed"]')!;
  const popupMount = root.querySelector<HTMLElement>('[data-el="popup-mount"]')!;
  const optionsMount = root.querySelector<HTMLElement>('[data-el="options-mount"]')!;
  let dynamicTweetCursor = 0;

  for (const theme of TRANSLATION_THEMES) {
    const opt = document.createElement('option');
    opt.value = theme.id;
    opt.textContent = `样式：${theme.label}`;
    themeSelect.appendChild(opt);
  }

  function switchTab(next: PreviewTab): void {
    for (const tab of tabs) {
      tab.classList.toggle('active', tab.dataset.pvTab === next);
    }
    for (const panel of panels) {
      panel.classList.toggle('active', panel.dataset.pvPanel === next);
    }
    if (next === 'popup') {
      void popupHandle.refresh();
    } else if (next === 'options') {
      void optionsHandle.refresh();
    }
  }

  let floatingBall: FloatingBall | null = null;

  const controller = createPreviewTransport({
    onOpenOptionsTab: () => switchTab('options'),
    onSettingsChanged: (updated) => {
      themeSelect.value = updated.translationTheme;
      pageTranslator.applySettings(updated);
      floatingBall?.updateSettings(updated);
    },
  });

  themeSelect.value = controller.getSettingsSync().translationTheme;

  const pageTranslator = new PageTranslator({
    root: sampleArticle,
    domain: 'demo.lumina.dev',
    transport: controller.transport,
    getSettings: controller.getSettingsSync,
    showLegacyStatusPill: false,
    onStatusChange: (status) => {
      floatingBall?.updateStatus(status);
      void popupHandle.refresh();
    },
  });
  controller.attachPageTranslator(pageTranslator);

  floatingBall = new FloatingBall({
    pageTranslator,
    transport: controller.transport,
    getSettings: controller.getSettingsSync,
    domain: 'demo.lumina.dev',
  });

  // Real Shadow DOM SelectionPopup scoped to the simulated article
  new SelectionPopup({
    scopeRoot: sampleArticle,
    domain: 'demo.lumina.dev',
    transport: controller.transport,
    getSettings: controller.getSettingsSync,
  });

  // Real InputTranslator scoped to the simulated article (including X reply composer)
  new InputTranslator({
    scopeRoot: sampleArticle,
    domain: 'demo.lumina.dev',
    transport: controller.transport,
    getSettings: controller.getSettingsSync,
  });

  themeSelect.addEventListener('change', () => {
    const nextTheme = themeSelect.value as TranslationTheme;
    pageTranslator.setTheme(nextTheme);
    void controller.transport.saveSettings({ translationTheme: nextTheme });
  });

  const popupHandle = mountPopupApp(popupMount, controller.transport, {
    isMockMode: () => controller.getEngineMode() === 'mock',
  });
  const optionsHandle = mountOptionsApp(optionsMount, controller.transport);

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      switchTab(tab.dataset.pvTab as PreviewTab);
    });
  }

  for (const btn of engineBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.engine as PreviewEngineMode;
      controller.setEngineMode(mode);
      for (const b of engineBtns) {
        b.classList.toggle('active', b.dataset.engine === mode);
      }
      engineHint.textContent =
        mode === 'mock'
          ? '当前：内置模拟引擎（无需配置 Key）'
          : '当前：真实 LLM API 模式（使用「设置页预览」中的模型与密钥）';
      void popupHandle.refresh();
    });
  }

  btnBilingual.addEventListener('click', () => {
    void pageTranslator.start('bilingual');
  });

  btnReplace.addEventListener('click', () => {
    void pageTranslator.start('replace');
  });

  btnRestore.addEventListener('click', () => {
    pageTranslator.restore();
  });

  btnLoadMoreTweets.addEventListener('click', () => {
    const template = DYNAMIC_TWEETS[dynamicTweetCursor % DYNAMIC_TWEETS.length];
    dynamicTweetCursor++;
    const article = document.createElement('article');
    article.setAttribute('data-testid', 'tweet');
    article.className = 'pv-x-tweet';
    article.innerHTML = `
      <div class="pv-x-tweet-meta" data-testid="User-Name">
        <span class="pv-x-author">${template.name}</span>
        <span class="pv-x-handle">${template.handle}</span>
        <span class="pv-x-dot">·</span>
        <time>${template.time}</time>
      </div>
      <div data-testid="tweetText" lang="${template.lang}" dir="auto">${template.html}</div>
      <div class="pv-x-actions" role="group">
        <span role="button" data-testid="reply">8</span>
        <span role="button" data-testid="retweet">24</span>
        <span role="button" data-testid="like">${template.likes}</span>
      </div>
    `;
    xFeed.appendChild(article);
  });
}
