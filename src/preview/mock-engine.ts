import { parseGlossary } from '../shared/prompts';
import type { TargetLanguageCode, TranslationStyle } from '../shared/types';

/**
 * Curated bilingual translations for the Preview Playground sample article,
 * enabling instant zero-key exploration of streaming, bilingual mode, and styles.
 */
const SAMPLE_TRANSLATIONS_ZH: Record<string, string> = {
  'Designing Resilient Agentic Interfaces on the Modern Web':
    '在现代 Web 上设计高韧性的智能体交互界面',
  'Large language models have quietly transformed browser workflows from passive reading into active, context-aware comprehension. Yet great translation interfaces should feel almost invisible—illuminating meaning without breaking layout rhythm or polluting the host page.':
    '大语言模型正悄然将浏览器工作流从被动阅读转变为具备上下文感知的主动理解体验。然而，真正优秀的翻译界面应当近乎“隐形”——在不破坏页面排版节奏、不污染宿主样式的前提下，精准照亮文字背后的含义。',
  'Why Shadow DOM Isolation Matters': '为何 Shadow DOM 样式隔离至关重要',
  'When an extension injects floating popups or status controls into arbitrary websites, host stylesheets frequently override typography, z-index stacking, or button borders. Encapsulating every UI overlay inside an open Shadow Root prevents CSS leakage in both directions.':
    '当浏览器扩展向任意网站注入浮动弹窗或状态控件时，宿主页面的样式表常常会意外覆盖字体排版、层叠顺序或按钮边框。将每一个交互浮层封装进独立的 Shadow Root，可以双向杜绝 CSS 样式污染。',
  'Streaming token-by-token responses reduces perceived latency by more than 60% compared with waiting for a complete JSON payload.':
    '与等待完整 JSON 响应相比，逐 Token 流式输出可将用户感知延迟降低 60% 以上。',
  'Viewport-first scheduling: IntersectionObserver queues visible paragraphs immediately so users never wait for off-screen sections.':
    '视口优先调度：借助 IntersectionObserver 优先翻译当前可见段落，用户无需等待屏幕外的内容。',
  'Smart batching & concurrency: Grouping adjacent short paragraphs reduces API round-trips while protecting against rate limits.':
    '智能分批与并发控制：将相邻短段落合并为结构化批次，既能大幅减少 API 请求往返，又能有效规避限流。',
  'Lossless DOM restoration: Original child nodes and interactive links remain intact so toggling back to the original page is instantaneous.':
    '无损 DOM 还原：完整保留原始子节点与交互链接，一键恢复原文瞬间完成且不破坏页面功能。',
  'Code & Structured Blocks Stay Untouched': '代码与结构化区块保持原样不被破坏',
  'Technical documentation often interleaves prose with inline tokens like chrome.runtime.connect or full fenced code samples. A disciplined extractor translates the narrative while leaving executable snippets completely intact.':
    '技术文档通常会在正文叙述中穿插诸如 chrome.runtime.connect 这样的行内标识符或完整代码示例。严谨的 DOM 提取器会精准翻译说明文字，同时确保可执行代码片段原封不动。',
  'Provider Protocol Comparison': '主流模型协议对比',
  'Provider': '服务商',
  'Streaming Protocol': '流式协议',
  'Recommended Model': '推荐模型',
  'OpenAI / DeepSeek / Ollama': 'OpenAI / DeepSeek / Ollama',
  'Server-Sent Events (chat.completions)': 'SSE 流式事件（chat.completions）',
  'Anthropic Claude': 'Anthropic Claude',
  'Messages SSE (content_block_delta)': 'Messages SSE（content_block_delta）',
  'Google Gemini': 'Google Gemini',
  'streamGenerateContent (?alt=sse)': 'streamGenerateContent（?alt=sse）',
  '日本語デザインノート：静かな知性のある翻訳体験':
    '日语设计随笔：兼具静谧感与智慧感的翻译体验',
  '良い翻訳ツールは、読者の思考を中断させることなく、原文のニュアンスと文脈をそっと橋渡しします。学術論文から技術ドキュメントまで、文体に応じた自然な表現を選ぶことが重要です。':
    '出色的翻译工具不会打断读者的思考节奏，而是轻盈地架起原文语感与语境之间的桥梁。从学术论文到技术文档，依据语境选择恰如其分的表达方式至关重要。',
  'さらに、専門用語集（グロッサリー）を活用することで、プロジェクト固有の概念や製品名を一貫した訳語に保つことができます。':
    '此外，借助专属术语表（Glossary），可以让项目特有的核心概念与产品名称在全文中始终保持一致的译法。',
  'Building fast, React-safe bilingual web translation for modern SPAs and knowledge workers.':
    '为现代 SPA 应用与知识工作者打造高速、兼容 React 的双语网页翻译体验。',
  'Just shipped non-reparenting bilingual translation for X! Inline links like #ReactFiber and emoji 🤓 stay completely intact.':
    '刚刚为 X 发布了零重排（Non-Reparenting）双语翻译！行内链接 #ReactFiber 和表情符号 🤓 都会完整保留。',
  'ブラウザ拡張が X のタイムラインを壊さずにそのまま二言語表示してくれると、海外の一次情報を読む速度が一気に上がりますね。':
    '浏览器扩展在不破坏 X 时间线结构的前提下直接呈现双语对照，阅读海外一手信息的速度一下子就提上去了。',
  'Infinite scroll just mounted this new tweet dynamically—#LuminaTranslate detects it automatically via MutationObserver without breaking React Fiber!':
    '无限滚动刚刚动态挂载了这条新推文——#LuminaTranslate 通过 MutationObserver 自动发现并翻译，且完全不破坏 React Fiber！',
  'タイムラインをスクロールしても新しく読み込まれたポストが自動的に翻訳されるのは快適ですね。':
    '即使向下滚动时间线，新加载的帖子也能自动完成翻译，体验非常流畅舒适。',
};

