import { TRANSLATION_STYLES } from '../shared/prompts';
import { TARGET_LANGUAGES } from '../shared/providers';
import { isDomainBlocked } from '../shared/storage';
import type { LuminaTransport, StreamHandle } from '../shared/transport';
import type { ExtensionSettings, TargetLanguageCode } from '../shared/types';
import { attachShadowStyles } from './shadow-styles';

export interface SelectionPopupOptions {
  scopeRoot?: HTMLElement;
  domain?: string;
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
}

const SELECTION_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color-scheme: light dark;
}

* {
  box-sizing: border-box;
}

.trigger-btn {
  position: fixed;
  z-index: 2147483646;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid rgba(99, 102, 241, 0.35);
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 55%, #06b6d4 100%);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(79, 70, 229, 0.35), 0 2px 6px rgba(15, 23, 42, 0.16);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  padding: 0;
  animation: pop-in 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}

.trigger-btn:hover {
  transform: translateY(-1px) scale(1.06);
  box-shadow: 0 10px 26px rgba(79, 70, 229, 0.45);
}

.card {
  position: fixed;
  z-index: 2147483647;
  width: 376px;
  max-width: calc(100vw - 24px);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.96);
  color: #0f172a;
  border: 1px solid rgba(148, 163, 184, 0.28);
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(99, 102, 241, 0.1);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  overflow: hidden;
  animation: pop-in 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes pop-in {
  from { opacity: 0; transform: translateY(6px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  background: linear-gradient(180deg, rgba(99, 102, 241, 0.06) 0%, rgba(99, 102, 241, 0) 100%);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.brand-icon {
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: linear-gradient(135deg, #4f46e5, #06b6d4);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: #fff;
}

.lang-select {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(255, 255, 255, 0.85);
  color: #1e293b;
  font-size: 12px;
  font-weight: 600;
  border-radius: 7px;
  padding: 3px 22px 3px 8px;
  cursor: pointer;
  outline: none;
  font-family: inherit;
  background-image: linear-gradient(45deg, transparent 50%, #64748b 50%), linear-gradient(135deg, #64748b 50%, transparent 50%);
  background-position: calc(100% - 11px) 50%, calc(100% - 7px) 50%;
  background-size: 4px 4px, 4px 4px;
  background-repeat: no-repeat;
}

.lang-select:focus {
  border-color: #6366f1;
}

.style-badge {
  font-size: 11px;
  font-weight: 600;
  color: #4f46e5;
  background: rgba(99, 102, 241, 0.1);
  border: 1px solid rgba(99, 102, 241, 0.2);
  padding: 2px 7px;
  border-radius: 999px;
  white-space: nowrap;
}

.actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.icon-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
  padding: 0;
}

.icon-btn:hover {
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
}

.icon-btn.copied {
  color: #10b981;
}

.icon-btn.speaking {
  color: #4f46e5;
  background: rgba(99, 102, 241, 0.14);
}

.body {
  padding: 12px 14px 14px;
  max-height: 310px;
  overflow-y: auto;
}

.result {
  font-size: 14px;
  line-height: 1.68;
  color: #0f172a;
  white-space: pre-wrap;
  word-break: break-word;
  min-height: 24px;
}

.placeholder {
  color: #94a3b8;
  font-size: 13px;
}

.cursor {
  display: inline-block;
  width: 2px;
  height: 1em;
  background: #6366f1;
  margin-left: 2px;
  vertical-align: -0.15em;
  border-radius: 2px;
  animation: blink 0.9s steps(1) infinite;
}

@keyframes blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0; }
}

.error-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(239, 68, 68, 0.08);
  border: 1px solid rgba(239, 68, 68, 0.24);
  color: #b91c1c;
  font-size: 12.5px;
  line-height: 1.55;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.error-actions {
  display: flex;
  gap: 8px;
}

.error-btn {
  padding: 5px 10px;
  border-radius: 7px;
  border: none;
  background: #4f46e5;
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
}

.error-btn.secondary {
  background: rgba(148, 163, 184, 0.2);
  color: #334155;
}

.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px 10px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
  font-size: 11.5px;
  color: #64748b;
}

.orig-toggle {
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 11.5px;
  cursor: pointer;
  padding: 2px 0;
  font-family: inherit;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.orig-toggle:hover {
  color: #4f46e5;
}

.orig-box {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(148, 163, 184, 0.1);
  color: #475569;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 110px;
  overflow-y: auto;
}

.meta {
  font-size: 11px;
  color: #94a3b8;
}

@media (prefers-color-scheme: dark) {
  .card {
    background: rgba(15, 23, 42, 0.95);
    color: #f8fafc;
    border-color: rgba(148, 163, 184, 0.22);
    box-shadow: 0 22px 54px rgba(0, 0, 0, 0.55);
  }
  .lang-select {
    background-color: rgba(30, 41, 59, 0.92);
    color: #e2e8f0;
    border-color: rgba(148, 163, 184, 0.28);
  }
  .style-badge {
    color: #a5b4fc;
    background: rgba(99, 102, 241, 0.2);
    border-color: rgba(129, 140, 248, 0.3);
  }
  .icon-btn {
    color: #94a3b8;
  }
  .icon-btn:hover {
    background: rgba(129, 140, 248, 0.18);
    color: #c7d2fe;
  }
  .result {
    color: #f1f5f9;
  }
  .error-box {
    background: rgba(239, 68, 68, 0.14);
    border-color: rgba(248, 113, 113, 0.32);
    color: #fca5a5;
  }
  .error-btn.secondary {
    background: rgba(148, 163, 184, 0.18);
    color: #e2e8f0;
  }
  .orig-box {
    background: rgba(30, 41, 59, 0.72);
    color: #cbd5e1;
  }
}
`;

const SVG_NS = 'http://www.w3.org/2000/svg';

type IconKind = 'prism' | 'copy' | 'check' | 'refresh' | 'close' | 'volume' | 'stop';

const TTS_LANG_MAP: Record<TargetLanguageCode, string> = {
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  fr: 'fr-FR',
  de: 'de-DE',
  es: 'es-ES',
  ru: 'ru-RU',
};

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

/** Trusted Types-safe SVG icon builder (never uses innerHTML) */
function createSvgIcon(doc: Document, kind: IconKind): SVGSVGElement {
  const size = kind === 'prism' ? '16' : '14';
  const strokeWidth = kind === 'check' ? '2.2' : '2';
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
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
    case 'copy':
      svg.appendChild(
        createSvgChild(doc, 'rect', {
          x: '9',
          y: '9',
          width: '13',
          height: '13',
          rx: '2',
        }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
        }),
      );
      break;
    case 'check':
      svg.appendChild(
        createSvgChild(doc, 'polyline', { points: '20 6 9 17 4 12' }),
      );
      break;
    case 'refresh':
      svg.appendChild(
        createSvgChild(doc, 'polyline', { points: '23 4 23 10 17 10' }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10',
        }),
      );
      break;
    case 'close':
      svg.appendChild(
        createSvgChild(doc, 'line', { x1: '18', y1: '6', x2: '6', y2: '18' }),
      );
      svg.appendChild(
        createSvgChild(doc, 'line', { x1: '6', y1: '6', x2: '18', y2: '18' }),
      );
      break;
    case 'volume':
      svg.appendChild(
        createSvgChild(doc, 'polygon', {
          points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5',
        }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M15.54 8.46a5 5 0 0 1 0 7.07',
        }),
      );
      svg.appendChild(
        createSvgChild(doc, 'path', {
          d: 'M19.07 4.93a10 10 0 0 1 0 14.14',
        }),
      );
      break;
    case 'stop':
      svg.appendChild(
        createSvgChild(doc, 'rect', {
          x: '6',
          y: '6',
          width: '12',
          height: '12',
          rx: '2',
        }),
      );
      break;
  }

  return svg;
}

function setIcon(target: HTMLElement, kind: IconKind): void {
  target.textContent = '';
  target.appendChild(createSvgIcon(target.ownerDocument, kind));
}

interface AnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export class SelectionPopup {
  private readonly options: SelectionPopupOptions;
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private activeStream: StreamHandle | null = null;
  private selectedText = '';
  private anchorRect: AnchorRect | null = null;
  private currentTargetLang: TargetLanguageCode;
  private showOriginal = false;
  private currentTranslation = '';
  private mode: 'hidden' | 'trigger' | 'card' = 'hidden';
  private isSpeaking = false;
  private activeTtsBtn: HTMLButtonElement | null = null;

  constructor(options: SelectionPopupOptions) {
    this.options = options;
    this.currentTargetLang = options.getSettings().targetLang;
    this.bindEvents();
  }

  private getDomain(): string {
    return this.options.domain ?? window.location.hostname;
  }

  private getPageContext(): string {
    const title = (document.title ?? '').trim();
    const domain = this.getDomain().trim();
    if (title && domain) return `${title} (${domain})`;
    return title || domain;
  }

  private stopSpeech(): void {
    this.isSpeaking = false;
    if (this.activeTtsBtn) {
      this.activeTtsBtn.classList.remove('speaking');
      setIcon(this.activeTtsBtn, 'volume');
      this.activeTtsBtn.title = '朗读 (TTS)';
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore environments without speechSynthesis
    }
  }

  private isExcludedDomain(): boolean {
    const settings = this.options.getSettings();
    return isDomainBlocked(this.getDomain(), settings.domainBlocklist);
  }

  private ensureHost(): ShadowRoot {
    if (this.shadow && this.host?.isConnected) return this.shadow;
    const host = document.createElement('div');
    host.id = 'lumina-selection-host';
    host.setAttribute('data-lumina-owned', 'true');
    const shadow = host.attachShadow({ mode: 'open' });

    attachShadowStyles(shadow, SELECTION_CSS);

    const layer = document.createElement('div');
    layer.className = 'layer';
    shadow.appendChild(layer);

    document.documentElement.appendChild(host);
    this.host = host;
    this.shadow = shadow;
    return shadow;
  }

  private getLayer(): HTMLDivElement {
    const shadow = this.ensureHost();
    return shadow.querySelector('.layer') as HTMLDivElement;
  }

  private isEventInsideHost(event: Event): boolean {
    if (!this.host) return false;
    const path = event.composedPath?.() ?? [];
    return path.includes(this.host);
  }

  private isTargetEditable(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    const tag = target.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target.closest('[contenteditable="true"], [contenteditable=""]') !== null;
  }

  private handleMouseUp = (e: MouseEvent) => {
    if (this.isEventInsideHost(e)) return;
    if (e.button !== 0) return;
    if (this.isTargetEditable(e.target)) return;

    const settings = this.options.getSettings();
    if (settings.selectionMode === 'off' || this.isExcludedDomain()) return;

    // Defer slightly so browser finishes finalizing Selection range
    window.setTimeout(() => {
      this.inspectCurrentSelection(settings.selectionMode === 'auto');
    }, 10);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (this.isEventInsideHost(e)) return;
    if (e.key === 'Escape') {
      this.hide();
      return;
    }
    if (!e.shiftKey && !(e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey))) {
      return;
    }
    if (this.isTargetEditable(e.target)) return;
    const settings = this.options.getSettings();
    if (settings.selectionMode === 'off' || this.isExcludedDomain()) return;
    this.inspectCurrentSelection(settings.selectionMode === 'auto');
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.isEventInsideHost(e)) return;
    if (this.mode !== 'hidden') {
      this.hide();
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.mode !== 'hidden') {
      this.hide();
    }
  };

  private bindEvents(): void {
    document.addEventListener('mouseup', this.handleMouseUp, true);
    document.addEventListener('keyup', this.handleKeyUp, true);
    document.addEventListener('mousedown', this.handleMouseDown, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
  }

  destroy(): void {
    this.stopSpeech();
    this.abortStream();
    document.removeEventListener('mouseup', this.handleMouseUp, true);
    document.removeEventListener('keyup', this.handleKeyUp, true);
    document.removeEventListener('mousedown', this.handleMouseDown, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
    this.host?.remove();
    this.host = null;
    this.shadow = null;
  }

  private inspectCurrentSelection(autoOpenCard: boolean): void {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return;
    }

    const text = selection.toString().trim();
    if (!text || text.length > 5000) return;

    const range = selection.getRangeAt(0);
    if (this.options.scopeRoot) {
      const common = range.commonAncestorContainer;
      if (!this.options.scopeRoot.contains(common)) return;
    }

    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const clientRects = range.getClientRects();
      if (clientRects.length > 0) {
        rect = clientRects[0];
      }
    }
    if (rect.width === 0 && rect.height === 0) return;

    this.selectedText = text;
    this.anchorRect = {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };

    if (autoOpenCard) {
      this.openCardAndTranslate(false);
    } else {
      this.showTriggerButton();
    }
  }

  /** Programmatic entry point for context menu and Alt+S shortcut */
  translateSelection(explicitText?: string): void {
    const selection = window.getSelection();
    const text = (explicitText ?? selection?.toString() ?? '').trim();
    if (!text) return;

    let rect: AnchorRect = {
      left: Math.max(24, window.innerWidth / 2 - 180),
      right: Math.min(window.innerWidth - 24, window.innerWidth / 2 + 180),
      top: Math.max(60, window.innerHeight * 0.25),
      bottom: Math.max(84, window.innerHeight * 0.25 + 24),
      width: 360,
      height: 24,
    };

    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      let r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        const rects = range.getClientRects();
        if (rects.length > 0) {
          r = rects[0];
        }
      }
      if (r.width === 0 && r.height === 0) {
        const anchorNode = range.commonAncestorContainer;
        const anchorEl =
          anchorNode.nodeType === 1
            ? (anchorNode as Element)
            : anchorNode.parentElement;
        if (anchorEl) {
          const elRect = anchorEl.getBoundingClientRect();
          if (
            (elRect.width > 0 || elRect.height > 0) &&
            elRect.bottom >= 0 &&
            elRect.top <= window.innerHeight
          ) {
            r = elRect;
          }
        }
      }
      if (r.width > 0 || r.height > 0) {
        rect = {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      }
    }

    this.selectedText = text;
    this.anchorRect = rect;
    this.openCardAndTranslate(false);
  }

  private showTriggerButton(): void {
    if (!this.anchorRect) return;
    this.abortStream();
    this.mode = 'trigger';

    const layer = this.getLayer();
    layer.textContent = '';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'trigger-btn';
    btn.title = 'Lumina 翻译选中文本';
    setIcon(btn, 'prism');

    const btnSize = 34;
    const pad = 10;
    const left = Math.min(
      window.innerWidth - btnSize - pad,
      Math.max(pad, this.anchorRect.right + 6),
    );
    const top = Math.min(
      window.innerHeight - btnSize - pad,
      Math.max(pad, this.anchorRect.bottom + 6),
    );
    btn.style.left = `${Math.round(left)}px`;
    btn.style.top = `${Math.round(top)}px`;

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.openCardAndTranslate(false);
    });

    layer.appendChild(btn);
  }

  private openCardAndTranslate(bypassCache: boolean): void {
    if (!this.selectedText || !this.anchorRect) return;
    this.stopSpeech();
    this.abortStream();
    this.mode = 'card';
    this.currentTranslation = '';
    this.activeTtsBtn = null;

    const settings = this.options.getSettings();
    if (!bypassCache) {
      this.currentTargetLang = settings.targetLang;
    }

    const layer = this.getLayer();
    layer.textContent = '';

    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Lumina Translate 划词翻译');

    // Header
    const header = document.createElement('div');
    header.className = 'header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'header-left';

    const brand = document.createElement('span');
    brand.className = 'brand-icon';
    setIcon(brand, 'prism');

    const langSelect = document.createElement('select');
    langSelect.className = 'lang-select';
    langSelect.title = '目标语言';
    for (const lang of TARGET_LANGUAGES) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label;
      if (lang.code === this.currentTargetLang) opt.selected = true;
      langSelect.appendChild(opt);
    }
    langSelect.addEventListener('change', () => {
      this.currentTargetLang = langSelect.value as TargetLanguageCode;
      this.openCardAndTranslate(true);
    });

    const styleBadge = document.createElement('span');
    styleBadge.className = 'style-badge';
    styleBadge.textContent =
      TRANSLATION_STYLES[settings.style]?.shortLabel ?? '自然';

    headerLeft.appendChild(brand);
    headerLeft.appendChild(langSelect);
    headerLeft.appendChild(styleBadge);

    const actions = document.createElement('div');
    actions.className = 'actions';

    const ttsBtn = document.createElement('button');
    ttsBtn.type = 'button';
    ttsBtn.className = 'icon-btn';
    ttsBtn.dataset.action = 'tts';
    ttsBtn.title = '朗读 (TTS)';
    ttsBtn.setAttribute('aria-label', '朗读');
    setIcon(ttsBtn, 'volume');
    this.activeTtsBtn = ttsBtn;

    ttsBtn.addEventListener('click', () => {
      if (this.isSpeaking) {
        this.stopSpeech();
        return;
      }
      const textToSpeak = (this.currentTranslation || this.selectedText).trim();
      if (!textToSpeak) return;
      if (
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(textToSpeak);
        if (this.currentTranslation) {
          utterance.lang = TTS_LANG_MAP[this.currentTargetLang] ?? 'zh-CN';
        }
        this.isSpeaking = true;
        ttsBtn.classList.add('speaking');
        setIcon(ttsBtn, 'stop');
        ttsBtn.title = '停止朗读';
        utterance.onend = () => {
          this.stopSpeech();
        };
        utterance.onerror = () => {
          this.stopSpeech();
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        this.stopSpeech();
      }
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'icon-btn';
    copyBtn.title = '复制译文';
    setIcon(copyBtn, 'copy');
    copyBtn.addEventListener('click', () => {
      if (!this.currentTranslation) return;
      const markCopied = () => {
        copyBtn.classList.add('copied');
        setIcon(copyBtn, 'check');
        window.setTimeout(() => {
          copyBtn.classList.remove('copied');
          setIcon(copyBtn, 'copy');
        }, 1500);
      };
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard
          .writeText(this.currentTranslation)
          .then(markCopied)
          .catch(markCopied);
      } else {
        markCopied();
      }
    });

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'icon-btn';
    retryBtn.title = '重新翻译';
    setIcon(retryBtn, 'refresh');
    retryBtn.addEventListener('click', () => {
      this.openCardAndTranslate(true);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.title = '关闭 (Esc)';
    setIcon(closeBtn, 'close');
    closeBtn.addEventListener('click', () => {
      this.hide();
    });

    actions.appendChild(ttsBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(retryBtn);
    actions.appendChild(closeBtn);

    header.appendChild(headerLeft);
    header.appendChild(actions);

    // Body
    const body = document.createElement('div');
    body.className = 'body';

    const resultEl = document.createElement('div');
    resultEl.className = 'result';
    const placeholder = document.createElement('span');
    placeholder.className = 'placeholder';
    placeholder.textContent = '正在连接模型翻译…';
    const cursor = document.createElement('span');
    cursor.className = 'cursor';
    resultEl.appendChild(placeholder);
    resultEl.appendChild(cursor);
    body.appendChild(resultEl);

    const origBox = document.createElement('div');
    origBox.className = 'orig-box';
    origBox.textContent = this.selectedText;
    origBox.style.display = this.showOriginal ? 'block' : 'none';
    body.appendChild(origBox);

    // Footer
    const footer = document.createElement('div');
    footer.className = 'footer';

    const origToggle = document.createElement('button');
    origToggle.type = 'button';
    origToggle.className = 'orig-toggle';
    origToggle.textContent = this.showOriginal ? '隐藏原文' : '查看原文';
    origToggle.addEventListener('click', () => {
      this.showOriginal = !this.showOriginal;
      origBox.style.display = this.showOriginal ? 'block' : 'none';
      origToggle.textContent = this.showOriginal ? '隐藏原文' : '查看原文';
      this.clampCardPosition(card);
    });

    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${settings.model}`;

    footer.appendChild(origToggle);
    footer.appendChild(meta);

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);
    layer.appendChild(card);

    this.clampCardPosition(card);

    // Start streaming translation
    this.activeStream = this.options.transport.translateStream(
      {
        text: this.selectedText,
        targetLang: this.currentTargetLang,
        style: settings.style,
        pageContext: this.getPageContext(),
        bypassCache,
      },
      {
        onDelta: (_delta, fullText) => {
          this.currentTranslation = fullText;
          resultEl.textContent = fullText;
          resultEl.appendChild(cursor);
          this.clampCardPosition(card);
        },
        onDone: (finalText, fromCache) => {
          this.currentTranslation = finalText;
          resultEl.textContent = finalText;
          if (fromCache) {
            meta.textContent = `${settings.model} · 缓存命中`;
          }
          this.activeStream = null;
          this.clampCardPosition(card);
        },
        onError: (errorMessage, code) => {
          this.activeStream = null;
          resultEl.textContent = '';

          const errBox = document.createElement('div');
          errBox.className = 'error-box';

          const errMsg = document.createElement('div');
          errMsg.textContent = errorMessage;
          errBox.appendChild(errMsg);

          const errActions = document.createElement('div');
          errActions.className = 'error-actions';

          if (
            code === 'MISSING_API_KEY' ||
            code === 'UNAUTHORIZED' ||
            code === 'INVALID_CONFIG'
          ) {
            const openSettingsBtn = document.createElement('button');
            openSettingsBtn.type = 'button';
            openSettingsBtn.className = 'error-btn';
            openSettingsBtn.textContent = '打开设置';
            openSettingsBtn.addEventListener('click', () => {
              void this.options.transport.openOptions();
            });
            errActions.appendChild(openSettingsBtn);
          }

          const tryAgainBtn = document.createElement('button');
          tryAgainBtn.type = 'button';
          tryAgainBtn.className = 'error-btn secondary';
          tryAgainBtn.textContent = '重试';
          tryAgainBtn.addEventListener('click', () => {
            this.openCardAndTranslate(true);
          });
          errActions.appendChild(tryAgainBtn);

          errBox.appendChild(errActions);
          resultEl.appendChild(errBox);
          this.clampCardPosition(card);
        },
      },
    );
  }

  private clampCardPosition(card: HTMLElement): void {
    if (!this.anchorRect) return;
    const pad = 12;
    const cardRect = card.getBoundingClientRect();
    const width = cardRect.width || 376;
    const height = cardRect.height || 180;

    let left = this.anchorRect.left + this.anchorRect.width / 2 - width / 2;
    left = Math.max(pad, Math.min(window.innerWidth - width - pad, left));

    let top = this.anchorRect.bottom + 10;
    if (top + height > window.innerHeight - pad) {
      const aboveTop = this.anchorRect.top - height - 10;
      if (aboveTop >= pad) {
        top = aboveTop;
      } else {
        top = Math.max(pad, window.innerHeight - height - pad);
      }
    }

    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  private abortStream(): void {
    this.activeStream?.abort();
    this.activeStream = null;
  }

  hide(): void {
    this.stopSpeech();
    this.abortStream();
    this.activeTtsBtn = null;
    this.mode = 'hidden';
    if (this.shadow) {
      const layer = this.shadow.querySelector('.layer');
      if (layer) layer.textContent = '';
    }
  }
}
