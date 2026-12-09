import { isDomainBlocked } from '../../shared/storage';
import type { LuminaTransport } from '../../shared/transport';
import type { ExtensionSettings } from '../../shared/types';
import {
  buildSubtitleCacheKey,
  buildSubtitleCues,
  extractVideoId,
  findAnchorIndex,
  findCueIndexAt,
  normalizeCaptionText,
  parseTimedText,
  parseTimedTextUrl,
  pickCaptionTrack,
  planNextSubtitleBatch,
  resolveSubtitleColor,
  SubtitleTranslationCache,
  YOUTUBE_SUBTITLE_TUNING,
  type SubtitleBatchPlan,
  type SubtitleCacheBackend,
  type SubtitleCue,
} from '../../shared/youtube-subtitles';
import {
  isYtMainMessage,
  YT_ISOLATED_SOURCE,
  type YtIsolatedMessage,
  type YtPlayerInfo,
} from './bridge-protocol';
import {
  YoutubeSubtitleOverlay,
  YoutubeToggleButton,
  YT_NATIVE_HIDDEN_CLASS,
  type OverlayCue,
} from './youtube-overlay';

export const YT_SUBTITLE_CACHE_STORAGE_KEY = 'lumina_yt_subtitle_cache_v1';

/** 字幕来源：timeline = 截获整轨时间轴（主策略）；dom = 观察原生字幕 DOM（兜底） */
export type YoutubeSubtitleSource = 'none' | 'timeline' | 'dom';

export interface YoutubeSubtitleDebugState {
  videoId: string;
  active: boolean;
  source: YoutubeSubtitleSource;
  trackKey: string;
  cueCount: number;
  translatedCount: number;
  inflight: number;
  overlay: { original: string; translation: string; visible: boolean; mode: string };
}

export interface YoutubeControllerOptions {
  transport: LuminaTransport;
  getSettings: () => ExtensionSettings;
  cacheBackend?: SubtitleCacheBackend | null;
}

const LOG_PREFIX = '[Lumina/YouTube]';
const TICK_MS = 120;
const WATCH_MS = 1000;
const PLAYER_INFO_TIMEOUT_MS = 1500;
const NATIVE_CC_WAIT_MS = 2500;
const DOM_STABLE_MS = 450;
const DOM_CACHE_MAX = 300;

export function isYoutubeHost(hostname: string): boolean {
  return /(^|\.)youtube\.com$/i.test(hostname) && !/^music\./i.test(hostname);
}

export function createChromeSubtitleCacheBackend(): SubtitleCacheBackend | null {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  return {
    load: async () => {
      const stored = await chrome.storage.local.get(YT_SUBTITLE_CACHE_STORAGE_KEY);
      return stored?.[YT_SUBTITLE_CACHE_STORAGE_KEY];
    },
    save: async (data) => {
      await chrome.storage.local.set({ [YT_SUBTITLE_CACHE_STORAGE_KEY]: data });
    },
  };
}

export class YoutubeSubtitleController {
  private readonly transport: LuminaTransport;
  private readonly getSettings: () => ExtensionSettings;
  private readonly cache: SubtitleTranslationCache;
  private readonly overlay: YoutubeSubtitleOverlay;
  private readonly button: YoutubeToggleButton;

  private started = false;
  /** 本页会话内用户手动切换的状态；null 表示跟随「自动开启」设置 */
  private userToggled: boolean | null = null;
  private activeApplied = false;

  private videoId = '';
  private videoTitle = '';
  private lastHref = '';
  private source: YoutubeSubtitleSource = 'none';
  private trackKey = '';
  private cues: SubtitleCue[] = [];
  private translations = new Map<number, string>();
  private failed = new Set<number>();
  private lastError = '';
  private cacheKey = '';
  /** 每次切视频 / 切轨 / 改目标语言都会自增，用于丢弃过期的异步结果 */
  private generation = 0;
  private inflight = new Map<string, number[]>();
  private requestCounter = 0;
  private lastAnchor = -1;

  private probing = false;
  private ccTurnedOnByUs = false;

  private domObserver: MutationObserver | null = null;
  private domTimer: ReturnType<typeof setTimeout> | null = null;
  private domText = '';
  private domHistory: string[] = [];
  private domCache = new Map<string, string>();
  private domPending = new Set<string>();
  private translationIdentity = '';

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private pendingReplies = new Map<string, (data: unknown) => void>();

