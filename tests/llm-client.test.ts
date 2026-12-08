import { describe, expect, it, vi } from 'vitest';
import {
  buildProviderRequest,
  consumeSSEStream,
  extractNonStreamingText,
  extractSSEDelta,
  LuminaError,
  SSEStreamParser,
  testConnection,
  translateBatch,
  translateText,
} from '../src/shared/llm-client';
import { createDefaultSettings, sanitizeSettings } from '../src/shared/storage';

function makeStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('buildProviderRequest & extractNonStreamingText', () => {
  it('builds OpenAI /chat/completions request with Bearer auth', () => {
    const settings = sanitizeSettings({
      ...createDefaultSettings(),
      provider: 'openai',
      apiKey: 'sk-test-123',
      model: 'gpt-4o-mini',
      temperature: 0.3,
    });

    const req = buildProviderRequest(
      settings,
      { system: 'You are a translator.', user: 'Hello world' },
      true,
    );

    expect(req.protocol).toBe('openai');
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer sk-test-123');
    expect(req.body).toMatchObject({
      model: 'gpt-4o-mini',
      temperature: 0.3,
      stream: true,
      messages: [
        { role: 'system', content: 'You are a translator.' },
        { role: 'user', content: 'Hello world' },
      ],
    });
  });

  it('builds Anthropic Messages API request with x-api-key and version headers', () => {
    const settings = sanitizeSettings({
      ...createDefaultSettings(),
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-ant-999',
      model: 'claude-3-5-haiku-latest',
    });

    const req = buildProviderRequest(
      settings,
      { system: 'Translate cleanly.', user: 'Good morning' },
      false,
    );

    expect(req.protocol).toBe('anthropic');
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.headers['x-api-key']).toBe('sk-ant-999');
    expect(req.headers['anthropic-version']).toBe('2023-06-01');
    expect(req.body).toMatchObject({
      model: 'claude-3-5-haiku-latest',
      system: 'Translate cleanly.',
      messages: [{ role: 'user', content: 'Good morning' }],
      stream: false,
    });
  });

  it('builds Gemini streamGenerateContent and generateContent URLs properly', () => {
    const settings = sanitizeSettings({
      ...createDefaultSettings(),
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'AIza-secret',
      model: 'gemini-2.0-flash',
    });

    const streamReq = buildProviderRequest(
      settings,
      { system: 'Sys prompt', user: 'Hi' },
      true,
    );
    expect(streamReq.protocol).toBe('gemini');
    expect(streamReq.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=AIza-secret',
    );
    expect(streamReq.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Sys prompt' }] },
      contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
    });

    const nonStreamReq = buildProviderRequest(
      settings,
      { system: 'Sys prompt', user: 'Hi' },
      false,
    );
    expect(nonStreamReq.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=AIza-secret',
    );
  });

  it('extracts non-streaming text for OpenAI, Anthropic, and Gemini payloads', () => {
    expect(
      extractNonStreamingText('openai', {
        choices: [{ message: { content: '  你好世界  ' } }],
      }),
    ).toBe('你好世界');

    expect(
      extractNonStreamingText('anthropic', {
        content: [
          { type: 'text', text: '早上' },
          { type: 'text', text: '好！' },
        ],
      }),
    ).toBe('早上好！');

    expect(
      extractNonStreamingText('gemini', {
        candidates: [
          {
            content: {
              parts: [{ text: '欢迎使用 ' }, { text: 'Lumina' }],
            },
          },
        ],
      }),
    ).toBe('欢迎使用 Lumina');
  });
});

describe('SSE chunk parser & provider SSE delta extraction', () => {
  it('handles partial chunks, CRLF line endings, multi-event chunks, and [DONE]', async () => {
    const stream = makeStream([
      'data: {"choices":[{"delta":{"con',
      'tent":"你好"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"，"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"世界"}}]}\n\ndata: [DONE]\n\n',
    ]);

    const deltas: string[] = [];
    const result = await consumeSSEStream(stream, 'openai', (delta) => {
      deltas.push(delta);
    });

    expect(deltas).toEqual(['你好', '，', '世界']);
    expect(result).toBe('你好，世界');
  });

  it('parses Anthropic content_block_delta and message_stop events', async () => {
    const stream = makeStream([
      'event: message_start\ndata: {"type":"message_start"}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"沉浸式"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"双语翻译"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ]);

    const deltas: string[] = [];
    const result = await consumeSSEStream(stream, 'anthropic', (d) =>
      deltas.push(d),
    );

    expect(deltas).toEqual(['沉浸式', '双语翻译']);
    expect(result).toBe('沉浸式双语翻译');
  });

  it('parses Gemini SSE delta events', async () => {
    const stream = makeStream([
      'data: {"candidates":[{"content":{"parts":[{"text":"优雅的"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"翻译体验"}]}}]}\n\n',
    ]);

    const deltas: string[] = [];
    const result = await consumeSSEStream(stream, 'gemini', (d) =>
      deltas.push(d),
    );

    expect(deltas).toEqual(['优雅的', '翻译体验']);
    expect(result).toBe('优雅的翻译体验');
  });

  it('flushes trailing SSE event without terminating double newline', () => {
    const parser = new SSEStreamParser();
    expect(parser.push('data: {"choices":[{"delta":{"content":"尾块"}}]}')).toEqual(
      [],
    );
    const flushed = parser.flush();
    expect(flushed).toHaveLength(1);
    expect(extractSSEDelta('openai', flushed[0])).toEqual({
      delta: '尾块',
      done: false,
    });
  });
});

describe('translateText, translateBatch fallback, and Chinese error messages', () => {
  const baseSettings = sanitizeSettings({
    ...createDefaultSettings(),
    provider: 'openai',
    apiKey: 'sk-live',
    model: 'gpt-4o-mini',
  });

  it('automatically falls back to single-item calls when batch response mismatches', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      // 1st call: batch returns malformed output (missing segment 1)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '<seg id="0">仅有一段</seg>' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      // 2nd call: fallback item 0
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '第一段译文' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      // 3rd call: fallback item 1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '第二段译文' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const res = await translateBatch(
      baseSettings,
      ['First paragraph.', 'Second paragraph.'],
      { targetLang: 'zh-CN' },
      mockFetch,
    );

    expect(res.usedFallback).toBe(true);
    expect(res.translations).toEqual(['第一段译文', '第二段译文']);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('maps HTTP 401 and 429 to clear Chinese LuminaError messages', async () => {
    const fetch401 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect(
      translateText(baseSettings, { text: 'Hello' }, fetch401),
    ).rejects.toMatchObject({
      name: 'LuminaError',
      code: 'UNAUTHORIZED',
      message: expect.stringContaining('HTTP 401'),
    });

    const fetch429 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      }),
    );

    try {
      await translateText(baseSettings, { text: 'Hello' }, fetch429);
      expect.unreachable('should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(LuminaError);
      expect((err as LuminaError).code).toBe('RATE_LIMITED');
      expect((err as LuminaError).message).toContain('HTTP 429');
    }
  });

  it('reports latency and preview on testConnection', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '你好，Lumina 已就绪。' } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const res = await testConnection(baseSettings, okFetch);
    expect(res.ok).toBe(true);
    expect(res.latencyMs).toBeGreaterThanOrEqual(1);
    expect(res.preview).toBe('你好，Lumina 已就绪。');
  });
});
