import { hashString } from './cache';
import type { ProviderId, TargetLanguageCode, TranslationTheme } from './types';

/**
 * YouTube 字幕纯逻辑：timedtext 解析（json3 / srv3 / 旧版 xml）、ASR 碎片合并断句、
 * 时间轴匹配、滑动预取窗口规划与字幕译文缓存。全部为无 DOM 依赖的纯函数，便于单测。
 */

/** 字幕调度参数：集中管理，避免散落魔法数字 */
export const YOUTUBE_SUBTITLE_TUNING = {
  /** 单批送翻的字幕条数 */
  batchSize: 12,
  /** 每批附带的前后语境条数（只作参考，不翻译） */
  contextSize: 3,
  /** 当前播放点往前看多少批（优先翻译） */
  lookaheadBatches: 3,
  /** 同时在途的字幕批次数 */
  maxInflight: 2,
  /** ASR 合并：单条最长显示时长 */
  maxCueDurationMs: 7000,
  /** ASR 合并：拉丁文字单条软上限 / 硬上限字符数 */
  softMaxChars: 70,
  hardMaxChars: 110,
  /** ASR 合并：CJK 单条软上限 / 硬上限字符数 */
  cjkSoftMaxChars: 22,
  cjkHardMaxChars: 34,
  /** ASR 合并：带句末标点时允许断句的最短字符数 */
  minCharsForPunctBreak: 12,
  /** 词间停顿超过此值视为自然断点 */
  pauseBreakMs: 700,
  /** 达到软上限后，遇到此停顿即断句 */
  softPauseMs: 250,
  /** 字幕缓存最多保留的视频轨道数 */
  cacheMaxTracks: 40,
};

export interface SubtitleWord {
  start: number;
  text: string;
}

/** timedtext 中的一条原始事件（毫秒） */
export interface RawCaptionEvent {
  start: number;
  end: number;
  text: string;
  /** ASR 逐词时间（json3 segs.tOffsetMs / srv3 <s t>），手动字幕通常没有 */
  words?: SubtitleWord[];
}

export interface ParsedTimedText {
  format: 'json3' | 'srv3' | 'xml' | 'unknown';
  events: RawCaptionEvent[];
  /** 是否检测到 ASR 逐词时间轴特征 */
  looksLikeAsr: boolean;
}

/** 合并、断句后的最终字幕条（毫秒） */
export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export interface TimedTextTrackInfo {
  videoId: string;
  lang: string;
  kind: string;
  tlang: string;
  /** 用于缓存与去重的轨道标识，如 `en:asr` */
  trackKey: string;
  isAsr: boolean;
}

/* ---------------- URL / 视频 ID ---------------- */

const VIDEO_ID_RE = /^[\w-]{6,20}$/;

export function extractVideoId(href: string): string {
  if (!href) return '';
  try {
    const url = new URL(href, 'https://www.youtube.com');
    const v = url.searchParams.get('v');
    if (v && VIDEO_ID_RE.test(v)) return v;
    const shorts = url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{6,20})/);
    if (shorts) return shorts[1];
  } catch {
    // 非法 URL 直接视为无视频
  }
  return '';
}

export function isTimedTextUrl(href: string): boolean {
  return typeof href === 'string' && href.includes('/api/timedtext');
}

export function parseTimedTextUrl(href: string): TimedTextTrackInfo | null {
  if (!isTimedTextUrl(href)) return null;
  try {
    const url = new URL(href, 'https://www.youtube.com');
    const videoId = url.searchParams.get('v') ?? '';
    const lang = url.searchParams.get('lang') ?? '';
    const kind = url.searchParams.get('kind') ?? '';
    const tlang = url.searchParams.get('tlang') ?? '';
    const isAsr = kind === 'asr';
    const trackKey = `${lang || 'und'}${isAsr ? ':asr' : ''}${tlang ? `>${tlang}` : ''}`;
    return { videoId, lang, kind, tlang, trackKey, isAsr };
  } catch {
    return null;
  }
}

/* ---------------- timedtext 解析 ---------------- */

interface Json3Seg {
  utf8?: string;
  tOffsetMs?: number;
  acAsrConf?: number;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Json3Seg[];
  aAppend?: number;
  wWinId?: number;
}

