import type { TargetLanguageCode, TranslationScope } from '../shared/types';

export interface TranslatableBlock {
  element: HTMLElement;
  text: string;
}

export const SKIPPED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'MATH',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'BUTTON',
  'CANVAS',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'AUDIO',
  'VIDEO',
  'TEMPLATE',
  'HEAD',
  'META',
  'LINK',
  'TITLE',
  'NAV',
  'LUMINA-TRANSLATION',
]);

export const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'TD',
  'TH',
  'FIGCAPTION',
  'DD',
  'DT',
  'SUMMARY',
  'CAPTION',
]);

const BLOCK_SELECTOR = Array.from(BLOCK_TAGS)
  .map((tag) => tag.toLowerCase())
  .join(',');

export const CURATED_SPA_SELECTORS = [
  // X / Twitter
  '[data-testid="tweetText"]',
  '[data-testid="UserDescription"]',
  '[data-testid="twitterArticleRichTextView"] [data-block="true"]',
  '[data-testid="card.layoutSmall.detail"] > div',
  '[data-testid="card.layoutLarge.detail"] > div',
  '[data-testid="birdwatch-pivot"]',
  '[data-testid="tweet"] [data-testid="card.wrapper"] [dir="auto"]',
  // Other popular SPAs (YouTube comments, Reddit, generic comment threads)
  '#content-text',
  '[slot="text-body"]',
  '[data-testid="comment"]',
] as const;

const CURATED_SPA_SELECTOR = CURATED_SPA_SELECTORS.join(',');

const GENERIC_SPA_REGION_SELECTOR =
  'article, main, [role="main"], [role="article"]';

const GENERIC_CHROME_SELECTOR = [
  'nav',
  'header',
  'footer',
  'aside',
  'button',
  'a',
  'time',
  '[role="button"]',
  '[role="navigation"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="menuitem"]',
  '[role="tablist"]',
  '[role="tab"]',
  '[role="banner"]',
  '[role="toolbar"]',
  '[role="complementary"]',
  '[data-testid="User-Name"]',
  '[data-testid="caret"]',
  '[data-testid="reply"]',
  '[data-testid="retweet"]',
  '[data-testid="like"]',
  '[data-testid="bookmark"]',
].join(',');

const URL_ONLY_RE = /^(?:https?:\/\/|www\.|mailto:)[^\s]+$/i;
const DOMAIN_ONLY_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|io|dev|ai|co|edu|gov|app|xyz|me|tv|news|cn|jp|uk|de|fr)(?:\/[^\s]*)?$/i;
const EMAIL_ONLY_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMBERS_AND_SYMBOLS_RE = /^[\d\s.,:%$€£¥₩+\-*/=<>()[\]{}#|\\~`^"'!?·•—–_@/]+$/;

const HANDLE_ONLY_RE = /^@[\w.-]+$/;
const TIMESTAMP_RE =
  /^(?:\d+\s*[smhdwy]|\d+\s*(?:sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours|day|days|wk|wks|week|weeks|mo|mos|month|months|yr|yrs|year|years)(?:\s+ago)?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{2,4})?|\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)$/i;
const METRIC_COUNTER_RE =
  /^(?:\d+(?:[.,]\d+)?\s*[KMBTkmbt]\+?|\d+(?:[.,]\d+)?[KMBTkmbt]?\s+(?:views?|likes?|replies|reposts?|retweets?|quotes?|bookmarks?|comments?|shares?|followers?|following))$/i;

const UI_CHROME_LABELS = new Set([
  'follow',
  'following',
  'unfollow',
  'reply',
  'repost',
  'retweet',
  'quote',
  'like',
  'unlike',
  'share',
  'bookmark',
  'bookmarks',
  'more',
  'show more',
  'show less',
  'read more',
  'see more',
  'translate post',
  'translate bio',
  'views',
  'promoted',
  'ad',
  'sponsored',
  'subscribe',
  'subscribed',
  'sign in',
  'log in',
  'sign up',
  'verified',
  'pinned',
  'live',
  'post',
  'home',
  'explore',
  'notifications',
  'messages',
  'profile',
  'lists',
  'communities',
  'premium',
]);

