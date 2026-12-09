/**
 * MAIN world（页面上下文）与 ISOLATED world（内容脚本）之间的 postMessage 协议。
 * 两侧都只认带固定 source 标记的消息；页面脚本即使伪造消息，也只能影响字幕文本，
 * 叠加层统一用 textContent 渲染，不存在注入风险。
 */
export const YT_MAIN_SOURCE = 'lumina-yt-main';
export const YT_ISOLATED_SOURCE = 'lumina-yt-isolated';

export interface YtCaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  name?: string;
  vssId?: string;
}

export interface YtPlayerInfo {
  videoId: string;
  title: string;
  tracks: YtCaptionTrack[];
}

export type YtMainMessage =
  | { source: typeof YT_MAIN_SOURCE; type: 'READY' }
  | { source: typeof YT_MAIN_SOURCE; type: 'TIMEDTEXT'; url: string; body: string }
  | { source: typeof YT_MAIN_SOURCE; type: 'PLAYER_INFO'; reqId: string; info: YtPlayerInfo | null }
  | { source: typeof YT_MAIN_SOURCE; type: 'TRACK_FETCHED'; reqId: string; url: string; body: string };

export type YtIsolatedMessage =
  | { source: typeof YT_ISOLATED_SOURCE; type: 'REPLAY' }
  | { source: typeof YT_ISOLATED_SOURCE; type: 'GET_PLAYER_INFO'; reqId: string }
  | { source: typeof YT_ISOLATED_SOURCE; type: 'FETCH_TRACK'; reqId: string; url: string };

export function isYtMainMessage(data: unknown): data is YtMainMessage {
  if (!data || typeof data !== 'object') return false;
  const rec = data as Record<string, unknown>;
  if (rec.source !== YT_MAIN_SOURCE || typeof rec.type !== 'string') return false;
  switch (rec.type) {
    case 'READY':
      return true;
    case 'TIMEDTEXT':
      return typeof rec.url === 'string' && typeof rec.body === 'string';
    case 'PLAYER_INFO':
      return typeof rec.reqId === 'string';
    case 'TRACK_FETCHED':
      return typeof rec.reqId === 'string' && typeof rec.url === 'string' && typeof rec.body === 'string';
    default:
      return false;
  }
}

export function isYtIsolatedMessage(data: unknown): data is YtIsolatedMessage {
  if (!data || typeof data !== 'object') return false;
  const rec = data as Record<string, unknown>;
  return rec.source === YT_ISOLATED_SOURCE && typeof rec.type === 'string';
}
