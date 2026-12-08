import { getLanguageOption } from '../shared/providers';
import { isDomainBlocked } from '../shared/storage';
import type { LuminaTransport } from '../shared/transport';
import type { ExtensionSettings } from '../shared/types';
import { isAlreadyInTargetLanguage } from './dom-extractor';
import { attachShadowStyles } from './shadow-styles';

export interface InputTranslatorOptions {
  scopeRoot?: HTMLElement;
  mountHost?: HTMLElement;
  domain?: string;
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
}

const SUPPORTED_INPUT_TYPES = new Set([
  '',
  'text',
  'search',
  'url',
  'email',
]);

const TRIPLE_SPACE_WINDOW_MS = 800;
const TOAST_DISMISS_MS = 4000;

const INPUT_TOAST_CSS = `
:host {
  all: initial;
  position: fixed;
  left: 0;
  top: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color-scheme: light dark;
}

* {
  box-sizing: border-box;
}

.toast {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  color: #0f172a;
  border: 1px solid rgba(99, 102, 241, 0.28);
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(99, 102, 241, 0.14);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  animation: toast-in 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes toast-in {
  from { opacity: 0; transform: translateY(4px) scale(0.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: linear-gradient(135deg, #4f46e5, #06b6d4);
  flex-shrink: 0;
}

.dot.loading {
  animation: pulse 1s ease-in-out infinite;
}

.dot.done {
  background: #10b981;
}

.dot.error {
  background: #ef4444;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.35); opacity: 0.55; }
}

.msg {
  font-weight: 600;
}

.undo-btn {
  border: 1px solid rgba(99, 102, 241, 0.35);
  background: rgba(99, 102, 241, 0.1);
  color: #4f46e5;
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.14s ease;
}

.undo-btn:hover {
  background: rgba(99, 102, 241, 0.2);
}

@media (prefers-color-scheme: dark) {
  .toast {
    background: rgba(15, 23, 42, 0.96);
    color: #f8fafc;
    border-color: rgba(129, 140, 248, 0.35);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.48);
  }
  .undo-btn {
    background: rgba(99, 102, 241, 0.22);
    border-color: rgba(129, 140, 248, 0.4);
    color: #c7d2fe;
  }
  .undo-btn:hover {
    background: rgba(99, 102, 241, 0.34);
  }
}
`;

function resolveEditableTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;

  if (target instanceof HTMLTextAreaElement) {
    if (target.disabled || target.readOnly) return null;
    return target;
  }

  if (target instanceof HTMLInputElement) {
    if (target.disabled || target.readOnly) return null;
    const type = (target.type || 'text').toLowerCase();
    if (!SUPPORTED_INPUT_TYPES.has(type)) return null;
    return target;
  }

  const editable = target.closest<HTMLElement>(
    '[contenteditable="true"], [contenteditable=""]',
  );
  if (editable && editable.isContentEditable !== false) {
    return editable;
  }

  return null;
}

function readEditableText(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el.value;
  }
  return el.innerText ?? el.textContent ?? '';
}