export function parseJson3(body: string | object): ParsedTimedText {
  let data: { events?: Json3Event[] } | null = null;
  if (typeof body === 'string') {
    try {
      data = JSON.parse(body) as { events?: Json3Event[] };
    } catch {
      return { format: 'unknown', events: [], looksLikeAsr: false };
    }
  } else {
    data = body as { events?: Json3Event[] };
  }
  const rawEvents = Array.isArray(data?.events) ? data.events : [];

  const events: RawCaptionEvent[] = [];
  let looksLikeAsr = false;

  for (const ev of rawEvents) {
    if (!ev || !Array.isArray(ev.segs) || ev.segs.length === 0) continue;
    // aAppend 事件只是 ASR 滚动换行用的 "\n"，跳过
    if (ev.aAppend) {
      looksLikeAsr = true;
      continue;
    }
    const start = Number(ev.tStartMs) || 0;
    const duration = Number(ev.dDurationMs) || 0;

    const words: SubtitleWord[] = [];
    let text = '';
    for (const seg of ev.segs) {
      const piece = typeof seg?.utf8 === 'string' ? seg.utf8 : '';
      if (!piece) continue;
      text += piece;
      if (piece.trim() && piece !== '\n') {
        if (typeof seg.tOffsetMs === 'number' || typeof seg.acAsrConf === 'number') {
          looksLikeAsr = true;
        }
        words.push({ start: start + (Number(seg.tOffsetMs) || 0), text: piece });
      }
    }

    const normalized = normalizeCaptionText(text);
    if (!normalized) continue;
    events.push({
      start,
      end: start + duration,
      text: normalized,
      words: words.length > 1 ? words : undefined,
    });
  }

  return { format: 'json3', events, looksLikeAsr };
}

const XML_ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    const mapped = XML_ENTITY_MAP[entity.toLowerCase()];
    return mapped ?? match;
  });
}

function readXmlAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
  const m = attrs.match(re);
  if (!m) return null;
  return m[2] ?? m[3] ?? null;
}

/**
 * 解析 XML 字幕：
 * - srv3：`<p t="毫秒" d="毫秒"><s t="偏移">word</s>...</p>`
 * - 旧版 format 1：`<text start="秒" dur="秒">...</text>`
 * 使用正则而不依赖 DOMParser，content script 与 Node 单测通用。
 */
