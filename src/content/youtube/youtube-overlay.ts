import type {
  YoutubeSubtitleDisplayMode,
  YoutubeSubtitleStyle,
} from '../../shared/types';
import { attachShadowStyles } from '../shadow-styles';

/**
 * YouTube 双语字幕叠加层与控制栏按钮。
 * - 叠加层挂在 #movie_player 内（全屏 / 剧场模式自动跟随），Shadow DOM 隔离样式
 * - 宿主 pointer-events: none，只有字幕框本身可拖拽调整垂直位置
 * - YouTube 页面启用 Trusted Types，这里全部用 DOM API 构建，不使用 innerHTML
 */

export const YT_OVERLAY_HOST_ID = 'lumina-yt-subtitle-host';
export const YT_BUTTON_CLASS = 'lumina-yt-btn';
export const YT_NATIVE_HIDDEN_CLASS = 'lumina-yt-native-hidden';

const SVG_NS = 'http://www.w3.org/2000/svg';

const OVERLAY_CSS = `
  :host {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 41;
    contain: layout style;
  }
  .wrap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: var(--lumina-yt-offset, 12%);
    display: flex;
    justify-content: center;
    pointer-events: none;
    transition: transform 0.18s ease;
    font-family: "YouTube Noto", Roboto, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .wrap[data-controls="shown"] { transform: translateY(calc(-1 * var(--lumina-yt-controls-lift, 46px))); }
  .wrap[data-empty="true"] { visibility: hidden; }
  .box {
    pointer-events: auto;
    cursor: grab;
    user-select: none;
    max-width: 86%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.18em;
    text-align: center;
    padding: 0.22em 0.6em 0.28em;
    border-radius: 0.3em;
    font-size: var(--lumina-yt-font, 20px);
    line-height: 1.32;
  }
  .box.dragging { cursor: grabbing; }
  .wrap[data-style="box"] .box { background: rgba(8, 8, 8, 0.72); }
  .wrap[data-style="outline"] .box {
    background: transparent;
    text-shadow: 0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000, -1px -1px 2px #000;
  }
  .orig { color: #ffffff; font-size: 0.86em; opacity: 0.96; white-space: pre-wrap; }
  .trans { color: var(--lumina-yt-color, #ffe08a); font-weight: 600; white-space: pre-wrap; }
  .trans.pending { opacity: 0.55; font-weight: 400; font-size: 0.8em; letter-spacing: 0.2em; }
  .trans.error { color: #fca5a5; font-weight: 400; font-size: 0.72em; }
  .wrap[data-mode="translation"] .orig { display: none; }
  .wrap[data-mode="translation"] .trans.pending { display: none; }
  .orig:empty, .trans:empty { display: none; }
`;

export interface OverlayStyleOptions {
  displayMode: YoutubeSubtitleDisplayMode;
  fontScale: number;
  color: string;
  style: YoutubeSubtitleStyle;
  bottomOffset: number;
}

export interface OverlayCue {
  original: string;
  translation: string;
  state: 'done' | 'pending' | 'error';
}

export class YoutubeSubtitleOverlay {
  private host: HTMLDivElement | null = null;
  private wrap: HTMLDivElement | null = null;
  private origEl: HTMLDivElement | null = null;
  private transEl: HTMLDivElement | null = null;
  private player: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private style: OverlayStyleOptions = {
    displayMode: 'bilingual',
    fontScale: 100,
    color: '#ffe08a',
    style: 'box',
    bottomOffset: 12,
  };
  private lastKey = '';
  private dragState: { startY: number; startOffset: number; pointerId: number } | null = null;

  constructor(private readonly onOffsetCommit: (offset: number) => void) {}

  get mounted(): boolean {
    return Boolean(this.host?.isConnected);
  }

