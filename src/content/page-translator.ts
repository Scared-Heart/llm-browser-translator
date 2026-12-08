import { isDomainBlocked } from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import type {
  DisplayMode,
  ExtensionSettings,
  PageTranslationState,
  PageTranslationStatus,
} from '../shared/types';
import { extractTranslatableBlocks } from './dom-extractor';
import { attachShadowStyles } from './shadow-styles';

interface ManagedBlock {
  id: number;
  element: HTMLElement;
  text: string;
  translationEl: HTMLElement;
  status: 'pending' | 'queued' | 'loading' | 'done' | 'error';
  translation?: string;
  errorMessage?: string;
}

export interface PageTranslatorOptions {
  root?: HTMLElement;
  mountHost?: HTMLElement;
  domain?: string;
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
  onStatusChange?: (status: PageTranslationStatus) => void;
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
  opacity: 0.88;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 0.96em;
  line-height: 1.65;
  font-weight: 400;
  letter-spacing: 0.01em;
  border-radius: 0 4px 4px 0;
  transition: opacity 0.2s ease, border-color 0.2s ease;
  word-break: break-word;
}

[data-lumina-block="true"][data-lumina-mode="replace"] > lumina-translation {
  margin-top: 0;
  padding: 0;
  border-left: none;
  opacity: 1;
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
  border-left-color: rgba(239, 68, 68, 0.7);
  color: #dc2626;
  font-size: 0.85em;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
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
  lumina-translation {
    border-left-color: rgba(129, 140, 248, 0.78);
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
  50% { transform: scale(1.35); opacity: 0.6; }
}

.label {
  font-weight: 600;
  color: #1e293b;
  white-space: nowrap;
  padding-right: 2px;
}

.divider {
  width: 1px;
  height: 14px;
  background: rgba(148, 163, 184, 0.35);
}

.btn {
  border: none;
  background: transparent;
  color: #475569;
  font-size: 12px;
  font-weight: 500;
  padding: 5px 8px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
  white-space: nowrap;
  font-family: inherit;
}

.btn:hover {
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
}

.btn.danger:hover {
  background: rgba(239, 68, 68, 0.1);
  color: #dc2626;
}

@media (prefers-color-scheme: dark) {
  .pill {
    background: rgba(15, 23, 42, 0.9);
    color: #f8fafc;
    border-color: rgba(129, 140, 248, 0.28);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }
  .label {
    color: #f1f5f9;
  }
  .btn {
    color: #cbd5e1;
  }
  .btn:hover {
    background: rgba(129, 140, 248, 0.18);
    color: #a5b4fc;
  }
  .btn.danger:hover {
    background: rgba(248, 113, 113, 0.16);
    color: #fca5a5;
  }
}
`;

const adoptedDocuments = new WeakSet<Document>();

function isLuminaOwnedNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  return (
    tag === 'LUMINA-TRANSLATION' ||
    el.hasAttribute('data-lumina-owned') ||
    el.id === 'lumina-status-host' ||
    el.id === 'lumina-selection-host'
  );
}

export class PageTranslator {
  private readonly options: PageTranslatorOptions;
  private state: PageTranslationState = 'idle';
  private displayMode: DisplayMode = 'bilingual';
  private blocks: ManagedBlock[] = [];
  private blockByElement = new WeakMap<Element, ManagedBlock>();
  private queue: ManagedBlock[] = [];
  private activeWorkers = 0;
  private observer: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private mutationTimer: ReturnType<typeof setTimeout> | null = null;
  private nextBlockId = 0;
  private runToken = 0;
  private statusHost: HTMLDivElement | null = null;
  private statusShadow: ShadowRoot | null = null;

  constructor(options: PageTranslatorOptions) {
    this.options = options;
    this.displayMode = options.getSettings().displayMode;
  }

  private getRoot(): HTMLElement {
    return this.options.root ?? document.body;
  }

  private getDomain(): string {
    return this.options.domain ?? window.location.hostname;
  }

  private ensurePageStyles(): void {
    const doc = this.getRoot().ownerDocument;
    const win = doc.defaultView;

    // Skip if content.css was already injected via manifest content_scripts.css, insertCSS, or Vite
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const marker = win
          .getComputedStyle(doc.documentElement)
          .getPropertyValue('--lumina-content-css-loaded')
          .trim();
        if (marker === '1') return;
      } catch {
        // Ignore and continue to fallback
      }
    }

    if (adoptedDocuments.has(doc) || doc.getElementById(STYLE_ELEMENT_ID)) {
      return;
    }

    // Prefer constructable adoptedStyleSheets (CSP-friendly)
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
    };
  }

  private notifyStatus(): void {
    const status = this.getStatus();
    this.renderStatusPill(status);
    this.options.onStatusChange?.(status);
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

    if (this.state !== 'idle') {
      this.setDisplayMode(this.displayMode);
      if (this.state === 'paused') {
        this.resume();
      }
      return this.getStatus();
    }

    this.ensurePageStyles();
    this.runToken++;
    this.nextBlockId = 0;

    const root = this.getRoot();
    const extracted = extractTranslatableBlocks(root, settings.targetLang);

    this.blocks = extracted.map((item) =>
      this.attachBlock(item.element, item.text, this.nextBlockId++),
    );
    this.state = this.blocks.length === 0 ? 'done' : 'translating';
    this.mountStatusPill();
    this.notifyStatus();

    this.setupIntersectionObserver(this.blocks);
    this.setupMutationObserver();
    return this.getStatus();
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

    element.appendChild(translationEl);
    element.setAttribute('data-lumina-block', 'true');
    element.setAttribute('data-lumina-mode', this.displayMode);

    const managed: ManagedBlock = {
      id,
      element,
      text,
      translationEl,
      status: 'pending',
    };
    this.blockByElement.set(element, managed);
    return managed;
  }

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
    const extracted = extractTranslatableBlocks(root, settings.targetLang);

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
    this.unmountStatusPill();
    this.notifyStatus();
    return this.getStatus();
  }

  destroy(): void {
    this.restore();
  }

  /* ---------------- Shadow DOM Floating Status Pill ---------------- */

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
    restoreBtn.className = 'btn danger';
    restoreBtn.textContent = '恢复原文';
    restoreBtn.addEventListener('click', () => {
      this.restore();
    });
    pill.appendChild(restoreBtn);
  }
}
