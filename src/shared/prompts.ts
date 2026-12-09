import { getLanguageOption } from './providers';
import type {
  GlossaryEntry,
  TargetLanguageCode,
  TranslationStyle,
  TranslationTheme,
} from './types';

export interface TranslationThemeDefinition {
  id: TranslationTheme;
  label: string;
  description: string;
}

export const TRANSLATION_THEMES: TranslationThemeDefinition[] = [
  {
    id: 'left-border',
    label: '竖线引用',
    description: '经典靛蓝左侧竖条，层次分明',
  },
  {
    id: 'underline',
    label: '虚线下划线',
    description: '沉浸式经典虚线底边，清爽低干扰',
  },
  {
    id: 'weakened',
    label: '弱化柔光',
    description: '柔和降噪透明度，静谧融于正文',
  },
  {
    id: 'highlight',
    label: '微光高亮',
    description: '淡彩高亮底纹，一眼聚焦译文',
  },
  {
    id: 'paper',
    label: '卡片纸感',
    description: '浅灰细边框卡片，适合技术文档与长文',
  },
  {
    id: 'mask',
    label: '模糊学习',
    description: '默认高斯模糊，悬停或点击后清晰显示',
  },
  {
    id: 'minimal',
    label: '极简纯文本',
    description: '零边框零底色，纯排版无缝衔接',
  },
];

export interface StyleDefinition {
  id: TranslationStyle;
  label: string;
  shortLabel: string;
  description: string;
  instruction: string;
}

export const TRANSLATION_STYLES: Record<TranslationStyle, StyleDefinition> = {
  natural: {
    id: 'natural',
    label: '自然流畅',
    shortLabel: '自然',
    description: '地道自然的表达，兼顾准确性与可读性',
    instruction:
      'Translate naturally and fluently into idiomatic target language while preserving the exact meaning, nuance, and tone of the original text.',
  },
  academic: {
    id: 'academic',
    label: '学术专业',
    shortLabel: '学术',
    description: '严谨规范的书面语与学术措辞',
    instruction:
      'Use formal, precise academic register and domain-accurate terminology. Maintain rigorous logical structure and objective tone.',
  },
  concise: {
    id: 'concise',
    label: '简洁直译',
    shortLabel: '简洁',
    description: '精炼直接，减少冗余修饰',
    instruction:
      'Produce a concise, clear, and direct translation with minimal verbosity while keeping all factual details intact.',
  },
  technical: {
    id: 'technical',
    label: '技术文档',
    shortLabel: '技术',
    description: '保留代码、变量名、API 与英文专有术语',
    instruction:
      'Translate as high-quality technical documentation. Keep code snippets, identifiers, CLI flags, URLs, product names, and widely accepted English technical terms (e.g., API, SDK, DOM, LLM, Token) intact when appropriate.',
  },
  custom: {
    id: 'custom',
    label: '自定义 Prompt',
    shortLabel: '自定义',
    description: '按您编写的自定义提示词模板进行翻译',
    instruction: '',
  },
};

export const STYLE_LIST: StyleDefinition[] = [
  TRANSLATION_STYLES.natural,
  TRANSLATION_STYLES.academic,
  TRANSLATION_STYLES.concise,
  TRANSLATION_STYLES.technical,
  TRANSLATION_STYLES.custom,
];

export const DEFAULT_CUSTOM_PROMPT =
  'You are an expert translator. Translate the user text into {{targetLang}} with high fidelity, clarity, and natural phrasing. Output ONLY the translation without explanations.\n{{glossary}}';

export function parseGlossary(raw: string): GlossaryEntry[] {
  if (!raw || !raw.trim()) return [];
  const entries: GlossaryEntry[] = [];
  const seen = new Set<string>();

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    let sepIndex = line.indexOf('=>');
    let sepLen = 2;
    if (sepIndex === -1) {
      sepIndex = line.indexOf('->');
      sepLen = 2;
    }
    if (sepIndex === -1) {
      sepIndex = line.indexOf('=');
      sepLen = 1;
    }
    if (sepIndex === -1) {
      sepIndex = line.indexOf(':');
      sepLen = 1;
    }
    if (sepIndex === -1) continue;

    const term = line.slice(0, sepIndex).trim();
    const translation = line.slice(sepIndex + sepLen).trim();
    if (!term || !translation) continue;

    const dedupeKey = term.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    entries.push({ term, translation });
  }

  return entries;
}