  mount(player: HTMLElement): void {
    if (this.host?.isConnected && this.player === player) return;
    this.unmount();

    const doc = player.ownerDocument;
    const host = doc.createElement('div');
    host.id = YT_OVERLAY_HOST_ID;
    host.setAttribute('data-lumina-owned', 'true');
    host.setAttribute('translate', 'no');
    host.classList.add('notranslate');
    const shadow = host.attachShadow({ mode: 'open' });
    attachShadowStyles(shadow, OVERLAY_CSS);

    const wrap = doc.createElement('div');
    wrap.className = 'wrap';
    wrap.setAttribute('data-empty', 'true');
    const box = doc.createElement('div');
    box.className = 'box';
    box.setAttribute('part', 'box');
    const orig = doc.createElement('div');
    orig.className = 'orig';
    const trans = doc.createElement('div');
    trans.className = 'trans';
    box.append(orig, trans);
    wrap.appendChild(box);
    shadow.appendChild(wrap);

    this.bindDrag(box);
    player.appendChild(host);

    this.host = host;
    this.wrap = wrap;
    this.origEl = orig;
    this.transEl = trans;
    this.player = player;
    this.lastKey = '';

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.applyStyle());
      this.resizeObserver.observe(player);
    }
    this.applyStyle();
  }

  unmount(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.host?.remove();
    this.host = null;
    this.wrap = null;
    this.origEl = null;
    this.transEl = null;
    this.player = null;
    this.lastKey = '';
    this.dragState = null;
  }

  setStyle(style: OverlayStyleOptions): void {
    this.style = { ...style };
    this.applyStyle();
  }

  /** 播放器控制栏显示时字幕整体上移，避免被进度条遮挡 */
  updateControlsVisibility(): void {
    if (!this.wrap || !this.player) return;
    const shown =
      !this.player.classList.contains('ytp-autohide') &&
      !this.player.classList.contains('ytp-hide-controls');
    this.wrap.setAttribute('data-controls', shown ? 'shown' : 'hidden');
  }

  render(cue: OverlayCue | null): void {
    if (!this.wrap || !this.origEl || !this.transEl) return;
    const key = cue ? `${cue.state}\u0000${cue.original}\u0000${cue.translation}` : '';
    if (key === this.lastKey) return;
    this.lastKey = key;

    if (!cue) {
      this.wrap.setAttribute('data-empty', 'true');
      this.origEl.textContent = '';
      this.transEl.textContent = '';
      return;
    }

    this.origEl.textContent = cue.original;
    this.transEl.classList.toggle('pending', cue.state === 'pending');
    this.transEl.classList.toggle('error', cue.state === 'error');
    if (cue.state === 'pending') {
      this.transEl.textContent = '···';
    } else {
      this.transEl.textContent = cue.translation;
    }

    // 仅译文模式下译文未就绪时，先显示原文兜底，避免画面空白
    const onlyTranslation = this.style.displayMode === 'translation';
    if (onlyTranslation && cue.state !== 'done') {
      this.transEl.classList.remove('pending', 'error');
      this.transEl.textContent = cue.original;
    }
    this.wrap.setAttribute('data-empty', 'false');
  }

  /** 在宿主上写入状态属性（视频 / 来源 / 进度），便于排查与 E2E 断言 */
  setMeta(attrs: Record<string, string>): void {
    if (!this.host) return;
    for (const [k, v] of Object.entries(attrs)) {
      if (this.host.getAttribute(k) !== v) this.host.setAttribute(k, v);
    }
  }

  /** 供 E2E / 调试读取当前渲染内容 */
  snapshot(): { original: string; translation: string; visible: boolean; mode: string } {
    return {
      original: this.origEl?.textContent ?? '',
      translation: this.transEl?.textContent ?? '',
      visible: this.wrap?.getAttribute('data-empty') === 'false',
      mode: this.style.displayMode,
    };
  }

  private applyStyle(): void {
    if (!this.host || !this.wrap) return;
    const height = this.player?.clientHeight || 360;
    // 基础字号随播放器高度自适应（与原生字幕接近），再叠加用户缩放
    const base = Math.min(52, Math.max(13, height * 0.042));
    const fontPx = Math.round(base * (this.style.fontScale / 100) * 10) / 10;
    this.host.style.setProperty('--lumina-yt-font', `${fontPx}px`);
    this.host.style.setProperty('--lumina-yt-color', this.style.color);
    this.host.style.setProperty('--lumina-yt-offset', `${this.style.bottomOffset}%`);
    this.host.style.setProperty('--lumina-yt-controls-lift', `${Math.max(36, Math.min(64, height * 0.1))}px`);
    this.wrap.setAttribute('data-mode', this.style.displayMode);
    this.wrap.setAttribute('data-style', this.style.style);
    this.lastKey = '';
    this.updateControlsVisibility();
  }

  private bindDrag(box: HTMLDivElement): void {
    // 阻止点击冒泡到播放器，避免拖拽字幕时触发暂停 / 全屏
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup']) {
      box.addEventListener(type, (e) => e.stopPropagation());
    }

    box.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      this.dragState = {
        startY: e.clientY,
        startOffset: this.style.bottomOffset,
        pointerId: e.pointerId,
      };
      box.classList.add('dragging');
      try {
        box.setPointerCapture(e.pointerId);
      } catch {
        // 部分环境不支持 pointer capture
      }
    });

    box.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const height = this.player?.clientHeight || 360;
      const deltaPercent = ((this.dragState.startY - e.clientY) / height) * 100;
      const next = Math.min(80, Math.max(2, this.dragState.startOffset + deltaPercent));
      this.style.bottomOffset = Math.round(next * 10) / 10;
      this.host?.style.setProperty('--lumina-yt-offset', `${this.style.bottomOffset}%`);
    });

    const finish = (e: PointerEvent) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const moved = this.style.bottomOffset !== this.dragState.startOffset;
      this.dragState = null;
      box.classList.remove('dragging');
      if (moved) this.onOffsetCommit(this.style.bottomOffset);
    };
    box.addEventListener('pointerup', finish);
    box.addEventListener('pointercancel', finish);
  }
}

