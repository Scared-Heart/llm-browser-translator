/**
 * 商店截图用的演示页面与「模拟 LLM」中英对照词典。
 * 只服务于 scripts/store-assets/capture-store-assets.mjs，不进入扩展产物。
 */

/** 演示文章：英文原文 → 中文译文（模拟 LLM 按段返回） */
export const ARTICLE_PARAGRAPHS = [
  {
    en: 'Large language models have quietly changed the way we read the web. Instead of copying a paragraph into a separate tool, readers now expect translations to appear right beside the original text.',
    zh: '大语言模型正在悄然改变我们阅读网页的方式。读者不再需要把段落复制到另一个工具里，而是希望译文直接出现在原文旁边。',
  },
  {
    en: 'Bilingual reading keeps the author’s voice intact. You can glance at the translation when a sentence is tricky, then return to the original without losing your place.',
    zh: '双语对照阅读完整保留了作者的语气。遇到难懂的句子时瞥一眼译文，再回到原文，阅读位置也不会丢失。',
  },
  {
    en: 'Because the model sees the page title and surrounding context, technical terms and product names are translated consistently across the whole article.',
    zh: '由于模型能看到页面标题与上下文，专业术语和产品名称在整篇文章中都能保持一致的译法。',
  },
  {
    en: 'Bring your own API key, pick the model you trust, and keep every setting stored locally in your browser.',
    zh: '自带 API 密钥，选择你信任的模型，所有设置都只保存在你自己的浏览器本地。',
  },
];

export const ARTICLE_TITLE = {
  en: 'Reading the Web in Two Languages',
  zh: '用两种语言阅读网页',
};

/** 划词翻译演示句 */
export const SELECTION_SAMPLE = {
  en: 'Bilingual reading keeps the author’s voice intact.',
  zh: '双语对照阅读完整保留了作者的语气，同时让你随时对照理解难懂的句子。',
};

/** YouTube 演示字幕（手动字幕轨） */
export const SUBTITLE_LINES = [
  { start: 0, dur: 3000, en: 'Welcome back to the channel, everyone.', zh: '欢迎大家回到频道。' },
  { start: 3000, dur: 3500, en: 'Today we look at how translation models understand context.', zh: '今天我们来看看翻译模型是如何理解上下文的。' },
  { start: 6500, dur: 3500, en: 'Good subtitles should be accurate, natural and perfectly in sync.', zh: '好的字幕应当准确、自然，并且与画面完美同步。' },
  { start: 10000, dur: 3000, en: 'Thanks for watching, and see you next time.', zh: '感谢观看，我们下次再见。' },
];

const DICT = new Map();
for (const p of ARTICLE_PARAGRAPHS) DICT.set(p.en, p.zh);
DICT.set(ARTICLE_TITLE.en, ARTICLE_TITLE.zh);
DICT.set(SELECTION_SAMPLE.en, SELECTION_SAMPLE.zh);
DICT.set('Essay · Language & Technology', '随笔 · 语言与技术');
DICT.set('Essay · Language &amp; Technology', '随笔 · 语言与技术');
DICT.set('8 min read · December 2026', '阅读约 8 分钟 · 2026 年 12 月');
for (const s of SUBTITLE_LINES) DICT.set(s.en, s.zh);

/** 模拟 LLM：查词典，查不到原样返回（避免出现测试占位符） */
export function mockTranslate(text) {
  const key = String(text ?? '').trim();
  return DICT.get(key) ?? key;
}

