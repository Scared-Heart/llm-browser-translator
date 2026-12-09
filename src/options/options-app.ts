import { parseGlossary, STYLE_LIST, TRANSLATION_THEMES } from '../shared/prompts';
import {
  getProviderPreset,
  PROVIDER_LIST,
  TARGET_LANGUAGES,
} from '../shared/providers';
import {
  createDefaultSettings,
  exportSettingsJson,
  parseImportedSettingsJson,
  DEFAULT_YOUTUBE_TRANSLATION_COLOR,
  sanitizeDomainList,
} from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import { resolveSubtitleColor } from '../shared/youtube-subtitles';
import type {
  DisplayMode,
  ExtensionSettings,
  HoverTranslateKey,
  InputTranslateMode,
  ProviderId,
  SelectionTriggerMode,
  TargetLanguageCode,
  TranslationScope,
  TranslationStyle,
  TranslationTheme,
  YoutubeSubtitleDisplayMode,
  YoutubeSubtitleStyle,
} from '../shared/types';

export interface OptionsAppHandle {
  refresh: () => Promise<void>;
  destroy: () => void;
}

type TabKey = 'model' | 'preferences' | 'youtube' | 'rules';

const PRISM_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 19 2 19 12 2"/><line x1="12" y1="2" x2="12" y2="19" opacity="0.55"/></svg>`;

