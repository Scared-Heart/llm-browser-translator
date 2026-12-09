import { describe, expect, it, vi } from 'vitest';
import {
  buildSubtitleCacheKey,
  buildSubtitleCues,
  decodeXmlEntities,
  extractVideoId,
  findAnchorIndex,
  findCueIndexAt,
  parseJson3,
  parseTimedText,
  parseTimedTextUrl,
  parseTimedTextXml,
  pickCaptionTrack,
  planNextSubtitleBatch,
  resolveSubtitleColor,
  SubtitleTranslationCache,
  type SerializedSubtitleCache,
  type SubtitleCue,
} from '../src/shared/youtube-subtitles';

/** 构造一段 json3 ASR：每个事件一行，逐词带 tOffsetMs，中间夹 aAppend 换行事件 */
function makeAsrJson3(lines: Array<{ start: number; words: Array<[number, string]> }>): string {
  const events: unknown[] = [{ tStartMs: 0, dDurationMs: 999999, id: 1, wpWinPosId: 1, wsWinStyleId: 1 }];
  for (const line of lines) {
    events.push({
      tStartMs: line.start,
      dDurationMs: 4000,
      wWinId: 1,
      segs: line.words.map(([offset, text], i) => ({
        utf8: i === 0 ? text : ` ${text}`,
        tOffsetMs: offset,
        acAsrConf: 0,
      })),
    });
    events.push({ tStartMs: line.start + 2000, dDurationMs: 10, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] });
  }
  return JSON.stringify({ wireMagic: 'pb3', events });
}

describe('YouTube URL 与轨道解析', () => {
  it('extractVideoId 支持 watch / shorts / embed 及非法输入', () => {
    expect(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s')).toBe('dQw4w9WgXcQ');
    expect(extractVideoId('https://www.youtube.com/shorts/abcDEF12345')).toBe('abcDEF12345');
    expect(extractVideoId('https://www.youtube.com/embed/abcDEF12345?start=3')).toBe('abcDEF12345');
    expect(extractVideoId('https://www.youtube.com/feed/subscriptions')).toBe('');
    expect(extractVideoId('https://www.youtube.com/watch?v=<script>')).toBe('');
    expect(extractVideoId('')).toBe('');
  });

  it('parseTimedTextUrl 生成稳定的 trackKey 并识别 ASR / tlang', () => {
    const asr = parseTimedTextUrl('https://www.youtube.com/api/timedtext?v=vid123456&lang=en&kind=asr&fmt=json3');
    expect(asr).toMatchObject({ videoId: 'vid123456', lang: 'en', isAsr: true, trackKey: 'en:asr' });
    const tl = parseTimedTextUrl('/api/timedtext?v=vid123456&lang=ja&tlang=zh-Hans');
    expect(tl?.trackKey).toBe('ja>zh-Hans');
    expect(parseTimedTextUrl('https://www.youtube.com/watch?v=x')).toBeNull();
  });

  it('pickCaptionTrack 优先非目标语言人工字幕，其次 ASR', () => {
    const tracks = [
      { baseUrl: 'u1', languageCode: 'zh-CN' },
      { baseUrl: 'u2', languageCode: 'en', kind: 'asr' },
      { baseUrl: 'u3', languageCode: 'en' },
    ];
    expect(pickCaptionTrack(tracks, 'zh-CN')?.baseUrl).toBe('u3');
    expect(pickCaptionTrack(tracks.slice(0, 2), 'zh-CN')?.baseUrl).toBe('u2');
    expect(pickCaptionTrack([{ baseUrl: 'only', languageCode: 'zh-CN' }], 'zh-CN')?.baseUrl).toBe('only');
    expect(pickCaptionTrack([], 'zh-CN')).toBeNull();
  });
});

describe('timedtext 解析', () => {
  it('parseJson3 解析人工字幕，跳过空事件并规整空白', () => {
    const body = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 100 },
        { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Hello\nworld' }] },
        { tStartMs: 3500, dDurationMs: 1500, segs: [{ utf8: '  ' }] },
        { tStartMs: 5000, dDurationMs: 2500, segs: [{ utf8: 'Second ' }, { utf8: 'line.' }] },
      ],
    });
    const parsed = parseJson3(body);
    expect(parsed.format).toBe('json3');
    expect(parsed.looksLikeAsr).toBe(false);
    expect(parsed.events).toEqual([
      { start: 1000, end: 3000, text: 'Hello world', words: undefined },
      { start: 5000, end: 7500, text: 'Second line.', words: [{ start: 5000, text: 'Second ' }, { start: 5000, text: 'line.' }] },
    ]);
  });

  it('parseJson3 识别 ASR 逐词时间并跳过 aAppend 换行事件', () => {
    const body = makeAsrJson3([{ start: 1000, words: [[0, 'hello'], [400, 'there'], [800, 'friends']] }]);
    const parsed = parseJson3(body);
    expect(parsed.looksLikeAsr).toBe(true);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].words?.map((w) => w.start)).toEqual([1000, 1400, 1800]);
    expect(parsed.events[0].text).toBe('hello there friends');
  });

  it('parseJson3 对非法 JSON 返回空结果而不是抛错', () => {
    expect(parseJson3('{oops').events).toEqual([]);
  });

  it('parseTimedTextXml 解析 srv3（毫秒 + <s> 逐词）', () => {
    const xml = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
      <p t="1200" d="2300" w="1"><s ac="0">we&#39;re</s><s t="300" ac="0"> going</s><s t="700"> home</s></p>
      <p t="3500" d="10" w="1" a="1">\n</p>
      <p t="4000" d="1500">Tom &amp; Jerry</p>
    </body></timedtext>`;
    const parsed = parseTimedTextXml(xml);
    expect(parsed.format).toBe('srv3');
    expect(parsed.looksLikeAsr).toBe(true);
    expect(parsed.events.map((e) => [e.start, e.end, e.text])).toEqual([
      [1200, 3500, "we're going home"],
      [4000, 5500, 'Tom & Jerry'],
    ]);
    expect(parsed.events[0].words?.map((w) => w.start)).toEqual([1200, 1500, 1900]);
  });

  it('parseTimedTextXml 解析旧版 <text start dur>（秒）并处理二次转义', () => {
    const xml = `<transcript><text start="0.5" dur="1.25">It&amp;#39;s fine</text><text start="2" dur="3">&lt;b&gt;bold&lt;/b&gt; move</text></transcript>`;
    const parsed = parseTimedText(xml);
    expect(parsed.format).toBe('xml');
    expect(parsed.events).toEqual([
      { start: 500, end: 1750, text: "It's fine" },
      { start: 2000, end: 5000, text: 'bold move' },
    ]);
  });

  it('decodeXmlEntities 处理十进制 / 十六进制 / 命名实体', () => {
    expect(decodeXmlEntities('&#20320;&#x597D; &quot;ok&quot; &unknown;')).toBe('你好 "ok" &unknown;');
  });

  it('parseTimedText 自动识别格式，空串返回 unknown', () => {
    expect(parseTimedText('').format).toBe('unknown');
    expect(parseTimedText('plain text').format).toBe('unknown');
    expect(parseTimedText('{"events":[]}').format).toBe('json3');
  });
});