export function formatGlossaryBlock(rawGlossary: string): string {
  const entries = parseGlossary(rawGlossary);
  if (entries.length === 0) return '';
  const lines = entries.map((e) => `- "${e.term}" => "${e.translation}"`);
  return `Mandatory glossary (always apply these exact translations when the terms appear):\n${lines.join('\n')}`;
}

export interface PromptPair {
  system: string;
  user: string;
}

function formatPageContextLine(pageContext?: string): string {
  if (!pageContext) return '';
  const cleaned = pageContext.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const capped = cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
  return `Page context (for terminology and tone disambiguation only; do not translate this line): ${capped}`;
}

export function buildSinglePrompt(params: {
  text: string;
  targetLang: TargetLanguageCode;
  style: TranslationStyle;
  customPrompt?: string;
  glossary?: string;
  pageContext?: string;
}): PromptPair {
  const lang = getLanguageOption(params.targetLang);
  const langDisplay = `${lang.label} (${lang.englishName})`;
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? '');
  const contextLine = formatPageContextLine(params.pageContext);

  if (params.style === 'custom') {
    const template = (params.customPrompt ?? '').trim() || DEFAULT_CUSTOM_PROMPT;
    const hasTextPlaceholder = template.includes('{{text}}');
    const renderedSystem = template
      .replaceAll('{{targetLang}}', langDisplay)
      .replaceAll('{{glossary}}', glossaryBlock)
      .replaceAll('{{text}}', '')
      .trim();

    if (hasTextPlaceholder) {
      const sysParts = [
        'You are Lumina Translate, a precise translator. Follow the instructions and output ONLY the final translation without markdown fences or commentary.',
      ];
      if (contextLine) sysParts.push(contextLine);
      return {
        system: sysParts.join('\n'),
        user: template
          .replaceAll('{{targetLang}}', langDisplay)
          .replaceAll('{{glossary}}', glossaryBlock)
          .replaceAll('{{text}}', params.text),
      };
    }

    return {
      system: contextLine ? `${renderedSystem}\n${contextLine}` : renderedSystem,
      user: params.text,
    };
  }

  const styleDef = TRANSLATION_STYLES[params.style] ?? TRANSLATION_STYLES.natural;
  const systemParts = [
    `You are Lumina Translate, a professional translator specializing in ${langDisplay}.`,
    styleDef.instruction,
    'Rules:',
    '1. Output ONLY the translated text — no explanations, notes, quotes, or markdown wrappers.',
    '2. Preserve inline formatting cues, numbers, URLs, and paragraph line breaks where appropriate.',
    '3. If the input is already in the target language, polish minimally or return it as-is.',
  ];
  if (contextLine) {
    systemParts.push(contextLine);
  }
  if (glossaryBlock) {
    systemParts.push(glossaryBlock);
  }

  return {
    system: systemParts.join('\n'),
    user: params.text,
  };
}

export function buildBatchPrompt(params: {
  texts: string[];
  targetLang: TargetLanguageCode;
  style: TranslationStyle;
  customPrompt?: string;
  glossary?: string;
  pageContext?: string;
}): PromptPair {
  const lang = getLanguageOption(params.targetLang);
  const langDisplay = `${lang.label} (${lang.englishName})`;
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? '');
  const contextLine = formatPageContextLine(params.pageContext);

  const styleInstruction =
    params.style === 'custom'
      ? ((params.customPrompt ?? '').trim() || DEFAULT_CUSTOM_PROMPT)
          .replaceAll('{{targetLang}}', langDisplay)
          .replaceAll('{{glossary}}', '')
          .replaceAll('{{text}}', '')
          .trim()
      : (TRANSLATION_STYLES[params.style] ?? TRANSLATION_STYLES.natural).instruction;

  const systemParts = [
    `You are Lumina Translate, a professional batch translator translating segments into ${langDisplay}.`,
    styleInstruction,
    'Strict output format:',
    `- You will receive ${params.texts.length} numbered segments wrapped in <seg id="0">...</seg> through <seg id="${params.texts.length - 1}">...</seg>.`,
    '- Return EVERY segment translated in the exact same <seg id="i">translated text</seg> format, preserving every id and count.',
    '- Do NOT merge, skip, reorder, or add extra commentary outside the <seg> tags.',
  ];
  if (contextLine) {
    systemParts.push(contextLine);
  }
  if (glossaryBlock) {
    systemParts.push(glossaryBlock);
  }

  const user = params.texts
    .map((text, index) => `<seg id="${index}">${escapeSegmentBody(text)}</seg>`)
    .join('\n');

  return {
    system: systemParts.join('\n'),
    user,
  };
}