export function mountOptionsApp(
  container: HTMLElement,
  transport: LuminaTransport,
): OptionsAppHandle {
  let draft: ExtensionSettings = createDefaultSettings();
  let activeTab: TabKey = 'model';
  let dirty = false;
  let showApiKey = false;
  let toastTimer: number | null = null;

  container.innerHTML = `
    <div class="lo-layout">
      <aside class="lo-sidebar">
        <div class="lo-brand">
          <div class="lo-logo">${PRISM_ICON}</div>
          <div>
            <div class="lo-brand-title">Lumina Translate</div>
            <div class="lo-brand-sub">大模型沉浸式翻译扩展</div>
          </div>
        </div>

        <nav class="lo-nav" aria-label="设置分区">
          <button type="button" class="lo-nav-item active" data-tab="model">模型与 API 配置</button>
          <button type="button" class="lo-nav-item" data-tab="preferences">翻译偏好与术语表</button>
          <button type="button" class="lo-nav-item" data-tab="youtube">YouTube 双语字幕</button>
          <button type="button" class="lo-nav-item" data-tab="rules">性能、规则与数据</button>
        </nav>

        <div class="lo-save-card">
          <div class="lo-dirty-hint" data-el="dirty-hint">所有更改已保存</div>
          <button type="button" class="lo-btn-primary" data-el="save-btn">保存设置</button>
        </div>
      </aside>

      <main class="lo-main">
        <!-- Section 1: Model & API -->
        <section class="lo-section active" data-section="model">
          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">选择模型服务商</h2>
              <p class="lo-card-desc">支持主流云端大模型、本地 Ollama 及任意 OpenAI 兼容接口，各服务商密钥独立保存。</p>
            </div>
            <div class="lo-provider-grid" data-el="provider-grid"></div>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title" data-el="provider-config-title">接口与密钥配置</h2>
              <p class="lo-card-desc" data-el="provider-docs-hint"></p>
            </div>

            <label class="lo-field">
              <span class="lo-label">API Base URL</span>
              <input type="url" class="lo-input" data-el="base-url" placeholder="https://api.openai.com/v1" />
            </label>

            <div class="lo-field">
              <span class="lo-label">API Key</span>
              <div class="lo-key-wrap">
                <input type="password" class="lo-input" data-el="api-key" autocomplete="off" spellcheck="false" />
                <button type="button" class="lo-btn-secondary" data-el="toggle-key-btn">显示</button>
              </div>
              <div class="lo-privacy-note">🔒 API Key 仅保存在本机浏览器存储中，仅在您发起翻译时直连所选模型服务端。</div>
            </div>

            <div class="lo-field">
              <span class="lo-label">模型名称</span>
              <input type="text" class="lo-input" data-el="model-input" placeholder="gpt-4o-mini" />
              <div class="lo-chips" data-el="model-chips"></div>
            </div>

            <div class="lo-field">
              <div class="lo-field-row">
                <span class="lo-label">Temperature（随机性）</span>
                <span class="lo-sub-label" data-el="temp-value">0.2</span>
              </div>
              <input type="range" class="lo-range" data-el="temp-range" min="0" max="1.2" step="0.05" />
              <div class="lo-sub-label">推荐 0.1 ~ 0.3，较低温度可获得更稳定、忠实原文的译文。</div>
            </div>

            <div class="lo-test-bar">
              <button type="button" class="lo-btn-secondary" data-el="test-btn">测试连接</button>
              <span class="lo-sub-label">发送一条短句请求，验证密钥、模型及响应延迟</span>
            </div>
            <div class="lo-test-result" data-el="test-result"></div>
          </div>
        </section>

        <!-- Section 2: Translation Preferences -->
        <section class="lo-section" data-section="preferences">
          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">基础翻译偏好</h2>
              <p class="lo-card-desc">配置默认目标语言、双语显示方式与划词交互触发方式。</p>
            </div>

            <div class="lo-grid-2">
              <label class="lo-field">
                <span class="lo-label">默认目标语言</span>
                <select class="lo-select" data-el="target-lang"></select>
              </label>

              <label class="lo-field">
                <span class="lo-label">默认页面展示模式</span>
                <select class="lo-select" data-el="display-mode">
                  <option value="bilingual">双语对照（原文 + 译文）</option>
                  <option value="replace">仅译文（隐藏原文，随时恢复）</option>
                </select>
              </label>
            </div>

            <div class="lo-field">
              <span class="lo-label">划词翻译触发方式</span>
              <div class="lo-radio-group" data-el="selection-mode-group">
                <button type="button" class="lo-radio-btn" data-sel-mode="icon">显示浮动图标</button>
                <button type="button" class="lo-radio-btn" data-sel-mode="auto">选中立即翻译</button>
                <button type="button" class="lo-radio-btn" data-sel-mode="off">关闭划词触发</button>
              </div>
            </div>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">双语译文排版样式</h2>
              <p class="lo-card-desc">选择最贴合阅读习惯的双语对照视觉风格，切换后所有已翻译网页即时生效。</p>
            </div>
            <div class="lo-theme-pills" data-el="theme-pills"></div>
            <div class="lo-theme-preview-box">
              <p class="lo-theme-preview-orig">
                Great translation interfaces feel almost invisible—illuminating meaning without breaking layout rhythm.
                <lumina-translation data-lumina-owned="true" data-state="done" data-theme="left-border" data-el="theme-preview-tr">真正优秀的翻译界面近乎“隐形”——在不破坏页面排版节奏的前提下，精准照亮文字背后的含义。</lumina-translation>
              </p>
              <div class="lo-theme-preview-hint" data-el="theme-preview-hint">经典靛蓝左侧竖条，层次分明</div>
            </div>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">沉浸式交互增强</h2>
              <p class="lo-card-desc">配置页面右侧悬浮球、悬停快捷键单段翻译、输入框连按三空格翻译与智能主内容识别。</p>
            </div>

            <label class="lo-switch-row">
              <div class="lo-switch-meta">
                <span class="lo-label">显示页面右侧悬浮球</span>
                <span class="lo-sub-label">贴边轻柔停靠，点击一键翻译，悬停快速切换模式、样式与网站规则，可上下拖动</span>
              </div>
              <input type="checkbox" data-el="show-floating-ball" />
            </label>

            <div class="lo-grid-2">
              <label class="lo-field">
                <span class="lo-label">悬停快捷键单段翻译</span>
                <select class="lo-select" data-el="hover-key">
                  <option value="Alt">Alt / Option 键（推荐）</option>
                  <option value="Control">Control 键</option>
                  <option value="Shift">Shift 键</option>
                  <option value="off">关闭</option>
                </select>
                <span class="lo-sub-label">鼠标悬停段落或推文时轻按一次即可单段翻译/撤销。</span>
              </label>

              <label class="lo-field">
                <span class="lo-label">网页翻译范围</span>
                <select class="lo-select" data-el="translation-scope">
                  <option value="main">智能主内容区域（跳过导航与侧栏）</option>
                  <option value="full">整页翻译（翻译全部可见文本）</option>
                </select>
                <span class="lo-sub-label">智能模式在未识别到主区域时会自动回退整页。</span>
              </label>
            </div>

            <div class="lo-grid-2">
              <label class="lo-field">
                <span class="lo-label">输入框翻译触发</span>
                <select class="lo-select" data-el="input-mode">
                  <option value="triple-space">连按 3 次空格即时翻译</option>
                  <option value="off">关闭输入框翻译</option>
                </select>
                <span class="lo-sub-label">在搜索框、评论框或推文回复框连按 3 次空格自动替换为译文并支持撤销。</span>
              </label>

              <label class="lo-field">
                <span class="lo-label">输入框翻译目标语言</span>
                <select class="lo-select" data-el="input-target-lang"></select>
                <span class="lo-sub-label">常用于中文输入直接转为英文或日语发送。</span>
              </label>
            </div>

            <label class="lo-switch-row">
              <div class="lo-switch-meta">
                <span class="lo-label">同步翻译网页标题</span>
                <span class="lo-sub-label">开启全文翻译时同步在浏览器标签栏追加译文标题，恢复原文时自动还原</span>
              </div>
              <input type="checkbox" data-el="translate-page-title" />
            </label>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">翻译风格与自定义 Prompt</h2>
              <p class="lo-card-desc">选择内置翻译风格，或切换到「自定义 Prompt」完全掌控提示词模板。</p>
            </div>

            <label class="lo-field">
              <span class="lo-label">默认翻译风格</span>
              <select class="lo-select" data-el="style-select"></select>
              <span class="lo-sub-label" data-el="style-desc"></span>
            </label>

            <label class="lo-field">
              <div class="lo-field-row">
                <span class="lo-label">自定义 Prompt 模板</span>
                <span class="lo-sub-label">支持变量：{{targetLang}}、{{glossary}}、{{text}}</span>
              </div>
              <textarea class="lo-textarea" data-el="custom-prompt"></textarea>
            </label>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <div class="lo-field-row">
                <h2 class="lo-card-title">专属术语表（Glossary）</h2>
                <span class="lo-sub-label" data-el="glossary-count">0 条术语</span>
              </div>
              <p class="lo-card-desc">每行一条，格式支持 <code>术语 = 译文</code> 或 <code>术语 =&gt; 译文</code>，以 <code>#</code> 开头的行为注释。</p>
            </div>
            <textarea
              class="lo-textarea"
              data-el="glossary-input"
              placeholder="Agent => 智能体&#10;Prompt Engineering = 提示词工程&#10;Latency => 延迟"
            ></textarea>
          </div>
        </section>

        <!-- Section: YouTube 双语字幕 -->
        <section class="lo-section" data-section="youtube">
          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">YouTube 双语字幕</h2>
              <p class="lo-card-desc">截获视频完整字幕时间轴，按播放进度提前分批翻译并缓存；拖动进度条或回看零等待。无法获取字幕轨（如直播）时自动改为实时观察原生字幕翻译。</p>
            </div>

            <label class="lo-switch-row">
              <div class="lo-switch-meta">
                <span class="lo-label">启用 YouTube 字幕翻译</span>
                <span class="lo-sub-label">在播放器控制栏 CC 按钮旁注入「双语字幕」开关</span>
              </div>
              <input type="checkbox" data-el="yt-enabled" />
            </label>

            <label class="lo-switch-row">
              <div class="lo-switch-meta">
                <span class="lo-label">打开视频时自动开启双语字幕</span>
                <span class="lo-sub-label">关闭后需在播放器控制栏手动点击按钮开启</span>
              </div>
              <input type="checkbox" data-el="yt-auto" />
            </label>

            <div class="lo-grid-2">
              <label class="lo-field">
                <span class="lo-label">字幕显示模式</span>
                <select class="lo-select" data-el="yt-display-mode">
                  <option value="bilingual">双语（原文 + 译文）</option>
                  <option value="translation">仅译文</option>
                </select>
              </label>

              <label class="lo-field">
                <span class="lo-label">字幕底色</span>
                <select class="lo-select" data-el="yt-subtitle-style">
                  <option value="box">半透明深色底框</option>
                  <option value="outline">无底框 · 文字描边</option>
                </select>
              </label>
            </div>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">字幕外观</h2>
              <p class="lo-card-desc">字号会随播放器窗口与全屏尺寸自适应，这里调整的是在此基础上的缩放比例。也可以直接在视频上拖拽字幕调整位置。</p>
            </div>

            <div class="lo-grid-2">
              <div class="lo-field">
                <div class="lo-field-row">
                  <span class="lo-label">字号缩放</span>
                  <span class="lo-sub-label" data-el="yt-font-val">100%</span>
                </div>
                <input type="range" class="lo-range" data-el="yt-font-range" min="60" max="200" step="5" />
              </div>

              <div class="lo-field">
                <div class="lo-field-row">
                  <span class="lo-label">距底部位置</span>
                  <span class="lo-sub-label" data-el="yt-offset-val">12%</span>
                </div>
                <input type="range" class="lo-range" data-el="yt-offset-range" min="2" max="80" step="1" />
              </div>
            </div>

            <div class="lo-field">
              <span class="lo-label">译文颜色</span>
              <div class="lo-yt-color-row">
                <input type="color" class="lo-yt-color" data-el="yt-color" />
                <label class="lo-yt-inline">
                  <input type="checkbox" data-el="yt-color-theme" />
                  <span>复用当前译文主题配色</span>
                </label>
                <button type="button" class="lo-btn-secondary" data-el="yt-color-reset">恢复默认</button>
              </div>
            </div>

            <div class="lo-yt-preview" data-el="yt-preview" data-style="box">
              <div class="lo-yt-preview-box">
                <div class="lo-yt-preview-orig">So today we're going to talk about how transformers actually work.</div>
                <div class="lo-yt-preview-tr" data-el="yt-preview-tr">今天我们来聊聊 Transformer 到底是怎么工作的。</div>
              </div>
            </div>
          </div>
        </section>

        <!-- Section 3: Performance & Rules -->
        <section class="lo-section" data-section="rules">
          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">全文翻译性能参数</h2>
              <p class="lo-card-desc">合理调整并发数与单批段落数，可在速度、Token 消耗与 API 限流间取得最佳平衡。</p>
            </div>

            <div class="lo-grid-2">
              <div class="lo-field">
                <div class="lo-field-row">
                  <span class="lo-label">最大并发请求数</span>
                  <span class="lo-sub-label" data-el="concurrency-val">3</span>
                </div>
                <input type="range" class="lo-range" data-el="concurrency-range" min="1" max="6" step="1" />
                <span class="lo-sub-label">范围 1 ~ 6，遇到 429 限流时建议调低。</span>
              </div>

              <div class="lo-field">
                <div class="lo-field-row">
                  <span class="lo-label">单批合并段落数</span>
                  <span class="lo-sub-label" data-el="batch-val">6</span>
                </div>
                <input type="range" class="lo-range" data-el="batch-range" min="1" max="12" step="1" />
                <span class="lo-sub-label">范围 1 ~ 12，合并短段落可显著降低请求次数与成本。</span>
              </div>
            </div>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">始终自动翻译网站（Always Translate）</h2>
              <p class="lo-card-desc">每行一个域名或通配符（如 <code>x.com</code>、<code>*.nytimes.com</code>），打开这些网站时将自动开启沉浸式翻译。</p>
            </div>
            <textarea
              class="lo-textarea"
              data-el="always-domains-input"
              placeholder="x.com&#10;news.ycombinator.com&#10;*.medium.com"
            ></textarea>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">网站排除列表（Domain Blocklist）</h2>
              <p class="lo-card-desc">每行一个域名或通配符（如 <code>github.com</code>、<code>*.internal.net</code>），命中网站将停用自动划词。</p>
            </div>
            <textarea
              class="lo-textarea"
              data-el="blocklist-input"
              placeholder="localhost&#10;*.local&#10;mail.google.com"
            ></textarea>
          </div>

          <div class="lo-card">
            <div class="lo-card-head">
              <h2 class="lo-card-title">缓存与配置导入导出</h2>
              <p class="lo-card-desc">Lumina 会自动缓存已翻译片段以节省 Token；您也可以导出 JSON 备份配置。</p>
            </div>

            <div class="lo-action-row">
              <div>
                <div class="lo-label">本地翻译缓存</div>
                <div class="lo-sub-label" data-el="cache-stats">已缓存 0 条译文</div>
              </div>
              <button type="button" class="lo-btn-secondary danger" data-el="clear-cache-btn">清空翻译缓存</button>
            </div>

            <hr style="border:none;border-top:1px solid var(--lo-border);margin:4px 0" />

            <div class="lo-action-row">
              <label class="lo-checkbox-label">
                <input type="checkbox" data-el="export-include-key" />
                <span>导出时包含 API Key（默认脱敏移除）</span>
              </label>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="lo-btn-secondary" data-el="export-btn">导出配置 JSON</button>
                <button type="button" class="lo-btn-secondary" data-el="import-btn">导入配置 JSON</button>
                <input type="file" accept="application/json,.json" data-el="import-file" style="display:none" />
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>

    <div class="lo-toast" data-el="toast"></div>
  `;

  const q = <T extends HTMLElement>(sel: string): T =>
    container.querySelector(sel) as T;

  const navItems = Array.from(
    container.querySelectorAll<HTMLButtonElement>('.lo-nav-item'),
  );
  const sections = Array.from(
    container.querySelectorAll<HTMLElement>('.lo-section'),
  );
  const dirtyHint = q<HTMLDivElement>('[data-el="dirty-hint"]');
  const saveBtn = q<HTMLButtonElement>('[data-el="save-btn"]');
  const providerGrid = q<HTMLDivElement>('[data-el="provider-grid"]');
  const providerConfigTitle = q<HTMLHeadingElement>('[data-el="provider-config-title"]');
  const providerDocsHint = q<HTMLParagraphElement>('[data-el="provider-docs-hint"]');
  const baseUrlInput = q<HTMLInputElement>('[data-el="base-url"]');
  const apiKeyInput = q<HTMLInputElement>('[data-el="api-key"]');
  const toggleKeyBtn = q<HTMLButtonElement>('[data-el="toggle-key-btn"]');
  const modelInput = q<HTMLInputElement>('[data-el="model-input"]');
  const modelChips = q<HTMLDivElement>('[data-el="model-chips"]');
  const tempRange = q<HTMLInputElement>('[data-el="temp-range"]');
  const tempValue = q<HTMLSpanElement>('[data-el="temp-value"]');
  const testBtn = q<HTMLButtonElement>('[data-el="test-btn"]');
  const testResult = q<HTMLDivElement>('[data-el="test-result"]');

  const targetLangSelect = q<HTMLSelectElement>('[data-el="target-lang"]');
  const displayModeSelect = q<HTMLSelectElement>('[data-el="display-mode"]');
  const selModeBtns = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-sel-mode]'),
  );
  const themePillsContainer = q<HTMLDivElement>('[data-el="theme-pills"]');
  const themePreviewTr = q<HTMLElement>('[data-el="theme-preview-tr"]');
  const themePreviewHint = q<HTMLDivElement>('[data-el="theme-preview-hint"]');
  const showFloatingBallCheckbox = q<HTMLInputElement>(
    '[data-el="show-floating-ball"]',
  );
  const hoverKeySelect = q<HTMLSelectElement>('[data-el="hover-key"]');
  const translationScopeSelect = q<HTMLSelectElement>(
    '[data-el="translation-scope"]',
  );
  const inputModeSelect = q<HTMLSelectElement>('[data-el="input-mode"]');
  const inputTargetLangSelect = q<HTMLSelectElement>(
    '[data-el="input-target-lang"]',
  );
  const translateTitleCheckbox = q<HTMLInputElement>(
    '[data-el="translate-page-title"]',
  );
  const styleSelect = q<HTMLSelectElement>('[data-el="style-select"]');
  const styleDesc = q<HTMLSpanElement>('[data-el="style-desc"]');
  const customPromptInput = q<HTMLTextAreaElement>('[data-el="custom-prompt"]');
  const glossaryInput = q<HTMLTextAreaElement>('[data-el="glossary-input"]');
  const glossaryCount = q<HTMLSpanElement>('[data-el="glossary-count"]');

  const ytEnabledCheckbox = q<HTMLInputElement>('[data-el="yt-enabled"]');
  const ytAutoCheckbox = q<HTMLInputElement>('[data-el="yt-auto"]');
  const ytDisplayModeSelect = q<HTMLSelectElement>('[data-el="yt-display-mode"]');
  const ytSubtitleStyleSelect = q<HTMLSelectElement>('[data-el="yt-subtitle-style"]');
  const ytFontRange = q<HTMLInputElement>('[data-el="yt-font-range"]');
  const ytFontVal = q<HTMLSpanElement>('[data-el="yt-font-val"]');
  const ytOffsetRange = q<HTMLInputElement>('[data-el="yt-offset-range"]');
  const ytOffsetVal = q<HTMLSpanElement>('[data-el="yt-offset-val"]');
  const ytColorInput = q<HTMLInputElement>('[data-el="yt-color"]');
  const ytColorThemeCheckbox = q<HTMLInputElement>('[data-el="yt-color-theme"]');
  const ytColorResetBtn = q<HTMLButtonElement>('[data-el="yt-color-reset"]');
  const ytPreview = q<HTMLDivElement>('[data-el="yt-preview"]');
  const ytPreviewTr = q<HTMLDivElement>('[data-el="yt-preview-tr"]');

  const concurrencyRange = q<HTMLInputElement>('[data-el="concurrency-range"]');
  const concurrencyVal = q<HTMLSpanElement>('[data-el="concurrency-val"]');
  const batchRange = q<HTMLInputElement>('[data-el="batch-range"]');
  const batchVal = q<HTMLSpanElement>('[data-el="batch-val"]');
  const alwaysDomainsInput = q<HTMLTextAreaElement>(
    '[data-el="always-domains-input"]',
  );
  const blocklistInput = q<HTMLTextAreaElement>('[data-el="blocklist-input"]');
  const cacheStatsEl = q<HTMLDivElement>('[data-el="cache-stats"]');
  const clearCacheBtn = q<HTMLButtonElement>('[data-el="clear-cache-btn"]');
  const exportIncludeKey = q<HTMLInputElement>('[data-el="export-include-key"]');
  const exportBtn = q<HTMLButtonElement>('[data-el="export-btn"]');
  const importBtn = q<HTMLButtonElement>('[data-el="import-btn"]');
  const importFile = q<HTMLInputElement>('[data-el="import-file"]');
  const toastEl = q<HTMLDivElement>('[data-el="toast"]');

  for (const lang of TARGET_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = `${lang.label} (${lang.code})`;
    targetLangSelect.appendChild(opt);

    const opt2 = document.createElement('option');
    opt2.value = lang.code;
    opt2.textContent = `${lang.label} (${lang.code})`;
    inputTargetLangSelect.appendChild(opt2);
  }

  for (const st of STYLE_LIST) {
    const opt = document.createElement('option');
    opt.value = st.id;
    opt.textContent = st.label;
    styleSelect.appendChild(opt);
  }

  const themePillBtns: HTMLButtonElement[] = [];
  for (const theme of TRANSLATION_THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lo-theme-pill';
    btn.dataset.themePill = theme.id;
    btn.textContent = theme.label;
    btn.title = theme.description;
    btn.addEventListener('click', () => {
      draft.translationTheme = theme.id as TranslationTheme;
      renderThemePreview();
      markDirty();
    });
    themePillsContainer.appendChild(btn);
    themePillBtns.push(btn);
  }

  themePreviewTr.addEventListener('click', () => {
    if (themePreviewTr.getAttribute('data-theme') !== 'mask') return;
    const revealed = themePreviewTr.getAttribute('data-revealed') === 'true';
    if (revealed) {
      themePreviewTr.removeAttribute('data-revealed');
    } else {
      themePreviewTr.setAttribute('data-revealed', 'true');
    }
  });

  function renderThemePreview(): void {
    const activeTheme = draft.translationTheme;
    for (const btn of themePillBtns) {
      btn.classList.toggle('active', btn.dataset.themePill === activeTheme);
    }
    themePreviewTr.setAttribute('data-theme', activeTheme);
    if (activeTheme !== 'mask') {
      themePreviewTr.removeAttribute('data-revealed');
    }
    const def = TRANSLATION_THEMES.find((t) => t.id === activeTheme);
    themePreviewHint.textContent =
      activeTheme === 'mask'
        ? `${def?.description ?? ''}（将鼠标移到上方模糊译文或点击即可清晰显示）`
        : def?.description ?? '';
  }

  function showToast(message: string, isError = false): void {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', isError);
    toastEl.classList.add('show');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('show');
    }, 2600);
  }

  function markDirty(nextDirty = true): void {
    dirty = nextDirty;
    dirtyHint.classList.toggle('dirty', dirty);
    dirtyHint.textContent = dirty ? '有未保存的更改' : '所有更改已保存';
  }

  function renderProviderCards(): void {
    providerGrid.textContent = '';
    for (const preset of PROVIDER_LIST) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lo-provider-card ${draft.provider === preset.id ? 'active' : ''}`;
      card.innerHTML = `
        <span class="lo-provider-name">${preset.name}</span>
        <span class="lo-provider-desc">${preset.description}</span>
      `;
      card.addEventListener('click', () => {
        selectProvider(preset.id);
      });
      providerGrid.appendChild(card);
    }
  }

  function renderModelChips(): void {
    const preset = getProviderPreset(draft.provider);
    modelChips.textContent = '';
    for (const modelName of preset.modelPresets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `lo-chip ${draft.model === modelName ? 'active' : ''}`;
      chip.textContent = modelName;
      chip.addEventListener('click', () => {
        draft.model = modelName;
        draft.profiles[draft.provider].model = modelName;
        modelInput.value = modelName;
        renderModelChips();
        markDirty();
      });
      modelChips.appendChild(chip);
    }
  }

  function selectProvider(providerId: ProviderId): void {
    if (draft.provider === providerId) return;
    // Save current edits to current profile first
    draft.profiles[draft.provider] = {
      baseUrl: draft.baseUrl,
      apiKey: draft.apiKey,
      model: draft.model,
    };

    const nextProfile = draft.profiles[providerId];
    const preset = getProviderPreset(providerId);
    draft.provider = providerId;
    draft.baseUrl = nextProfile?.baseUrl || preset.defaultBaseUrl;
    draft.apiKey = nextProfile?.apiKey ?? '';
    draft.model = nextProfile?.model || preset.defaultModel;

    testResult.classList.remove('visible', 'ok', 'fail');
    renderFormFromDraft();
    markDirty();
  }

  function renderFormFromDraft(): void {
    const preset = getProviderPreset(draft.provider);
    renderProviderCards();

    providerConfigTitle.textContent = `${preset.name} 接口与密钥配置`;
    providerDocsHint.textContent = preset.docsHint;
    baseUrlInput.value = draft.baseUrl;
    baseUrlInput.placeholder = preset.defaultBaseUrl;
    apiKeyInput.value = draft.apiKey;
    apiKeyInput.placeholder = preset.apiKeyPlaceholder;
    apiKeyInput.type = showApiKey ? 'text' : 'password';
    toggleKeyBtn.textContent = showApiKey ? '隐藏' : '显示';
    modelInput.value = draft.model;
    modelInput.placeholder = preset.defaultModel;
    renderModelChips();

    tempRange.value = String(draft.temperature);
    tempValue.textContent = draft.temperature.toFixed(2);

    targetLangSelect.value = draft.targetLang;
    displayModeSelect.value = draft.displayMode;
    for (const btn of selModeBtns) {
      btn.classList.toggle('active', btn.dataset.selMode === draft.selectionMode);
    }

    renderThemePreview();
    showFloatingBallCheckbox.checked = draft.showFloatingBall;
    hoverKeySelect.value = draft.hoverTranslateKey;
    translationScopeSelect.value = draft.translationScope;
    inputModeSelect.value = draft.inputTranslateMode;
    inputTargetLangSelect.value = draft.inputTargetLang;
    translateTitleCheckbox.checked = draft.translatePageTitle;

    styleSelect.value = draft.style;
    const styleObj = STYLE_LIST.find((s) => s.id === draft.style);
    styleDesc.textContent = styleObj?.description ?? '';
    customPromptInput.value = draft.customPrompt;

    glossaryInput.value = draft.glossary;
    glossaryCount.textContent = `${parseGlossary(draft.glossary).length} 条术语`;

    concurrencyRange.value = String(draft.concurrency);
    concurrencyVal.textContent = String(draft.concurrency);
    batchRange.value = String(draft.batchSize);
    batchVal.textContent = String(draft.batchSize);
    alwaysDomainsInput.value = draft.alwaysTranslateDomains.join('\n');
    blocklistInput.value = draft.domainBlocklist.join('\n');
    renderYoutubeForm();
  }

  function renderYoutubeForm(): void {
    ytEnabledCheckbox.checked = draft.youtubeEnabled;
    ytAutoCheckbox.checked = draft.youtubeAutoEnable;
    ytDisplayModeSelect.value = draft.youtubeDisplayMode;
    ytSubtitleStyleSelect.value = draft.youtubeSubtitleStyle;
    ytFontRange.value = String(draft.youtubeFontScale);
    ytFontVal.textContent = `${draft.youtubeFontScale}%`;
    ytOffsetRange.value = String(Math.round(draft.youtubeBottomOffset));
    ytOffsetVal.textContent = `${Math.round(draft.youtubeBottomOffset)}%`;

    const useTheme = draft.youtubeTranslationColor === '';
    ytColorThemeCheckbox.checked = useTheme;
    ytColorInput.disabled = useTheme;
    ytColorInput.value = draft.youtubeTranslationColor || DEFAULT_YOUTUBE_TRANSLATION_COLOR;

    // 预览：主题配色时用与字幕叠加层一致的取色逻辑
    ytPreview.dataset.style = draft.youtubeSubtitleStyle;
    ytPreview.dataset.mode = draft.youtubeDisplayMode;
    ytPreviewTr.style.color = resolveSubtitleColor(
      draft.youtubeTranslationColor,
      draft.translationTheme,
    );
    ytPreview.style.setProperty('--lo-yt-scale', String(draft.youtubeFontScale / 100));
  }

  async function refreshCacheStats(): Promise<void> {
    try {
      const stats = await transport.getCacheStats();
      cacheStatsEl.textContent = `已缓存 ${stats.size} / ${stats.maxSize} 条译文（命中 ${stats.hits} 次）`;
    } catch {
      cacheStatsEl.textContent = '缓存状态不可用';
    }
  }

  async function refresh(): Promise<void> {
    draft = structuredClone(await transport.getSettings());
    renderFormFromDraft();
    markDirty(false);
    await refreshCacheStats();
  }

  // Tab navigation
  for (const item of navItems) {
    item.addEventListener('click', () => {
      activeTab = item.dataset.tab as TabKey;
      for (const nav of navItems) {
        nav.classList.toggle('active', nav.dataset.tab === activeTab);
      }
      for (const sec of sections) {
        sec.classList.toggle('active', sec.dataset.section === activeTab);
      }
      if (activeTab === 'rules') {
        void refreshCacheStats();
      }
    });
  }

  // Input bindings
  baseUrlInput.addEventListener('input', () => {
    draft.baseUrl = baseUrlInput.value;
    draft.profiles[draft.provider].baseUrl = baseUrlInput.value;
    markDirty();
  });

  apiKeyInput.addEventListener('input', () => {
    draft.apiKey = apiKeyInput.value;
    draft.profiles[draft.provider].apiKey = apiKeyInput.value;
    markDirty();
  });

  toggleKeyBtn.addEventListener('click', () => {
    showApiKey = !showApiKey;
    apiKeyInput.type = showApiKey ? 'text' : 'password';
    toggleKeyBtn.textContent = showApiKey ? '隐藏' : '显示';
  });

  modelInput.addEventListener('input', () => {
    draft.model = modelInput.value;
    draft.profiles[draft.provider].model = modelInput.value;
    renderModelChips();
    markDirty();
  });

  tempRange.addEventListener('input', () => {
    draft.temperature = Number.parseFloat(tempRange.value);
    tempValue.textContent = draft.temperature.toFixed(2);
    markDirty();
  });

  targetLangSelect.addEventListener('change', () => {
    draft.targetLang = targetLangSelect.value as TargetLanguageCode;
    markDirty();
  });

  displayModeSelect.addEventListener('change', () => {
    draft.displayMode = displayModeSelect.value as DisplayMode;
    markDirty();
  });

  for (const btn of selModeBtns) {
    btn.addEventListener('click', () => {
      draft.selectionMode = btn.dataset.selMode as SelectionTriggerMode;
      for (const b of selModeBtns) {
        b.classList.toggle('active', b === btn);
      }
      markDirty();
    });
  }

  showFloatingBallCheckbox.addEventListener('change', () => {
    draft.showFloatingBall = showFloatingBallCheckbox.checked;
    markDirty();
  });

  hoverKeySelect.addEventListener('change', () => {
    draft.hoverTranslateKey = hoverKeySelect.value as HoverTranslateKey;
    markDirty();
  });

  translationScopeSelect.addEventListener('change', () => {
    draft.translationScope = translationScopeSelect.value as TranslationScope;
    markDirty();
  });

  inputModeSelect.addEventListener('change', () => {
    draft.inputTranslateMode = inputModeSelect.value as InputTranslateMode;
    markDirty();
  });

  inputTargetLangSelect.addEventListener('change', () => {
    draft.inputTargetLang = inputTargetLangSelect.value as TargetLanguageCode;
    markDirty();
  });

  translateTitleCheckbox.addEventListener('change', () => {
    draft.translatePageTitle = translateTitleCheckbox.checked;
    markDirty();
  });

  // YouTube 字幕设置
  ytEnabledCheckbox.addEventListener('change', () => {
    draft.youtubeEnabled = ytEnabledCheckbox.checked;
    markDirty();
  });

  ytAutoCheckbox.addEventListener('change', () => {
    draft.youtubeAutoEnable = ytAutoCheckbox.checked;
    markDirty();
  });

  ytDisplayModeSelect.addEventListener('change', () => {
    draft.youtubeDisplayMode = ytDisplayModeSelect.value as YoutubeSubtitleDisplayMode;
    renderYoutubeForm();
    markDirty();
  });

  ytSubtitleStyleSelect.addEventListener('change', () => {
    draft.youtubeSubtitleStyle = ytSubtitleStyleSelect.value as YoutubeSubtitleStyle;
    renderYoutubeForm();
    markDirty();
  });

  ytFontRange.addEventListener('input', () => {
    draft.youtubeFontScale = Number.parseInt(ytFontRange.value, 10);
    renderYoutubeForm();
    markDirty();
  });

  ytOffsetRange.addEventListener('input', () => {
    draft.youtubeBottomOffset = Number.parseInt(ytOffsetRange.value, 10);
    renderYoutubeForm();
    markDirty();
  });

  ytColorInput.addEventListener('input', () => {
    draft.youtubeTranslationColor = ytColorInput.value;
    renderYoutubeForm();
    markDirty();
  });

  ytColorThemeCheckbox.addEventListener('change', () => {
    draft.youtubeTranslationColor = ytColorThemeCheckbox.checked
      ? ''
      : ytColorInput.value || DEFAULT_YOUTUBE_TRANSLATION_COLOR;
    renderYoutubeForm();
    markDirty();
  });

  ytColorResetBtn.addEventListener('click', () => {
    draft.youtubeTranslationColor = DEFAULT_YOUTUBE_TRANSLATION_COLOR;
    renderYoutubeForm();
    markDirty();
  });

  styleSelect.addEventListener('change', () => {
    draft.style = styleSelect.value as TranslationStyle;
    const styleObj = STYLE_LIST.find((s) => s.id === draft.style);
    styleDesc.textContent = styleObj?.description ?? '';
    markDirty();
  });

  customPromptInput.addEventListener('input', () => {
    draft.customPrompt = customPromptInput.value;
    markDirty();
  });

  glossaryInput.addEventListener('input', () => {
    draft.glossary = glossaryInput.value;
    glossaryCount.textContent = `${parseGlossary(draft.glossary).length} 条术语`;
    markDirty();
  });

  concurrencyRange.addEventListener('input', () => {
    draft.concurrency = Number.parseInt(concurrencyRange.value, 10);
    concurrencyVal.textContent = String(draft.concurrency);
    markDirty();
  });

  batchRange.addEventListener('input', () => {
    draft.batchSize = Number.parseInt(batchRange.value, 10);
    batchVal.textContent = String(draft.batchSize);
    markDirty();
  });

  alwaysDomainsInput.addEventListener('input', () => {
    draft.alwaysTranslateDomains = sanitizeDomainList(
      alwaysDomainsInput.value.split(/\r?\n/),
    );
    markDirty();
  });

  blocklistInput.addEventListener('input', () => {
    draft.domainBlocklist = sanitizeDomainList(blocklistInput.value.split(/\r?\n/));
    markDirty();
  });

  // Save settings
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      draft.alwaysTranslateDomains = sanitizeDomainList(
        alwaysDomainsInput.value.split(/\r?\n/),
      );
      draft.domainBlocklist = sanitizeDomainList(
        blocklistInput.value.split(/\r?\n/),
      );
      draft.profiles[draft.provider] = {
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
        model: draft.model.trim(),
      };
      const saved = await transport.saveSettings(draft);
      draft = structuredClone(saved);
      renderFormFromDraft();
      markDirty(false);
      showToast('设置已保存并同步到所有标签页');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : '保存设置失败',
        true,
      );
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Test connection
  testBtn.addEventListener('click', async () => {
    testBtn.disabled = true;
    testBtn.textContent = '测试中…';
    testResult.classList.remove('ok', 'fail');
    testResult.classList.add('visible');
    testResult.textContent = '正在向模型发送测试请求…';

    try {
      const res = await transport.testConnection({
        provider: draft.provider,
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey,
        model: draft.model,
        temperature: draft.temperature,
        targetLang: draft.targetLang,
      });

      if (res.ok) {
        testResult.classList.add('ok');
        testResult.textContent = `✓ 连接成功（延迟 ${res.latencyMs} ms）· 返回示例：「${res.preview ?? ''}」`;
      } else {
        testResult.classList.add('fail');
        testResult.textContent = `✕ 连接失败（${res.latencyMs} ms）：${res.error ?? '未知错误'}`;
      }
    } catch (err) {
      testResult.classList.add('fail');
      testResult.textContent = `✕ 测试异常：${err instanceof Error ? err.message : '未知错误'}`;
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = '测试连接';
    }
  });

  // Clear cache
  clearCacheBtn.addEventListener('click', async () => {
    await transport.clearCache();
    await refreshCacheStats();
    showToast('已清空所有本地翻译缓存');
  });

  // Export JSON
  exportBtn.addEventListener('click', () => {
    const json = exportSettingsJson(draft, exportIncludeKey.checked);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumina-translate-settings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(
      exportIncludeKey.checked
        ? '已导出配置（包含 API Key，请妥善保管）'
        : '已导出脱敏配置 JSON',
    );
  });

  // Import JSON
  importBtn.addEventListener('click', () => {
    importFile.value = '';
    importFile.click();
  });

  importFile.addEventListener('change', async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedSettingsJson(text, draft);
      const saved = await transport.saveSettings(imported);
      draft = structuredClone(saved);
      renderFormFromDraft();
      markDirty(false);
      showToast('配置已成功导入并保存');
    } catch (err) {
      showToast(
        `导入失败：${err instanceof Error ? err.message : 'JSON 解析错误'}`,
        true,
      );
    }
  });

  void refresh();

  return {
    refresh,
    destroy: () => {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
    },
  };
}
