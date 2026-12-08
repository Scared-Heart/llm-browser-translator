import { parseGlossary, STYLE_LIST } from '../shared/prompts';
import {
  getProviderPreset,
  PROVIDER_LIST,
  TARGET_LANGUAGES,
} from '../shared/providers';
import {
  createDefaultSettings,
  exportSettingsJson,
  parseImportedSettingsJson,
  sanitizeDomainList,
} from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  ProviderId,
  SelectionTriggerMode,
  TargetLanguageCode,
  TranslationStyle,
} from '../shared/types';

export interface OptionsAppHandle {
  refresh: () => Promise<void>;
  destroy: () => void;
}

type TabKey = 'model' | 'preferences' | 'rules';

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
  const styleSelect = q<HTMLSelectElement>('[data-el="style-select"]');
  const styleDesc = q<HTMLSpanElement>('[data-el="style-desc"]');
  const customPromptInput = q<HTMLTextAreaElement>('[data-el="custom-prompt"]');
  const glossaryInput = q<HTMLTextAreaElement>('[data-el="glossary-input"]');
  const glossaryCount = q<HTMLSpanElement>('[data-el="glossary-count"]');

  const concurrencyRange = q<HTMLInputElement>('[data-el="concurrency-range"]');
  const concurrencyVal = q<HTMLSpanElement>('[data-el="concurrency-val"]');
  const batchRange = q<HTMLInputElement>('[data-el="batch-range"]');
  const batchVal = q<HTMLSpanElement>('[data-el="batch-val"]');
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
  }

  for (const st of STYLE_LIST) {
    const opt = document.createElement('option');
    opt.value = st.id;
    opt.textContent = st.label;
    styleSelect.appendChild(opt);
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
    blocklistInput.value = draft.domainBlocklist.join('\n');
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

  blocklistInput.addEventListener('input', () => {
    draft.domainBlocklist = sanitizeDomainList(blocklistInput.value.split(/\r?\n/));
    markDirty();
  });

  // Save settings
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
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