  private readonly onWindowMessage = (event: MessageEvent) => this.handleWindowMessage(event);
  private readonly onNavigate = () => this.checkLocation();
  private readonly onSeeked = () => {
    this.lastAnchor = -1;
    this.tick();
  };

  constructor(options: YoutubeControllerOptions) {
    this.transport = options.transport;
    this.getSettings = options.getSettings;
    this.cache = new SubtitleTranslationCache({
      backend: options.cacheBackend === undefined ? createChromeSubtitleCacheBackend() : options.cacheBackend,
    });
    this.overlay = new YoutubeSubtitleOverlay((offset) => {
      void this.transport.saveSettings({ youtubeBottomOffset: offset }).catch(() => {});
    });
    this.button = new YoutubeToggleButton(() => this.toggle());
  }

  /* ---------------- 生命周期 ---------------- */

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.cache.ensureLoaded();

    window.addEventListener('message', this.onWindowMessage);
    document.addEventListener('yt-navigate-finish', this.onNavigate);
    window.addEventListener('yt-navigate-finish', this.onNavigate);
    window.addEventListener('popstate', this.onNavigate);
    this.watchTimer = setInterval(() => this.checkLocation(), WATCH_MS);

    // 请求 MAIN world 补发内容脚本就绪前已截获的字幕
    this.postToMain({ source: YT_ISOLATED_SOURCE, type: 'REPLAY' });
    this.checkLocation();
  }

  /** 设置变更（含 popup / options 实时同步） */
  applySettings(settings: ExtensionSettings): void {
    if (!this.started) return;
    if (!settings.youtubeEnabled) {
      this.button.remove();
      this.syncActive();
      return;
    }

    this.overlay.setStyle({
      displayMode: settings.youtubeDisplayMode,
      fontScale: settings.youtubeFontScale,
      color: resolveSubtitleColor(settings.youtubeTranslationColor, settings.translationTheme),
      style: settings.youtubeSubtitleStyle,
      bottomOffset: settings.youtubeBottomOffset,
    });

    // 目标语言 / 服务商 / 模型 / 术语表变化：DOM 兜底的文本级缓存失效
    const identity = [settings.targetLang, settings.provider, settings.model, settings.glossary].join('|');
    if (identity !== this.translationIdentity) {
      this.translationIdentity = identity;
      this.domCache.clear();
    }

    // 时间轴缓存键变化，重新加载对应译文
    if (this.cues.length > 0) {
      const nextKey = this.computeCacheKey();
      if (nextKey !== this.cacheKey) {
        this.invalidateInflight();
        this.cacheKey = nextKey;
        this.translations = this.cache.getTrack(nextKey);
        this.failed.clear();
        this.lastError = '';
      }
    }
    this.syncActive();
    this.tick();
  }

  /** 停止全部监听（扩展上下文失效或页面卸载时调用） */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    window.removeEventListener('message', this.onWindowMessage);
    document.removeEventListener('yt-navigate-finish', this.onNavigate);
    window.removeEventListener('yt-navigate-finish', this.onNavigate);
    window.removeEventListener('popstate', this.onNavigate);
    if (this.watchTimer !== null) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    this.userToggled = false;
    this.syncActive();
    this.button.remove();
    void this.cache.flush();
  }

  private hasTimeline(): boolean {
    return this.source === 'timeline';
  }

  isActive(): boolean {
    const settings = this.getSettings();
    if (!settings.youtubeEnabled || !this.videoId) return false;
    if (isDomainBlocked(window.location.hostname, settings.domainBlocklist)) return false;
    return this.userToggled ?? settings.youtubeAutoEnable;
  }

  toggle(): void {
    this.userToggled = !this.isActive();
    this.syncActive();
  }

  getDebugState(): YoutubeSubtitleDebugState {
    return {
      videoId: this.videoId,
      active: this.isActive(),
      source: this.source,
      trackKey: this.trackKey,
      cueCount: this.cues.length,
      translatedCount: this.translations.size,
      inflight: this.inflight.size,
      overlay: this.overlay.snapshot(),
    };
  }

  /* ---------------- 视频切换 ---------------- */

  private checkLocation(): void {
    const href = window.location.href;
    const isWatch = window.location.pathname === '/watch';
    const vid = isWatch ? extractVideoId(href) : '';

    if (vid !== this.videoId) {
      this.resetForVideo(vid);
    } else if (href !== this.lastHref) {
      this.lastHref = href;
    }

    // YouTube 可能重建控制栏，周期性确认按钮仍在
    const player = this.getPlayer();
    if (player && this.videoId && this.getSettings().youtubeEnabled) {
      this.button.ensure(player);
      this.button.setActive(this.isActive());
      if (this.activeApplied && !this.overlay.mounted) {
        this.overlay.mount(player);
      }
    }
    // 播放器晚于脚本出现等情况：开关期望状态与实际不一致时补同步
    if (player && this.isActive() !== this.activeApplied) {
      this.syncActive();
    }
  }

  private resetForVideo(videoId: string): void {
    console.info(`${LOG_PREFIX} 切换视频 ${this.videoId || '-'} -> ${videoId || '-'}`);
    this.invalidateInflight();
    this.stopDomFallback();
    this.restoreNativeCaptions();

    this.videoId = videoId;
    this.lastHref = window.location.href;
    this.videoTitle = '';
    this.source = 'none';
    this.trackKey = '';
    this.cues = [];
    this.translations = new Map();
    this.failed.clear();
    this.lastError = '';
    this.cacheKey = '';
    this.lastAnchor = -1;
    this.probing = false;
    this.overlay.render(null);

    if (!videoId) {
      this.button.remove();
      this.syncActive();
      return;
    }
    this.postToMain({ source: YT_ISOLATED_SOURCE, type: 'REPLAY' });
    this.syncActive();
  }

  /* ---------------- 开关状态 ---------------- */

  private syncActive(): void {
    const active = this.isActive();
    this.button.setActive(active);
    const player = this.getPlayer();

    if (active && player) {
      this.activeApplied = true;
      this.overlay.mount(player);
      player.classList.add(YT_NATIVE_HIDDEN_CLASS);
      if (this.tickTimer === null) {
        this.tickTimer = setInterval(() => this.tick(), TICK_MS);
      }
      this.bindVideoEvents();
      if (this.source === 'timeline') {
        this.schedule();
      } else {
        void this.ensureSubtitleSource();
      }
      this.tick();
      return;
    }

    this.activeApplied = false;
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    // 关闭开关：立即中止在途请求，恢复原生字幕
    this.cancelInflight();
    this.stopDomFallback();
    this.restoreNativeCaptions();
    this.overlay.render(null);
    this.overlay.unmount();
  }

  private restoreNativeCaptions(): void {
    const player = this.getPlayer();
    player?.classList.remove(YT_NATIVE_HIDDEN_CLASS);
    if (this.ccTurnedOnByUs && player) {
      const cc = player.querySelector<HTMLElement>('.ytp-subtitles-button');
      if (cc?.getAttribute('aria-pressed') === 'true') cc.click();
    }
    this.ccTurnedOnByUs = false;
  }

  /* ---------------- 字幕来源：截获 / 主动拉取 / 原生 CC / DOM 兜底 ---------------- */

  private handleWindowMessage(event: MessageEvent): void {
    if (event.source !== window || !isYtMainMessage(event.data)) return;
    const msg = event.data;
    if (msg.type === 'TIMEDTEXT') {
      this.ingestTimedText(msg.url, msg.body);
    } else if (msg.type === 'PLAYER_INFO' || msg.type === 'TRACK_FETCHED') {
      const resolve = this.pendingReplies.get(msg.reqId);
      if (resolve) {
        this.pendingReplies.delete(msg.reqId);
        resolve(msg.type === 'PLAYER_INFO' ? msg.info : msg.body);
      }
    }
  }

  private ingestTimedText(url: string, body: string): boolean {
    const info = parseTimedTextUrl(url);
    if (!info || !this.videoId || info.videoId !== this.videoId) return false;
    // YouTube 自带机翻轨（tlang）只在没有原始轨时才使用
    if (info.tlang && this.source === 'timeline') return false;
    if (info.trackKey === this.trackKey && this.cues.length > 0) return false;

    const parsed = parseTimedText(body);
    const cues = buildSubtitleCues(parsed.events, { isAsr: info.isAsr || parsed.looksLikeAsr });
    if (cues.length === 0) return false;

    console.info(
      `${LOG_PREFIX} 截获字幕轨 video=${this.videoId} track=${info.trackKey} format=${parsed.format} events=${parsed.events.length} cues=${cues.length}`,
    );
    this.invalidateInflight();
    this.stopDomFallback();
    this.source = 'timeline';
    this.trackKey = info.trackKey;
    this.cues = cues;
    this.failed.clear();
    this.lastError = '';
    this.lastAnchor = -1;
    this.cacheKey = this.computeCacheKey();
    this.translations = this.cache.getTrack(this.cacheKey);
    void this.cache.ensureLoaded().then(() => {
      // 首次加载持久化缓存可能晚于字幕到达，补合并一次
      if (this.cacheKey && this.cues === cues) {
        for (const [idx, text] of this.cache.getTrack(this.cacheKey)) {
          if (!this.translations.has(idx)) this.translations.set(idx, text);
        }
        this.tick();
      }
    });

    if (this.activeApplied) {
      this.schedule();
      this.tick();
    }
    return true;
  }

  private async ensureSubtitleSource(): Promise<void> {
    if (this.hasTimeline() || this.probing || !this.videoId) return;
    this.probing = true;
    const gen = this.generation;
    const videoId = this.videoId;
    const stale = () => gen !== this.generation || videoId !== this.videoId || !this.activeApplied;

    try {
      // 先启动 DOM 兜底，截获到整轨后会自动停用
      this.startDomFallback();

      const info = (await this.requestFromMain(
        { source: YT_ISOLATED_SOURCE, type: 'GET_PLAYER_INFO', reqId: this.nextReqId() },
        PLAYER_INFO_TIMEOUT_MS,
      )) as YtPlayerInfo | null;
      if (stale() || this.hasTimeline()) return;
      if (info?.title) this.videoTitle = info.title;

      if (!info || info.videoId !== videoId || info.tracks.length === 0) {
        console.info(`${LOG_PREFIX} 未读取到字幕轨，使用 DOM 兜底 video=${videoId}`);
        this.turnOnNativeCaptions();
        return;
      }

      // 主动以页面身份拉取 json3 字幕
      const track = pickCaptionTrack(info.tracks, this.getSettings().targetLang);
      if (track) {
        const url = new URL(track.baseUrl, window.location.href);
        url.searchParams.set('fmt', 'json3');
        const body = (await this.requestFromMain(
          { source: YT_ISOLATED_SOURCE, type: 'FETCH_TRACK', reqId: this.nextReqId(), url: url.href },
          8000,
        )) as string | null;
        if (stale() || this.hasTimeline()) return;
        if (body && this.ingestTimedText(url.href, body)) return;
      }

      // 直接拉取失败（如需要 pot 令牌）：打开原生 CC，让播放器自己请求，由 MAIN world 截获
      this.turnOnNativeCaptions();
      await new Promise((r) => setTimeout(r, NATIVE_CC_WAIT_MS));
      if (!stale() && this.source !== 'timeline') {
        console.info(`${LOG_PREFIX} 未截获 timedtext，保持 DOM 兜底 video=${videoId}`);
      }
    } finally {
      if (gen === this.generation) this.probing = false;
    }
  }

  private turnOnNativeCaptions(): void {
    const player = this.getPlayer();
    const cc = player?.querySelector<HTMLElement>('.ytp-subtitles-button');
    if (cc && cc.getAttribute('aria-pressed') === 'false') {
      cc.click();
      this.ccTurnedOnByUs = true;
    }
  }

  private startDomFallback(): void {
    if (this.domObserver || this.source === 'timeline') return;
    const player = this.getPlayer();
    if (!player) return;
    this.source = 'dom';
    this.domObserver = new MutationObserver(() => this.onDomCaptionMutation());
    this.domObserver.observe(player, { childList: true, subtree: true, characterData: true });
    this.onDomCaptionMutation();
  }

  private stopDomFallback(): void {
    this.domObserver?.disconnect();
    this.domObserver = null;
    if (this.domTimer !== null) {
      clearTimeout(this.domTimer);
      this.domTimer = null;
    }
    this.domText = '';
    this.domHistory = [];
    this.domPending.clear();
    if (this.source === 'dom') this.source = 'none';
  }

  private readNativeCaptionText(): string {
    const player = this.getPlayer();
    const container = player?.querySelector('.ytp-caption-window-container');
    if (!container) return '';
    const lines: string[] = [];
    container.querySelectorAll('.ytp-caption-segment').forEach((seg) => {
      const t = seg.textContent ?? '';
      if (t.trim()) lines.push(t);
    });
    return normalizeCaptionText(lines.join(' '));
  }

  private onDomCaptionMutation(): void {
    if (this.source !== 'dom') return;
    const text = this.readNativeCaptionText();
    if (text === this.domText) return;
    this.domText = text;
    this.tick();

    // ASR 滚动字幕逐词变化，稳定一小段时间后再送翻，避免请求风暴
    if (this.domTimer !== null) clearTimeout(this.domTimer);
    if (!text) return;
    this.domTimer = setTimeout(() => {
      this.domTimer = null;
      void this.translateDomText(text);
    }, DOM_STABLE_MS);
  }

  private async translateDomText(text: string): Promise<void> {
    if (!this.transport.translateSubtitles) return;
    if (this.domCache.has(text) || this.domPending.has(text)) return;
    const gen = this.generation;
    this.domPending.add(text);
    const contextBefore = this.domHistory.slice(-YOUTUBE_SUBTITLE_TUNING.contextSize);
    try {
      const res = await this.transport.translateSubtitles({
        requestId: this.nextReqId(),
        lines: [text],
        contextBefore,
        targetLang: this.getSettings().targetLang,
        videoTitle: this.getVideoTitle(),
      });
      if (gen !== this.generation) return;
      const translated = res.translations[0] ?? '';
      if (translated) {
        this.domCache.set(text, translated);
        if (this.domCache.size > DOM_CACHE_MAX) {
          const oldest = this.domCache.keys().next().value;
          if (oldest !== undefined) this.domCache.delete(oldest);
        }
      }
      if (this.domHistory[this.domHistory.length - 1] !== text) {
        this.domHistory.push(text);
        if (this.domHistory.length > 8) this.domHistory.shift();
      }
      this.lastError = '';
    } catch (err) {
      if (gen === this.generation) {
        this.lastError = err instanceof Error ? err.message : String(err);
        console.warn(`${LOG_PREFIX} DOM 兜底翻译失败 video=${this.videoId}`, err);
      }
    } finally {
      this.domPending.delete(text);
      this.tick();
    }
  }

  /* ---------------- 滑动预取 ---------------- */

  private schedule(): void {
    if (!this.activeApplied || this.source !== 'timeline' || this.cues.length === 0) return;
    if (!this.transport.translateSubtitles) return;
    if (this.lastError && /API Key|未配置/.test(this.lastError)) return;

    const anchorIndex = findAnchorIndex(this.cues, this.getCurrentTimeMs());
    const inflightIdx = new Set<number>();
    for (const list of this.inflight.values()) list.forEach((i) => inflightIdx.add(i));

    while (this.inflight.size < YOUTUBE_SUBTITLE_TUNING.maxInflight) {
      const plan = planNextSubtitleBatch({
        total: this.cues.length,
        anchorIndex,
        isDone: (i) => this.translations.has(i) || this.failed.has(i),
        isInflight: (i) => inflightIdx.has(i),
      });
      if (!plan) break;
      plan.indices.forEach((i) => inflightIdx.add(i));
      this.dispatchBatch(plan);
    }
  }

  private dispatchBatch(plan: SubtitleBatchPlan): void {
    const gen = this.generation;
    const requestId = this.nextReqId();
    const cacheKey = this.cacheKey;
    this.inflight.set(requestId, plan.indices);

    void this.transport.translateSubtitles!({
      requestId,
      lines: plan.indices.map((i) => this.cues[i].text),
      contextBefore: plan.contextBefore.map((i) => this.cues[i].text),
      contextAfter: plan.contextAfter.map((i) => this.cues[i].text),
      targetLang: this.getSettings().targetLang,
      videoTitle: this.getVideoTitle(),
    })
      .then((res) => {
        if (gen !== this.generation) return;
        const entries: Array<[number, string]> = [];
        plan.indices.forEach((cueIdx, j) => {
          const text = (res.translations[j] ?? '').trim();
          if (text) {
            this.translations.set(cueIdx, text);
            entries.push([cueIdx, text]);
          } else {
            this.failed.add(cueIdx);
          }
        });
        this.cache.setMany(cacheKey, entries);
        this.lastError = '';
      })
      .catch((err: unknown) => {
        if (gen !== this.generation) return;
        this.lastError = err instanceof Error ? err.message : String(err);
        plan.indices.forEach((i) => this.failed.add(i));
        console.warn(
          `${LOG_PREFIX} 字幕批次翻译失败 video=${this.videoId} track=${this.trackKey} range=${plan.indices[0]}-${plan.indices[plan.indices.length - 1]}`,
          err,
        );
      })
      .finally(() => {
        this.inflight.delete(requestId);
        if (gen === this.generation) {
          this.tick();
          this.schedule();
        }
      });
  }

  /** 切视频 / 切轨 / 换语言：作废并取消所有在途批次 */
  private invalidateInflight(): void {
    this.generation++;
    this.cancelInflight();
    this.domPending.clear();
  }

  private cancelInflight(): void {
    const ids = Array.from(this.inflight.keys());
    this.inflight.clear();
    if (ids.length > 0) {
      void this.transport.cancelSubtitles?.(ids);
    }
    if (!this.activeApplied) this.generation++;
  }

  /* ---------------- 渲染 ---------------- */

  private tick(): void {
    if (!this.activeApplied) return;
    this.overlay.updateControlsVisibility();
    this.overlay.setMeta({
      'data-video-id': this.videoId,
      'data-source': this.source,
      'data-track': this.trackKey,
      'data-cues': String(this.cues.length),
      'data-translated': String(this.translations.size),
    });

    if (this.source === 'timeline') {
      const timeMs = this.getCurrentTimeMs();
      const anchor = findAnchorIndex(this.cues, timeMs);
      if (anchor !== this.lastAnchor) {
        this.lastAnchor = anchor;
        this.schedule();
      }
      const idx = findCueIndexAt(this.cues, timeMs);
      this.overlay.render(idx >= 0 ? this.buildCueView(this.cues[idx].text, idx) : null);
      return;
    }

    if (this.source === 'dom' && this.domText) {
      const translated = this.domCache.get(this.domText);
      const view: OverlayCue = translated
        ? { original: this.domText, translation: translated, state: 'done' }
        : this.lastError
          ? { original: this.domText, translation: `⚠ ${this.lastError}`, state: 'error' }
          : { original: this.domText, translation: '', state: 'pending' };
      this.overlay.render(view);
      return;
    }
    this.overlay.render(null);
  }

  private buildCueView(original: string, idx: number): OverlayCue {
    const translated = this.translations.get(idx);
    if (translated) return { original, translation: translated, state: 'done' };
    if (this.failed.has(idx)) {
      return {
        original,
        translation: this.lastError ? `⚠ ${this.lastError}` : '',
        state: 'error',
      };
    }
    return { original, translation: '', state: 'pending' };
  }

  /* ---------------- 工具 ---------------- */

  private bindVideoEvents(): void {
    const video = this.getVideo();
    if (!video || video.dataset.luminaYtBound === 'true') return;
    video.dataset.luminaYtBound = 'true';
    video.addEventListener('seeked', this.onSeeked);
    video.addEventListener('seeking', this.onSeeked);
  }

  private computeCacheKey(): string {
    const settings = this.getSettings();
    return buildSubtitleCacheKey({
      videoId: this.videoId,
      trackKey: this.trackKey,
      targetLang: settings.targetLang,
      provider: settings.provider,
      model: settings.model,
      cues: this.cues,
    });
  }

  private getVideoTitle(): string {
    if (this.videoTitle) return this.videoTitle;
    return document.title.replace(/\s*-\s*YouTube\s*$/i, '').trim();
  }

  private getPlayer(): HTMLElement | null {
    return (
      document.getElementById('movie_player') ??
      document.querySelector<HTMLElement>('.html5-video-player')
    );
  }

  private getVideo(): HTMLVideoElement | null {
    const player = this.getPlayer();
    return (
      player?.querySelector<HTMLVideoElement>('video.html5-main-video') ??
      player?.querySelector<HTMLVideoElement>('video') ??
      null
    );
  }

  private getCurrentTimeMs(): number {
    const video = this.getVideo();
    const t = video?.currentTime ?? 0;
    return Number.isFinite(t) ? Math.round(t * 1000) : 0;
  }

  private nextReqId(): string {
    return `yt_${Date.now().toString(36)}_${++this.requestCounter}`;
  }

  private postToMain(msg: YtIsolatedMessage): void {
    try {
      window.postMessage(msg, window.location.origin);
    } catch {
      // ignore
    }
  }

  private requestFromMain(msg: YtIsolatedMessage & { reqId: string }, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingReplies.delete(msg.reqId);
        resolve(null);
      }, timeoutMs);
      this.pendingReplies.set(msg.reqId, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      this.postToMain(msg);
    });
  }
}