const SAMPLE_TRANSLATIONS_EN: Record<string, string> = {
  '这个 React 零重排双语翻译太丝滑了，完全不破坏页面布局！':
    'This zero-reparenting React bilingual translation is super smooth and never breaks the page layout!',
  '你好，请问这个浏览器扩展支持本地 Ollama 模型吗？':
    'Hello, does this browser extension support local Ollama models?',
  '沉浸式双语对照阅读海外技术博客效率太高了！':
    'Reading international tech blogs with immersive bilingual translation is so efficient!',
  '今天天气真好，适合写代码。':
    'The weather is great today—perfect for writing code.',
  '感谢分享，这个思路非常有启发！':
    'Thanks for sharing, this idea is really inspiring!',
};

function applyStyleNuance(text: string, style: TranslationStyle): string {
  if (style === 'academic') {
    return text.replace(/正悄然将/g, '正在系统性地将').replace(/出色的/g, '高质量的');
  }
  if (style === 'concise') {
    return text.replace(/，从而/g, '，').replace(/与此同时，/g, '');
  }
  return text;
}

function applyGlossaryOverrides(
  source: string,
  translated: string,
  glossaryRaw: string,
): string {
  const entries = parseGlossary(glossaryRaw);
  if (entries.length === 0) return translated;
  let output = translated;
  for (const { term, translation } of entries) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    if (regex.test(source)) {
      if (output.match(regex)) {
        output = output.replace(regex, translation);
      } else if (!output.includes(translation)) {
        output += `（术语：${term} → ${translation}）`;
      }
    }
  }
  return output;
}

export function mockTranslateSync(params: {
  text: string;
  targetLang: TargetLanguageCode;
  style: TranslationStyle;
  glossary: string;
}): string {
  const trimmed = params.text.trim();
  if (!trimmed) return '';

  // Exact match in curated dictionary (for Chinese target)
  if (params.targetLang === 'zh-CN' || params.targetLang === 'zh-TW') {
    const exact = SAMPLE_TRANSLATIONS_ZH[trimmed];
    if (exact) {
      return applyGlossaryOverrides(
        trimmed,
        applyStyleNuance(exact, params.style),
        params.glossary,
      );
    }

    // Substring match when user selects part of a sample paragraph
    for (const [src, zh] of Object.entries(SAMPLE_TRANSLATIONS_ZH)) {
      if (src.includes(trimmed) && trimmed.length >= 6) {
        const ratioStart = src.indexOf(trimmed) / src.length;
        const ratioEnd = (src.indexOf(trimmed) + trimmed.length) / src.length;
        const startIdx = Math.max(0, Math.floor(zh.length * ratioStart) - 2);
        const endIdx = Math.min(zh.length, Math.ceil(zh.length * ratioEnd) + 4);
        const snippet = zh.slice(startIdx, endIdx).trim();
        if (snippet.length >= 4) {
          return applyGlossaryOverrides(
            trimmed,
            applyStyleNuance(snippet, params.style),
            params.glossary,
          );
        }
      }
    }

    const styleTag: Record<TranslationStyle, string> = {
      natural: '自然',
      academic: '学术',
      concise: '简洁',
      technical: '技术',
      custom: '自定义',
    };
    const fallback = `【模拟译文 · ${styleTag[params.style]}】${trimmed}（当前为免 Key 模拟引擎；切换至「真实 LLM API 模式」并配置密钥即可调用真实大模型翻译）`;
    return applyGlossaryOverrides(trimmed, fallback, params.glossary);
  }

  if (params.targetLang === 'en') {
    const exactEn = SAMPLE_TRANSLATIONS_EN[trimmed];
    if (exactEn) {
      return applyGlossaryOverrides(trimmed, exactEn, params.glossary);
    }
    return applyGlossaryOverrides(
      trimmed,
      `[Translated to English] ${trimmed}`,
      params.glossary,
    );
  }

  return `[Mock ${params.targetLang} · ${params.style}] ${trimmed}`;
}

export function mockTranslateStream(
  params: {
    text: string;
    targetLang: TargetLanguageCode;
    style: TranslationStyle;
    glossary: string;
  },
  callbacks: {
    onDelta: (delta: string, fullText: string) => void;
    onDone: (text: string, fromCache: boolean) => void;
  },
): { abort: () => void } {
  const target = mockTranslateSync(params);
  let aborted = false;
  let index = 0;
  let full = '';

  const timer = window.setInterval(() => {
    if (aborted) {
      window.clearInterval(timer);
      return;
    }
    const step = Math.max(2, Math.min(5, Math.ceil(target.length / 26)));
    const delta = target.slice(index, index + step);
    index += step;
    full += delta;
    callbacks.onDelta(delta, full);

    if (index >= target.length) {
      window.clearInterval(timer);
      callbacks.onDone(target, false);
    }
  }, 24);

  return {
    abort: () => {
      aborted = true;
      window.clearInterval(timer);
    },
  };
}