export function parseTimedTextXml(body: string): ParsedTimedText {
  const events: RawCaptionEvent[] = [];
  let looksLikeAsr = false;

  if (/<p\b[^>]*\bt\s*=/.test(body)) {
    const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m: RegExpExecArray | null;
    while ((m = pRe.exec(body)) !== null) {
      const attrs = m[1];
      const inner = m[2];
      if (readXmlAttr(attrs, 'a') === '1') {
        looksLikeAsr = true;
        continue;
      }
      const start = Number(readXmlAttr(attrs, 't')) || 0;
      const duration = Number(readXmlAttr(attrs, 'd')) || 0;

      const words: SubtitleWord[] = [];
      const sRe = /<s\b([^>]*)>([\s\S]*?)<\/s>/gi;
      let s: RegExpExecArray | null;
      while ((s = sRe.exec(inner)) !== null) {
        const piece = decodeXmlEntities(s[2].replace(/<[^>]+>/g, ''));
        if (!piece.trim()) continue;
        const offset = Number(readXmlAttr(s[1], 't')) || 0;
        if (readXmlAttr(s[1], 't') !== null || readXmlAttr(s[1], 'ac') !== null) {
          looksLikeAsr = true;
        }
        words.push({ start: start + offset, text: piece });
      }

      const text = normalizeCaptionText(
        decodeXmlEntities(inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')),
      );
      if (!text) continue;
      events.push({
        start,
        end: start + duration,
        text,
        words: words.length > 1 ? words : undefined,
      });
    }
    return { format: 'srv3', events, looksLikeAsr };
  }

  const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let m: RegExpExecArray | null;
  while ((m = textRe.exec(body)) !== null) {
    const startSec = Number(readXmlAttr(m[1], 'start')) || 0;
    const durSec = Number(readXmlAttr(m[1], 'dur')) || 0;
    // 旧版 XML 文本里常有二次转义（&amp;#39; / &lt;b&gt;），解码后再剥一次标签
    const once = decodeXmlEntities(m[2].replace(/<[^>]+>/g, ''));
    const text = normalizeCaptionText(decodeXmlEntities(once.replace(/<[^>]+>/g, '')));
    if (!text) continue;
    events.push({
      start: Math.round(startSec * 1000),
      end: Math.round((startSec + durSec) * 1000),
      text,
    });
  }
  return { format: events.length > 0 ? 'xml' : 'unknown', events, looksLikeAsr };
}

/** 自动识别 json3 / xml 并解析 */
export function parseTimedText(body: string): ParsedTimedText {
  const trimmed = (body ?? '').trim();
  if (!trimmed) return { format: 'unknown', events: [], looksLikeAsr: false };
  if (trimmed.startsWith('{')) return parseJson3(trimmed);
  if (trimmed.startsWith('<')) return parseTimedTextXml(trimmed);
  return { format: 'unknown', events: [], looksLikeAsr: false };
}

export function normalizeCaptionText(text: string): string {
  return text
    .replace(/[​‎‏]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------------- ASR 碎片合并与断句 ---------------- */

const CJK_RE = /[぀-ヿ㐀-鿿가-힯]/;
const SENTENCE_END_RE = /[.!?。！？…]["'”’)\]]*$/;
const CLAUSE_END_RE = /[,;:，；：、]$/;

function isCjkText(text: string): boolean {
  let cjk = 0;
  let total = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    total++;
    if (CJK_RE.test(ch)) cjk++;
  }
  return total > 0 && cjk / total > 0.3;
}

function joinWords(words: string[], cjk: boolean): string {
  if (cjk) return normalizeCaptionText(words.join(''));
  // json3 ASR 的 seg 自带前导空格，直接拼接再规整；无空格的分片补空格
  let out = '';
  for (const w of words) {
    if (!out) {
      out = w;
      continue;
    }
    out += /^\s/.test(w) || /\s$/.test(out) ? w : ` ${w}`;
  }
  return normalizeCaptionText(out);
}

/**
 * 把字幕事件整理为适合阅读、适合翻译的字幕条：
 * - ASR：把逐词时间铺平后按句末标点 / 停顿 / 长度 / 时长重新断句
 * - 手动字幕：保持原条，只去重、修正重叠
 */
export function buildSubtitleCues(
  events: RawCaptionEvent[],
  options: { isAsr?: boolean; tuning?: Partial<typeof YOUTUBE_SUBTITLE_TUNING> } = {},
): SubtitleCue[] {
  const tuning = { ...YOUTUBE_SUBTITLE_TUNING, ...(options.tuning ?? {}) };
  const sorted = events
    .filter((e) => e.text)
    .slice()
    .sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return [];

  const hasWordTiming = sorted.some((e) => e.words && e.words.length > 0);
  const asr = options.isAsr ?? hasWordTiming;

  if (!asr) {
    return fixCueOverlaps(
      dedupeAdjacent(sorted.map((e) => ({ start: e.start, end: e.end, text: e.text }))),
    );
  }

  // 1. 铺平所有词（无逐词时间的事件按单词均分时长）
  const words: Array<SubtitleWord & { end: number }> = [];
  for (const ev of sorted) {
    if (ev.words && ev.words.length > 0) {
      for (let i = 0; i < ev.words.length; i++) {
        const w = ev.words[i];
        const next = ev.words[i + 1];
        words.push({ start: w.start, text: w.text, end: next ? next.start : ev.end });
      }
    } else {
      const parts = ev.text.split(/(\s+)/).filter((p) => p.trim());
      const step = parts.length > 0 ? Math.max(1, (ev.end - ev.start) / parts.length) : 0;
      parts.forEach((p, i) => {
        words.push({
          start: Math.round(ev.start + step * i),
          text: i === 0 ? p : ` ${p}`,
          end: Math.round(ev.start + step * (i + 1)),
        });
      });
    }
  }
  words.sort((a, b) => a.start - b.start);

  // ASR 事件的 dDurationMs 覆盖整行滚动时长，不代表词本身结束时间：
  // 按字符数估算单词发音时长，且不得越过下一个词的开始，这样词间停顿才可用于断句
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    const estimated = w.start + Math.min(900, 120 + w.text.trim().length * 70);
    let end = Math.min(w.end, estimated);
    if (next && next.start > w.start) end = Math.min(end, next.start);
    w.end = Math.max(end, w.start + 1);
  }

  const cjk = isCjkText(words.map((w) => w.text).join(''));
  const softMax = cjk ? tuning.cjkSoftMaxChars : tuning.softMaxChars;
  const hardMax = cjk ? tuning.cjkHardMaxChars : tuning.hardMaxChars;
  const minForPunct = cjk ? Math.min(6, tuning.minCharsForPunctBreak) : tuning.minCharsForPunctBreak;

  // 2. 逐词累积并断句
  const cues: SubtitleCue[] = [];
  let buf: typeof words = [];

  const flush = () => {
    if (buf.length === 0) return;
    const text = joinWords(
      buf.map((w) => w.text),
      cjk,
    );
    if (text) {
      cues.push({ start: buf[0].start, end: buf[buf.length - 1].end, text });
    }
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = words[i + 1];

    // 与上一词间隔过大：先断开
    if (buf.length > 0) {
      const prev = buf[buf.length - 1];
      if (word.start - prev.end >= tuning.pauseBreakMs * 2) {
        flush();
      }
    }

    // 加入当前词会超出硬上限：先把已有内容断开
    if (buf.length > 0) {
      const projected = joinWords(
        [...buf.map((w) => w.text), word.text],
        cjk,
      );
      if (projected.length > hardMax) flush();
    }

    buf.push(word);

    const text = joinWords(
      buf.map((w) => w.text),
      cjk,
    );
    const len = text.length;
    const duration = word.end - buf[0].start;
    const gapToNext = next ? next.start - word.end : Infinity;
    const trimmedWord = word.text.trim();

    let shouldBreak = false;
    if (!next) {
      shouldBreak = true;
    } else if (SENTENCE_END_RE.test(trimmedWord) && len >= minForPunct) {
      shouldBreak = true;
    } else if (len >= hardMax || duration >= tuning.maxCueDurationMs) {
      shouldBreak = true;
    } else if (gapToNext >= tuning.pauseBreakMs && len >= minForPunct) {
      shouldBreak = true;
    } else if (
      len >= softMax &&
      (CLAUSE_END_RE.test(trimmedWord) || gapToNext >= tuning.softPauseMs)
    ) {
      shouldBreak = true;
    }

    if (shouldBreak) flush();
  }
  flush();

  // 3. 结束时间不得越过下一条开始时间；过短的条目给最短显示时长
  return fixCueOverlaps(cues);
}

function dedupeAdjacent(cues: SubtitleCue[]): SubtitleCue[] {
  const out: SubtitleCue[] = [];
  for (const cue of cues) {
    const last = out[out.length - 1];
    if (last && last.text === cue.text && cue.start <= last.end + 50) {
      last.end = Math.max(last.end, cue.end);
      continue;
    }
    out.push({ ...cue });
  }
  return out;
}

function fixCueOverlaps(cues: SubtitleCue[]): SubtitleCue[] {
  const MIN_DISPLAY_MS = 800;
  /** 相邻两条间隔小于此值时直接衔接，避免字幕闪烁 */
  const BRIDGE_GAP_MS = 1200;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const next = cues[i + 1];
    if (cue.end <= cue.start) cue.end = cue.start + MIN_DISPLAY_MS;
    if (cue.end - cue.start < MIN_DISPLAY_MS) cue.end = cue.start + MIN_DISPLAY_MS;
    if (next && next.start > cue.end && next.start - cue.end < BRIDGE_GAP_MS) {
      cue.end = next.start;
    }
    if (next && cue.end > next.start) {
      cue.end = Math.max(cue.start + 1, next.start);
    }
  }
  return cues;
}

/* ---------------- 时间轴匹配 ---------------- */

/** 二分查找 timeMs 所在字幕条下标；不在任何条目内返回 -1 */
export function findCueIndexAt(cues: SubtitleCue[], timeMs: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (timeMs < cue.start) {
      hi = mid - 1;
    } else if (timeMs >= cue.end) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}

/** 返回 timeMs 之后（含当前）最近一条字幕的下标，用作预取起点 */
export function findAnchorIndex(cues: SubtitleCue[], timeMs: number): number {
  if (cues.length === 0) return -1;
  let lo = 0;
  let hi = cues.length;
  // 找第一个 end > timeMs 的条目
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].end <= timeMs) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, cues.length - 1);
}

