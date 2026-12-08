import { describe, expect, it } from 'vitest';
import {
  buildBatchPrompt,
  buildSinglePrompt,
  parseBatchResponse,
  parseGlossary,
  TRANSLATION_THEMES,
} from '../src/shared/prompts';

describe('parseGlossary', () => {
  it('parses =>, =, ->, and : delimiters while ignoring comments and duplicates', () => {
    const raw = `
      # Core terms
      Agent => 智能体
      Prompt Engineering = 提示词工程
      Token -> 词元
      Latency: 延迟
      // Duplicate with different casing
      agent => 重复项
      invalid line without separator
    `;
    expect(parseGlossary(raw)).toEqual([
      { term: 'Agent', translation: '智能体' },
      { term: 'Prompt Engineering', translation: '提示词工程' },
      { term: 'Token', translation: '词元' },
      { term: 'Latency', translation: '延迟' },
    ]);
  });
});

describe('buildSinglePrompt', () => {
  it('injects style instructions and glossary entries', () => {
    const pair = buildSinglePrompt({
      text: 'The Agent reduces Latency.',
      targetLang: 'zh-CN',
      style: 'technical',
      glossary: 'Agent => 智能体\nLatency = 延迟',
    });

    expect(pair.system).toContain('简体中文');
    expect(pair.system).toContain('technical documentation');
    expect(pair.system).toContain('"Agent" => "智能体"');
    expect(pair.system).toContain('"Latency" => "延迟"');
    expect(pair.user).toBe('The Agent reduces Latency.');
  });

  it('renders custom prompt template variables', () => {
    const pair = buildSinglePrompt({
      text: 'Hello',
      targetLang: 'ja',
      style: 'custom',
      customPrompt: 'Translate into {{targetLang}}.\n{{glossary}}\nText:\n{{text}}',
      glossary: 'Hello => こんにちは',
    });

    expect(pair.user).toContain('日本語 (Japanese)');
    expect(pair.user).toContain('"Hello" => "こんにちは"');
    expect(pair.user).toContain('Text:\nHello');
  });
});

describe('buildBatchPrompt & parseBatchResponse', () => {
  it('serializes segments with numbered <seg> tags and parses valid responses', () => {
    const prompt = buildBatchPrompt({
      texts: ['First line', 'Second </seg> line', 'Third line'],
      targetLang: 'zh-CN',
      style: 'natural',
    });

    expect(prompt.user).toContain('<seg id="0">First line</seg>');
    expect(prompt.user).toContain('<seg id="1">Second &lt;/seg&gt; line</seg>');
    expect(prompt.user).toContain('<seg id="2">Third line</seg>');

    const raw = `
      \`\`\`xml
      <seg id="0">第一行</seg>
      <seg id="1">第二 &lt;/seg&gt; 行</seg>
      <seg id="2">第三行</seg>
      \`\`\`
    `;
    expect(parseBatchResponse(raw, 3)).toEqual([
      '第一行',
      '第二 </seg> 行',
      '第三行',
    ]);
  });

  it('supports JSON array fallback when model answers with a JSON array of exact length', () => {
    const raw = '```json\n["甲", "乙"]\n```';
    expect(parseBatchResponse(raw, 2)).toEqual(['甲', '乙']);
  });

  it('returns null on missing IDs, out-of-range IDs, duplicates, or length mismatch', () => {
    expect(parseBatchResponse('<seg id="0">仅一条</seg>', 2)).toBeNull();
    expect(
      parseBatchResponse('<seg id="0">A</seg><seg id="2">C</seg>', 2),
    ).toBeNull();
    expect(
      parseBatchResponse('<seg id="0">A</seg><seg id="0">B</seg>', 2),
    ).toBeNull();
    expect(parseBatchResponse('["only one"]', 2)).toBeNull();
  });

  it('injects concise pageContext into both single and batch system prompts and exposes 7 themes', () => {
    const single = buildSinglePrompt({
      text: 'Zero-copy buffers improve throughput.',
      targetLang: 'zh-CN',
      style: 'technical',
      pageContext: 'Rust Systems Programming Guide (doc.rust-lang.org)',
    });
    expect(single.system).toContain(
      'Page context (for terminology and tone disambiguation only; do not translate this line): Rust Systems Programming Guide (doc.rust-lang.org)',
    );

    const longCtx = 'A'.repeat(240);
    const batch = buildBatchPrompt({
      texts: ['One', 'Two'],
      targetLang: 'zh-CN',
      style: 'natural',
      pageContext: longCtx,
    });
    expect(batch.system).toContain(
      'Page context (for terminology and tone disambiguation only; do not translate this line):',
    );
    expect(batch.system).toContain('...');
    expect(TRANSLATION_THEMES.map((t) => t.id)).toEqual([
      'left-border',
      'underline',
      'weakened',
      'highlight',
      'paper',
      'mask',
      'minimal',
    ]);
  });
});
