import { TRANSLATION_THEMES } from '../shared/prompts';
import {
  isDomainAlwaysTranslated,
  isDomainBlocked,
} from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  PageTranslationStatus,
  TranslationTheme,
} from '../shared/types';
import type { PageTranslator } from './page-translator';
import { attachShadowStyles } from './shadow-styles';

export interface FloatingBallOptions {
  pageTranslator: PageTranslator;
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
  mountHost?: HTMLElement;
  domain?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgChild(
  doc: Document,
  tag: string,
  attrs: Record<string, string>,
): SVGElement {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

function createBallIcon(
  doc: Document,
  kind: 'prism' | 'check' | 'gear' | 'eye-off',
): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  const size = kind === 'prism' ? '18' : '13';
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', kind === 'check' ? '2.5' : '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  switch (kind) {
    case 'prism':
      svg.appendChild(
        createSvgChild(doc, 'polygon', { points: '12 2 22 19 2 19 12 2' }),
      );
      svg.appendChild(
        createSvgChild(doc, 'line', {
          x1: '12',
          y1: '2',
          x2: '12',
          y2: '19',
          opacity: '0.55',
        }),
      );
      break;
    case 'check':
      svg.appendChild(
        createSvgChild(doc, 'polyline', { points: '20 6 9 17 4 12' }),
      );
      break;
    case 'gear':
      svg.appendChild(
        createSvgChild(doc, 'circle', { cx: '12', cy: '12', r: '3' }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
        }),
      );
      break;
    case 'eye-off':
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94',
        }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19',
        }),
      );
      svg.appendChild(
        createSvgChild(doc, 'line', { x1: '1', y1: '1', x2: '23', y2: '23' }),
      );
      break;
  }

  return svg;
}

const FLOATING_BALL_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 0;
  top: 58%;
  transform: translateY(-50%);
  z-index: 2147483645;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color-scheme: light dark;
}

* {
  box-sizing: border-box;
}

.dock {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.ball-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 44px;
  height: 42px;
  padding: 0 10px 0 11px;
  border-radius: 22px 0 0 22px;
  border: 1px solid rgba(99, 102, 241, 0.3);
  border-right: none;
  background: rgba(255, 255, 255, 0.92);
  color: #1e293b;
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(99, 102, 241, 0.16);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  cursor: pointer;
  user-select: none;
  touch-action: none;
  opacity: 0.78;
  transform: translateX(8px);
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
  font-family: inherit;
}

.dock:hover .ball-btn,
.dock.open .ball-btn,
.ball-btn.active,
.ball-btn.dragging {
  opacity: 1;
  transform: translateX(0);
  box-shadow: 0 12px 32px rgba(79, 70, 229, 0.24), 0 3px 10px rgba(15, 23, 42, 0.12);
}

.ball-btn.dragging {
  cursor: grabbing;
}

.prism-badge {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 55%, #06b6d4 100%);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 3px 10px rgba(79, 70, 229, 0.35);
}

.spinner-ring {
  position: absolute;
  inset: -3px;
  border-radius: 999px;
  border: 2px solid rgba(99, 102, 241, 0.22);
  border-top-color: #6366f1;
  display: none;
  animation: lumina-spin 0.85s linear infinite;
}

.ball-btn[data-state="translating"] .spinner-ring {
  display: block;
}

@keyframes lumina-spin {
  to { transform: rotate(360deg); }
}

.status-dot {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 11px;
  height: 11px;
  border-radius: 999px;
  border: 1.5px solid #ffffff;
  display: none;
  align-items: center;
  justify-content: center;
  color: #ffffff;
}

.ball-btn[data-state="done"] .status-dot {
  display: inline-flex;
  background: #10b981;
}

.ball-btn[data-state="paused"] .status-dot {
  display: inline-flex;
  background: #f59e0b;
}

.counter {
  font-size: 11.5px;
  font-weight: 700;
  color: #4f46e5;
  white-space: nowrap;
  display: none;
  letter-spacing: -0.01em;
}

.counter.visible {
  display: inline-block;
}

/* Hover Quick Panel */
.panel-wrap {
  position: absolute;
  right: 100%;
  top: 50%;
  transform: translateY(-50%);
  padding-right: 10px;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.16s ease, visibility 0.16s ease;
}

.dock.open .panel-wrap {
  pointer-events: auto;
  opacity: 1;
  visibility: visible;
}

.panel-wrap.align-top {
  top: 0;
  transform: translateY(0);
}