/* ---------------- 滑动预取规划 ---------------- */

export interface SubtitleBatchPlan {
  indices: number[];
  contextBefore: number[];
  contextAfter: number[];
  /** 是否在当前播放点的前瞻窗口内（优先级高） */
  priority: boolean;
}

/**
 * 规划下一批要翻译的字幕：
 * 1. 先在 [anchor, anchor + lookahead * batchSize) 窗口内找第一段未翻译且未在途的连续条目
 * 2. 窗口内都已完成时，若允许全轨渐进缓存，则继续往后、再回头补前面
 */
export function planNextSubtitleBatch(params: {
  total: number;
  anchorIndex: number;
  isDone: (index: number) => boolean;
  isInflight: (index: number) => boolean;
  batchSize?: number;
  lookaheadBatches?: number;
  contextSize?: number;
  fullTrack?: boolean;
}): SubtitleBatchPlan | null {
  const {
    total,
    isDone,
    isInflight,
    batchSize = YOUTUBE_SUBTITLE_TUNING.batchSize,
    lookaheadBatches = YOUTUBE_SUBTITLE_TUNING.lookaheadBatches,
    contextSize = YOUTUBE_SUBTITLE_TUNING.contextSize,
    fullTrack = true,
  } = params;
  if (total <= 0) return null;
  const anchor = Math.min(Math.max(0, params.anchorIndex), total - 1);
  const pending = (i: number) => !isDone(i) && !isInflight(i);

  const collectFrom = (startIdx: number, limit: number): number[] => {
    const indices: number[] = [];
    for (let i = startIdx; i < limit && indices.length < batchSize; i++) {
      if (!pending(i)) {
        if (indices.length > 0) break;
        continue;
      }
      indices.push(i);
    }
    return indices;
  };

  const windowEnd = Math.min(total, anchor + Math.max(1, lookaheadBatches) * batchSize);
  let indices = collectFrom(anchor, windowEnd);
  let priority = indices.length > 0;

  if (indices.length === 0 && fullTrack) {
    indices = collectFrom(windowEnd, total);
    if (indices.length === 0) indices = collectFrom(0, anchor);
    priority = false;
  }
  if (indices.length === 0) return null;

  const first = indices[0];
  const last = indices[indices.length - 1];
  const contextBefore: number[] = [];
  for (let i = Math.max(0, first - contextSize); i < first; i++) contextBefore.push(i);
  const contextAfter: number[] = [];
  for (let i = last + 1; i < Math.min(total, last + 1 + contextSize); i++) contextAfter.push(i);

  return { indices, contextBefore, contextAfter, priority };
}

