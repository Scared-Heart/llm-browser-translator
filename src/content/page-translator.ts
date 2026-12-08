import {
  isDomainAlwaysTranslated,
  isDomainBlocked,
} from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  HoverTranslateKey,
  PageTranslationState,
  PageTranslationStatus,
  TranslationTheme,
} from '../shared/types';
import {
  extractTranslatableBlocks,
  findNearestTranslatableBlock,
  isTranslatableText,
} from './dom-extractor';
import { attachShadowStyles } from './shadow-styles';

interface ManagedBlock {
  id: number;
  element: HTMLElement;
  text: string;
  translationEl: HTMLElement;
  status: 'pending' | 'queued' | 'loading' | 'done' | 'error';
  translation?: string;
  errorMessage?: string;
  singleHover?: boolean;
}

export interface PageTranslatorOptions {
  root?: HTMLElement;
  mountHost?: HTMLElement;
  domain?: string;
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
  onStatusChange?: (status: PageTranslationStatus) => void;
  showLegacyStatusPill?: boolean;
  enableHoverShortcut?: boolean;
}

const STYLE_ELEMENT_ID = 'lumina-page-translation-styles';
const MAX_BATCH_CHARS = 2400;
const MUTATION_DEBOUNCE_MS = 250;

/**
 * Fallback stylesheet used only when `content.css` was not already injected
 * via manifest `content_scripts.css`, `chrome.scripting.insertCSS`, or Vite.
 */
const PAGE_CSS = `
:root {
  --lumina-content-css-loaded: 1;
}

[data-lumina-block="true"][data-lumina-flex-row="true"] {
  flex-wrap: wrap !important;
}

[data-lumina-block="true"][data-lumina-mode="replace"] {
  font-size: 0 !important;
  line-height: 0 !important;
  color: transparent !important;
}

[data-lumina-block="true"][data-lumina-mode="replace"] > :not(lumina-translation) {
  display: none !important;
}

lumina-translation {
  display: block;
  flex-basis: 100%;
  width: 100%;
  box-sizing: border-box;
  margin-top: 0.42em;
  padding: 0.28em 0 0.28em 0.72em;
  border-left: 2.5px solid rgba(99, 102, 241, 0.72);
  color: inherit;
  opacity: 0.9;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 0.96em;
  line-height: 1.65;
  font-weight: 400;
  letter-spacing: 0.01em;
  border-radius: 0 4px 4px 0;
  transition: opacity 0.2s ease, border-color 0.2s ease, filter 0.2s ease, background-color 0.2s ease;
  word-break: break-word;
}

lumina-translation[data-theme="left-border"] {
  padding: 0.28em 0 0.28em 0.72em;
  border: none;
  border-left: 2.5px solid rgba(99, 102, 241, 0.72);
  background: transparent;
  border-radius: 0 4px 4px 0;
  opacity: 0.9;
}

lumina-translation[data-theme="underline"] {
  padding: 0.14em 0;
  border: none;
  background: transparent;
  border-radius: 0;
  opacity: 0.92;
  text-decoration-line: underline;
  text-decoration-style: dashed;
  text-decoration-color: rgba(99, 102, 241, 0.55);
  text-underline-offset: 4px;
  text-decoration-thickness: 1.5px;
}

lumina-translation[data-theme="weakened"] {
  padding: 0.12em 0;
  border: none;
  background: transparent;
  border-radius: 0;
  opacity: 0.72;
}

lumina-translation[data-theme="highlight"] {
  padding: 0.36em 0.68em;
  border: none;
  background: rgba(99, 102, 241, 0.08);
  border-radius: 6px;
  opacity: 0.95;
}

lumina-translation[data-theme="paper"] {
  padding: 0.42em 0.75em;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(148, 163, 184, 0.09);
  border-radius: 8px;
  opacity: 0.95;
}

lumina-translation[data-theme="mask"] {
  padding: 0.28em 0.55em;
  border: none;
  background: rgba(99, 102, 241, 0.05);
  border-radius: 6px;
  filter: blur(5px);
  opacity: 0.72;
  cursor: pointer;
  transition: filter 0.2s ease, opacity 0.2s ease;
}

lumina-translation[data-theme="mask"]:hover,
lumina-translation[data-theme="mask"][data-revealed="true"],
lumina-translation[data-theme="mask"][data-state="loading"],
lumina-translation[data-theme="mask"][data-state="error"] {
  filter: none;
  opacity: 1;
}

lumina-translation[data-theme="minimal"] {
  padding: 0.1em 0;
  border: none;
  background: transparent;
  border-radius: 0;
  opacity: 0.92;
}

[data-lumina-block="true"][data-lumina-mode="replace"] > lumina-translation {
  margin-top: 0;
  padding: 0;
  border: none;
  border-left: none;
  border-radius: 0;
  background: transparent;
  text-decoration: none;
  filter: none !important;
  opacity: 1 !important;
  cursor: inherit;
  font-size: var(--lumina-fs, 15px) !important;
  line-height: var(--lumina-lh, 1.6) !important;
  color: var(--lumina-color, inherit) !important;
  font-weight: inherit;
}

lumina-translation[data-state="loading"] {
  border-left-color: rgba(129, 140, 248, 0.45);
}

lumina-translation .lumina-shimmer {
  display: inline-block;
  width: min(260px, 85%);
  height: 0.95em;
  border-radius: 6px;
  background: linear-gradient(
    90deg,
    rgba(99, 102, 241, 0.1) 0%,
    rgba(139, 92, 246, 0.24) 50%,
    rgba(99, 102, 241, 0.1) 100%
  );
  background-size: 200% 100%;
  animation: lumina-shimmer-anim 1.35s ease-in-out infinite;
  vertical-align: middle;
}

@keyframes lumina-shimmer-anim {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

lumina-translation[data-state="error"] {
  border-left: 2.5px solid rgba(239, 68, 68, 0.7);
  padding-left: 0.72em;
  color: #dc2626;
  font-size: 0.85em;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  text-decoration: none;
}

lumina-translation .lumina-retry-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid rgba(239, 68, 68, 0.4);
  background: rgba(239, 68, 68, 0.08);
  color: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
  transition: background 0.15s ease;
}

lumina-translation .lumina-retry-btn:hover {
  background: rgba(239, 68, 68, 0.18);
}

@media (prefers-color-scheme: dark) {
  lumina-translation,
  lumina-translation[data-theme="left-border"] {
    border-left-color: rgba(129, 140, 248, 0.78);
  }
  lumina-translation[data-theme="underline"] {
    text-decoration-color: rgba(129, 140, 248, 0.65);
  }
  lumina-translation[data-theme="highlight"] {
    background: rgba(129, 140, 248, 0.14);
  }
  lumina-translation[data-theme="paper"] {
    background: rgba(148, 163, 184, 0.12);
    border-color: rgba(148, 163, 184, 0.28);
  }
  lumina-translation[data-theme="mask"] {
    background: rgba(129, 140, 248, 0.08);
  }
  lumina-translation[data-state="error"] {
    color: #f87171;
  }
}
`;

