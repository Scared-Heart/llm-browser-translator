import { describe, expect, it, vi } from 'vitest';
import { translateSubtitleBatch } from '../src/shared/llm-client';
import {
  buildSubtitleBatchPrompt,
  parseSubtitleBatchResponse,
} from '../src/shared/prompts';
import { createDefaultSettings, sanitizeSettings } from '../src/shared/storage';

function jsonResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('buildSubtitleBatchPrompt', () => {
  it('输出带编号的 JSON 负载，语境与待译行分离，并注入标题和术语表', () => {
    const prompt = buildSubtitleBatchPrompt({
      lines: ['so we are going', 'to talk about attention'],
      contextBefore: ['welcome back everyone'],
      contextAfter: ['which is the core idea'],
      targetLang: 'zh-CN',
      glossary: 'attention => 注意力机制',
      videoTitle: '  Transformers   Explained  ',
    });
    expect(prompt.system).toContain('subtitle translator');
    expect(prompt.system).toContain('简体中文');
    expect(prompt.system).toContain('{"translations":[{"id":1');
    expect(prompt.system).toContain('Video title (for topic and terminology only; do not translate): Transformers Explained');
    expect(prompt.system).toContain('"attention" => "注意力机制"');

    const payload = JSON.parse(prompt.user);
    expect(payload.lines).toEqual([
      { id: 1, text: 'so we are going' },
      { id: 2, text: 'to talk about attention' },
    ]);
    expect(payload.context_before).toEqual(['welcome back everyone']);
    expect(payload.context_after).toEqual(['which is the core idea']);
  });

  it('没有语境时输出空数组，不输出标题行', () => {
    const prompt = buildSubtitleBatchPrompt({ lines: ['hi'], targetLang: 'ja' });
    expect(prompt.system).not.toContain('Video title');
    expect(JSON.parse(prompt.user).context_before).toEqual([]);
  });
});

describe('parseSubtitleBatchResponse 容错解析', () => {
  it('标准 {"translations":[{id,text}]} 按 id 对齐（顺序打乱也可）', () => {
    const raw = '{"translations":[{"id":2,"text":"第二句"},{"id":1,"text":"第一句"}]}';
    expect(parseSubtitleBatchResponse(raw, 2)).toEqual(['第一句', '第二句']);
  });

  it('兼容 ```json 围栏与前后多余文字', () => {
    const raw = 'Here you go:\n```json\n{"translations":[{"id":1,"text":"你好"},{"id":2,"text":"世界"}]}\n```\nDone.';
    expect(parseSubtitleBatchResponse(raw, 2)).toEqual(['你好', '世界']);
  });

  it('兼容纯字符串数组与 {"1": "..."} 映射', () => {
    expect(parseSubtitleBatchResponse('["一","二","三"]', 3)).toEqual(['一', '二', '三']);
    expect(parseSubtitleBatchResponse('{"1":"一","2":"二"}', 2)).toEqual(['一', '二']);
    expect(parseSubtitleBatchResponse('[{"id":1,"translation":"一"},{"id":2,"translation":"二"}]', 2)).toEqual(['一', '二']);
  });

  it('兼容模型退化为编号行输出', () => {
    const raw = '1. 第一句\n2) 第二句\n[3] 第三句';
    expect(parseSubtitleBatchResponse(raw, 3)).toEqual(['第一句', '第二句', '第三句']);
  });

  it('部分缺失时对应位置为 null，越界 id 与重复 id 被忽略', () => {
    const raw = '{"translations":[{"id":1,"text":"一"},{"id":1,"text":"重复"},{"id":3,"text":"三"},{"id":9,"text":"越界"}]}';
    expect(parseSubtitleBatchResponse(raw, 4)).toEqual(['一', null, '三', null]);
  });

  it('有效条目不足一半或完全无法解析时返回 null', () => {
    expect(parseSubtitleBatchResponse('{"translations":[{"id":1,"text":"一"}]}', 4)).toBeNull();
    expect(parseSubtitleBatchResponse('I cannot translate this.', 2)).toBeNull();
    expect(parseSubtitleBatchResponse('', 2)).toBeNull();
    expect(parseSubtitleBatchResponse('anything', 0)).toEqual([]);
  });
});

describe('translateSubtitleBatch', () => {
  const settings = sanitizeSettings({
    ...createDefaultSettings(),
    provider: 'openai',
    apiKey: 'sk-test',
    model: 'gpt-4o-mini',
  });

  it('一次请求完成整批，并把语境放进用户消息', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse('{"translations":[{"id":1,"text":"一"},{"id":2,"text":"二"}]}'));
    const res = await translateSubtitleBatch(
      settings,
      { lines: ['one', 'two'], contextBefore: ['zero'], videoTitle: 'Numbers' },
      mockFetch,
    );
    expect(res).toEqual({ translations: ['一', '二'], usedFallback: false });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
    expect(body.stream).toBe(false);
    expect(JSON.parse(body.messages[1].content).context_before).toEqual(['zero']);
  });

  it('部分缺失时只补翻缺失行', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse('{"translations":[{"id":1,"text":"一"},{"id":3,"text":"三"}]}'),
      )
      .mockResolvedValueOnce(jsonResponse('二'));
    const res = await translateSubtitleBatch(settings, { lines: ['one', 'two', 'three'] }, mockFetch);
    expect(res.translations).toEqual(['一', '二', '三']);
    expect(res.usedFallback).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('整批无法解析时回退到 <seg> 批量通道', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse('Sorry, something went wrong.'))
      .mockResolvedValueOnce(jsonResponse('<seg id="0">一</seg>\n<seg id="1">二</seg>'));
    const res = await translateSubtitleBatch(settings, { lines: ['one', 'two'] }, mockFetch);
    expect(res).toEqual({ translations: ['一', '二'], usedFallback: true });
    const fallbackBody = JSON.parse(String(mockFetch.mock.calls[1][1]?.body));
    expect(fallbackBody.messages[1].content).toContain('<seg id="0">one</seg>');
  });

  it('空输入不发请求', async () => {
    const mockFetch = vi.fn<typeof fetch>();
    expect(await translateSubtitleBatch(settings, { lines: [] }, mockFetch)).toEqual({ translations: [] });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