function writeEditableText(el: HTMLElement, value: string): void {
  if (el instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    try {
      el.setSelectionRange(value.length, value.length);
    } catch {
      // Ignore selection range errors
    }
    dispatchInputEvents(el, value);
    return;
  }

  if (el instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    try {
      el.setSelectionRange(value.length, value.length);
    } catch {
      // Ignore selection range errors for email/url inputs
    }
    dispatchInputEvents(el, value);
    return;
  }

  // Contenteditable element
  el.textContent = value;
  try {
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    const sel = win?.getSelection();
    if (sel) {
      const range = doc.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch {
    // Ignore selection errors
  }
  dispatchInputEvents(el, value);
}

function dispatchInputEvents(el: HTMLElement, data: string): void {
  try {
    const inputEvt = new InputEvent('input', {
      bubbles: true,
      cancelable: false,
      inputType: 'insertReplacementText',
      data,
    });
    el.dispatchEvent(inputEvt);
  } catch {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export class InputTranslator {
  private readonly options: InputTranslatorOptions;
  private lastElement: HTMLElement | null = null;
  private spaceTimestamps: number[] = [];
  private busy = false;
  private requestCounter = 0;

  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private dismissTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: InputTranslatorOptions) {
    this.options = options;
    document.addEventListener('keydown', this.handleKeyDown, true);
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

  private handleKeyDown = (e: KeyboardEvent): void => {
    const settings = this.options.getSettings();
    if (settings.inputTranslateMode !== 'triple-space') return;
    if (isDomainBlocked(this.getDomain(), settings.domainBlocklist)) return;

    const editable = resolveEditableTarget(e.target);
    if (!editable) {
      this.spaceTimestamps = [];
      this.lastElement = null;
      return;
    }

    if (this.options.scopeRoot && !this.options.scopeRoot.contains(editable)) {
      return;
    }

    const isSpace =
      (e.key === ' ' || e.code === 'Space') &&
      !e.isComposing &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey;

    if (!isSpace) {
      this.spaceTimestamps = [];
      return;
    }

    const now = Date.now();
    if (this.lastElement !== editable) {
      this.lastElement = editable;
      this.spaceTimestamps = [];
    }

    this.spaceTimestamps = this.spaceTimestamps.filter(
      (ts) => now - ts <= TRIPLE_SPACE_WINDOW_MS,
    );
    this.spaceTimestamps.push(now);

    if (this.spaceTimestamps.length >= 3) {
      this.spaceTimestamps = [];
      const rawText = readEditableText(editable);
      const cleaned = rawText.replace(/[ \u00A0]+$/, '').trim();
      if (!cleaned) return;
      if (isAlreadyInTargetLanguage(cleaned, settings.inputTargetLang)) {
        return;
      }

      e.preventDefault();
      void this.translateEditable(editable, cleaned);
    }
  };

  private async translateEditable(
    editable: HTMLElement,
    originalText: string,
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const reqId = ++this.requestCounter;
    const settings = this.options.getSettings();
    const targetLang = settings.inputTargetLang;
    const langInfo = getLanguageOption(targetLang);

    // Immediately clean trailing spaces while translating
    writeEditableText(editable, originalText);
    this.showToast(editable, 'loading', 'Lumina 翻译中…');

    try {
      const res = await this.options.transport.translateText({
        text: originalText,
        targetLang,
        style: settings.style,
        pageContext: this.getPageContext(),
      });

      if (reqId !== this.requestCounter || !editable.isConnected) return;
      const translated = res.translation?.trim();
      if (!translated) {
        this.showToast(editable, 'error', '未获取到有效译文', undefined, true);
        return;
      }

      writeEditableText(editable, translated);
      this.showToast(
        editable,
        'done',
        `已译为 ${langInfo.label}`,
        () => {
          if (editable.isConnected) {
            writeEditableText(editable, originalText);
            editable.focus();
          }
          this.hideToast();
        },
        true,
      );
    } catch (err: unknown) {
      if (reqId !== this.requestCounter) return;
      const message =
        err instanceof Error ? err.message : '翻译失败，请检查模型配置';
      this.showToast(editable, 'error', `翻译失败：${message}`, undefined, true);
    } finally {
      this.busy = false;
    }
  }

  private ensureToastHost(): ShadowRoot {
    if (this.shadow && this.host?.isConnected) return this.shadow;
    const mountParent = this.options.mountHost ?? document.documentElement;
    const doc = mountParent.ownerDocument;
    const host = doc.createElement('div');
    host.id = 'lumina-input-toast-host';
    host.setAttribute('data-lumina-owned', 'true');
    const shadow = host.attachShadow({ mode: 'open' });
    attachShadowStyles(shadow, INPUT_TOAST_CSS);
    mountParent.appendChild(host);
    this.host = host;
    this.shadow = shadow;
    return shadow;
  }

  private showToast(
    anchorEl: HTMLElement,
    state: 'loading' | 'done' | 'error',
    message: string,
    onUndo?: () => void,
    autoDismiss = false,
  ): void {
    this.clearDismissTimer();
    const shadow = this.ensureToastHost();
    const doc = shadow.ownerDocument;

    shadow.querySelector('.toast')?.remove();

    const toast = doc.createElement('div');
    toast.className = 'toast';
    toast.dataset.state = state;

    const dot = doc.createElement('span');
    dot.className = `dot ${state}`;

    const msg = doc.createElement('span');
    msg.className = 'msg';
    msg.textContent = message;

    toast.append(dot, msg);

    if (onUndo) {
      const undoBtn = doc.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'undo-btn';
      undoBtn.dataset.action = 'undo';
      undoBtn.textContent = '撤销';
      undoBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
      });
      undoBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onUndo();
      });
      toast.appendChild(undoBtn);
    }

    shadow.appendChild(toast);
    this.positionToast(anchorEl, toast);

    if (autoDismiss) {
      this.dismissTimer = setTimeout(() => {
        this.hideToast();
      }, TOAST_DISMISS_MS);
    }
  }

  private positionToast(anchorEl: HTMLElement, toast: HTMLDivElement): void {
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 900;
    const toastWidth = toast.offsetWidth || 180;
    const toastHeight = toast.offsetHeight || 32;
    const margin = 10;

    let left = rect.left;
    if (left + toastWidth > vw - margin) {
      left = vw - toastWidth - margin;
    }
    left = Math.max(margin, left);

    let top = rect.top - toastHeight - 8;
    if (top < margin) {
      top = Math.min(vh - toastHeight - margin, rect.bottom + 8);
    }

    toast.style.left = `${Math.round(left)}px`;
    toast.style.top = `${Math.round(top)}px`;
  }

  private clearDismissTimer(): void {
    if (this.dismissTimer !== null) {
      clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }
  }

  hideToast(): void {
    this.clearDismissTimer();
    this.host?.remove();
    this.host = null;
    this.shadow = null;
  }

  destroy(): void {
    document.removeEventListener('keydown', this.handleKeyDown, true);
    this.hideToast();
  }
}
