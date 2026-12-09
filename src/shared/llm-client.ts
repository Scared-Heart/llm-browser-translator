import {
  buildBatchPrompt,
  buildSinglePrompt,
  buildSubtitleBatchPrompt,
  parseBatchResponse,
  parseSubtitleBatchResponse,
  type PromptPair,
} from './prompts';
import { getProviderPreset } from './providers';
import type {
  ApiProtocol,
  BatchTranslateResult,
  ConnectionTestResult,
  ExtensionSettings,
  TargetLanguageCode,
  TranslateRequestOptions,
  TranslateResult,
  TranslationStyle,
} from './types';

export type LuminaErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_CONFIG'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'INVALID_RESPONSE';

export class LuminaError extends Error {
  readonly code: LuminaErrorCode;
  readonly status?: number;

  constructor(message: string, code: LuminaErrorCode, status?: number) {
    super(message);
    this.name = 'LuminaError';
    this.code = code;
    this.status = status;
  }
}

export interface ProviderHttpRequest {
  protocol: ApiProtocol;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface SSEEvent {
  event?: string;
  data: string;
}

const DEFAULT_TIMEOUT_MS = 45_000;

function trimTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function validateProviderConfig(settings: ExtensionSettings): void {
  const preset = getProviderPreset(settings.provider);
  if (!settings.baseUrl.trim()) {
    throw new LuminaError(
      '尚未配置 API Base URL，请在设置页中填写后再试。',
      'INVALID_CONFIG',
    );
  }
  if (!settings.model.trim()) {
    throw new LuminaError(
      '尚未配置模型名称，请在设置页中填写后再试。',
      'INVALID_CONFIG',
    );
  }
  if (preset.requiresApiKey && !settings.apiKey.trim()) {
    throw new LuminaError(
      `当前服务商（${preset.name}）尚未配置 API Key，请点击「打开设置」进行配置。`,
      'MISSING_API_KEY',
    );
  }
}

export function buildProviderRequest(
  settings: ExtensionSettings,
  prompt: PromptPair,
  stream: boolean,
): ProviderHttpRequest {
  const preset = getProviderPreset(settings.provider);
  const protocol = preset.protocol;
  const base = trimTrailingSlash(settings.baseUrl || preset.defaultBaseUrl);
  const model = settings.model.trim() || preset.defaultModel;
  const apiKey = settings.apiKey.trim();

  if (protocol === 'anthropic') {
    const endpoint = base.endsWith('/messages') ? base : `${base}/messages`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    const body: Record<string, unknown> = {
      model,
      max_tokens: 4096,
      temperature: settings.temperature,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
      stream,
    };
    return { protocol, url: endpoint, headers, body };
  }

  if (protocol === 'gemini') {
    const modelPath = model.startsWith('models/') ? model : `models/${model}`;
    const action = stream
      ? 'streamGenerateContent?alt=sse'
      : 'generateContent';
    const separator = action.includes('?') ? '&' : '?';
    const url = `${base}/${modelPath}:${action}${separator}key=${encodeURIComponent(apiKey)}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: prompt.system }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt.user }],
        },
      ],
      generationConfig: {
        temperature: settings.temperature,
      },
    };
    return { protocol, url, headers, body };
  }

  // OpenAI-compatible (OpenAI, DeepSeek, Ollama, Custom)
  const endpoint = base.endsWith('/chat/completions')
    ? base
    : `${base}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  const body: Record<string, unknown> = {
    model,
    temperature: settings.temperature,
    stream,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
  };
  return { protocol: 'openai', url: endpoint, headers, body };
}

export function extractNonStreamingText(
  protocol: ApiProtocol,
  payload: unknown,
): string {
  if (!payload || typeof payload !== 'object') {
    throw new LuminaError('模型返回了无法解析的空响应。', 'INVALID_RESPONSE');
  }
  const data = payload as Record<string, unknown>;

  if (protocol === 'anthropic') {
    const content = data.content;
    if (Array.isArray(content)) {
      const text = content
        .filter(
          (block): block is { type: string; text: string } =>
            typeof block === 'object' &&
            block !== null &&
            (block as { type?: unknown }).type === 'text' &&
            typeof (block as { text?: unknown }).text === 'string',
        )
        .map((block) => block.text)
        .join('');
      if (text) return text.trim();
    }
    throw new LuminaError('Claude 返回内容为空，请检查模型配置。', 'INVALID_RESPONSE');
  }

  if (protocol === 'gemini') {
    const candidates = data.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      const first = candidates[0] as {
        content?: { parts?: Array<{ text?: string }> };
      };
      const parts = first.content?.parts;
      if (Array.isArray(parts)) {
        const text = parts
          .map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('');
        if (text) return text.trim();
      }
    }
    throw new LuminaError('Gemini 返回内容为空，可能触发了安全过滤或模型不可用。', 'INVALID_RESPONSE');
  }

  // OpenAI-compatible
  const choices = data.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as {
      message?: { content?: string | Array<{ type?: string; text?: string }> };
      text?: string;
    };
    const content = first.message?.content;
    if (typeof content === 'string') {
      return content.trim();
    }
    if (Array.isArray(content)) {
      const joined = content
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('');
      if (joined) return joined.trim();
    }
    if (typeof first.text === 'string') {
      return first.text.trim();
    }
  }

