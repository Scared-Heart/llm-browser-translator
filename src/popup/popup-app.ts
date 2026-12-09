import { STYLE_LIST, TRANSLATION_THEMES } from '../shared/prompts';
import { getProviderPreset, TARGET_LANGUAGES } from '../shared/providers';
import {
  createDefaultSettings,
  isDomainAlwaysTranslated,
  isDomainBlocked,
  isProviderConfigured,
} from '../shared/storage';
import type { LuminaTransport, StreamHandle } from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  PageTranslationStatus,
  TargetLanguageCode,
  TranslationScope,
  TranslationStyle,
  TranslationTheme,
  YoutubeSubtitleDisplayMode,
} from '../shared/types';

export interface PopupAppOptions {
  /** In preview mock mode, suppress API key warning */
  isMockMode?: () => boolean;
}

export interface PopupAppHandle {
  refresh: () => Promise<void>;
  destroy: () => void;
}

const PRISM_ICON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 19 2 19 12 2"/><line x1="12" y1="2" x2="12" y2="19" opacity="0.55"/></svg>`;
const GEAR_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
const SPARKLE_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>`;

export function mountPopupApp(
  container: HTMLElement,
  transport: LuminaTransport,
  options?: PopupAppOptions,
): PopupAppHandle {
  let settings: ExtensionSettings = createDefaultSettings();
  let pageStatus: PageTranslationStatus = {
    state: 'idle',
    displayMode: 'bilingual',
    translated: 0,
    total: 0,
    failed: 0,
    domain: '',
    excluded: false,
    alwaysTranslate: false,
    translationTheme: 'left-border',
  };
  let activeStream: StreamHandle | null = null;
  let lastQuickResult = '';

  container.innerHTML = `
    <div class="lp-shell">
      <header class="lp-header">
        <div class="lp-brand">
          <div class="lp-logo">${PRISM_ICON}</div>
          <div class="lp-title-wrap">
            <div class="lp-title">Lumina Translate</div>
            <div class="lp-model-badge" data-el="model-badge">加载中…</div>
          </div>
        </div>
        <button type="button" class="lp-icon-btn" data-el="settings-btn" title="打开设置">
          ${GEAR_ICON}
        </button>
      </header>

      <div class="lp-warning" data-el="api-warning" style="display:none">
        <span>尚未配置 API Key，请先在设置中填写</span>
        <button type="button" class="lp-warning-btn" data-el="warning-open-settings">去配置</button>
      </div>

      <section class="lp-card">
        <button type="button" class="lp-primary-btn" data-el="toggle-page-btn">
          ${SPARKLE_ICON}
          <span data-el="toggle-page-label">翻译当前页面</span>
        </button>

        <div class="lp-page-meta" data-el="page-meta" style="display:none"></div>

        <div class="lp-segmented" role="group" aria-label="显示模式">
          <button type="button" class="lp-seg-btn active" data-mode="bilingual">双语对照</button>
          <button type="button" class="lp-seg-btn" data-mode="replace">仅译文</button>
        </div>

        <div class="lp-grid-2">
          <label class="lp-field">
            <span class="lp-label">目标语言</span>
            <select class="lp-select" data-el="target-lang"></select>
          </label>
          <label class="lp-field">
            <span class="lp-label">翻译风格</span>
            <select class="lp-select" data-el="style"></select>
          </label>
        </div>

        <div class="lp-grid-2">
          <label class="lp-field">
            <span class="lp-label">译文样式</span>
            <select class="lp-select" data-el="theme"></select>
          </label>
          <label class="lp-field">
            <span class="lp-label">翻译范围</span>
            <select class="lp-select" data-el="scope">
              <option value="main">智能主内容</option>
              <option value="full">整页翻译</option>
            </select>
          </label>
        </div>
      </section>

      <section class="lp-card lp-yt-card" data-el="yt-card">
        <div class="lp-yt-header">
          <span class="lp-section-title">YouTube 双语字幕</span>
          <label class="lp-domain-toggle" title="在 YouTube 播放器控制栏显示双语字幕按钮">
            <input type="checkbox" data-el="yt-enabled" />
            <span>启用</span>
          </label>
        </div>
        <div class="lp-segmented" role="group" aria-label="字幕显示模式">
          <button type="button" class="lp-seg-btn" data-yt-mode="bilingual">原文 + 译文</button>
          <button type="button" class="lp-seg-btn" data-yt-mode="translation">仅译文</button>
        </div>
        <label class="lp-yt-auto">
          <input type="checkbox" data-el="yt-auto" />
          <span>打开视频时自动开启双语字幕</span>
        </label>
      </section>

      <section class="lp-card">
        <div class="lp-quick-header">
          <span class="lp-section-title">快速文本翻译</span>
          <span class="lp-hint">⌘/Ctrl + Enter 翻译</span>
        </div>
        <textarea
          class="lp-textarea"
          data-el="quick-input"
          placeholder="粘贴或输入任意文本，实时流式翻译…"
        ></textarea>
        <div class="lp-quick-actions">
          <button type="button" class="lp-btn-sm" data-el="quick-clear">清空</button>
          <button type="button" class="lp-btn-sm primary" data-el="quick-translate">翻译</button>
        </div>
        <div class="lp-result-box" data-el="quick-result-box">
          <div class="lp-result-text" data-el="quick-result-text"></div>
          <div class="lp-result-bar">
            <span data-el="quick-result-meta">流式输出</span>
            <button type="button" class="lp-link-btn" data-el="quick-copy">复制译文</button>
          </div>
        </div>
      </section>

      <footer class="lp-footer">
        <div class="lp-domain-controls" data-el="domain-controls">
          <label class="lp-domain-toggle" data-el="domain-always-wrap" title="打开该网站时自动翻译">
            <input type="checkbox" data-el="domain-always-checkbox" />
            <span>始终翻译</span>
          </label>
          <label class="lp-domain-toggle" data-el="domain-toggle-wrap" title="在此网站停用翻译">
            <input type="checkbox" data-el="domain-exclude-checkbox" />
            <span data-el="domain-label">停用</span>
          </label>
        </div>
        <span class="lp-status-pill" data-el="status-pill">
          <span class="lp-status-dot" data-el="status-dot"></span>
          <span data-el="status-text">就绪</span>
        </span>
      </footer>
    </div>
  `;

  const q = <T extends HTMLElement>(sel: string): T =>
    container.querySelector(sel) as T;

  const modelBadge = q<HTMLDivElement>('[data-el="model-badge"]');
  const settingsBtn = q<HTMLButtonElement>('[data-el="settings-btn"]');
  const apiWarning = q<HTMLDivElement>('[data-el="api-warning"]');
  const warningOpenBtn = q<HTMLButtonElement>('[data-el="warning-open-settings"]');
  const togglePageBtn = q<HTMLButtonElement>('[data-el="toggle-page-btn"]');
  const togglePageLabel = q<HTMLSpanElement>('[data-el="toggle-page-label"]');
  const pageMeta = q<HTMLDivElement>('[data-el="page-meta"]');
  const segButtons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('.lp-seg-btn[data-mode]'),
  );
  const ytEnabledCheckbox = q<HTMLInputElement>('[data-el="yt-enabled"]');
  const ytAutoCheckbox = q<HTMLInputElement>('[data-el="yt-auto"]');
  const ytModeButtons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('.lp-seg-btn[data-yt-mode]'),
  );
  const langSelect = q<HTMLSelectElement>('[data-el="target-lang"]');
  const styleSelect = q<HTMLSelectElement>('[data-el="style"]');
  const themeSelect = q<HTMLSelectElement>('[data-el="theme"]');
  const scopeSelect = q<HTMLSelectElement>('[data-el="scope"]');
  const quickInput = q<HTMLTextAreaElement>('[data-el="quick-input"]');
  const quickClear = q<HTMLButtonElement>('[data-el="quick-clear"]');
  const quickTranslateBtn = q<HTMLButtonElement>('[data-el="quick-translate"]');
  const quickResultBox = q<HTMLDivElement>('[data-el="quick-result-box"]');
  const quickResultText = q<HTMLDivElement>('[data-el="quick-result-text"]');
  const quickResultMeta = q<HTMLSpanElement>('[data-el="quick-result-meta"]');
  const quickCopyBtn = q<HTMLButtonElement>('[data-el="quick-copy"]');
  const domainControls = q<HTMLDivElement>('[data-el="domain-controls"]');
  const domainAlwaysCheckbox = q<HTMLInputElement>(
    '[data-el="domain-always-checkbox"]',
  );
  const domainCheckbox = q<HTMLInputElement>('[data-el="domain-exclude-checkbox"]');
  const domainLabel = q<HTMLSpanElement>('[data-el="domain-label"]');
  const statusDot = q<HTMLSpanElement>('[data-el="status-dot"]');
  const statusText = q<HTMLSpanElement>('[data-el="status-text"]');

  for (const lang of TARGET_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.label;
    langSelect.appendChild(opt);
  }
  for (const st of STYLE_LIST) {
    const opt = document.createElement('option');
    opt.value = st.id;
    opt.textContent = st.label;
    styleSelect.appendChild(opt);
  }
  for (const theme of TRANSLATION_THEMES) {
    const opt = document.createElement('option');
    opt.value = theme.id;
    opt.textContent = theme.label;
    themeSelect.appendChild(opt);
  }

  function renderUI(): void {
    const preset = getProviderPreset(settings.provider);
    const mock = options?.isMockMode?.() ?? false;
    modelBadge.textContent = mock
      ? `模拟引擎 · 无需 API Key`
      : `${preset.shortName} · ${settings.model}`;

    const configured = mock || isProviderConfigured(settings);
    apiWarning.style.display = configured ? 'none' : 'flex';
    statusDot.classList.toggle('warn', !configured);
    statusText.textContent = configured ? '就绪' : '待配置 Key';

    langSelect.value = settings.targetLang;
    styleSelect.value = settings.style;
    themeSelect.value = settings.translationTheme;
    scopeSelect.value = settings.translationScope;

    const activeMode: DisplayMode =
      pageStatus.state === 'idle' ? settings.displayMode : pageStatus.displayMode;
    for (const btn of segButtons) {
      btn.classList.toggle('active', btn.dataset.mode === activeMode);
    }

    ytEnabledCheckbox.checked = settings.youtubeEnabled;
    ytAutoCheckbox.checked = settings.youtubeAutoEnable;
    ytAutoCheckbox.disabled = !settings.youtubeEnabled;
    for (const btn of ytModeButtons) {
      btn.classList.toggle('active', btn.dataset.ytMode === settings.youtubeDisplayMode);
      btn.disabled = !settings.youtubeEnabled;
    }

    const isTranslated = pageStatus.state !== 'idle';
    togglePageBtn.classList.toggle('active', isTranslated);
    togglePageLabel.textContent = isTranslated ? '恢复原文' : '翻译当前页面';

    if (isTranslated) {
      pageMeta.style.display = 'flex';
      const stateLabel =
        pageStatus.state === 'translating'
          ? `翻译中 ${pageStatus.translated}/${pageStatus.total}`
          : pageStatus.state === 'paused'
            ? `已暂停 ${pageStatus.translated}/${pageStatus.total}`
            : `已完成 ${pageStatus.translated}/${pageStatus.total}`;
      pageMeta.textContent = stateLabel;
    } else {
      pageMeta.style.display = 'none';
      pageMeta.textContent = '';
    }

    if (pageStatus.domain) {
      domainControls.style.visibility = 'visible';
      const excluded = isDomainBlocked(pageStatus.domain, settings.domainBlocklist);
      const always = isDomainAlwaysTranslated(
        pageStatus.domain,
        settings.alwaysTranslateDomains,
      );
      domainAlwaysCheckbox.checked = always;
      domainCheckbox.checked = excluded;
      domainLabel.textContent = `停用 ${pageStatus.domain}`;
    } else {
      domainControls.style.visibility = 'hidden';
    }
  }

  async function refresh(): Promise<void> {
    try {
      settings = await transport.getSettings();
    } catch {
      // Keep current settings on error
    }
    try {
      pageStatus = await transport.getPageStatus();
    } catch {
      // Non-injectable tab
    }
    renderUI();
  }

  settingsBtn.addEventListener('click', () => {
    void transport.openOptions();
  });
  warningOpenBtn.addEventListener('click', () => {
    void transport.openOptions();
  });

  togglePageBtn.addEventListener('click', async () => {
    togglePageBtn.disabled = true;
    try {
      pageStatus = await transport.togglePageTranslate(settings.displayMode);
      renderUI();
    } catch (err) {
      pageMeta.style.display = 'flex';
      pageMeta.textContent =
        err instanceof Error ? err.message : '当前页面无法翻译';
    } finally {
      togglePageBtn.disabled = false;
    }
  });

  for (const btn of segButtons) {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.mode as DisplayMode;
      settings = await transport.saveSettings({ displayMode: mode });
      if (pageStatus.state !== 'idle') {
        try {
          pageStatus = await transport.setPageDisplayMode(mode);
        } catch {
          pageStatus.displayMode = mode;
        }
      } else {
        pageStatus.displayMode = mode;
      }
      renderUI();
    });
  }

  // YouTube 字幕设置：保存后由后台广播到所有已打开的 YouTube 标签页实时生效
  ytEnabledCheckbox.addEventListener('change', async () => {
    settings = await transport.saveSettings({ youtubeEnabled: ytEnabledCheckbox.checked });
    renderUI();
  });

  ytAutoCheckbox.addEventListener('change', async () => {
    settings = await transport.saveSettings({ youtubeAutoEnable: ytAutoCheckbox.checked });
    renderUI();
  });

  for (const btn of ytModeButtons) {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.ytMode as YoutubeSubtitleDisplayMode;
      settings = await transport.saveSettings({ youtubeDisplayMode: mode });
      renderUI();
    });
  }

  langSelect.addEventListener('change', async () => {
    const targetLang = langSelect.value as TargetLanguageCode;
    settings = await transport.saveSettings({ targetLang });
    renderUI();
  });

  styleSelect.addEventListener('change', async () => {
    const style = styleSelect.value as TranslationStyle;
    settings = await transport.saveSettings({ style });
    renderUI();
  });

  themeSelect.addEventListener('change', async () => {
    const translationTheme = themeSelect.value as TranslationTheme;
    settings = await transport.saveSettings({ translationTheme });
    pageStatus.translationTheme = translationTheme;
    renderUI();
  });

  scopeSelect.addEventListener('change', async () => {
    const translationScope = scopeSelect.value as TranslationScope;
    settings = await transport.saveSettings({ translationScope });
    renderUI();
  });

  domainAlwaysCheckbox.addEventListener('change', async () => {
    const domain = pageStatus.domain;
    if (!domain) return;
    const nextAlways = new Set(settings.alwaysTranslateDomains);
    const nextBlock = new Set(settings.domainBlocklist);
    if (domainAlwaysCheckbox.checked) {
      nextAlways.add(domain);
      nextBlock.delete(domain);
    } else {
      nextAlways.delete(domain);
    }
    settings = await transport.saveSettings({
      alwaysTranslateDomains: Array.from(nextAlways),
      domainBlocklist: Array.from(nextBlock),
    });
    if (domainAlwaysCheckbox.checked && pageStatus.state === 'idle') {
      try {
        pageStatus = await transport.togglePageTranslate(settings.displayMode);
      } catch {
        // Ignore non-injectable tabs
      }
    }
    renderUI();
  });

  domainCheckbox.addEventListener('change', async () => {
    const domain = pageStatus.domain;
    if (!domain) return;
    const nextList = new Set(settings.domainBlocklist);
    const nextAlways = new Set(settings.alwaysTranslateDomains);
    if (domainCheckbox.checked) {
      nextList.add(domain);
      nextAlways.delete(domain);
    } else {
      nextList.delete(domain);
    }
    settings = await transport.saveSettings({
      domainBlocklist: Array.from(nextList),
      alwaysTranslateDomains: Array.from(nextAlways),
    });
    renderUI();
  });

  function runQuickTranslate(): void {
    const text = quickInput.value.trim();
    if (!text) return;

    activeStream?.abort();
    lastQuickResult = '';
    quickResultBox.classList.add('visible');
    quickResultBox.classList.remove('error');
    quickResultText.textContent = '';
    const cursor = document.createElement('span');
    cursor.className = 'lp-cursor';
    quickResultText.appendChild(cursor);
    quickResultMeta.textContent = '流式翻译中…';
    quickCopyBtn.style.display = 'inline-block';

    activeStream = transport.translateStream(
      {
        text,
        targetLang: settings.targetLang,
        style: settings.style,
      },
      {
        onDelta: (_delta, fullText) => {
          lastQuickResult = fullText;
          quickResultText.textContent = fullText;
          quickResultText.appendChild(cursor);
        },
        onDone: (finalText, fromCache) => {
          lastQuickResult = finalText;
          quickResultText.textContent = finalText;
          quickResultMeta.textContent = fromCache ? '缓存命中' : '翻译完成';
          activeStream = null;
        },
        onError: (errMsg) => {
          activeStream = null;
          quickResultBox.classList.add('error');
          quickResultText.textContent = errMsg;
          quickResultMeta.textContent = '翻译出错';
          quickCopyBtn.style.display = 'none';
        },
      },
    );
  }

  quickTranslateBtn.addEventListener('click', runQuickTranslate);
  quickInput.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuickTranslate();
    }
  });

  quickClear.addEventListener('click', () => {
    activeStream?.abort();
    activeStream = null;
    quickInput.value = '';
    lastQuickResult = '';
    quickResultBox.classList.remove('visible', 'error');
    quickResultText.textContent = '';
  });

  quickCopyBtn.addEventListener('click', () => {
    if (!lastQuickResult) return;
    void navigator.clipboard?.writeText(lastQuickResult).then(() => {
      quickCopyBtn.textContent = '已复制 ✓';
      window.setTimeout(() => {
        quickCopyBtn.textContent = '复制译文';
      }, 1400);
    });
  });

  const unsubscribe = transport.onSettingsUpdated?.((updated) => {
    settings = updated;
    renderUI();
  });

  void refresh();

  return {
    refresh,
    destroy: () => {
      activeStream?.abort();
      unsubscribe?.();
    },
  };
}