describe('ASR 碎片合并与断句', () => {
  it('按句末标点合并跨行碎片，时间轴取首词开始', () => {
    const body = makeAsrJson3([
      { start: 1000, words: [[0, 'So'], [250, 'today'], [500, 'we'], [700, 'are'], [900, 'going']] },
      { start: 2200, words: [[0, 'to'], [200, 'talk'], [450, 'about'], [700, 'transformers.']] },
      { start: 3400, words: [[0, 'They'], [250, 'changed'], [550, 'everything.']] },
    ]);
    const parsed = parseJson3(body);
    const cues = buildSubtitleCues(parsed.events, { isAsr: true });
    expect(cues.map((c) => c.text)).toEqual([
      'So today we are going to talk about transformers.',
      'They changed everything.',
    ]);
    expect(cues[0].start).toBe(1000);
    expect(cues[1].start).toBe(3400);
    // 前一条结束不晚于下一条开始
    expect(cues[0].end).toBeLessThanOrEqual(cues[1].start);
  });

  it('无标点 ASR 按长度上限与停顿断句，每条不超过硬上限', () => {
    const words: Array<[number, string]> = [];
    const vocab = 'this is a very long stream of automatically generated words without any punctuation at all'.split(' ');
    for (let i = 0; i < 60; i++) words.push([i * 220, vocab[i % vocab.length]]);
    const cues = buildSubtitleCues(parseJson3(makeAsrJson3([{ start: 0, words }])).events, { isAsr: true });
    expect(cues.length).toBeGreaterThan(2);
    for (const cue of cues) {
      expect(cue.text.length).toBeLessThanOrEqual(110);
      expect(cue.end - cue.start).toBeLessThanOrEqual(7500);
    }
    // 词不丢失
    expect(cues.map((c) => c.text).join(' ').split(' ')).toHaveLength(60);
  });

  it('长停顿处断开，即使没有标点', () => {
    const body = makeAsrJson3([
      { start: 0, words: [[0, 'first'], [300, 'part'], [600, 'of'], [900, 'speech'], [1200, 'here']] },
      { start: 5000, words: [[0, 'after'], [300, 'a'], [600, 'long'], [900, 'pause']] },
    ]);
    const cues = buildSubtitleCues(parseJson3(body).events, { isAsr: true });
    expect(cues.map((c) => c.text)).toEqual(['first part of speech here', 'after a long pause']);
  });

  it('CJK ASR 不插入多余空格并使用更短的字数上限', () => {
    const chars = '今天我们来聊一聊大语言模型是怎么一步一步生成文字的然后再看看它的局限性和未来发展方向'.split('');
    const words: Array<[number, string]> = chars.map((ch, i) => [i * 180, ch]);
    const body = JSON.stringify({
      events: [{ tStartMs: 0, dDurationMs: 9000, segs: words.map(([o, t]) => ({ utf8: t, tOffsetMs: o })) }],
    });
    const cues = buildSubtitleCues(parseJson3(body).events, { isAsr: true });
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) {
      expect(cue.text).not.toMatch(/\s/);
      expect(cue.text.length).toBeLessThanOrEqual(34);
    }
    expect(cues.map((c) => c.text).join('')).toBe(chars.join(''));
  });

  it('人工字幕保持原条目，只合并相邻重复并修正重叠', () => {
    const cues = buildSubtitleCues(
      [
        { start: 0, end: 3000, text: 'Line one' },
        { start: 2500, end: 4000, text: 'Line two' },
        { start: 4000, end: 4500, text: 'Line two' },
        { start: 9000, end: 9100, text: 'Short' },
      ],
      { isAsr: false },
    );
    expect(cues.map((c) => c.text)).toEqual(['Line one', 'Line two', 'Short']);
    expect(cues[0].end).toBe(2500);
    expect(cues[1].end).toBe(4500);
    // 过短条目补足最短显示时长
    expect(cues[2].end - cues[2].start).toBeGreaterThanOrEqual(800);
  });
});