  throw new LuminaError('API 返回格式异常，未找到译文内容。', 'INVALID_RESPONSE');
}

/**
 * Stateful SSE parser that accepts incremental UTF-8 text chunks and emits complete SSE events.
 */
export class SSEStreamParser {
  private buffer = '';

  push(chunk: string): SSEEvent[] {
    this.buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const events: SSEEvent[] = [];

    let delimiterIndex = this.buffer.indexOf('\n\n');
    while (delimiterIndex !== -1) {
      const rawBlock = this.buffer.slice(0, delimiterIndex);
      this.buffer = this.buffer.slice(delimiterIndex + 2);
      const parsed = parseSSEBlock(rawBlock);
      if (parsed) events.push(parsed);
      delimiterIndex = this.buffer.indexOf('\n\n');
    }

    return events;
  }

  flush(): SSEEvent[] {
    const remaining = this.buffer.trim();
    this.buffer = '';
    if (!remaining) return [];
    const parsed = parseSSEBlock(remaining);
    return parsed ? [parsed] : [];
  }
}

function parseSSEBlock(block: string): SSEEvent | null {
  const lines = block.split('\n');
  let eventName: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      eventName = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  return {
    event: eventName,
    data: dataLines.join('\n'),
  };
}

export interface SSEDeltaResult {
  delta: string;
  done: boolean;
}

export function extractSSEDelta(
  protocol: ApiProtocol,
  sseEvent: SSEEvent,
): SSEDeltaResult {
  const raw = sseEvent.data.trim();
  if (!raw) return { delta: '', done: false };
  if (raw === '[DONE]') return { delta: '', done: true };

  let json: Record<string, unknown>;
  try {
    json = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { delta: '', done: false };
  }

  if (protocol === 'anthropic') {
    const type = (json.type as string | undefined) ?? sseEvent.event;
    if (type === 'message_stop') {
      return { delta: '', done: true };
    }
    if (type === 'error') {
      const errObj = json.error as { message?: string } | undefined;
      throw new LuminaError(
        `Claude 流式输出中断：${errObj?.message || '未知错误'}`,
        'SERVER_ERROR',
      );
    }
    if (type === 'content_block_delta') {
      const deltaObj = json.delta as { type?: string; text?: string } | undefined;
      if (deltaObj?.type === 'text_delta' && typeof deltaObj.text === 'string') {
        return { delta: deltaObj.text, done: false };
      }
    }
    return { delta: '', done: false };
  }

  if (protocol === 'gemini') {
    const candidates = json.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      const first = candidates[0] as {
        content?: { parts?: Array<{ text?: string }> };
      };
      const parts = first.content?.parts;
      if (Array.isArray(parts)) {
        const text = parts
          .map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('');
        return { delta: text, done: false };
      }
    }
    return { delta: '', done: false };
  }

  // OpenAI-compatible
  const choices = json.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as {
      delta?: { content?: string | null };
      finish_reason?: string | null;
    };
    const deltaText =
      typeof first.delta?.content === 'string' ? first.delta.content : '';
    const done =
      first.finish_reason === 'stop' || first.finish_reason === 'length';
    return { delta: deltaText, done };
  }

  return { delta: '', done: false };
}