const HAN_RE = /\p{Script=Han}/gu;
const HIRAGANA_KATAKANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HANGUL_RE = /\p{Script=Hangul}/gu;
const LATIN_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]/g;
const CYRILLIC_RE = /\p{Script=Cyrillic}/gu;

export function isElementHidden(el: Element): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;

  if (el instanceof HTMLElement) {
    const inlineDisplay = el.style?.display;
    const inlineVisibility = el.style?.visibility;
    if (inlineDisplay === 'none' || inlineVisibility === 'hidden') return true;
  }

  const win = el.ownerDocument?.defaultView;
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return true;
      }
      if (style.opacity === '0') return true;
    } catch {
      // Ignore environments without full computed style support
    }
  }
  return false;
}

/** YouTube 等视频播放器内部 DOM：控件、字幕层、片尾卡片等，整页翻译一律跳过 */
const VIDEO_PLAYER_IDS = new Set(['movie_player', 'player-container', 'ytd-player']);
const VIDEO_PLAYER_CLASSES = [
  'html5-video-player',
  'ytp-caption-window-container',
  'ytp-chrome-bottom',
  'ytp-chrome-top',
  'ytp-ce-element',
  'ytp-endscreen-content',
];
const VIDEO_PLAYER_TAGS = new Set(['YTD-PLAYER', 'YTM-PLAYER']);

export function isVideoPlayerElement(el: Element): boolean {
  if (VIDEO_PLAYER_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.id && VIDEO_PLAYER_IDS.has(el.id)) return true;
  const cls = el.classList;
  if (!cls || cls.length === 0) return false;
  for (const name of VIDEO_PLAYER_CLASSES) {
    if (cls.contains(name)) return true;
  }
  return false;
}

export function isElementExcluded(el: Element): boolean {
  if (SKIPPED_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.hasAttribute('data-lumina-owned')) return true;
  if (
    el.id === 'lumina-selection-host' ||
    el.id === 'lumina-status-host' ||
    el.id === 'lumina-floating-ball-host' ||
    el.id === 'lumina-input-toast-host' ||
    el.id === 'lumina-yt-subtitle-host'
  ) {
    return true;
  }
  if (isVideoPlayerElement(el)) return true;

  const translateAttr = el.getAttribute('translate');
  if (translateAttr && translateAttr.toLowerCase() === 'no') return true;
  if (el.classList?.contains('notranslate')) return true;

  const editable = el.getAttribute('contenteditable');
  if (editable === '' || editable?.toLowerCase() === 'true') return true;

  if (isElementHidden(el)) return true;
  return false;
}

export function hasExcludedAncestor(el: Element, root: Element): boolean {
  if (isElementExcluded(el)) return true;
  let current: Element | null = el.parentElement;
  while (current) {
    if (isElementExcluded(current)) return true;
    if (current === root) break;
    current = current.parentElement;
  }
  return false;
}

function isAlreadyTranslatedOrInside(el: Element): boolean {
  if (el.getAttribute('data-lumina-block') === 'true') return true;
  return el.closest('[data-lumina-block="true"]') !== null;
}

function isInsideChromeOrInteractive(el: Element, root: Element): boolean {
  let current: Element | null = el;
  while (current) {
    if (current.matches(GENERIC_CHROME_SELECTOR)) return true;
    if (current === root) break;
    current = current.parentElement;
  }
  return false;
}