/* ---------------- 字幕译文缓存 ---------------- */

export function buildSubtitleCacheKey(params: {
  videoId: string;
  trackKey: string;
  targetLang: TargetLanguageCode;
  provider: ProviderId;
  model: string;
  cues: SubtitleCue[];
}): string {
  // 附带字幕内容指纹：同一轨道内容变化（如断句策略升级）时不会错位
  const fingerprint = hashString(params.cues.map((c) => c.text).join('\n'));
  return [
    params.videoId,
    params.trackKey,
    params.targetLang,
    params.provider,
    params.model.trim(),
    params.cues.length,
    fingerprint,
  ].join('|');
}

export interface SubtitleCacheBackend {
  load(): Promise<unknown>;
  save(data: SerializedSubtitleCache): Promise<void>;
}

export type SerializedSubtitleCache = Array<[string, { t: Record<string, string>; at: number }]>;

/**
 * 按「视频 + 源轨 + 目标语言 + 服务商/模型」缓存字幕译文，LRU 淘汰整条轨道。
 * 读写走可注入的 backend（扩展内为 chrome.storage.local），写入做防抖合并。
 */
export class SubtitleTranslationCache {
  private readonly tracks = new Map<string, { t: Record<string, string>; at: number }>();
  private readonly maxTracks: number;
  private readonly backend: SubtitleCacheBackend | null;
  private loadPromise: Promise<void> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly saveDelayMs: number;

  constructor(options: { backend?: SubtitleCacheBackend | null; maxTracks?: number; saveDelayMs?: number } = {}) {
    this.backend = options.backend ?? null;
    this.maxTracks = Math.max(1, options.maxTracks ?? YOUTUBE_SUBTITLE_TUNING.cacheMaxTracks);
    this.saveDelayMs = options.saveDelayMs ?? 800;
  }

