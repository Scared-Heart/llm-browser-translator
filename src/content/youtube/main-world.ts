/**
 * YouTube MAIN world 脚本（document_start 注入，仅匹配 *.youtube.com）：
 * 1. 拦截 fetch / XHR 的 /api/timedtext 响应，把字幕原文经 postMessage 交给内容脚本
 * 2. 读取播放器当前视频的字幕轨列表（getPlayerResponse / ytInitialPlayerResponse）
 * 3. 代内容脚本以页面身份拉取字幕轨（同源、带 Cookie）
 * 本脚本不能使用任何 chrome.* API。
 */
import {
  isYtIsolatedMessage,
  YT_MAIN_SOURCE,
  type YtCaptionTrack,
  type YtMainMessage,
  type YtPlayerInfo,
} from './bridge-protocol';

declare global {
  interface Window {
    __LUMINA_YT_MAIN__?: boolean;
    ytInitialPlayerResponse?: unknown;
  }
}

(() => {
  if (window.__LUMINA_YT_MAIN__) return;
  window.__LUMINA_YT_MAIN__ = true;

  const MAX_BUFFER = 6;
  /** 内容脚本 document_idle 才就绪，先缓冲最近捕获的字幕，就绪后补发 */
  const buffer: Array<{ url: string; body: string }> = [];
  const originalFetch = window.fetch;

  const post = (msg: YtMainMessage) => {
    try {
      window.postMessage(msg, window.location.origin);
    } catch {
      // 页面卸载中，忽略
    }
  };

  const toAbsoluteUrl = (url: string): string => {
    try {
      return new URL(url, window.location.href).href;
    } catch {
      return url;
    }
  };

  const isTimedText = (url: string) => typeof url === 'string' && url.includes('/api/timedtext');

  const capture = (url: string, body: string) => {
    if (!body || !body.trim()) return;
    const abs = toAbsoluteUrl(url);
    buffer.push({ url: abs, body });
    if (buffer.length > MAX_BUFFER) buffer.shift();
    post({ source: YT_MAIN_SOURCE, type: 'TIMEDTEXT', url: abs, body });
  };

  /* ---- fetch 拦截 ---- */
  window.fetch = function luminaFetch(this: unknown, ...args: Parameters<typeof fetch>) {
    const promise = originalFetch.apply(this, args);
    try {
      const input = args[0];
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request)?.url ?? '';
      if (isTimedText(url)) {
        promise
          .then((res) => (res.ok ? res.clone().text() : ''))
          .then((body) => capture(url, body))
          .catch(() => {});
      }
    } catch {
      // 拦截失败不能影响页面自身请求
    }
    return promise;
  } as typeof fetch;

  /* ---- XHR 拦截 ---- */
  const xhrUrls = new WeakMap<XMLHttpRequest, string>();
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function luminaOpen(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    try {
      xhrUrls.set(this, typeof url === 'string' ? url : url.href);
    } catch {
      // ignore
    }
    return (originalOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;

  XMLHttpRequest.prototype.send = function luminaSend(this: XMLHttpRequest, ...args: unknown[]) {
    const url = xhrUrls.get(this) ?? '';
    if (isTimedText(url)) {
      this.addEventListener('load', () => {
        try {
          if (this.status < 200 || this.status >= 300) return;
          let body = '';
          if (this.responseType === '' || this.responseType === 'text') {
            body = this.responseText;
          } else if (this.responseType === 'json') {
            body = JSON.stringify(this.response);
          }
          capture(this.responseURL || url, body);
        } catch {
          // ignore
        }
      });
    }
    return (originalSend as (...a: unknown[]) => void).apply(this, args);
  } as typeof XMLHttpRequest.prototype.send;

  /* ---- 播放器信息 ---- */
  const readPlayerInfo = (): YtPlayerInfo | null => {
    type PlayerResponse = {
      videoDetails?: { videoId?: string; title?: string };
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{
            baseUrl?: string;
            languageCode?: string;
            kind?: string;
            vssId?: string;
            name?: { simpleText?: string; runs?: Array<{ text?: string }> };
          }>;
        };
      };
    };
    const player = document.getElementById('movie_player') as
      | (HTMLElement & { getPlayerResponse?: () => PlayerResponse | undefined })
      | null;

    let response: PlayerResponse | undefined;
    try {
      response = player?.getPlayerResponse?.();
    } catch {
      response = undefined;
    }
    const currentV = new URL(window.location.href).searchParams.get('v') ?? '';
    const initial = window.ytInitialPlayerResponse as PlayerResponse | undefined;
    if (!response || (currentV && response.videoDetails?.videoId && response.videoDetails.videoId !== currentV)) {
      // SPA 切换后 ytInitialPlayerResponse 可能是旧视频，必须校验 videoId
      if (initial && (!currentV || initial.videoDetails?.videoId === currentV)) {
        response = initial;
      }
    }
    if (!response) return null;

    const rawTracks = response.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const tracks: YtCaptionTrack[] = [];
    for (const t of rawTracks) {
      if (!t?.baseUrl || !t.languageCode) continue;
      tracks.push({
        baseUrl: toAbsoluteUrl(t.baseUrl),
        languageCode: t.languageCode,
        kind: t.kind,
        vssId: t.vssId,
        name: t.name?.simpleText ?? t.name?.runs?.map((r) => r.text ?? '').join('') ?? '',
      });
    }
    return {
      videoId: response.videoDetails?.videoId ?? currentV,
      title: response.videoDetails?.title ?? '',
      tracks,
    };
  };

  /* ---- 来自内容脚本的指令 ---- */
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || !isYtIsolatedMessage(event.data)) return;
    const msg = event.data;

    if (msg.type === 'REPLAY') {
      for (const item of buffer) {
        post({ source: YT_MAIN_SOURCE, type: 'TIMEDTEXT', url: item.url, body: item.body });
      }
      return;
    }

    if (msg.type === 'GET_PLAYER_INFO') {
      let info: YtPlayerInfo | null = null;
      try {
        info = readPlayerInfo();
      } catch {
        info = null;
      }
      post({ source: YT_MAIN_SOURCE, type: 'PLAYER_INFO', reqId: msg.reqId, info });
      return;
    }

    if (msg.type === 'FETCH_TRACK') {
      // 只允许拉取同源 timedtext，防止被页面滥用为任意请求代理
      const abs = toAbsoluteUrl(msg.url);
      let sameOrigin = false;
      try {
        sameOrigin = new URL(abs).origin === window.location.origin;
      } catch {
        sameOrigin = false;
      }
      if (!sameOrigin || !isTimedText(abs)) {
        post({ source: YT_MAIN_SOURCE, type: 'TRACK_FETCHED', reqId: msg.reqId, url: abs, body: '' });
        return;
      }
      originalFetch
        .call(window, abs, { credentials: 'include' })
        .then((res) => (res.ok ? res.text() : ''))
        .catch(() => '')
        .then((body) => {
          post({ source: YT_MAIN_SOURCE, type: 'TRACK_FETCHED', reqId: msg.reqId, url: abs, body });
        });
    }
  });

  post({ source: YT_MAIN_SOURCE, type: 'READY' });
})();