.panel-wrap.align-bottom {
  top: auto;
  bottom: 0;
  transform: translateY(0);
}

.panel {
  width: 266px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.96);
  color: #0f172a;
  border: 1px solid rgba(148, 163, 184, 0.28);
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(99, 102, 241, 0.12);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.panel-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: linear-gradient(135deg, #6366f1, #06b6d4);
  flex-shrink: 0;
}

.panel-dot.done {
  background: #10b981;
}

.panel-dot.paused {
  background: #f59e0b;
}

.panel-title {
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.panel-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.mini-btn {
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(241, 245, 249, 0.85);
  color: #334155;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  cursor: pointer;
  font-family: inherit;
  transition: all 0.14s ease;
}

.mini-btn:hover {
  border-color: rgba(99, 102, 241, 0.5);
  color: #4f46e5;
}

.mini-btn.primary {
  background: rgba(99, 102, 241, 0.12);
  border-color: rgba(99, 102, 241, 0.35);
  color: #4f46e5;
}

.segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  background: rgba(241, 245, 249, 0.9);
  border-radius: 9px;
  padding: 3px;
  gap: 3px;
}

.seg-btn {
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 6px;
  border-radius: 7px;
  cursor: pointer;
  font-family: inherit;
  transition: all 0.14s ease;
}

.seg-btn.active {
  background: #ffffff;
  color: #0f172a;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.1);
}

.section-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
  margin-bottom: 5px;
}

.theme-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.theme-chip {
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(248, 250, 252, 0.9);
  color: #475569;
  font-size: 11px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: 999px;
  cursor: pointer;
  font-family: inherit;
  transition: all 0.14s ease;
}

.theme-chip:hover {
  border-color: rgba(99, 102, 241, 0.5);
  color: #4f46e5;
}

.theme-chip.active {
  border-color: #6366f1;
  background: rgba(99, 102, 241, 0.12);
  color: #4f46e5;
}

.site-toggles {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}

.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #334155;
  cursor: pointer;
  user-select: none;
}

.toggle-row input {
  accent-color: #4f46e5;
  cursor: pointer;
  margin: 0;
}

.panel-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}

.foot-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 6px;
  border-radius: 7px;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.14s ease, color 0.14s ease;
}

.foot-btn:hover {
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
}