  ensureLoaded(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        if (!this.backend) return;
        try {
          const raw = await this.backend.load();
          if (!Array.isArray(raw)) return;
          for (const item of raw) {
            if (!Array.isArray(item) || item.length !== 2) continue;
            const [key, rec] = item as [unknown, unknown];
            if (typeof key !== 'string' || !rec || typeof rec !== 'object') continue;
            const t = (rec as { t?: unknown }).t;
            if (!t || typeof t !== 'object') continue;
            const clean: Record<string, string> = {};
            for (const [k, v] of Object.entries(t as Record<string, unknown>)) {
              if (typeof v === 'string' && v) clean[k] = v;
            }
            const at = Number((rec as { at?: unknown }).at) || Date.now();
            this.tracks.set(key, { t: clean, at });
          }
          this.evict();
        } catch {
          // 缓存读取失败不影响字幕翻译，按空缓存处理
        }
      })();
    }
    return this.loadPromise;
  }

  /** 读取一条轨道的全部译文（下标 -> 译文），并刷新 LRU */
  getTrack(key: string): Map<number, string> {
    const rec = this.tracks.get(key);
    const out = new Map<number, string>();
    if (!rec) return out;
    this.tracks.delete(key);
    rec.at = Date.now();
    this.tracks.set(key, rec);
    for (const [k, v] of Object.entries(rec.t)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0) out.set(idx, v);
    }
    return out;
  }

  setMany(key: string, entries: Array<[number, string]>): void {
    if (entries.length === 0) return;
    let rec = this.tracks.get(key);
    if (rec) {
      this.tracks.delete(key);
    } else {
      rec = { t: {}, at: Date.now() };
    }
    for (const [idx, text] of entries) {
      if (text) rec.t[String(idx)] = text;
    }
    rec.at = Date.now();
    this.tracks.set(key, rec);
    this.evict();
    this.scheduleSave();
  }

  get size(): number {
    return this.tracks.size;
  }

  serialize(): SerializedSubtitleCache {
    return Array.from(this.tracks.entries()).map(([k, v]) => [k, { t: { ...v.t }, at: v.at }]);
  }

  async flush(): Promise<void> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.backend) return;
    try {
      await this.backend.save(this.serialize());
    } catch {
      // 持久化失败只影响下次加载速度
    }
  }

  private scheduleSave(): void {
    if (!this.backend) return;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, this.saveDelayMs);
  }

  private evict(): void {
    while (this.tracks.size > this.maxTracks) {
      const oldest = this.tracks.keys().next().value;
      if (oldest === undefined) break;
      this.tracks.delete(oldest);
    }
  }
}

/* ---------------- 字幕轨道选择 ---------------- */

export interface CaptionTrackMeta {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  name?: string;
  vssId?: string;
}

/**
 * 从播放器字幕轨列表选一条作为翻译源：
 * 优先非目标语言的人工字幕 → 非目标语言的 ASR → 任意第一条。
 */
export function pickCaptionTrack(
  tracks: CaptionTrackMeta[],
  targetLang: TargetLanguageCode,
): CaptionTrackMeta | null {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const targetBase = targetLang.split('-')[0].toLowerCase();
  const isTarget = (t: CaptionTrackMeta) =>
    t.languageCode.toLowerCase() === targetLang.toLowerCase() ||
    (targetBase !== 'zh' && t.languageCode.toLowerCase().split('-')[0] === targetBase);

  const manual = tracks.filter((t) => t.kind !== 'asr' && !isTarget(t));
  if (manual.length > 0) return manual[0];
  const asr = tracks.filter((t) => t.kind === 'asr' && !isTarget(t));
  if (asr.length > 0) return asr[0];
  return tracks[0];
}

/* ---------------- 字幕译文配色 ---------------- */

/** 译文颜色为空时，按整页译文主题复用配色（叠加层与设置页预览共用） */
export const THEME_SUBTITLE_COLORS: Record<TranslationTheme, string> = {
  'left-border': '#a5b4fc',
  underline: '#93c5fd',
  weakened: '#e2e8f0',
  highlight: '#fde68a',
  paper: '#f1f5f9',
  mask: '#c4b5fd',
  minimal: '#ffffff',
};

export function resolveSubtitleColor(color: string, theme: TranslationTheme): string {
  return color || THEME_SUBTITLE_COLORS[theme] || '#ffe08a';
}