describe('时间轴匹配与预取窗口', () => {
  const cues: SubtitleCue[] = Array.from({ length: 50 }, (_, i) => ({
    start: i * 2000,
    end: i * 2000 + 1500,
    text: `cue ${i}`,
  }));

  it('findCueIndexAt 命中区间、落在空隙返回 -1', () => {
    expect(findCueIndexAt(cues, 0)).toBe(0);
    expect(findCueIndexAt(cues, 1499)).toBe(0);
    expect(findCueIndexAt(cues, 1500)).toBe(-1);
    expect(findCueIndexAt(cues, 2000)).toBe(1);
    expect(findCueIndexAt(cues, 99_000)).toBe(49);
    expect(findCueIndexAt(cues, 200_000)).toBe(-1);
    expect(findCueIndexAt([], 10)).toBe(-1);
  });

  it('findAnchorIndex 返回当前或下一条字幕', () => {
    expect(findAnchorIndex(cues, 0)).toBe(0);
    expect(findAnchorIndex(cues, 1700)).toBe(1);
    expect(findAnchorIndex(cues, 41_000)).toBe(20);
    expect(findAnchorIndex(cues, 999_999)).toBe(49);
    expect(findAnchorIndex([], 0)).toBe(-1);
  });

  it('优先翻译当前播放点之后的批次，并带前后语境', () => {
    const plan = planNextSubtitleBatch({
      total: 50,
      anchorIndex: 20,
      isDone: () => false,
      isInflight: () => false,
      batchSize: 5,
      contextSize: 2,
    });
    expect(plan).toEqual({
      indices: [20, 21, 22, 23, 24],
      contextBefore: [18, 19],
      contextAfter: [25, 26],
      priority: true,
    });
  });

  it('跳过已完成与在途条目，批次保持连续', () => {
    const done = new Set([20, 21]);
    const inflight = new Set([22, 23, 24, 27]);
    const plan = planNextSubtitleBatch({
      total: 50,
      anchorIndex: 20,
      isDone: (i) => done.has(i),
      isInflight: (i) => inflight.has(i),
      batchSize: 5,
    });
    expect(plan?.indices).toEqual([25, 26]);
    expect(plan?.priority).toBe(true);
  });

  it('前瞻窗口完成后继续全轨渐进缓存，最后回头补前面', () => {
    const doneUpTo = (lo: number, hi: number) => (i: number) => i >= lo && i < hi;
    const ahead = planNextSubtitleBatch({
      total: 50,
      anchorIndex: 10,
      isDone: doneUpTo(10, 25),
      isInflight: () => false,
      batchSize: 5,
      lookaheadBatches: 3,
    });
    expect(ahead?.indices).toEqual([25, 26, 27, 28, 29]);
    expect(ahead?.priority).toBe(false);

    const wrap = planNextSubtitleBatch({
      total: 50,
      anchorIndex: 10,
      isDone: doneUpTo(10, 50),
      isInflight: () => false,
      batchSize: 5,
    });
    expect(wrap?.indices).toEqual([0, 1, 2, 3, 4]);

    const off = planNextSubtitleBatch({
      total: 50,
      anchorIndex: 10,
      isDone: doneUpTo(10, 25),
      isInflight: () => false,
      batchSize: 5,
      fullTrack: false,
    });
    expect(off).toBeNull();

    expect(
      planNextSubtitleBatch({ total: 50, anchorIndex: 3, isDone: () => true, isInflight: () => false }),
    ).toBeNull();
    expect(planNextSubtitleBatch({ total: 0, anchorIndex: 0, isDone: () => false, isInflight: () => false })).toBeNull();
  });
});