function escapeSegmentBody(text: string): string {
  return text.replace(/<\/seg>/gi, '&lt;/seg&gt;');
}

function unescapeSegmentBody(text: string): string {
  return text.replace(/&lt;\/seg&gt;/gi, '</seg>').trim();
}

/**
 * Parses a batch translation response.
 * Supports primary `<seg id="i">...</seg>` format and fallback JSON array format.
 * Returns `null` if segment count or indices do not match `expectedCount` cleanly.
 */
export function parseBatchResponse(
  raw: string,
  expectedCount: number,
): string[] | null {
  if (expectedCount <= 0) return [];
  const cleaned = stripCodeFence(raw.trim());
  if (!cleaned) return null;

  // Primary strategy: <seg id="0">...</seg>
  const segRegex = /<seg\s+id=["']?(\d+)["']?\s*>([\s\S]*?)<\/seg>/gi;
  const byId = new Map<number, string>();
  let match: RegExpExecArray | null;
  let matchCount = 0;

  while ((match = segRegex.exec(cleaned)) !== null) {
    const id = Number.parseInt(match[1], 10);
    const body = unescapeSegmentBody(match[2]);
    if (Number.isNaN(id) || id < 0 || id >= expectedCount) {
      return null;
    }
    if (byId.has(id)) {
      return null;
    }
    byId.set(id, body);
    matchCount++;
  }

  if (matchCount === expectedCount) {
    const result: string[] = [];
    for (let i = 0; i < expectedCount; i++) {
      const val = byId.get(i);
      if (val === undefined) return null;
      result.push(val);
    }
    return result;
  }

  // Fallback strategy: JSON array of strings (e.g. ["...", "..."])
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    try {
      const parsed = JSON.parse(cleaned);
      if (
        Array.isArray(parsed) &&
        parsed.length === expectedCount &&
        parsed.every((item) => typeof item === 'string')
      ) {
        return parsed.map((item) => item.trim());
      }
    } catch {
      // Ignore JSON parse errors and fall through to null
    }
  }

  return null;
}

function stripCodeFence(text: string): string {
  const fenceMatch = text.match(/^```(?:xml|html|json|text)?\s*\n([\s\S]*?)\n```$/i);
  return fenceMatch ? fenceMatch[1].trim() : text;
}

/* ---------------- 视频字幕批量翻译 Prompt ---------------- */

export interface SubtitlePromptParams {
  lines: string[];
  contextBefore?: string[];
  contextAfter?: string[];
  targetLang: TargetLanguageCode;
  glossary?: string;
  videoTitle?: string;
}

/**
 * 字幕批量翻译 Prompt：
 * - 输入为 JSON，带前后语境（只参考不翻译），让模型理解被切断的半句话
 * - 要求按 id 一一对应输出 JSON，口语化、简短、适合屏幕阅读
 */