export async function consumeSSEStream(
  body: ReadableStream<Uint8Array>,
  protocol: ApiProtocol,
  onDelta?: (delta: string, fullText: string) => void,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SSEStreamParser();
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      const events = parser.push(chunk);
      for (const evt of events) {
        const parsed = extractSSEDelta(protocol, evt);
        if (parsed.delta) {
          fullText += parsed.delta;
          onDelta?.(parsed.delta, fullText);
        }
        if (parsed.done) {
          return fullText.trim();
        }
      }
    }

    const tail = decoder.decode();
    for (const evt of [...parser.push(tail), ...parser.flush()]) {
      const parsed = extractSSEDelta(protocol, evt);
      if (parsed.delta) {
        fullText += parsed.delta;
        onDelta?.(parsed.delta, fullText);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullText.trim();
}

export async function mapHttpError(
  response: Response,
  settings: ExtensionSettings,
): Promise<LuminaError> {
  let detail = '';
  try {
    const text = await response.text();
    if (text) {
      try {
        const json = JSON.parse(text) as {
          error?: { message?: string } | string;
          message?: string;
        };
        if (typeof json.error === 'string') {
          detail = json.error;
        } else if (json.error?.message) {
          detail = json.error.message;
        } else if (json.message) {
          detail = json.message;
        } else {
          detail = text.slice(0, 180);
        }
      } catch {
        detail = text.slice(0, 180);
      }
    }
  } catch {
    // Ignore body read failures
  }

  const suffix = detail ? `（${detail}）` : '';
  const status = response.status;

  if (status === 401) {
    return new LuminaError(
      `API Key 无效或已过期（HTTP 401），请检查设置中的密钥。${suffix}`,
      'UNAUTHORIZED',
      status,
    );
  }
  if (status === 403) {
    return new LuminaError(
      `无权访问当前模型或账户额度受限（HTTP 403）。${suffix}`,
      'FORBIDDEN',
      status,
    );
  }
  if (status === 404) {
    return new LuminaError(
      `接口地址或模型「${settings.model}」不存在（HTTP 404），请检查 Base URL 与模型名称。${suffix}`,
      'NOT_FOUND',
      status,
    );
  }
  if (status === 429) {
    return new LuminaError(
      `请求过于频繁或触发限流（HTTP 429），请稍后重试或调低并发数。${suffix}`,
      'RATE_LIMITED',
      status,
    );
  }
  if (status >= 500) {
    return new LuminaError(
      `上游模型服务暂时异常（HTTP ${status}），请稍后重试。${suffix}`,
      'SERVER_ERROR',
      status,
    );
  }
  return new LuminaError(
    `翻译请求失败（HTTP ${status}）。${suffix}`,
    'SERVER_ERROR',
    status,
  );
}

export function normalizeThrownError(
  err: unknown,
  settings: ExtensionSettings,
): LuminaError {
  if (err instanceof LuminaError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new LuminaError('翻译请求已取消或超时。', 'ABORTED');
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new LuminaError('翻译请求已取消或超时。', 'ABORTED');
    }
    const msg = err.message.toLowerCase();
    if (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('load failed') ||
      msg.includes('econnrefused') ||
      msg.includes('cors')
    ) {
      if (settings.provider === 'ollama') {
        return new LuminaError(
          `无法连接本地 Ollama（${settings.baseUrl}）。请确认 Ollama 已启动并允许跨域访问（OLLAMA_ORIGINS=*）。`,
          'NETWORK_ERROR',
        );
      }
      return new LuminaError(
        `网络请求失败或被跨域策略拦截，请检查网络代理及 Base URL（${settings.baseUrl}）是否正确。`,
        'NETWORK_ERROR',
      );
    }
    return new LuminaError(`请求失败：${err.message}`, 'NETWORK_ERROR');
  }
  return new LuminaError('发生未知翻译错误，请重试。', 'NETWORK_ERROR');
}