describe('字幕译文缓存', () => {
  const cues: SubtitleCue[] = [
    { start: 0, end: 1000, text: 'Hello' },
    { start: 1000, end: 2000, text: 'World' },
  ];

  it('缓存键区分视频、源轨、目标语言、服务商与模型', () => {
    const base = { videoId: 'v1', trackKey: 'en', targetLang: 'zh-CN' as const, provider: 'openai' as const, model: 'gpt-4o-mini', cues };
    const key = buildSubtitleCacheKey(base);
    expect(buildSubtitleCacheKey({ ...base })).toBe(key);
    expect(buildSubtitleCacheKey({ ...base, videoId: 'v2' })).not.toBe(key);
    expect(buildSubtitleCacheKey({ ...base, trackKey: 'en:asr' })).not.toBe(key);
    expect(buildSubtitleCacheKey({ ...base, targetLang: 'ja' })).not.toBe(key);
    expect(buildSubtitleCacheKey({ ...base, provider: 'deepseek' })).not.toBe(key);
    expect(buildSubtitleCacheKey({ ...base, model: 'gpt-4o' })).not.toBe(key);
    expect(buildSubtitleCacheKey({ ...base, cues: [{ ...cues[0], text: 'Hi' }, cues[1]] })).not.toBe(key);
  });

  it('按轨道读写、LRU 淘汰最久未用的轨道', () => {
    const cache = new SubtitleTranslationCache({ maxTracks: 2 });
    cache.setMany('a', [[0, '甲'], [1, '乙']]);
    cache.setMany('b', [[0, 'B']]);
    expect(cache.getTrack('a').get(1)).toBe('乙'); // 刷新 a
    cache.setMany('c', [[0, 'C']]);
    expect(cache.size).toBe(2);
    expect(cache.getTrack('b').size).toBe(0);
    expect(cache.getTrack('a').get(0)).toBe('甲');
    expect(cache.getTrack('c').get(0)).toBe('C');
  });

  it('通过 backend 防抖持久化，并能从持久化数据恢复（过滤脏数据）', async () => {
    vi.useFakeTimers();
    let stored: SerializedSubtitleCache | null = null;
    const backend = {
      load: vi.fn(async () => stored as unknown),
      save: vi.fn(async (data: SerializedSubtitleCache) => {
        stored = data;
      }),
    };
    const cache = new SubtitleTranslationCache({ backend, saveDelayMs: 100 });
    await cache.ensureLoaded();
    cache.setMany('track', [[0, '你好']]);
    cache.setMany('track', [[1, '世界'], [2, '']]);
    expect(backend.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120);
    expect(backend.save).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    stored = [...(stored ?? []), ['bad' as string, { t: 'x' } as never], ['junk', { t: { 0: 1, 1: 'ok' } } as never]];
    const restored = new SubtitleTranslationCache({ backend });
    await restored.ensureLoaded();
    expect(Array.from(restored.getTrack('track').entries())).toEqual([
      [0, '你好'],
      [1, '世界'],
    ]);
    expect(Array.from(restored.getTrack('junk').entries())).toEqual([[1, 'ok']]);
    expect(restored.getTrack('bad').size).toBe(0);
  });

  it('resolveSubtitleColor 为空时复用主题配色', () => {
    expect(resolveSubtitleColor('#123456', 'highlight')).toBe('#123456');
    expect(resolveSubtitleColor('', 'highlight')).toBe('#fde68a');
  });
});