export function buildSubtitleBatchPrompt(params: SubtitlePromptParams): PromptPair {
  const lang = getLanguageOption(params.targetLang);
  const langDisplay = `${lang.label} (${lang.englishName})`;
  const glossaryBlock = formatGlossaryBlock(params.glossary ?? '');
  const title = (params.videoTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

  const systemParts = [
    `You are Lumina Translate, an expert video subtitle translator. Translate spoken video subtitles into ${langDisplay}.`,
    'Guidelines:',
    '- Write natural, conversational subtitles as a native speaker would say them aloud; keep them short and easy to read on screen.',
    '- Use "context_before" and "context_after" ONLY to understand sentences that are split across lines. Never translate or output them.',
    '- A line may be a fragment of a longer sentence: translate only the meaning carried by THAT line so each translation still lines up with its timestamp.',
    '- Fix obvious speech-recognition mistakes silently; keep names, brands, numbers and code terms accurate.',
    '- Never merge, split, reorder, skip or add lines. Every input id must appear exactly once.',
    'Output format (strict): reply with JSON only, no markdown fences, no commentary:',
    '{"translations":[{"id":1,"text":"..."},{"id":2,"text":"..."}]}',
  ];
  if (title) {
    systemParts.push(`Video title (for topic and terminology only; do not translate): ${title}`);
  }
  if (glossaryBlock) systemParts.push(glossaryBlock);

  const payload = {
    target_language: langDisplay,
    context_before: (params.contextBefore ?? []).filter(Boolean),
    lines: params.lines.map((text, i) => ({ id: i + 1, text })),
    context_after: (params.contextAfter ?? []).filter(Boolean),
  };

  return {
    system: systemParts.join('\n'),
    user: JSON.stringify(payload),
  };
}

function pickTranslationText(item: unknown): string | null {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const rec = item as Record<string, unknown>;
    for (const key of ['text', 'translation', 'translated', 't']) {
      if (typeof rec[key] === 'string') return rec[key] as string;
    }
  }
  return null;
}

function extractJsonCandidate(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  const starts = [firstObj, firstArr].filter((i) => i >= 0);
  if (starts.length === 0) return text;
  const start = Math.min(...starts);
  const closer = text[start] === '{' ? '}' : ']';
  const end = text.lastIndexOf(closer);
  return end > start ? text.slice(start, end + 1) : text.slice(start);
}

/**
 * 解析字幕批量译文，按 id（从 1 开始）对齐，缺失项为 null。
 * 容错：```json 围栏、外层多余文字、{"translations":[...]}、纯数组、{"1":"..."} 映射、
 * 以及模型退化为 "1. xxx" / "[1] xxx" 编号行的情况。
 * 有效条目不足一半时返回 null，由调用方整体回退。
 */
export function parseSubtitleBatchResponse(
  raw: string,
  expectedCount: number,
): Array<string | null> | null {
  if (expectedCount <= 0) return [];
  const text = (raw ?? '').trim();
  if (!text) return null;

  const result: Array<string | null> = new Array(expectedCount).fill(null);
  const assign = (id: number, value: string | null) => {
    if (value === null) return;
    const idx = id - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= expectedCount) return;
    const cleaned = value.replace(/\s+/g, ' ').trim();
    if (cleaned && result[idx] === null) result[idx] = cleaned;
  };

  let parsed: unknown = undefined;
  try {
    parsed = JSON.parse(extractJsonCandidate(text));
  } catch {
    parsed = undefined;
  }

  if (parsed !== undefined) {
    let list: unknown = parsed;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      list = rec.translations ?? rec.lines ?? rec.subtitles ?? rec.results ?? parsed;
    }

    if (Array.isArray(list)) {
      const hasIds = list.some(
        (item) => item && typeof item === 'object' && 'id' in (item as object),
      );
      list.forEach((item, i) => {
        if (hasIds && item && typeof item === 'object') {
          const id = Number((item as Record<string, unknown>).id);
          assign(Number.isFinite(id) ? id : i + 1, pickTranslationText(item));
        } else {
          assign(i + 1, pickTranslationText(item));
        }
      });
    } else if (list && typeof list === 'object') {
      for (const [k, v] of Object.entries(list as Record<string, unknown>)) {
        const id = Number(k);
        if (Number.isFinite(id)) assign(id, pickTranslationText(v));
      }
    }
  }

  if (result.every((v) => v === null)) {
    // 编号行兜底：1. xxx / 1) xxx / [1] xxx / 1: xxx / "id 1: xxx"
    const lineRe = /^\s*(?:id\s*)?\[?(\d{1,3})[\].):：、-]\s*(.+?)\s*$/i;
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(lineRe);
      if (m) assign(Number(m[1]), m[2].replace(/^["“]|["”]$/g, ''));
    }
  }

  const filled = result.filter((v) => v !== null).length;
  if (filled === 0 || filled < Math.ceil(expectedCount / 2)) return null;
  return result;
}