@media (prefers-color-scheme: dark) {
  .ball-btn {
    background: rgba(15, 23, 42, 0.92);
    color: #f1f5f9;
    border-color: rgba(129, 140, 248, 0.35);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  }
  .status-dot {
    border-color: #0f172a;
  }
  .counter {
    color: #a5b4fc;
  }
  .panel {
    background: rgba(15, 23, 42, 0.96);
    color: #f8fafc;
    border-color: rgba(148, 163, 184, 0.22);
    box-shadow: 0 22px 54px rgba(0, 0, 0, 0.58);
  }
  .mini-btn {
    background: rgba(30, 41, 59, 0.85);
    color: #cbd5e1;
    border-color: rgba(148, 163, 184, 0.25);
  }
  .mini-btn:hover,
  .mini-btn.primary {
    color: #a5b4fc;
    border-color: rgba(129, 140, 248, 0.45);
    background: rgba(99, 102, 241, 0.2);
  }
  .segmented {
    background: rgba(30, 41, 59, 0.88);
  }
  .seg-btn {
    color: #94a3b8;
  }
  .seg-btn.active {
    background: #0f172a;
    color: #f8fafc;
  }
  .section-label {
    color: #94a3b8;
  }
  .theme-chip {
    background: rgba(30, 41, 59, 0.85);
    color: #cbd5e1;
    border-color: rgba(148, 163, 184, 0.25);
  }
  .theme-chip.active {
    background: rgba(99, 102, 241, 0.22);
    border-color: #818cf8;
    color: #c7d2fe;
  }
  .toggle-row {
    color: #e2e8f0;
  }
  .foot-btn {
    color: #94a3b8;
  }
  .foot-btn:hover {
    background: rgba(129, 140, 248, 0.18);
    color: #c7d2fe;
  }
}
`;

export class FloatingBall {
  private readonly options: FloatingBallOptions;
  private host: HTMLDivElement | null = null;
  private dock: HTMLDivElement | null = null;
  private ballBtn: HTMLButtonElement | null = null;
  private counterEl: HTMLSpanElement | null = null;
  private panelWrap: HTMLDivElement | null = null;
  private panelDot: HTMLSpanElement | null = null;
  private panelTitle: HTMLSpanElement | null = null;
  private headActions: HTMLDivElement | null = null;
  private segButtons: HTMLButtonElement[] = [];
  private themeChips: HTMLButtonElement[] = [];
  private alwaysCheckbox: HTMLInputElement | null = null;
  private blockCheckbox: HTMLInputElement | null = null;
  private siteTogglesEl: HTMLDivElement | null = null;

  private hiddenForSession = false;
  private hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private currentYPercent = 58;

  // Pointer drag state
  private pointerDown = false;
  private dragged = false;
  private dragStartY = 0;
  private dragStartPercent = 58;

  constructor(options: FloatingBallOptions) {
    this.options = options;
    this.currentYPercent = options.getSettings().floatingBallY;
    this.syncVisibilityAndRender();
  }

  private getDomain(): string {
    return this.options.domain ?? window.location.hostname;
  }

  private shouldBeVisible(settings: ExtensionSettings): boolean {
    if (this.hiddenForSession) return false;
    if (!settings.showFloatingBall) return false;
    const domain = this.getDomain();
    if (domain && isDomainBlocked(domain, settings.domainBlocklist)) {
      return false;
    }
    return true;
  }

  private mount(): void {
    if (this.host?.isConnected) return;
    const mountParent = this.options.mountHost ?? document.documentElement;
    const doc = mountParent.ownerDocument;

    const host = doc.createElement('div');
    host.id = 'lumina-floating-ball-host';
    host.setAttribute('data-lumina-owned', 'true');
    const shadow = host.attachShadow({ mode: 'open' });
    attachShadowStyles(shadow, FLOATING_BALL_CSS);

    const dock = doc.createElement('div');
    dock.className = 'dock';

    // Hover Quick Panel
    const panelWrap = doc.createElement('div');
    panelWrap.className = 'panel-wrap';

    const panel = doc.createElement('div');
    panel.className = 'panel';

    // Header
    const panelHeader = doc.createElement('div');
    panelHeader.className = 'panel-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'panel-title-wrap';
    const panelDot = doc.createElement('span');
    panelDot.className = 'panel-dot';
    const panelTitle = doc.createElement('span');
    panelTitle.className = 'panel-title';
    panelTitle.textContent = 'Lumina 双语翻译';
    titleWrap.append(panelDot, panelTitle);

    const headActions = doc.createElement('div');
    headActions.className = 'panel-head-actions';
    panelHeader.append(titleWrap, headActions);

    // Segmented mode switch
    const segmented = doc.createElement('div');
    segmented.className = 'segmented';
    segmented.setAttribute('role', 'group');
    segmented.setAttribute('aria-label', '显示模式');

    const segBilingual = doc.createElement('button');
    segBilingual.type = 'button';
    segBilingual.className = 'seg-btn';
    segBilingual.dataset.mode = 'bilingual';
    segBilingual.textContent = '双语对照';

    const segReplace = doc.createElement('button');
    segReplace.type = 'button';
    segReplace.className = 'seg-btn';
    segReplace.dataset.mode = 'replace';
    segReplace.textContent = '仅译文';

    for (const btn of [segBilingual, segReplace]) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as DisplayMode;
        this.options.pageTranslator.setDisplayMode(mode);
        void this.options.transport.saveSettings({ displayMode: mode });
        this.render();
      });
    }
    segmented.append(segBilingual, segReplace);

    // Theme chips
    const themeSection = doc.createElement('div');
    const themeLabel = doc.createElement('div');
    themeLabel.className = 'section-label';
    themeLabel.textContent = '译文样式';

    const themeGrid = doc.createElement('div');
    themeGrid.className = 'theme-grid';
    const themeChips: HTMLButtonElement[] = [];

    for (const theme of TRANSLATION_THEMES) {
      const chip = doc.createElement('button');
      chip.type = 'button';
      chip.className = 'theme-chip';
      chip.dataset.theme = theme.id;
      chip.title = theme.description;
      chip.textContent = theme.label;
      chip.addEventListener('click', () => {
        const nextTheme = theme.id as TranslationTheme;
        this.options.pageTranslator.setTheme(nextTheme);
        void this.options.transport.saveSettings({ translationTheme: nextTheme });
        this.render();
      });
      themeGrid.appendChild(chip);
      themeChips.push(chip);
    }
    themeSection.append(themeLabel, themeGrid);

    // Site toggles
    const siteToggles = doc.createElement('div');
    siteToggles.className = 'site-toggles';

    const alwaysRow = doc.createElement('label');
    alwaysRow.className = 'toggle-row';
    const alwaysText = doc.createElement('span');
    alwaysText.textContent = '始终翻译此网站';
    const alwaysCheckbox = doc.createElement('input');
    alwaysCheckbox.type = 'checkbox';
    alwaysCheckbox.dataset.action = 'always-translate';
    alwaysRow.append(alwaysText, alwaysCheckbox);

    const blockRow = doc.createElement('label');
    blockRow.className = 'toggle-row';
    const blockText = doc.createElement('span');
    blockText.textContent = '从不翻译此网站';
    const blockCheckbox = doc.createElement('input');
    blockCheckbox.type = 'checkbox';
    blockCheckbox.dataset.action = 'never-translate';
    blockRow.append(blockText, blockCheckbox);

    alwaysCheckbox.addEventListener('change', () => {
      const domain = this.getDomain();
      if (!domain) return;
      const settings = this.options.getSettings();
      const nextAlways = new Set(settings.alwaysTranslateDomains);
      const nextBlock = new Set(settings.domainBlocklist);
      if (alwaysCheckbox.checked) {
        nextAlways.add(domain);
        nextBlock.delete(domain);
      } else {
        nextAlways.delete(domain);
      }
      void this.options.transport.saveSettings({
        alwaysTranslateDomains: Array.from(nextAlways),
        domainBlocklist: Array.from(nextBlock),
      });
      if (
        alwaysCheckbox.checked &&
        this.options.pageTranslator.getStatus().state === 'idle'
      ) {
        void this.options.pageTranslator.start();
      }
      this.render();
    });

    blockCheckbox.addEventListener('change', () => {
      const domain = this.getDomain();
      if (!domain) return;
      const settings = this.options.getSettings();
      const nextBlock = new Set(settings.domainBlocklist);
      const nextAlways = new Set(settings.alwaysTranslateDomains);
      if (blockCheckbox.checked) {
        nextBlock.add(domain);
        nextAlways.delete(domain);
        this.options.pageTranslator.restore();
      } else {
        nextBlock.delete(domain);
      }
      void this.options.transport.saveSettings({
        domainBlocklist: Array.from(nextBlock),
        alwaysTranslateDomains: Array.from(nextAlways),
      });
      this.syncVisibilityAndRender();
    });

    siteToggles.append(alwaysRow, blockRow);

    // Footer buttons
    const footer = doc.createElement('div');
    footer.className = 'panel-footer';

    const settingsBtn = doc.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'foot-btn';
    settingsBtn.dataset.action = 'open-options';
    settingsBtn.append(createBallIcon(doc, 'gear'));
    const settingsLabel = doc.createElement('span');
    settingsLabel.textContent = '设置';
    settingsBtn.appendChild(settingsLabel);
    settingsBtn.addEventListener('click', () => {
      this.setOpen(false);
      void this.options.transport.openOptions();
    });

    const hideBtn = doc.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'foot-btn';
    hideBtn.dataset.action = 'hide-ball';
    hideBtn.append(createBallIcon(doc, 'eye-off'));
    const hideLabel = doc.createElement('span');
    hideLabel.textContent = '临时隐藏';
    hideBtn.appendChild(hideLabel);
    hideBtn.addEventListener('click', () => {
      this.hiddenForSession = true;
      this.setOpen(false);
      this.unmount();
    });

    footer.append(settingsBtn, hideBtn);

    panel.append(panelHeader, segmented, themeSection, siteToggles, footer);
    panelWrap.appendChild(panel);

    // Primary Ball Button
    const ballBtn = doc.createElement('button');
    ballBtn.type = 'button';
    ballBtn.className = 'ball-btn';
    ballBtn.title = 'Lumina：点击翻译网页 / 恢复原文（可上下拖动）';
    ballBtn.setAttribute('aria-label', 'Lumina 沉浸式翻译');

    const prismBadge = doc.createElement('span');
    prismBadge.className = 'prism-badge';
    prismBadge.appendChild(createBallIcon(doc, 'prism'));

    const spinnerRing = doc.createElement('span');
    spinnerRing.className = 'spinner-ring';
    prismBadge.appendChild(spinnerRing);

    const statusDot = doc.createElement('span');
    statusDot.className = 'status-dot';
    statusDot.appendChild(createBallIcon(doc, 'check'));
    prismBadge.appendChild(statusDot);

    const counter = doc.createElement('span');
    counter.className = 'counter';

    ballBtn.append(prismBadge, counter);

    // Hover open/close with generous bridge delay
    const openPanel = () => {
      if (this.hoverCloseTimer !== null) {
        clearTimeout(this.hoverCloseTimer);
        this.hoverCloseTimer = null;
      }
      if (!this.dragged) {
        this.setOpen(true);
      }
    };

    const scheduleClose = () => {
      if (this.hoverCloseTimer !== null) {
        clearTimeout(this.hoverCloseTimer);
      }
      this.hoverCloseTimer = setTimeout(() => {
        this.hoverCloseTimer = null;
        this.setOpen(false);
      }, 220);
    };

    dock.addEventListener('mouseenter', openPanel);
    dock.addEventListener('mouseleave', scheduleClose);

    // Vertical dragging + primary click toggle
    ballBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.pointerDown = true;
      this.dragged = false;
      this.dragStartY = e.clientY;
      this.dragStartPercent = this.currentYPercent;
      try {
        ballBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic tests
      }
    });

    ballBtn.addEventListener('pointermove', (e) => {
      if (!this.pointerDown) return;
      const dy = e.clientY - this.dragStartY;
      if (!this.dragged && Math.abs(dy) > 5) {
        this.dragged = true;
        ballBtn.classList.add('dragging');
        this.setOpen(false);
      }
      if (this.dragged) {
        const vh = Math.max(200, window.innerHeight || 900);
        const nextPercent = Math.round(
          Math.min(90, Math.max(10, this.dragStartPercent + (dy / vh) * 100)),
        );
        this.currentYPercent = nextPercent;
        this.applyPosition();
      }
    });

    const finishPointer = (e: PointerEvent) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      ballBtn.classList.remove('dragging');
      try {
        if (ballBtn.hasPointerCapture(e.pointerId)) {
          ballBtn.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (this.dragged) {
        void this.options.transport.saveSettings({
          floatingBallY: this.currentYPercent,
        });
        window.setTimeout(() => {
          this.dragged = false;
        }, 0);
      }
    };

    ballBtn.addEventListener('pointerup', finishPointer);
    ballBtn.addEventListener('pointercancel', finishPointer);

    ballBtn.addEventListener('click', () => {
      if (this.dragged) return;
      void this.options.pageTranslator.toggle();
    });

    dock.append(panelWrap, ballBtn);
    shadow.appendChild(dock);
    mountParent.appendChild(host);

    this.host = host;
    this.dock = dock;
    this.ballBtn = ballBtn;
    this.counterEl = counter;
    this.panelWrap = panelWrap;
    this.panelDot = panelDot;
    this.panelTitle = panelTitle;
    this.headActions = headActions;
    this.segButtons = [segBilingual, segReplace];
    this.themeChips = themeChips;
    this.alwaysCheckbox = alwaysCheckbox;
    this.blockCheckbox = blockCheckbox;
    this.siteTogglesEl = siteToggles;

    this.applyPosition();
    this.render();
  }

  private unmount(): void {
    if (this.hoverCloseTimer !== null) {
      clearTimeout(this.hoverCloseTimer);
      this.hoverCloseTimer = null;
    }
    this.host?.remove();
    this.host = null;
    this.dock = null;
    this.ballBtn = null;
    this.counterEl = null;
    this.panelWrap = null;
    this.panelDot = null;
    this.panelTitle = null;
    this.headActions = null;
    this.segButtons = [];
    this.themeChips = [];
    this.alwaysCheckbox = null;
    this.blockCheckbox = null;
    this.siteTogglesEl = null;
  }

  private setOpen(open: boolean): void {
    this.dock?.classList.toggle('open', open);
    if (open) {
      this.render();
    }
  }

  private applyPosition(): void {
    if (!this.host) return;
    this.host.style.top = `${this.currentYPercent}%`;
    if (this.panelWrap) {
      this.panelWrap.classList.toggle('align-top', this.currentYPercent < 30);
      this.panelWrap.classList.toggle('align-bottom', this.currentYPercent > 70);
    }
  }

  updateSettings(settings: ExtensionSettings): void {
    if (!this.pointerDown) {
      this.currentYPercent = settings.floatingBallY;
    }
    this.syncVisibilityAndRender();
  }

  updateStatus(_status?: PageTranslationStatus): void {
    this.render();
  }

  private syncVisibilityAndRender(): void {
    const settings = this.options.getSettings();
    if (!this.shouldBeVisible(settings)) {
      this.unmount();
      return;
    }
    if (!this.host?.isConnected) {
      this.mount();
    } else {
      this.applyPosition();
      this.render();
    }
  }

  private render(): void {
    if (!this.host || !this.ballBtn || !this.panelTitle || !this.headActions) {
      return;
    }
    const settings = this.options.getSettings();
    const status = this.options.pageTranslator.getStatus();
    const isActive = status.state !== 'idle';

    this.ballBtn.dataset.state = status.state;
    this.ballBtn.classList.toggle('active', isActive);

    if (this.counterEl) {
      if (status.state === 'translating' && status.total > 0) {
        this.counterEl.textContent = `${status.translated}/${status.total}`;
        this.counterEl.classList.add('visible');
      } else if (status.state === 'paused' && status.total > 0) {
        this.counterEl.textContent = `${status.translated}/${status.total}`;
        this.counterEl.classList.add('visible');
      } else {
        this.counterEl.textContent = '';
        this.counterEl.classList.remove('visible');
      }
    }

    if (this.panelDot) {
      this.panelDot.className = `panel-dot ${
        status.state === 'done'
          ? 'done'
          : status.state === 'paused'
            ? 'paused'
            : ''
      }`;
    }

    if (status.state === 'translating') {
      this.panelTitle.textContent = `翻译中 ${status.translated}/${status.total}`;
    } else if (status.state === 'paused') {
      this.panelTitle.textContent = `已暂停 ${status.translated}/${status.total}`;
    } else if (status.state === 'done') {
      this.panelTitle.textContent =
        status.total > 0
          ? `已完成 ${status.translated}/${status.total}`
          : '页面暂无可译内容';
    } else {
      this.panelTitle.textContent = 'Lumina 双语翻译';
    }

    // Header action buttons (Translate / Pause / Resume / Restore)
    const doc = this.headActions.ownerDocument;
    this.headActions.textContent = '';

    if (status.state === 'idle') {
      const startBtn = doc.createElement('button');
      startBtn.type = 'button';
      startBtn.className = 'mini-btn primary';
      startBtn.dataset.action = 'translate-page';
      startBtn.textContent = '翻译页面';
      startBtn.addEventListener('click', () => {
        void this.options.pageTranslator.start();
      });
      this.headActions.appendChild(startBtn);
    } else {
      if (status.state === 'translating' || status.state === 'paused') {
        const pauseBtn = doc.createElement('button');
        pauseBtn.type = 'button';
        pauseBtn.className = 'mini-btn';
        pauseBtn.dataset.action = 'pause-resume';
        pauseBtn.textContent = status.state === 'paused' ? '继续' : '暂停';
        pauseBtn.addEventListener('click', () => {
          if (status.state === 'paused') {
            this.options.pageTranslator.resume();
          } else {
            this.options.pageTranslator.pause();
          }
        });
        this.headActions.appendChild(pauseBtn);
      }

      const restoreBtn = doc.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'mini-btn';
      restoreBtn.dataset.action = 'restore-page';
      restoreBtn.textContent = '恢复原文';
      restoreBtn.addEventListener('click', () => {
        this.options.pageTranslator.restore();
      });
      this.headActions.appendChild(restoreBtn);
    }

    // Mode switch
    const activeMode =
      status.state === 'idle' ? settings.displayMode : status.displayMode;
    for (const btn of this.segButtons) {
      btn.classList.toggle('active', btn.dataset.mode === activeMode);
    }

    // Theme chips
    const activeTheme = status.translationTheme ?? settings.translationTheme;
    for (const chip of this.themeChips) {
      chip.classList.toggle('active', chip.dataset.theme === activeTheme);
    }

    // Site toggles
    const domain = this.getDomain();
    if (this.siteTogglesEl) {
      this.siteTogglesEl.style.display = domain ? 'flex' : 'none';
    }
    if (this.alwaysCheckbox) {
      this.alwaysCheckbox.checked = isDomainAlwaysTranslated(
        domain,
        settings.alwaysTranslateDomains,
      );
    }
    if (this.blockCheckbox) {
      this.blockCheckbox.checked = isDomainBlocked(
        domain,
        settings.domainBlocklist,
      );
    }
  }

  destroy(): void {
    this.unmount();
  }
}