export const ARTICLE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${ARTICLE_TITLE.en} — Lumen Journal</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; color: #1f2430; background: #f6f5f1; }
  header.site { display: flex; align-items: center; justify-content: space-between; padding: 18px 64px; border-bottom: 1px solid #e4e1d8; background: #fbfaf7; font-family: -apple-system, "Segoe UI", sans-serif; }
  .brand { font-weight: 700; letter-spacing: .02em; font-size: 18px; color: #1f2430; }
  nav a { margin-left: 26px; color: #6b6f7a; text-decoration: none; font-size: 14px; }
  main { max-width: 760px; margin: 0 auto; padding: 40px 24px 80px; }
  .kicker { font-family: -apple-system, "Segoe UI", sans-serif; font-size: 13px; letter-spacing: .12em; text-transform: uppercase; color: #7c5cff; font-weight: 600; }
  h1 { font-size: 40px; line-height: 1.15; margin: 10px 0 12px; }
  .meta { font-family: -apple-system, "Segoe UI", sans-serif; color: #8a8d96; font-size: 14px; margin-bottom: 26px; }
  article p { font-size: 19px; line-height: 1.7; margin: 0 0 20px; }
</style>
</head>
<body>
  <header class="site">
    <div class="brand">Lumen Journal</div>
    <nav><a href="#">Essays</a><a href="#">Tools</a><a href="#">About</a></nav>
  </header>
  <main>
    <div class="kicker">Essay · Language &amp; Technology</div>
    <article>
      <h1>${ARTICLE_TITLE.en}</h1>
      <div class="meta">8 min read · December 2026</div>
      ${ARTICLE_PARAGRAPHS.map((p) => `<p>${p.en}</p>`).join('\n      ')}
    </article>
  </main>
</body>
</html>`;

/** 生成 YouTube 风格演示页（仅用于截图；画面为纯 CSS 渐变，不含任何第三方素材） */
export function buildYoutubeFixture(videoId) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>How Translation Models Understand Context</title>
<style>
  body { margin: 0; font-family: Roboto, -apple-system, "Segoe UI", Arial, sans-serif; background: #0f0f0f; color: #f1f1f1; }
  #page-manager { width: 1136px; margin: 0 auto; padding: 22px 0; }
  #movie_player { position: relative; width: 1136px; height: 639px; overflow: hidden; border-radius: 12px;
    background:
      radial-gradient(ellipse 60% 50% at 70% 30%, rgba(255,196,120,.55), transparent 70%),
      radial-gradient(ellipse 80% 60% at 20% 80%, rgba(76,110,245,.55), transparent 70%),
      linear-gradient(160deg, #1d2b64 0%, #3a2f6b 45%, #f8a76b 100%); }
  .scene-sun { position: absolute; width: 150px; height: 150px; border-radius: 50%; left: 700px; top: 130px; background: radial-gradient(circle, #ffe7b3, #ffb86b 60%, rgba(255,184,107,0) 72%); }
  .scene-hill1 { position: absolute; left: -80px; right: -80px; bottom: -160px; height: 360px; border-radius: 50% 50% 0 0; background: linear-gradient(#2b2350, #15112c); }
  .scene-hill2 { position: absolute; left: 380px; width: 900px; bottom: -220px; height: 400px; border-radius: 50% 50% 0 0; background: linear-gradient(#3b2f6e, #1b1538); }
  #movie_player video { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ytp-caption-window-container { position: absolute; left: 0; right: 0; bottom: 60px; text-align: center; }
  .ytp-chrome-bottom { position: absolute; left: 12px; right: 12px; bottom: 0; height: 48px; display: flex; justify-content: space-between; align-items: center; }
  .ytp-progress { position: absolute; left: 12px; right: 12px; bottom: 48px; height: 4px; background: rgba(255,255,255,.3); border-radius: 2px; }
  .ytp-progress::after { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 38%; background: #ff3b5c; border-radius: 2px; }
  .ytp-left-controls, .ytp-right-controls { display: flex; align-items: center; }
  .ytp-time { font-size: 13px; color: #eee; margin-left: 6px; }
  .ytp-button { width: 48px; height: 48px; border: 0; background: transparent; color: #fff; cursor: pointer; font-size: 15px; }
  h1#video-title { font-size: 21px; margin: 16px 0 8px; font-weight: 600; }
  .channel { display: flex; align-items: center; gap: 12px; color: #aaa; font-size: 14px; }
  .avatar { width: 38px; height: 38px; border-radius: 50%; background: linear-gradient(135deg, #7c5cff, #22d3ee); }
</style>
</head>
<body>
  <ytd-app>
    <div id="page-manager">
      <ytd-player id="ytd-player">
        <div id="movie_player" class="html5-video-player">
          <div class="scene-sun"></div><div class="scene-hill2"></div><div class="scene-hill1"></div>
          <video class="html5-main-video"></video>
          <div class="ytp-caption-window-container" id="ytp-caption-window-container"></div>
          <div class="ytp-progress"></div>
          <div class="ytp-chrome-bottom">
            <div class="ytp-left-controls"><button class="ytp-play-button ytp-button" aria-label="Pause">❚❚</button><span class="ytp-time">0:04 / 0:13</span></div>
            <div class="ytp-right-controls">
              <button class="ytp-subtitles-button ytp-button" aria-pressed="false" aria-label="Subtitles/closed captions">CC</button>
              <button class="ytp-settings-button ytp-button" aria-label="Settings">⚙</button>
              <button class="ytp-fullscreen-button ytp-button" aria-label="Full screen">⛶</button>
            </div>
          </div>
        </div>
      </ytd-player>
      <h1 id="video-title">How Translation Models Understand Context</h1>
      <div class="channel"><div class="avatar"></div><div><div style="color:#f1f1f1;font-weight:600">Lumen Labs</div><div>128K subscribers</div></div></div>
    </div>
  </ytd-app>
  <script src="/yt-fixture.js"></script>
</body>
</html>`;

  const js = `
  const VID = ${JSON.stringify(videoId)};
  const tracks = [{ baseUrl: '/api/timedtext?v=' + VID + '&lang=en', languageCode: 'en', name: { simpleText: 'English' } }];
  function buildPlayerResponse() {
    return { videoDetails: { videoId: VID, title: document.title }, captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } } };
  }
  window.ytInitialPlayerResponse = buildPlayerResponse();
  document.getElementById('movie_player').getPlayerResponse = buildPlayerResponse;
  window.__ytSeek = (sec) => { document.querySelector('video').currentTime = sec; };
  `;

  const timedtext = JSON.stringify({
    events: SUBTITLE_LINES.map((s) => ({ tStartMs: s.start, dDurationMs: s.dur, segs: [{ utf8: s.en }] })),
  });

  return { html, js, timedtext };
}

/** 设置页截图左侧的说明栏 + 宣传小图 HTML 都复用的品牌色 */
export const BRAND = {
  deep: '#181848',
  violet: '#7c5cff',
  cyan: '#22d3ee',
};