const STATUS_PILL_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483645;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}

.pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px 7px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  color: #0f172a;
  border: 1px solid rgba(99, 102, 241, 0.22);
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(99, 102, 241, 0.12);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  font-size: 12.5px;
  line-height: 1;
  user-select: none;
  animation: pill-in 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes pill-in {
  from { opacity: 0; transform: translateY(8px) scale(0.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #6366f1, #06b6d4);
  flex-shrink: 0;
}

.dot.active {
  animation: pulse 1.2s ease-in-out infinite;
}

.dot.done {
  background: #10b981;
}

.dot.paused {
  background: #f59e0b;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.3); opacity: 0.65; }
}

.label {
  font-weight: 500;
  white-space: nowrap;
}

.divider {
  width: 1px;
  height: 14px;
  background: rgba(148, 163, 184, 0.35);
}

.btn {
  border: none;
  background: transparent;
  color: #4f46e5;
  font-size: 12px;
  font-weight: 600;
  padding: 5px 8px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
  font-family: inherit;
}

.btn:hover {
  background: rgba(99, 102, 241, 0.12);
}

.btn.restore {
  color: #64748b;
}

.btn.restore:hover {
  background: rgba(148, 163, 184, 0.18);
  color: #0f172a;
}

@media (prefers-color-scheme: dark) {
  .pill {
    background: rgba(15, 23, 42, 0.9);
    color: #f1f5f9;
    border-color: rgba(129, 140, 248, 0.3);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }
  .btn {
    color: #818cf8;
  }
  .btn:hover {
    background: rgba(129, 140, 248, 0.18);
  }
  .btn.restore {
    color: #94a3b8;
  }
  .btn.restore:hover {
    color: #f8fafc;
    background: rgba(148, 163, 184, 0.2);
  }
}
`;

const adoptedDocuments = new WeakSet<Document>();

function isLuminaOwnedNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const el = node as Element;
  if (el.tagName.toUpperCase() === 'LUMINA-TRANSLATION') return true;
  if (el.hasAttribute('data-lumina-owned')) return true;
  return (
    el.id === 'lumina-status-host' ||
    el.id === 'lumina-selection-host' ||
    el.id === 'lumina-floating-ball-host' ||
    el.id === 'lumina-input-toast-host'
  );
}

function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.closest('[contenteditable="true"], [contenteditable=""]') !== null;
}

function isOtherModifierPressed(
  e: KeyboardEvent,
  expected: HoverTranslateKey,
): boolean {
  if (expected === 'Alt') return e.ctrlKey || e.metaKey || e.shiftKey;
  if (expected === 'Control') return e.altKey || e.metaKey || e.shiftKey;
  if (expected === 'Shift') return e.altKey || e.ctrlKey || e.metaKey;
  return true;
}

export class PageTranslator {
  private readonly options: PageTranslatorOptions;
  private state: PageTranslationState = 'idle';
  private displayMode: DisplayMode;
  private translationTheme: TranslationTheme;
  private blocks: ManagedBlock[] = [];
  private blockByElement = new Map<Element, ManagedBlock>();
  private nextBlockId = 0;
  private queue: ManagedBlock[] = [];
  private activeWorkers = 0;
  private observer: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private mutationTimer: ReturnType<typeof setTimeout> | null = null;
  private runToken = 0;
  private statusHost: HTMLDivElement | null = null;
  private statusShadow: ShadowRoot | null = null;
  private originalTitle: string | null = null;

  // Hover-key single paragraph translation state
  private lastHoverTarget: Element | null = null;
  private hoverKeyArmed = false;
  private hoverListenersBound = false;

  constructor(options: PageTranslatorOptions) {
    this.options = options;
    const initial = options.getSettings();
    this.displayMode = initial.displayMode;
    this.translationTheme = initial.translationTheme;

    if (options.enableHoverShortcut !== false) {
      this.bindHoverListeners();
    }
  }

  private getRoot(): HTMLElement {
    return this.options.root ?? document.body;
  }

  private getDomain(): string {
    return this.options.domain ?? window.location.hostname;
  }

  private getPageContext(): string {
    const title = (this.originalTitle ?? document.title ?? '').trim();
    const domain = this.getDomain().trim();
    if (title && domain) return `${title} (${domain})`;
    return title || domain;
  }

  private ensurePageStyles(): void {
    const root = this.getRoot();
    const doc = root.ownerDocument;
    const win = doc.defaultView;

    // Skip if content.css was already injected via manifest, scripting.insertCSS, or Vite
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const marker = win
          .getComputedStyle(doc.documentElement)
          .getPropertyValue('--lumina-content-css-loaded')
          .trim();
        if (marker === '1') return;
      } catch {
        // Continue to fallback check
      }
    }

    if (adoptedDocuments.has(doc) || doc.getElementById(STYLE_ELEMENT_ID)) {
      return;
    }

    // Prefer constructable adoptedStyleSheets (works under strict style-src CSP)
    try {
      const SheetCtor =
        win?.CSSStyleSheet ??
        (typeof CSSStyleSheet !== 'undefined' ? CSSStyleSheet : undefined);
      if (
        SheetCtor &&
        'adoptedStyleSheets' in doc &&
        typeof SheetCtor.prototype.replaceSync === 'function'
      ) {
        const sheet = new SheetCtor();
        sheet.replaceSync(PAGE_CSS);
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
        adoptedDocuments.add(doc);
        return;
      }
    } catch {
      // Fall back to <style> element below
    }

    try {
      const style = doc.createElement('style');
      style.id = STYLE_ELEMENT_ID;
      style.textContent = PAGE_CSS;
      (doc.head ?? doc.documentElement).appendChild(style);
    } catch {
      // Ignore if strict CSP blocks inline <style>
    }
  }

  private pruneDisconnectedBlocks(): void {
    if (this.blocks.length === 0) return;
    const alive: ManagedBlock[] = [];
    let removedAny = false;

    for (const block of this.blocks) {
      if (block.element.isConnected) {
        alive.push(block);
      } else {
        this.observer?.unobserve(block.element);
        this.blockByElement.delete(block.element);
        removedAny = true;
      }
    }

    if (removedAny) {
      this.blocks = alive;
      this.queue = this.queue.filter((b) => b.element.isConnected);
    }
  }

  getStatus(): PageTranslationStatus {
    this.pruneDisconnectedBlocks();
    const settings = this.options.getSettings();
    const domain = this.getDomain();
    const translated = this.blocks.filter((b) => b.status === 'done').length;
    const failed = this.blocks.filter((b) => b.status === 'error').length;
    return {
      state: this.state,
      displayMode: this.displayMode,
      translated,
      total: this.blocks.length,
      failed,
      domain,
      excluded: isDomainBlocked(domain, settings.domainBlocklist),
      alwaysTranslate: isDomainAlwaysTranslated(
        domain,
        settings.alwaysTranslateDomains,
      ),
      translationTheme: this.translationTheme,
    };
  }

  private notifyStatus(): void {
    const status = this.getStatus();
    this.renderStatusPill(status);
    this.options.onStatusChange?.(status);
  }

  applySettings(settings: ExtensionSettings): void {
    let changed = false;
    if (settings.translationTheme !== this.translationTheme) {
      this.translationTheme = settings.translationTheme;
      for (const block of this.blocks) {
        block.translationEl.setAttribute('data-theme', this.translationTheme);
        if (this.translationTheme !== 'mask') {
          block.translationEl.removeAttribute('data-revealed');
        }
      }
      changed = true;
    }
    if (this.state === 'idle' && settings.displayMode !== this.displayMode) {
      this.displayMode = settings.displayMode;
      changed = true;
    }
    if (changed) {
      this.notifyStatus();
    }
  }

  setTheme(theme: TranslationTheme): PageTranslationStatus {
    this.translationTheme = theme;
    this.pruneDisconnectedBlocks();
    for (const block of this.blocks) {
      block.translationEl.setAttribute('data-theme', theme);
      if (theme !== 'mask') {
        block.translationEl.removeAttribute('data-revealed');
      }
    }
    this.notifyStatus();
    return this.getStatus();
  }

  async toggle(explicitMode?: DisplayMode): Promise<PageTranslationStatus> {
    if (this.state === 'idle') {
      return this.start(explicitMode);
    }
    return this.restore();
  }

  async start(explicitMode?: DisplayMode): Promise<PageTranslationStatus> {
    const settings = this.options.getSettings();
    this.displayMode = explicitMode ?? settings.displayMode;
    this.translationTheme = settings.translationTheme;

    if (this.state !== 'idle') {
      this.setDisplayMode(this.displayMode);
      if (this.state === 'paused') {
        this.resume();
      }
      return this.getStatus();
    }

    this.ensurePageStyles();
    this.runToken++;

    const root = this.getRoot();
    const extracted = extractTranslatableBlocks(
      root,
      settings.targetLang,
      settings.translationScope,
    );

    const newBlocks = extracted
      .filter(
        (item) =>
          !this.blockByElement.has(item.element) &&
          item.element.getAttribute('data-lumina-block') !== 'true',
      )
      .map((item) =>
        this.attachBlock(item.element, item.text, this.nextBlockId++),
      );

    // Update displayMode and theme on any pre-existing hover-translated blocks
    for (const block of this.blocks) {
      block.element.setAttribute('data-lumina-mode', this.displayMode);
      block.translationEl.setAttribute('data-theme', this.translationTheme);
    }

    this.blocks.push(...newBlocks);
    this.state = newBlocks.length === 0 ? 'done' : 'translating';
    if (this.options.showLegacyStatusPill) {
      this.mountStatusPill();
    }
    this.notifyStatus();

    this.setupIntersectionObserver(newBlocks);
    this.setupMutationObserver();
    this.translateDocumentTitleIfEnabled(settings, this.runToken);
    return this.getStatus();
  }

  private translateDocumentTitleIfEnabled(
    settings: ExtensionSettings,
    token: number,
  ): void {
    if (!settings.translatePageTitle) return;
    const isFullDocument =
      !this.options.root || this.options.root === document.body;
    if (!isFullDocument) return;

    const currentTitle = document.title.trim();
    if (!currentTitle || !isTranslatableText(currentTitle, settings.targetLang)) {
      return;
    }

    if (this.originalTitle === null) {
      this.originalTitle = document.title;
    }
    const baseTitle = this.originalTitle;

    void this.options.transport
      .translateText({
        text: baseTitle,
        targetLang: settings.targetLang,
        style: settings.style,
        pageContext: this.getDomain(),
      })
      .then((res) => {
        if (token !== this.runToken || this.state === 'idle') return;
        const translated = res.translation?.trim();
        if (translated && translated !== baseTitle) {
          document.title = `${translated} | ${baseTitle}`;
        }
      })
      .catch(() => {
        // Non-critical: keep original title on error
      });
  }

  private restoreDocumentTitle(): void {
    if (this.originalTitle !== null) {
      document.title = this.originalTitle;
      this.originalTitle = null;
    }
  }

  /**
   * React-safe attachment: leaves ALL original child nodes untouched as direct
   * children of `element` (ZERO reparenting), stores computed typography vars
   * for `replace` mode, and appends `<lumina-translation>` as the last child.
   */
  private attachBlock(
    element: HTMLElement,
    text: string,
    id: number,
    singleHover = false,
  ): ManagedBlock {
    const doc = element.ownerDocument;
    const win = doc.defaultView;

    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const cs = win.getComputedStyle(element);
        if (cs.fontSize) {
          element.style.setProperty('--lumina-fs', cs.fontSize);
        }
        if (cs.lineHeight && cs.lineHeight !== 'normal') {
          element.style.setProperty('--lumina-lh', cs.lineHeight);
        } else {
          element.style.setProperty('--lumina-lh', '1.6');
        }
        if (cs.color) {
          element.style.setProperty('--lumina-color', cs.color);
        }
        if (
          (cs.display === 'flex' || cs.display === 'inline-flex') &&
          cs.flexDirection.startsWith('row')
        ) {
          element.setAttribute('data-lumina-flex-row', 'true');
        }
      } catch {
        // Ignore computed style errors in minimal DOM environments
      }
    }

    const translationEl = doc.createElement('lumina-translation');
    translationEl.setAttribute('data-lumina-owned', 'true');
    translationEl.setAttribute('data-state', 'pending');
    translationEl.setAttribute('data-theme', this.translationTheme);

    // Click-to-reveal support for mask (blur) learning mode
    translationEl.addEventListener('click', (e) => {
      if (translationEl.getAttribute('data-theme') !== 'mask') return;
      if (translationEl.getAttribute('data-state') !== 'done') return;
      e.stopPropagation();
      const revealed = translationEl.getAttribute('data-revealed') === 'true';
      if (revealed) {
        translationEl.removeAttribute('data-revealed');
      } else {
        translationEl.setAttribute('data-revealed', 'true');
      }
    });

    element.appendChild(translationEl);
    element.setAttribute('data-lumina-block', 'true');
    element.setAttribute('data-lumina-mode', this.displayMode);

    const managed: ManagedBlock = {
      id,
      element,
      text,
      translationEl,
      status: 'pending',
      singleHover,
    };

    this.blockByElement.set(element, managed);
    return managed;
  }

  private detachBlock(block: ManagedBlock): void {
    this.observer?.unobserve(block.element);
    block.translationEl.remove();
    block.element.removeAttribute('data-lumina-block');
    block.element.removeAttribute('data-lumina-mode');
    block.element.removeAttribute('data-lumina-flex-row');
    block.element.style.removeProperty('--lumina-fs');
    block.element.style.removeProperty('--lumina-lh');
    block.element.style.removeProperty('--lumina-color');
    this.blockByElement.delete(block.element);
    this.blocks = this.blocks.filter((b) => b !== block);
    this.queue = this.queue.filter((b) => b !== block);
  }

  /* ---------------- Hover-Key Single Paragraph Translation ---------------- */

  private handleMouseMove = (e: MouseEvent): void => {
    const settings = this.options.getSettings();
    if (settings.hoverTranslateKey === 'off') return;
    if (e.target instanceof Element) {
      this.lastHoverTarget = e.target;
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const settings = this.options.getSettings();
    const key = settings.hoverTranslateKey;
    if (key === 'off') {
      this.hoverKeyArmed = false;
      return;
    }

    if (e.key === key && !e.repeat && !isOtherModifierPressed(e, key)) {
      this.hoverKeyArmed = true;
      return;
    }

    // Any other key cancels the clean single-key tap (e.g. Alt+T, Ctrl+C)
    this.hoverKeyArmed = false;
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const settings = this.options.getSettings();
    const key = settings.hoverTranslateKey;
    if (key === 'off' || !this.hoverKeyArmed) return;

    if (e.key !== key) {
      this.hoverKeyArmed = false;
      return;
    }

    this.hoverKeyArmed = false;

    if (isEditableElement(document.activeElement)) return;
    if (isDomainBlocked(this.getDomain(), settings.domainBlocklist)) return;

    const target = this.lastHoverTarget;
    if (!target || !target.isConnected) return;
    void this.toggleBlockAtElement(target);
  };

  private handleCancelHoverArm = (): void => {
    this.hoverKeyArmed = false;
  };

  private bindHoverListeners(): void {
    if (this.hoverListenersBound) return;
    this.hoverListenersBound = true;
    const doc = this.getRoot().ownerDocument;
    const win = doc.defaultView;
    doc.addEventListener('mousemove', this.handleMouseMove, { passive: true });
    doc.addEventListener('keydown', this.handleKeyDown, true);
    doc.addEventListener('keyup', this.handleKeyUp, true);
    doc.addEventListener('mousedown', this.handleCancelHoverArm, true);
    win?.addEventListener('blur', this.handleCancelHoverArm);
  }

  private unbindHoverListeners(): void {
    if (!this.hoverListenersBound) return;
    this.hoverListenersBound = false;
    const doc = this.getRoot().ownerDocument;
    const win = doc.defaultView;
    doc.removeEventListener('mousemove', this.handleMouseMove);
    doc.removeEventListener('keydown', this.handleKeyDown, true);
    doc.removeEventListener('keyup', this.handleKeyUp, true);
    doc.removeEventListener('mousedown', this.handleCancelHoverArm, true);
    win?.removeEventListener('blur', this.handleCancelHoverArm);
  }

  /**
   * Toggles translation for the single translatable block nearest to `target`.
   * If already translated, removes that single block cleanly; otherwise attaches
   * and translates just that block immediately without affecting other blocks.
   */
  async toggleBlockAtElement(target: Element | null): Promise<boolean> {
    if (!target) return false;
    const settings = this.options.getSettings();
    const root = this.getRoot();
    const found = findNearestTranslatableBlock(target, root, settings.targetLang);
    if (!found) return false;

    const existing = this.blockByElement.get(found.element);
    if (existing) {
      this.detachBlock(existing);
      this.notifyStatus();
      return true;
    }

    // Also handle orphaned DOM attribute if present outside map
    if (found.element.getAttribute('data-lumina-block') === 'true') {
      found.element.querySelector('lumina-translation')?.remove();
      found.element.removeAttribute('data-lumina-block');
      found.element.removeAttribute('data-lumina-mode');
      found.element.removeAttribute('data-lumina-flex-row');
      found.element.style.removeProperty('--lumina-fs');
      found.element.style.removeProperty('--lumina-lh');
      found.element.style.removeProperty('--lumina-color');
      this.notifyStatus();
      return true;
    }

    this.ensurePageStyles();
    this.translationTheme = settings.translationTheme;
    const block = this.attachBlock(
      found.element,
      found.text,
      this.nextBlockId++,
      true,
    );
    this.blocks.push(block);
    await this.translateSingleBlock(block);
    return true;
  }

  private async translateSingleBlock(block: ManagedBlock): Promise<void> {
    const token = this.runToken;
    const settings = this.options.getSettings();
    block.status = 'loading';
    block.errorMessage = undefined;
    this.renderBlockLoading(block);
    this.notifyStatus();

    try {
      const res = await this.options.transport.translateText({
        text: block.text,
        targetLang: settings.targetLang,
        style: settings.style,
        pageContext: this.getPageContext(),
      });
      if (
        token !== this.runToken ||
        !block.element.isConnected ||
        !this.blockByElement.has(block.element)
      ) {
        return;
      }
      const translated = res.translation?.trim();
      if (translated) {
        this.renderBlockDone(block, translated);
      } else {
        this.renderBlockError(block, '未获取到有效译文');
      }
    } catch (err: unknown) {
      if (
        token !== this.runToken ||
        !block.element.isConnected ||
        !this.blockByElement.has(block.element)
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : '请求失败，请检查模型配置';
      this.renderBlockError(block, message);
    } finally {
      this.notifyStatus();
    }
  }

  /* ---------------- Viewport & Mutation Observers ---------------- */

  private ensureIntersectionObserver(): IntersectionObserver | null {
    if (this.observer) return this.observer;
    const win = this.getRoot().ownerDocument.defaultView;
    if (!win || typeof win.IntersectionObserver !== 'function') {
      return null;
    }

    this.observer = new win.IntersectionObserver(
      (entries) => {
        if (this.state !== 'translating') return;
        let added = false;
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => this.blockByElement.get(entry.target))
          .filter(
            (b): b is ManagedBlock => Boolean(b && b.element.isConnected),
          )
          .sort((a, b) => a.id - b.id);

        for (const block of visible) {
          if (block.status === 'pending') {
            this.enqueueBlock(block);
            added = true;
          }
          this.observer?.unobserve(block.element);
        }

        if (added) {
          this.pumpQueue();
        }
      },
      {
        rootMargin: '280px 0px',
        threshold: 0.01,
      },
    );

    return this.observer;
  }

  private setupIntersectionObserver(targetBlocks: ManagedBlock[]): void {
    const pendingBlocks = targetBlocks.filter(
      (b) => b.status === 'pending' && b.element.isConnected,
    );
    if (pendingBlocks.length === 0) return;

    const io = this.ensureIntersectionObserver();
    if (!io) {
      for (const block of pendingBlocks) {
        this.enqueueBlock(block);
      }
      this.pumpQueue();
      return;
    }

    for (const block of pendingBlocks) {
      io.observe(block.element);
    }

    // Immediate viewport check so already-visible blocks begin without waiting
    const win = this.getRoot().ownerDocument.defaultView;
    const viewportHeight = win?.innerHeight || 900;
    const immediate: ManagedBlock[] = [];
    for (const block of pendingBlocks) {
      if (block.status !== 'pending') continue;
      const rect = block.element.getBoundingClientRect();
      if (rect.bottom >= -150 && rect.top <= viewportHeight + 280) {
        immediate.push(block);
      }
    }
    for (const block of immediate) {
      this.enqueueBlock(block);
      io.unobserve(block.element);
    }
    if (immediate.length > 0) {
      this.pumpQueue();
    }
  }

  private setupMutationObserver(): void {
    this.disconnectMutationObserver();
    const root = this.getRoot();
    const win = root.ownerDocument.defaultView;
    const ObserverCtor =
      win?.MutationObserver ??
      (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);
    if (!ObserverCtor) return;

    this.mutationObserver = new ObserverCtor((mutations) => {
      if (this.state === 'idle') return;

      let hasRelevantChange = false;
      for (const record of mutations) {
        if (record.type !== 'childList') continue;
        if (isLuminaOwnedNode(record.target)) continue;

        for (const node of Array.from(record.addedNodes)) {
          if (!isLuminaOwnedNode(node)) {
            if (node.nodeType === 1 || (node.textContent?.trim().length ?? 0) > 0) {
              hasRelevantChange = true;
              break;
            }
          }
        }
        if (hasRelevantChange) break;

        for (const node of Array.from(record.removedNodes)) {
          if (!isLuminaOwnedNode(node)) {
            hasRelevantChange = true;
            break;
          }
        }
        if (hasRelevantChange) break;
      }

      if (!hasRelevantChange) return;
      this.scheduleMutationScan();
    });

    this.mutationObserver.observe(root, {
      childList: true,
      subtree: true,
    });
  }

  private scheduleMutationScan(): void {
    if (this.mutationTimer !== null) {
      clearTimeout(this.mutationTimer);
    }
    const token = this.runToken;
    this.mutationTimer = setTimeout(() => {
      this.mutationTimer = null;
      if (token !== this.runToken || this.state === 'idle') return;
      this.pruneDisconnectedBlocks();
      if (this.state === 'paused') {
        this.notifyStatus();
        return;
      }
      this.scanAndAttachNewBlocks();
    }, MUTATION_DEBOUNCE_MS);
  }

  private disconnectMutationObserver(): void {
    if (this.mutationTimer !== null) {
      clearTimeout(this.mutationTimer);
      this.mutationTimer = null;
    }
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
  }

  private scanAndAttachNewBlocks(): void {
    this.pruneDisconnectedBlocks();
    const settings = this.options.getSettings();
    const root = this.getRoot();
    const extracted = extractTranslatableBlocks(
      root,
      settings.targetLang,
      settings.translationScope,
    );

    const fresh = extracted.filter(
      (item) =>
        !this.blockByElement.has(item.element) &&
        item.element.getAttribute('data-lumina-block') !== 'true',
    );

    if (fresh.length === 0) {
      this.checkCompletion();
      this.notifyStatus();
      return;
    }

    const newBlocks = fresh.map((item) =>
      this.attachBlock(item.element, item.text, this.nextBlockId++),
    );
    this.blocks.push(...newBlocks);

    if (this.state === 'done') {
      this.state = 'translating';
    }

    this.notifyStatus();
    this.setupIntersectionObserver(newBlocks);
  }

  private enqueueBlock(block: ManagedBlock, prioritize = false): void {
    if (block.status !== 'pending' && block.status !== 'error') return;
    if (!block.element.isConnected) return;
    block.status = 'queued';
    block.errorMessage = undefined;
    this.renderBlockLoading(block);
    if (prioritize) {
      this.queue.unshift(block);
    } else {
      this.queue.push(block);
    }
  }

  private renderBlockLoading(block: ManagedBlock): void {
    block.translationEl.setAttribute('data-state', 'loading');
    block.translationEl.textContent = '';
    const shimmer = block.translationEl.ownerDocument.createElement('span');
    shimmer.className = 'lumina-shimmer';
    block.translationEl.appendChild(shimmer);
  }

  private renderBlockDone(block: ManagedBlock, translation: string): void {
    if (!block.element.isConnected) return;
    block.status = 'done';
    block.translation = translation;
    block.translationEl.setAttribute('data-state', 'done');
    block.translationEl.textContent = translation;
  }

  private renderBlockError(block: ManagedBlock, errorMessage: string): void {
    if (!block.element.isConnected) return;
    block.status = 'error';
    block.errorMessage = errorMessage;
    block.translationEl.setAttribute('data-state', 'error');
    block.translationEl.textContent = '';

    const doc = block.translationEl.ownerDocument;
    const msg = doc.createElement('span');
    msg.textContent = `翻译失败：${errorMessage}`;

    const retryBtn = doc.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'lumina-retry-btn';
    retryBtn.textContent = '重试';
    retryBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.state === 'idle' && block.singleHover) {
        void this.translateSingleBlock(block);
        return;
      }
      if (this.state === 'paused' || this.state === 'done') {
        this.state = 'translating';
      }
      this.enqueueBlock(block, true);
      this.notifyStatus();
      this.pumpQueue();
    });

    block.translationEl.appendChild(msg);
    block.translationEl.appendChild(retryBtn);
  }

  private takeNextBatch(): ManagedBlock[] {
    const settings = this.options.getSettings();
    const maxItems = Math.max(1, settings.batchSize || 6);
    const batch: ManagedBlock[] = [];
    let totalChars = 0;

    while (this.queue.length > 0 && batch.length < maxItems) {
      const next = this.queue[0];
      if (!next.element.isConnected) {
        this.queue.shift();
        continue;
      }
      if (batch.length > 0 && totalChars + next.text.length > MAX_BATCH_CHARS) {
        break;
      }
      this.queue.shift();
      batch.push(next);
      totalChars += next.text.length;
    }

    return batch;
  }

  private pumpQueue(): void {
    if (this.state !== 'translating') return;
    const settings = this.options.getSettings();
    const maxConcurrency = Math.max(1, settings.concurrency || 3);

    while (this.activeWorkers < maxConcurrency && this.queue.length > 0) {
      const batch = this.takeNextBatch();
      if (batch.length === 0) break;
      void this.processBatch(batch, this.runToken);
    }

    this.checkCompletion();
  }

  private async processBatch(
    batch: ManagedBlock[],
    token: number,
  ): Promise<void> {
    this.activeWorkers++;
    for (const block of batch) {
      block.status = 'loading';
      this.renderBlockLoading(block);
    }

    const settings = this.options.getSettings();
    try {
      const result = await this.options.transport.translateBatch({
        texts: batch.map((b) => b.text),
        targetLang: settings.targetLang,
        style: settings.style,
        pageContext: this.getPageContext(),
      });

      if (token !== this.runToken) return;

      batch.forEach((block, idx) => {
        if (!block.element.isConnected) return;
        const translated = result.translations[idx]?.trim();
        if (translated) {
          this.renderBlockDone(block, translated);
        } else {
          this.renderBlockError(block, '未获取到有效译文');
        }
      });
    } catch (err: unknown) {
      if (token !== this.runToken) return;
      const message =
        err instanceof Error ? err.message : '请求失败，请检查模型配置';
      for (const block of batch) {
        this.renderBlockError(block, message);
      }
    } finally {
      this.activeWorkers = Math.max(0, this.activeWorkers - 1);
      if (token === this.runToken) {
        this.checkCompletion();
        this.notifyStatus();
        if (this.state === 'translating') {
          this.pumpQueue();
        }
      }
    }
  }

  private checkCompletion(): void {
    if (this.state !== 'translating') return;
    this.pruneDisconnectedBlocks();
    const remaining = this.blocks.some(
      (b) =>
        b.status === 'pending' ||
        b.status === 'queued' ||
        b.status === 'loading',
    );
    if (!remaining && this.activeWorkers === 0 && this.queue.length === 0) {
      this.state = 'done';
      this.notifyStatus();
    }
  }

  pause(): PageTranslationStatus {
    if (this.state === 'translating') {
      this.state = 'paused';
      this.notifyStatus();
    }
    return this.getStatus();
  }

  resume(): PageTranslationStatus {
    if (this.state === 'paused') {
      this.state = 'translating';
      this.notifyStatus();
      this.setupIntersectionObserver(this.blocks);
      this.scanAndAttachNewBlocks();
      this.pumpQueue();
    }
    return this.getStatus();
  }

  setDisplayMode(mode: DisplayMode): PageTranslationStatus {
    this.displayMode = mode;
    this.pruneDisconnectedBlocks();
    for (const block of this.blocks) {
      block.element.setAttribute('data-lumina-mode', mode);
    }
    this.notifyStatus();
    return this.getStatus();
  }

  restore(): PageTranslationStatus {
    this.runToken++;
    this.observer?.disconnect();
    this.observer = null;
    this.disconnectMutationObserver();
    this.queue = [];
    this.activeWorkers = 0;

    for (const block of this.blocks) {
      const { element, translationEl } = block;
      translationEl.remove();
      element.removeAttribute('data-lumina-block');
      element.removeAttribute('data-lumina-mode');
      element.removeAttribute('data-lumina-flex-row');
      element.style.removeProperty('--lumina-fs');
      element.style.removeProperty('--lumina-lh');
      element.style.removeProperty('--lumina-color');
      this.blockByElement.delete(element);
    }

    this.blocks = [];
    this.nextBlockId = 0;
    this.state = 'idle';
    this.restoreDocumentTitle();
    this.unmountStatusPill();
    this.notifyStatus();
    return this.getStatus();
  }

  destroy(): void {
    this.unbindHoverListeners();
    this.restore();
  }

  /* ---------------- Legacy Shadow DOM Floating Status Pill (Optional) ---------------- */

  private mountStatusPill(): void {
    if (this.statusHost) return;
    const mountParent = this.options.mountHost ?? document.documentElement;
    const doc = mountParent.ownerDocument;
    const host = doc.createElement('div');
    host.id = 'lumina-status-host';
    host.setAttribute('data-lumina-owned', 'true');
    const shadow = host.attachShadow({ mode: 'open' });

    attachShadowStyles(shadow, STATUS_PILL_CSS);

    const container = doc.createElement('div');
    container.className = 'pill';
    shadow.appendChild(container);

    mountParent.appendChild(host);
    this.statusHost = host;
    this.statusShadow = shadow;
  }

  private unmountStatusPill(): void {
    this.statusHost?.remove();
    this.statusHost = null;
    this.statusShadow = null;
  }

  private renderStatusPill(status: PageTranslationStatus): void {
    if (!this.statusShadow) return;
    const pill = this.statusShadow.querySelector('.pill');
    if (!pill) return;

    const doc = pill.ownerDocument;
    pill.textContent = '';

    const dot = doc.createElement('span');
    dot.className = `dot ${
      status.state === 'translating'
        ? 'active'
        : status.state === 'paused'
          ? 'paused'
          : 'done'
    }`;

    const label = doc.createElement('span');
    label.className = 'label';
    if (status.total === 0) {
      label.textContent = '页面暂无可译内容';
    } else if (status.state === 'done') {
      label.textContent =
        status.failed > 0
          ? `已完成 ${status.translated}/${status.total}（${status.failed} 失败）`
          : `已完成 ${status.translated}/${status.total}`;
    } else if (status.state === 'paused') {
      label.textContent = `已暂停 ${status.translated}/${status.total}`;
    } else {
      label.textContent = `翻译中 ${status.translated}/${status.total}`;
    }

    const div1 = doc.createElement('span');
    div1.className = 'divider';

    const modeBtn = doc.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'btn';
    modeBtn.textContent =
      status.displayMode === 'bilingual' ? '切至仅译文' : '切至双语';
    modeBtn.addEventListener('click', () => {
      const next: DisplayMode =
        this.displayMode === 'bilingual' ? 'replace' : 'bilingual';
      this.setDisplayMode(next);
    });

    pill.appendChild(dot);
    pill.appendChild(label);
    pill.appendChild(div1);
    pill.appendChild(modeBtn);

    if (status.state === 'translating' || status.state === 'paused') {
      const pauseBtn = doc.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'btn';
      pauseBtn.textContent = status.state === 'paused' ? '继续' : '暂停';
      pauseBtn.addEventListener('click', () => {
        if (this.state === 'paused') {
          this.resume();
        } else {
          this.pause();
        }
      });
      pill.appendChild(pauseBtn);
    }

    const restoreBtn = doc.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn restore';
    restoreBtn.textContent = '恢复原文';
    restoreBtn.addEventListener('click', () => {
      this.restore();
    });
    pill.appendChild(restoreBtn);
  }
}