function isLikelyGenuineGenericProse(text: string, el: Element): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (HANDLE_ONLY_RE.test(trimmed)) return false;
  if (TIMESTAMP_RE.test(trimmed)) return false;
  if (METRIC_COUNTER_RE.test(trimmed)) return false;
  if (UI_CHROME_LABELS.has(trimmed.toLowerCase())) return false;

  const cjkCount =
    (trimmed.match(HAN_RE) ?? []).length +
    (trimmed.match(HIRAGANA_KATAKANA_RE) ?? []).length +
    (trimmed.match(HANGUL_RE) ?? []).length;

  const hasLangOrAutoDir =
    el.hasAttribute('lang') || el.getAttribute('dir') === 'auto';

  if (cjkCount > 0) {
    return hasLangOrAutoDir ? cjkCount >= 4 : cjkCount >= 8;
  }

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (hasLangOrAutoDir) {
    if (words.length >= 2 && trimmed.length >= 8) return true;
    if (trimmed.length >= 12 && /[.!?。！？,，:;]/.test(trimmed)) return true;
    return false;
  }

  // Plain <div> without lang / dir="auto": require stronger prose signal
  return words.length >= 4 && trimmed.length >= 20;
}

/**
 * Extracts normalized readable text from a candidate block, skipping Lumina-owned
 * elements and non-textual tags like script/style/svg.
 * Inline `<code>` inside prose is kept for context, while blocks consisting solely
 * of `<code>` / `<pre>` are rejected.
 * Short inline emoji `<img alt="...">` (e.g., `🤓`) are preserved so X tweet emojis
 * stay intact mid-sentence.
 */