function createCombinedSignal(
  externalSignal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): { signal: AbortSignal; cleanup: () => void; isTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function executeCompletion(
  settings: ExtensionSettings,
  prompt: PromptPair,
  options: {
    stream: boolean;
    signal?: AbortSignal;
    onDelta?: (delta: string, fullText: string) => void;
    timeoutMs?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  validateProviderConfig(settings);
  const req = buildProviderRequest(settings, prompt, options.stream);
  const { signal, cleanup, isTimedOut } = createCombinedSignal(
    options.signal,
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  try {
    const response = await fetchImpl(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal,
    });

    if (!response.ok) {
      throw await mapHttpError(response, settings);
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const isSSE =
      options.stream &&
      response.body !== null &&
      (contentType.includes('text/event-stream') ||
        !contentType.includes('application/json'));

    if (isSSE && response.body) {
      const text = await consumeSSEStream(
        response.body,
        req.protocol,
        options.onDelta,
      );
      if (text) return text;
      throw new LuminaError('模型流式响应未返回有效文本。', 'INVALID_RESPONSE');
    }

    // Non-streaming JSON fallback
    const json = (await response.json()) as unknown;
    const text = extractNonStreamingText(req.protocol, json);
    if (options.onDelta && text) {
      options.onDelta(text, text);
    }
    return text;
  } catch (err) {
    if (isTimedOut()) {
      throw new LuminaError(
        '请求超时（超过 45 秒未响应），请检查网络或更换响应更快的模型。',
        'TIMEOUT',
      );
    }
    throw normalizeThrownError(err, settings);
  } finally {
    cleanup();
  }
}

export async function translateText(
  settings: ExtensionSettings,
  options: TranslateRequestOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<TranslateResult> {
  const trimmed = options.text.trim();
  if (!trimmed) {
    return { translation: '' };
  }

  const prompt = buildSinglePrompt({
    text: trimmed,
    targetLang: options.targetLang ?? settings.targetLang,
    style: options.style ?? settings.style,
    customPrompt: settings.customPrompt,
    glossary: settings.glossary,
    pageContext: options.pageContext,
  });

  const translation = await executeCompletion(
    settings,
    prompt,
    {
      stream: Boolean(options.onDelta),
      signal: options.signal,
      onDelta: options.onDelta,
    },
    fetchImpl,
  );

  return { translation };
}

export async function translateBatch(
  settings: ExtensionSettings,
  texts: string[],
  options?: {
    targetLang?: TargetLanguageCode;
    style?: TranslationStyle;
    pageContext?: string;
    signal?: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<BatchTranslateResult> {
  if (texts.length === 0) {
    return { translations: [] };
  }

  const targetLang = options?.targetLang ?? settings.targetLang;
  const style = options?.style ?? settings.style;
  const pageContext = options?.pageContext;

  if (texts.length === 1) {
    const single = await translateText(
      settings,
      { text: texts[0], targetLang, style, pageContext, signal: options?.signal },
      fetchImpl,
    );
    return { translations: [single.translation], usedFallback: false };
  }

  const batchPrompt = buildBatchPrompt({
    texts,
    targetLang,
    style,
    customPrompt: settings.customPrompt,
    glossary: settings.glossary,
    pageContext,
  });

  const raw = await executeCompletion(
    settings,
    batchPrompt,
    {
      stream: false,
      signal: options?.signal,
    },
    fetchImpl,
  );

  const parsed = parseBatchResponse(raw, texts.length);
  if (parsed) {
    return { translations: parsed, usedFallback: false };
  }

  // Automatic fallback to individual single-item calls on batch mismatch
  const fallbackTranslations: string[] = [];
  for (const item of texts) {
    const res = await translateText(
      settings,
      { text: item, targetLang, style, pageContext, signal: options?.signal },
      fetchImpl,
    );
    fallbackTranslations.push(res.translation);
  }
  return { translations: fallbackTranslations, usedFallback: true };
}

/**
 * 视频字幕批量翻译：带前后语境的 JSON Prompt，按 id 对齐。
 * - 部分缺失：只把缺失行再送一次（不带语境）
 * - 整体无法解析：回退到通用 <seg> 批量翻译通道
 */
export async function translateSubtitleBatch(
  settings: ExtensionSettings,
  params: {
    lines: string[];
    contextBefore?: string[];
    contextAfter?: string[];
    targetLang?: TargetLanguageCode;
    videoTitle?: string;
    signal?: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<BatchTranslateResult> {
  const lines = params.lines.map((l) => l.trim());
  if (lines.length === 0) return { translations: [] };
  const targetLang = params.targetLang ?? settings.targetLang;

  const prompt = buildSubtitleBatchPrompt({
    lines,
    contextBefore: params.contextBefore,
    contextAfter: params.contextAfter,
    targetLang,
    glossary: settings.glossary,
    videoTitle: params.videoTitle,
  });
  const raw = await executeCompletion(
    settings,
    prompt,
    { stream: false, signal: params.signal },
    fetchImpl,
  );

  const parsed = parseSubtitleBatchResponse(raw, lines.length);
  if (!parsed) {
    const fallback = await translateBatch(
      settings,
      lines,
      { targetLang, style: 'natural', pageContext: params.videoTitle, signal: params.signal },
      fetchImpl,
    );
    return { translations: fallback.translations, usedFallback: true };
  }

  const missing: number[] = [];
  parsed.forEach((v, i) => {
    if (v === null && lines[i]) missing.push(i);
  });
  if (missing.length === 0) {
    return { translations: parsed.map((v) => v ?? ''), usedFallback: false };
  }

  // 缺失行补翻一次，仍失败则留空，由调用方标记失败
  const retry = await translateBatch(
    settings,
    missing.map((i) => lines[i]),
    { targetLang, style: 'natural', pageContext: params.videoTitle, signal: params.signal },
    fetchImpl,
  ).catch(() => ({ translations: [] as string[] }));
  missing.forEach((lineIdx, j) => {
    parsed[lineIdx] = retry.translations[j] || null;
  });
  return { translations: parsed.map((v) => v ?? ''), usedFallback: true };
}

export async function testConnection(
  settings: ExtensionSettings,
  fetchImpl: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  try {
    const result = await translateText(
      settings,
      {
        text: 'Hello, Lumina Translate is ready.',
        targetLang: settings.targetLang,
        style: 'natural',
      },
      fetchImpl,
    );
    return {
      ok: true,
      latencyMs: Math.max(1, Date.now() - startedAt),
      preview: result.translation,
    };
  } catch (err) {
    const normalized = normalizeThrownError(err, settings);
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - startedAt),
      error: normalized.message,
    };
  }
}