/* ---------------- 控制栏按钮 ---------------- */

function buildButtonIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('fill', 'none');

  const frame = doc.createElementNS(SVG_NS, 'rect');
  frame.setAttribute('x', '7');
  frame.setAttribute('y', '10');
  frame.setAttribute('width', '22');
  frame.setAttribute('height', '16');
  frame.setAttribute('rx', '3');
  frame.setAttribute('stroke', 'currentColor');
  frame.setAttribute('stroke-width', '2');

  const lineTop = doc.createElementNS(SVG_NS, 'path');
  lineTop.setAttribute('d', 'M11 16h8M21 16h4');
  lineTop.setAttribute('stroke', 'currentColor');
  lineTop.setAttribute('stroke-width', '2');
  lineTop.setAttribute('stroke-linecap', 'round');

  const lineBottom = doc.createElementNS(SVG_NS, 'path');
  lineBottom.setAttribute('d', 'M11 21h4M17 21h8');
  lineBottom.setAttribute('stroke', 'currentColor');
  lineBottom.setAttribute('stroke-width', '2');
  lineBottom.setAttribute('stroke-linecap', 'round');
  lineBottom.setAttribute('class', 'lumina-yt-btn-accent');

  svg.append(frame, lineTop, lineBottom);
  return svg;
}

export class YoutubeToggleButton {
  private button: HTMLButtonElement | null = null;
  private active = false;

  constructor(private readonly onToggle: () => void) {}

  /** 确保按钮存在于控制栏（YouTube 可能重建控制栏，需要周期性调用） */
  ensure(player: HTMLElement): void {
    const controls = player.querySelector<HTMLElement>('.ytp-right-controls');
    if (!controls) return;
    if (this.button && this.button.isConnected && controls.contains(this.button)) return;

    // 清理残留（例如扩展重载后旧实例留下的按钮）
    player.querySelectorAll(`.${YT_BUTTON_CLASS}`).forEach((el) => el.remove());

    const doc = player.ownerDocument;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `ytp-button ${YT_BUTTON_CLASS}`;
    btn.setAttribute('data-lumina-owned', 'true');
    btn.appendChild(buildButtonIcon(doc));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onToggle();
    });

    // 放在原生 CC 按钮右侧，与之并列
    const cc = controls.querySelector<HTMLElement>('.ytp-subtitles-button');
    if (cc && cc.parentElement) {
      cc.parentElement.insertBefore(btn, cc.nextSibling);
    } else {
      controls.insertBefore(btn, controls.firstChild);
    }
    this.button = btn;
    this.setActive(this.active);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!this.button) return;
    const label = active ? 'Lumina 双语字幕：已开启（点击关闭）' : 'Lumina 双语字幕：已关闭（点击开启）';
    this.button.setAttribute('aria-pressed', active ? 'true' : 'false');
    this.button.setAttribute('aria-label', label);
    this.button.setAttribute('data-tooltip', active ? '关闭双语字幕' : '开启双语字幕');
    this.button.title = label;
  }

  remove(): void {
    this.button?.remove();
    this.button = null;
  }
}