export function extractBlockText(el: Element): string {
  let proseText = '';
  let totalText = '';

  const walk = (node: Node, insideCode: boolean) => {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      const value = node.textContent ?? '';
      totalText += value;
      if (!insideCode) {
        proseText += value;
      }
      return;
    }

    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const childEl = node as Element;
    const tag = childEl.tagName.toUpperCase();

    if (tag === 'BR') {
      totalText += '\n';
      if (!insideCode) proseText += '\n';
      return;
    }

    if (childEl.getAttribute('data-lumina-block') === 'true') return;

    if (tag === 'IMG') {
      if (isElementExcluded(childEl)) return;
      const alt = (childEl.getAttribute('alt') ?? '').trim();
      if (alt && Array.from(alt).length <= 4 && alt.length <= 8) {
        totalText += alt;
        if (!insideCode) proseText += alt;
      }
      return;
    }

    // Inline code tokens stay in totalText for sentence context,
    // but we track `proseText` separately so code-only blocks are skipped.
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') {
      if (childEl.closest('pre')) return;
      for (const grandChild of Array.from(childEl.childNodes)) {
        walk(grandChild, true);
      }
      return;
    }

    if (isElementExcluded(childEl)) return;

    for (const grandChild of Array.from(childEl.childNodes)) {
      walk(grandChild, insideCode);
    }
  };

  for (const child of Array.from(el.childNodes)) {
    walk(child, false);
  }

  const normalizedProse = proseText.replace(/\s+/g, ' ').trim();
  if (!normalizedProse) return '';

  return totalText.replace(/[ \t\r\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function isAlreadyInTargetLanguage(
  text: string,
  targetLang: TargetLanguageCode,
): boolean {
  const hanCount = (text.match(HAN_RE) ?? []).length;
  const kanaCount = (text.match(HIRAGANA_KATAKANA_RE) ?? []).length;
  const hangulCount = (text.match(HANGUL_RE) ?? []).length;
  const latinCount = (text.match(LATIN_RE) ?? []).length;
  const cyrillicCount = (text.match(CYRILLIC_RE) ?? []).length;

  const totalLetters =
    hanCount + kanaCount + hangulCount + latinCount + cyrillicCount;
  if (totalLetters === 0) return true;

  if (targetLang === 'zh-CN' || targetLang === 'zh-TW') {
    // Japanese text often contains Han (Kanji) alongside Kana; do not mistake it for Chinese
    if (kanaCount >= 2) return false;
    return hanCount >= 2 && hanCount / totalLetters >= 0.65;
  }

  if (targetLang === 'ja') {
    return kanaCount >= 2 && (kanaCount + hanCount) / totalLetters >= 0.65;
  }

  if (targetLang === 'ko') {
    return hangulCount >= 2 && hangulCount / totalLetters >= 0.65;
  }

  if (targetLang === 'ru') {
    return cyrillicCount >= 4 && cyrillicCount / totalLetters >= 0.7;
  }

  if (targetLang === 'en') {
    // Only treat as already English if overwhelmingly ASCII Latin (no accented European letters)
    const asciiLatin = (text.match(/[A-Za-z]/g) ?? []).length;
    const accentedLatin = latinCount - asciiLatin;
    return (
      asciiLatin >= 6 &&
      accentedLatin === 0 &&
      asciiLatin / totalLetters >= 0.9
    );
  }

  return false;
}

export function isTranslatableText(
  text: string,
  targetLang: TargetLanguageCode,
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (URL_ONLY_RE.test(trimmed)) return false;
  if (DOMAIN_ONLY_RE.test(trimmed)) return false;
  if (EMAIL_ONLY_RE.test(trimmed)) return false;
  if (NUMBERS_AND_SYMBOLS_RE.test(trimmed)) return false;

  const hasCJK =
    HAN_RE.test(trimmed) ||
    HIRAGANA_KATAKANA_RE.test(trimmed) ||
    HANGUL_RE.test(trimmed);
  // Reset lastIndex for global regexes
  HAN_RE.lastIndex = 0;
  HIRAGANA_KATAKANA_RE.lastIndex = 0;
  HANGUL_RE.lastIndex = 0;

  if (!hasCJK && trimmed.length < 3) return false;
  if (hasCJK && trimmed.length < 2) return false;

  if (isAlreadyInTargetLanguage(trimmed, targetLang)) return false;
  return true;
}

function compareDocumentOrder(a: Element, b: Element): number {
  if (a === b) return 0;
  const pos = a.compareDocumentPosition(b);
  if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
  if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  return 0;
}

const MAIN_REGION_SELECTOR = 'main, [role="main"], article, [role="article"]';

/**
 * Resolves extraction root elements based on `scope`:
 * - `'full'`: scans the entire `root`.
 * - `'main'`: prioritizes primary content regions (`main`, `[role="main"]`,
 *   `article`, `[role="article"]`) without duplicating nested regions, falling
 *   back to `[root]` if none exist.
 */
export function resolveExtractionRoot(
  root: Element,
  scope: TranslationScope,
): Element[] {
  if (scope === 'full') return [root];

  if (root.matches(MAIN_REGION_SELECTOR)) {
    return [root];
  }

  const matched = Array.from(root.querySelectorAll(MAIN_REGION_SELECTOR)).filter(
    (el) => !hasExcludedAncestor(el, root),
  );
  if (matched.length === 0) return [root];

  // Exclude regions nested inside another matched primary region
  const topLevel = matched.filter(
    (el) => !matched.some((other) => other !== el && other.contains(el)),
  );

  return topLevel.length > 0 ? topLevel : [root];
}

function extractBlocksFromSingleRoot(
  root: Element,
  targetLang: TargetLanguageCode,
): TranslatableBlock[] {
  const semanticCandidates = Array.from(
    root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR),
  );
  const curatedCandidates = Array.from(
    root.querySelectorAll<HTMLElement>(CURATED_SPA_SELECTOR),
  );

  const primarySet = new Set<HTMLElement>();
  for (const el of semanticCandidates) primarySet.add(el);
  for (const el of curatedCandidates) primarySet.add(el);

  // If a curated block element (e.g. card detail <div>) wraps an inline curated
  // [dir="auto"] <span> with identical text, prefer the block element over the <span>.
  for (const el of curatedCandidates) {
    if (el.tagName.toUpperCase() !== 'SPAN') continue;
    let parent: HTMLElement | null = el.parentElement;
    while (parent && parent !== root) {
      if (primarySet.has(parent) && parent.tagName.toUpperCase() !== 'SPAN') {
        if (extractBlockText(parent) === extractBlockText(el)) {
          primarySet.delete(el);
        }
        break;
      }
      parent = parent.parentElement;
    }
  }

  // Generic SPA fallback: leaf content divs inside <article>, <main>, [role="main"], [role="article"]
  const genericRegions: Element[] = [];
  if (root.matches(GENERIC_SPA_REGION_SELECTOR)) {
    genericRegions.push(root);
  }
  for (const region of Array.from(
    root.querySelectorAll(GENERIC_SPA_REGION_SELECTOR),
  )) {
    genericRegions.push(region);
  }

  const genericCandidateSet = new Set<HTMLElement>();
  const genericSeen = new Set<HTMLElement>();

  for (const region of genericRegions) {
    const divs = Array.from(region.querySelectorAll<HTMLElement>('div'));
    for (const div of divs) {
      if (genericSeen.has(div)) continue;
      genericSeen.add(div);

      if (primarySet.has(div)) continue;
      if (isAlreadyTranslatedOrInside(div)) continue;
      if (div.querySelector('[data-lumina-block="true"]') !== null) continue;
      if (hasExcludedAncestor(div, root)) continue;
      if (isInsideChromeOrInteractive(div, root)) continue;

      // Never split an ancestor semantic or curated block
      let insidePrimary = false;
      let p: HTMLElement | null = div.parentElement;
      while (p && p !== root) {
        if (primarySet.has(p)) {
          insidePrimary = true;
          break;
        }
        p = p.parentElement;
      }
      if (insidePrimary) continue;

      // Skip wrapper divs that contain semantic or curated candidate blocks
      if (
        div.querySelector(BLOCK_SELECTOR) !== null ||
        div.querySelector(CURATED_SPA_SELECTOR) !== null
      ) {
        continue;
      }

      // Only pick leaf content divs: skip if a non-excluded nested div has text
      let hasTextBearingChildDiv = false;
      for (const childDiv of Array.from(div.querySelectorAll('div'))) {
        if (
          !hasExcludedAncestor(childDiv, div) &&
          extractBlockText(childDiv).length > 0
        ) {
          hasTextBearingChildDiv = true;
          break;
        }
      }
      if (hasTextBearingChildDiv) continue;

      const text = extractBlockText(div);
      if (!isLikelyGenuineGenericProse(text, div)) continue;
      if (!isTranslatableText(text, targetLang)) continue;

      genericCandidateSet.add(div);
    }
  }

  const allCandidates = Array.from(
    new Set<HTMLElement>([...primarySet, ...genericCandidateSet]),
  ).sort(compareDocumentOrder);

  const validCandidateSet = new Set<Element>();
  const textByEl = new Map<HTMLElement, string>();

  for (const el of allCandidates) {
    if (isAlreadyTranslatedOrInside(el)) continue;
    if (el.querySelector('[data-lumina-block="true"]') !== null) continue;
    if (hasExcludedAncestor(el, root)) continue;

    const text = extractBlockText(el);
    if (!text) continue;

    validCandidateSet.add(el);
    textByEl.set(el, text);
  }

  const selected: TranslatableBlock[] = [];

  for (const el of allCandidates) {
    if (!validCandidateSet.has(el)) continue;

    // Avoid duplicating nested blocks: if this element contains any valid
    // descendant candidate block, prefer translating the inner blocks instead.
    let hasValidNestedBlock = false;
    for (const candidate of validCandidateSet) {
      if (candidate !== el && el.contains(candidate)) {
        hasValidNestedBlock = true;
        break;
      }
    }
    if (hasValidNestedBlock) continue;

    const text = textByEl.get(el) ?? '';
    if (!isTranslatableText(text, targetLang)) continue;

    selected.push({ element: el, text });
  }

  return selected;
}

/**
 * Scans `root` for leaf translatable block elements (semantic blocks, curated SPA
 * selectors like X/Twitter/YouTube/Reddit, and generic SPA content divs) without
 * duplicating nested blocks or re-selecting already-translated `[data-lumina-block]`
 * elements.
 */
export function extractTranslatableBlocks(
  root: Element,
  targetLang: TargetLanguageCode,
  scope: TranslationScope = 'full',
): TranslatableBlock[] {
  const roots = resolveExtractionRoot(root, scope);
  if (roots.length === 1 && roots[0] === root) {
    return extractBlocksFromSingleRoot(root, targetLang);
  }

  const seen = new Set<HTMLElement>();
  const combined: TranslatableBlock[] = [];
  for (const subRoot of roots) {
    for (const block of extractBlocksFromSingleRoot(subRoot, targetLang)) {
      if (!seen.has(block.element)) {
        seen.add(block.element);
        combined.push(block);
      }
    }
  }

  // Graceful fallback: if main regions had 0 translatable blocks (and no already-translated blocks), scan full root
  if (
    combined.length === 0 &&
    scope === 'main' &&
    !roots.some((r) => r.querySelector('[data-lumina-block="true"]') !== null)
  ) {
    return extractBlocksFromSingleRoot(root, targetLang);
  }

  combined.sort((a, b) => compareDocumentOrder(a.element, b.element));
  return combined;
}

/**
 * Resolves the nearest translatable block (or already-translated `[data-lumina-block]`
 * for toggle-off) walking upward from a hovered `target` element bounded by `root`.
 */
export function findNearestTranslatableBlock(
  target: Element | null,
  root: Element,
  targetLang: TargetLanguageCode,
): TranslatableBlock | null {
  if (!target || !root.contains(target)) return null;

  // Allow toggling off an already-translated block even when hovering over its <lumina-translation>
  const existingBlock = target.closest<HTMLElement>('[data-lumina-block="true"]');
  if (existingBlock && root.contains(existingBlock)) {
    return {
      element: existingBlock,
      text: extractBlockText(existingBlock),
    };
  }

  if (hasExcludedAncestor(target, root)) return null;

  let current: Element | null = target;
  while (current) {
    if (current instanceof HTMLElement) {
      const tag = current.tagName.toUpperCase();
      const isCurated = current.matches(CURATED_SPA_SELECTOR);
      const isSemantic = BLOCK_TAGS.has(tag);

      if (isCurated || isSemantic) {
        if (
          !hasExcludedAncestor(current, root) &&
          current.querySelector('[data-lumina-block="true"]') === null
        ) {
          const text = extractBlockText(current);
          if (text && isTranslatableText(text, targetLang)) {
            return { element: current, text };
          }
        }
      } else if (tag === 'DIV' && current !== root) {
        if (
          !hasExcludedAncestor(current, root) &&
          !isInsideChromeOrInteractive(current, root) &&
          current.querySelector('[data-lumina-block="true"]') === null &&
          current.querySelector(BLOCK_SELECTOR) === null &&
          current.querySelector(CURATED_SPA_SELECTOR) === null
        ) {
          let hasTextBearingChildDiv = false;
          for (const childDiv of Array.from(current.querySelectorAll('div'))) {
            if (
              !hasExcludedAncestor(childDiv, current) &&
              extractBlockText(childDiv).length > 0
            ) {
              hasTextBearingChildDiv = true;
              break;
            }
          }
          if (!hasTextBearingChildDiv) {
            const text = extractBlockText(current);
            if (
              isLikelyGenuineGenericProse(text, current) &&
              isTranslatableText(text, targetLang)
            ) {
              return { element: current, text };
            }
          }
        }
      }
    }

    if (current === root) break;
    current = current.parentElement;
  }

  return null;
}
