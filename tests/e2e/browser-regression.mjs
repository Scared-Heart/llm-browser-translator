import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(ROOT, 'dist');

const EMOJI_SVG_DATA =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"><text x="2" y="18" font-size="18">🤓</text></svg>',
  );

/* ---------------- Deterministic Mock OpenAI Server & Fixture Pages ---------------- */

const X_FIXTURE_CSS = `
  body {
    margin: 0;
    padding: 24px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #ffffff;
    color: #0f1419;
  }
  main {
    max-width: 620px;
    margin: 0 auto;
  }
  .profile-box {
    padding: 12px 16px;
    border: 1px solid #eff3f4;
    border-radius: 12px;
    margin-bottom: 14px;
  }
  article[data-testid="tweet"] {
    padding: 14px 16px;
    border: 1px solid #eff3f4;
    border-radius: 12px;
    margin-bottom: 12px;
  }
  [data-testid="User-Name"] {
    display: flex;
    gap: 6px;
    font-size: 13px;
    color: #536471;
    margin-bottom: 6px;
  }
  [data-testid="tweetText"] {
    font-size: 15px;
    line-height: 22px;
    color: rgb(15, 20, 25);
  }
  .quote-box {
    margin-top: 8px;
    padding: 10px 12px;
    border: 1px solid #cfd9de;
    border-radius: 10px;
  }
  [data-testid="card.wrapper"] {
    margin-top: 8px;
    padding: 10px 12px;
    border: 1px solid #cfd9de;
    border-radius: 10px;
  }
  .actions {
    display: flex;
    gap: 18px;
    margin-top: 8px;
    font-size: 12px;
    color: #536471;
  }
  img.emoji {
    width: 18px;
    height: 18px;
    vertical-align: -3px;
  }
  .composer-box {
    margin: 16px 0;
    padding: 12px;
    border: 1px solid #cfd9de;
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  #reply-textarea {
    width: 100%;
    min-height: 54px;
    padding: 8px;
    font-size: 14px;
    box-sizing: border-box;
  }
  #reply-editable {
    min-height: 44px;
    padding: 8px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    font-size: 14px;
  }
`;

const X_FIXTURE_JS = `
  const timeline = document.getElementById('timeline');
  const appendBtn = document.getElementById('append-tweets-btn');

  // Track original direct child references of every initial tweetText for React Fiber ownership assertions
  const trackedTweetChildren = [];
  function trackTweetText(el) {
    const children = Array.from(el.children).filter(
      (c) => c.tagName.toUpperCase() !== 'LUMINA-TRANSLATION',
    );
    trackedTweetChildren.push({ parent: el, children });
  }
  document.querySelectorAll('[data-testid="tweetText"]').forEach(trackTweetText);

  window.__verifyReactChildOwnership = () => {
    const violations = [];
    for (const entry of trackedTweetChildren) {
      if (!entry.parent.isConnected) continue;
      for (const child of entry.children) {
        if (child.parentElement !== entry.parent) {
          violations.push({
            childTag: child.tagName,
            childId: child.id || '',
            expectedParentTestId: entry.parent.getAttribute('data-testid'),
            actualParentTag: child.parentElement ? child.parentElement.tagName : null,
          });
        }
      }
    }
    return {
      trackedBlocks: trackedTweetChildren.length,
      violations,
      origWrappers: document.querySelectorAll('[data-lumina-orig]').length,
    };
  };

  window.__appendDynamicTweets = () => {
    const items = [
      {
        id: 'dynamic-tweet-1',
        author: 'Dynamic User One',
        handle: '@dyn_one',
        text: 'First dynamically mounted tweet simulating X infinite scroll.',
      },
      {
        id: 'dynamic-tweet-2',
        author: 'Dynamic User Two',
        handle: '@dyn_two',
        text: 'Second dynamically mounted tweet automatically translated via MutationObserver.',
      },
    ];
    for (const item of items) {
      const article = document.createElement('article');
      article.id = item.id;
      article.setAttribute('data-testid', 'tweet');

      const meta = document.createElement('div');
      meta.setAttribute('data-testid', 'User-Name');
      const author = document.createElement('span');
      author.textContent = item.author;
      const handle = document.createElement('span');
      handle.textContent = item.handle;
      const time = document.createElement('time');
      time.textContent = '1m';
      meta.append(author, handle, time);

      const textDiv = document.createElement('div');
      textDiv.setAttribute('data-testid', 'tweetText');
      textDiv.setAttribute('lang', 'en');
      textDiv.setAttribute('dir', 'auto');
      const span = document.createElement('span');
      span.id = item.id + '-span';
      span.textContent = item.text;
      textDiv.appendChild(span);

      article.append(meta, textDiv);
      timeline.appendChild(article);
      trackTweetText(textDiv);
    }
  };

  appendBtn.addEventListener('click', () => {
    window.__appendDynamicTweets();
  });
`;

const X_FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>X Timeline Fixture</title>
    <link rel="stylesheet" href="/x-fixture.css" />
  </head>
  <body>
    <main id="timeline" role="main">
      <div class="profile-box">
        <div data-testid="User-Name"><span>Lumina Lab</span><span>@lumina_lab</span></div>
        <div id="user-bio" data-testid="UserDescription" dir="auto">
          <span>Shipping React-safe bilingual browser translation for modern SPAs.</span>
        </div>
      </div>

      <article id="tweet-en" data-testid="tweet">
        <div data-testid="User-Name">
          <a href="#alice"><span>Alice Dev</span><span>@alice_dev</span></a>
          <time>2h</time>
        </div>
        <div id="tweet-en-text" data-testid="tweetText" lang="en" dir="auto"><span id="t1-span-1">Testing X translation with </span><a id="t1-link" href="#ai">#WebExtensions</a><span id="t1-span-2"> and emoji </span><img id="t1-emoji" class="emoji" alt="🤓" src="${EMOJI_SVG_DATA}" /><span id="t1-span-3"> right now!</span></div>
        <div class="actions" role="group">
          <span role="button" data-testid="reply">18</span>
          <span role="button" data-testid="retweet">64</span>
          <span role="button" data-testid="like">1.2K</span>
        </div>
      </article>

      <article id="tweet-ja" data-testid="tweet">
        <div data-testid="User-Name">
          <span>Haruka Mori</span><span>@haruka_ui</span><time>3h</time>
        </div>
        <div id="tweet-ja-text" data-testid="tweetText" lang="ja" dir="auto"><span id="t2-span">リアルタイムの二言語翻訳があると海外の技術議論を追いやすくなります。</span></div>
      </article>

      <article id="tweet-quote-card" data-testid="tweet">
        <div data-testid="User-Name">
          <span>Marcus Lee</span><span>@mlee_eng</span><time>4h</time>
        </div>
        <div id="tweet-quote-outer" data-testid="tweetText" lang="en" dir="auto"><span id="t3-outer-span">Worth reading this breakdown on non-reparenting DOM architecture.</span></div>
        <div class="quote-box">
          <div id="tweet-quote-inner" data-testid="tweetText" lang="en" dir="auto"><span id="t3-inner-span">Never reparent React Fiber children inside virtualized feeds.</span></div>
        </div>
        <div data-testid="card.wrapper">
          <div data-testid="card.layoutSmall.detail">
            <div>example.com</div>
            <div id="card-headline" dir="auto"><span>Resilient Browser Extensions on Modern SPAs</span></div>
          </div>
        </div>
      </article>

      <article id="tweet-zh-short" data-testid="tweet">
        <div data-testid="User-Name">
          <span>Lin</span><span>@lin_cn</span><time>5h</time>
        </div>
        <div id="tweet-zh-2char" data-testid="tweetText" lang="zh" dir="auto"><span>可以</span></div>
      </article>

      <article id="tweet-zh-full" data-testid="tweet">
        <div data-testid="User-Name">
          <span>Chen</span><span>@chen_cn</span><time>6h</time>
        </div>
        <div id="tweet-zh-long" data-testid="tweetText" lang="zh" dir="auto"><span>这是一条本身就是中文的推文，不需要再次翻译。</span></div>
      </article>

      <pre id="code-block"><code>const neverTranslate = "keep code untouched";</code></pre>
      <p id="notranslate-block" class="notranslate">This notranslate block must never be translated.</p>

      <div class="composer-box notranslate">
        <textarea id="reply-textarea" placeholder="Reply with triple-space"></textarea>
        <div id="reply-editable" contenteditable="true" role="textbox"></div>
      </div>

      <button id="append-tweets-btn" type="button">Append Dynamic Tweets</button>
    </main>
    <script src="/x-fixture.js"></script>
  </body>
</html>`;

const ARTICLE_FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Standard Article Fixture</title>
  </head>
  <body>
    <header id="art-header">
      <p id="art-header-p">Global site announcement header outside main.</p>
      <nav id="art-nav">
        <p id="art-nav-p">Navigation link description outside main.</p>
      </nav>
    </header>
    <aside id="art-aside">
      <p id="art-aside-p">Recommended sidebar stories outside main content.</p>
    </aside>
    <main>
      <article>
        <h1 id="art-h1">Understanding Resilient Browser Translation</h1>
        <p id="art-p1">Modern extensions must translate structured prose accurately without disturbing code snippets.</p>
        <blockquote id="art-quote">Streaming responses make interactive reading feel instantaneous.</blockquote>
        <ul>
          <li id="art-li1">Preserve original typography and inline links seamlessly.</li>
          <li id="art-li2">Restore the page DOM cleanly on toggle.</li>
        </ul>
        <pre id="art-pre"><code>export function untouched() { return 42; }</code></pre>
        <p id="art-notranslate" class="notranslate">Do not translate this protected paragraph.</p>
      </article>
    </main>
    <footer id="art-footer">
      <p id="art-footer-p">Copyright legal disclaimer in footer outside main.</p>
    </footer>
  </body>
</html>`;

/* ---------------- YouTube 模拟页（经 context.route 挂到 https://www.youtube.com） ---------------- */

const YT_VIDEO_A = 'ytVideoA001';
const YT_VIDEO_B = 'ytVideoB002';
const YT_VIDEO_C = 'ytLiveC0003';
const YT_SENTENCES_A = [
  { start: 1000, text: 'Welcome back to the channel everyone.' },
  { start: 3200, text: 'Today we explore how subtitles get translated.' },
  { start: 8000, text: 'Thanks for watching and see you soon.' },
];

/** 生成 ASR 风格 json3：每 4 个词一行事件、逐词 tOffsetMs、行间插入 aAppend 换行事件 */
function buildAsrJson3(sentences) {
  const words = [];
  for (const sentence of sentences) {
    sentence.text.split(' ').forEach((w, i) => words.push({ t: sentence.start + i * 300, w }));
  }
  const events = [{ tStartMs: 0, dDurationMs: 600000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 }];
  for (let i = 0; i < words.length; i += 4) {
    const chunk = words.slice(i, i + 4);
    const start = chunk[0].t;
    events.push({
      tStartMs: start,
      dDurationMs: 3600,
      wWinId: 1,
      segs: chunk.map((item, j) => ({
        utf8: j === 0 ? item.w : ` ${item.w}`,
        tOffsetMs: item.t - start,
        acAsrConf: 0,
      })),
    });
    events.push({ tStartMs: start + 1200, dDurationMs: 10, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] });
  }
  return JSON.stringify({ wireMagic: 'pb3', events });
}

const YT_MANUAL_B = JSON.stringify({
  events: [
    { tStartMs: 0, dDurationMs: 3000, segs: [{ utf8: 'This is the second video.' }] },
    { tStartMs: 3000, dDurationMs: 3000, segs: [{ utf8: 'Manual captions are precise.' }] },
  ],
});

const YT_FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Lumina YouTube Fixture - YouTube</title>
    <style>
      body { margin: 0; font-family: Roboto, Arial, sans-serif; background: #0f0f0f; color: #f1f1f1; }
      #page-manager { max-width: 900px; margin: 0 auto; padding: 20px; }
      #movie_player { position: relative; width: 854px; height: 480px; background: #000; overflow: hidden; }
      #movie_player video { width: 100%; height: 100%; }
      .ytp-caption-window-container { position: absolute; left: 0; right: 0; bottom: 60px; text-align: center; }
      .ytp-caption-segment { background: rgba(8,8,8,.75); color: #fff; font-size: 20px; padding: 2px 6px; }
      .ytp-chrome-bottom { position: absolute; left: 12px; right: 12px; bottom: 0; height: 48px; display: flex; justify-content: space-between; }
      .ytp-right-controls { display: flex; align-items: center; }
      .ytp-button { width: 48px; height: 48px; border: 0; background: transparent; color: #fff; cursor: pointer; }
    </style>
  </head>
  <body>
    <ytd-app>
      <div id="page-manager">
        <ytd-player id="ytd-player">
          <div id="movie_player" class="html5-video-player ytp-autohide">
            <video class="html5-main-video"></video>
            <div class="ytp-caption-window-container" id="ytp-caption-window-container"></div>
            <div class="ytp-chrome-bottom">
              <div class="ytp-left-controls"><button class="ytp-play-button ytp-button" aria-label="Play">▶</button></div>
              <div class="ytp-right-controls">
                <button class="ytp-subtitles-button ytp-button" id="native-cc" aria-pressed="false" aria-label="Subtitles/closed captions">CC</button>
                <button class="ytp-settings-button ytp-button" aria-label="Settings">⚙</button>
              </div>
            </div>
          </div>
        </ytd-player>
        <h1 id="video-title">How Bilingual Subtitles Work In Modern Browsers</h1>
        <div id="description"><p id="description-p">This video explains how subtitles are captured and translated in real time.</p></div>
      </div>
    </ytd-app>
    <script src="/yt-fixture.js"></script>
  </body>
</html>`;

const YT_FIXTURE_JS = `
  const VIDEOS = {
    ${YT_VIDEO_A}: { title: 'Video A ASR', tracks: [{ baseUrl: '/api/timedtext?v=${YT_VIDEO_A}&lang=en&kind=asr', languageCode: 'en', kind: 'asr' }] },
    ${YT_VIDEO_B}: { title: 'Video B Manual', tracks: [{ baseUrl: '/api/timedtext?v=${YT_VIDEO_B}&lang=en', languageCode: 'en' }] },
    ${YT_VIDEO_C}: { title: 'Live Stream C', tracks: [] },
  };
  const player = document.getElementById('movie_player');
  const cc = document.getElementById('native-cc');
  const captionContainer = document.getElementById('ytp-caption-window-container');
  let liveTimer = null;

  function currentVideoId() {
    return new URL(location.href).searchParams.get('v') || '';
  }

  function buildPlayerResponse(vid) {
    const meta = VIDEOS[vid];
    return {
      videoDetails: { videoId: vid, title: meta ? meta.title : '' },
      captions: meta && meta.tracks.length
        ? { playerCaptionsTracklistRenderer: { captionTracks: meta.tracks.map((t) => ({ ...t, name: { simpleText: t.languageCode } })) } }
        : undefined,
    };
  }

  window.ytInitialPlayerResponse = buildPlayerResponse(currentVideoId());
  player.getPlayerResponse = () => buildPlayerResponse(currentVideoId());

  function renderNativeCaption(text) {
    captionContainer.replaceChildren();
    if (!text) return;
    const win = document.createElement('div');
    win.className = 'caption-window';
    const seg = document.createElement('span');
    seg.className = 'ytp-caption-segment';
    seg.textContent = text;
    win.appendChild(seg);
    captionContainer.appendChild(win);
  }

  // 模拟原生 CC：开启时播放器带 pot 令牌自行请求字幕（fetch），直播则逐句刷新 DOM 字幕
  cc.addEventListener('click', () => {
    const on = cc.getAttribute('aria-pressed') !== 'true';
    cc.setAttribute('aria-pressed', on ? 'true' : 'false');
    window.__ccClicks = (window.__ccClicks || 0) + 1;
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
    if (!on) { renderNativeCaption(''); return; }
    const vid = currentVideoId();
    const meta = VIDEOS[vid];
    if (meta && meta.tracks.length) {
      fetch(meta.tracks[0].baseUrl + '&fmt=json3&pot=fixture-pot').then((r) => r.text());
    } else {
      const lines = ['Live caption line one', 'Live caption line two'];
      let i = 0;
      renderNativeCaption(lines[0]);
      liveTimer = setInterval(() => { i = (i + 1) % lines.length; renderNativeCaption(lines[i]); }, 1500);
    }
  });

  // 首屏：模拟用户已开 CC，播放器在内容脚本就绪前就用 XHR 拉过字幕（考验 MAIN world 缓冲补发）
  (function preloadWithXhr() {
    const vid = currentVideoId();
    const meta = VIDEOS[vid];
    if (!meta || !meta.tracks.length) return;
    const xhr = new XMLHttpRequest();
    xhr.open('GET', meta.tracks[0].baseUrl + '&fmt=json3&pot=fixture-pot');
    xhr.send();
  })();

  window.__ytSeek = (sec) => { document.querySelector('video').currentTime = sec; };

  // 模拟 YouTube SPA 切视频：pushState + yt-navigate-finish
  window.__ytNavigate = (vid) => {
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
    renderNativeCaption('');
    cc.setAttribute('aria-pressed', 'false');
    history.pushState({}, '', '/watch?v=' + vid);
    document.querySelector('video').currentTime = 0;
    document.getElementById('video-title').textContent = VIDEOS[vid] ? VIDEOS[vid].title : vid;
    document.dispatchEvent(new CustomEvent('yt-navigate-finish', { bubbles: true }));
  };
`;

async function installYoutubeRoutes(context, stats) {
  await context.route('https://www.youtube.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/watch') {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: YT_FIXTURE_HTML });
      return;
    }
    if (url.pathname === '/yt-fixture.js') {
      await route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: YT_FIXTURE_JS });
      return;
    }
    if (url.pathname === '/api/timedtext') {
      const vid = url.searchParams.get('v');
      const hasPot = url.searchParams.has('pot');
      stats.timedtext.push({ vid, hasPot, fmt: url.searchParams.get('fmt') });
      let body = '';
      if (vid === YT_VIDEO_A) body = buildAsrJson3(YT_SENTENCES_A);
      // 视频 B 模拟「必须带 pot 才返回内容」：扩展直接拉取会拿到空响应，需回退到开启原生 CC 截获
      if (vid === YT_VIDEO_B && hasPot) body = YT_MANUAL_B;
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body });
      return;
    }
    await route.fulfill({ status: 204, body: '' });
  });
}

function mockTranslateText(text, systemPrompt = '') {
  const trimmed = text.trim();
  if (trimmed === 'Hello') return '你好';
  if (/English \(English\)/i.test(systemPrompt)) {
    return `[EN] ${trimmed}`;
  }
  return `【译文】${trimmed}`;
}

/** 记录字幕批量请求，供 YouTube 套件断言缓存命中与语境 */
const mockSubtitleRequests = [];

function handleMockSubtitleBatch(userText, res) {
  let payload = null;
  try {
    payload = JSON.parse(userText);
  } catch {
    payload = null;
  }
  const lines = Array.isArray(payload?.lines) ? payload.lines : [];
  mockSubtitleRequests.push(payload);
  const content = JSON.stringify({
    translations: lines.map((line) => ({ id: line.id, text: `【字幕】${line.text}` })),
  });
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      id: 'mock-subtitle',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    }),
  );
}

function handleMockChatCompletions(body, res) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const systemMessage =
    messages.find((m) => m.role === 'system')?.content ?? '';
  const userMessage =
    [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const text = typeof userMessage === 'string' ? userMessage : '';
  const systemText = typeof systemMessage === 'string' ? systemMessage : '';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (body?.stream !== true && /video subtitle translator/i.test(systemText)) {
    handleMockSubtitleBatch(text, res);
    return;
  }

  if (body?.stream === true) {
    const translated = mockTranslateText(text, systemText);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    const chunkSize = Math.max(3, Math.ceil(translated.length / 4));
    const chunks = [];
    for (let i = 0; i < translated.length; i += chunkSize) {
      chunks.push(translated.slice(i, i + chunkSize));
    }

    let idx = 0;
    const timer = setInterval(() => {
      if (idx < chunks.length) {
        const payload = {
          id: 'mock-stream',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: { content: chunks[idx] } }],
        };
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
        idx++;
      } else {
        clearInterval(timer);
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }, 15);
    return;
  }

  // Non-streaming JSON: check for <seg id="i">...</seg> batch payload
  const segRegex = /<seg\s+id=["']?(\d+)["']?\s*>([\s\S]*?)<\/seg>/gi;
  const segments = [];
  let match;
  while ((match = segRegex.exec(text)) !== null) {
    segments.push({ id: match[1], body: match[2] });
  }

  let content;
  if (segments.length > 0) {
    content = segments
      .map((seg) => `<seg id="${seg.id}">${mockTranslateText(seg.body, systemText)}</seg>`)
      .join('\n');
  } else {
    content = mockTranslateText(text, systemText);
  }

  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      id: 'mock-completion',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
    }),
  );
}

async function startFixtureServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      });
      res.end();
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(raw || '{}');
          handleMockChatCompletions(parsed, res);
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: String(err) } }));
        }
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/x-fixture.html') {
      // Strict style-src 'self' + Trusted Types verifies content.css, adoptedStyleSheets, and DOM-only SVGs work under X-grade CSP
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; require-trusted-types-for 'script';",
      });
      res.end(X_FIXTURE_HTML);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/x-fixture.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(X_FIXTURE_CSS);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/x-fixture.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(X_FIXTURE_JS);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/article-fixture.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(ARTICLE_FIXTURE_HTML);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

/* ---------------- Test Runner Helpers ---------------- */

function attachErrorCollectors(page, label, errors) {
  page.on('pageerror', (err) => {
    errors.push(`[${label} pageerror] ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`[${label} console.error] ${msg.text()}`);
    }
  });
}

async function sendTabMessageFromSW(serviceWorker, urlMatch, message, frameId = 0) {
  return serviceWorker.evaluate(
    async ({ urlMatch: targetUrl, message: msg, frameId: fid }) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((t) => (t.url || '').includes(targetUrl));
      if (!tab?.id) {
        throw new Error(`Tab matching ${targetUrl} not found`);
      }
      return chrome.tabs.sendMessage(tab.id, msg, { frameId: fid });
    },
    { urlMatch, message, frameId },
  );
}

/* ---------------- Main Regression Runner ---------------- */

async function main() {
  try {
    await stat(path.join(DIST_DIR, 'manifest.json'));
    await stat(path.join(DIST_DIR, 'content.css'));
  } catch {
    throw new Error('dist/ build missing. Run `npm run build` before `npm run test:e2e`.');
  }

  const results = [];
  const runtimeErrors = [];
  let fixtureServer = null;
  let viteServer = null;
  let context = null;
  let previewBrowser = null;
  let tmpUserDataDir = null;

  async function runSuite(name, fn) {
    const start = Date.now();
    try {
      await fn();
      const ms = Date.now() - start;
      results.push({ name, ok: true, ms });
      console.log(`  ✓ ${name} (${ms}ms)`);
    } catch (err) {
      const ms = Date.now() - start;
      results.push({ name, ok: false, ms, error: err });
      console.error(`  ✗ ${name} (${ms}ms)`);
      console.error(`    ${err instanceof Error ? err.stack || err.message : String(err)}`);
    }
  }

  console.log('\nLumina Translate — Real-Browser MV3 E2E Regression Suite\n');

  try {
    const started = await startFixtureServer();
    fixtureServer = started.server;
    const baseUrl = started.baseUrl;

    tmpUserDataDir = await mkdtemp(path.join(os.tmpdir(), 'lumina-e2e-'));

    context = await chromium.launchPersistentContext(tmpUserDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${DIST_DIR}`,
        `--load-extension=${DIST_DIR}`,
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
      ],
      viewport: { width: 1280, height: 900 },
    });

    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const extensionId = new URL(serviceWorker.url()).host;

    /* ---- Suite 1: Service Worker & Context Menus ---- */
    await runSuite('Suite 1 — Service Worker & Context Menus', async () => {
      assert.ok(extensionId && extensionId.length > 10, 'Extension ID should be resolved');

      const menuCheck = await serviceWorker.evaluate(async () => {
        const checkMenu = (id) =>
          new Promise((resolve) => {
            chrome.contextMenus.update(id, {}, () => {
              const err = chrome.runtime.lastError?.message ?? null;
              resolve({ id, ok: !err, error: err });
            });
          });
        const deadline = Date.now() + 3000;
        let result = { sel: { ok: false, error: null }, page: { ok: false, error: null } };
        while (Date.now() < deadline) {
          const [sel, page] = await Promise.all([
            checkMenu('translate-selection'),
            checkMenu('toggle-page-translate'),
          ]);
          result = { sel, page };
          if (sel.ok && page.ok) return result;
          await new Promise((r) => setTimeout(r, 80));
        }
        return result;
      });

      assert.equal(menuCheck.sel.ok, true, `translate-selection menu missing: ${menuCheck.sel.error}`);
      assert.equal(menuCheck.page.ok, true, `toggle-page-translate menu missing: ${menuCheck.page.error}`);
    });

    /* ---- Suite 2: Options Page ---- */
    await runSuite('Suite 2 — Options Page (9 Providers, Theme Preview, Custom Provider, Persist)', async () => {
      const optionsPage = await context.newPage();
      attachErrorCollectors(optionsPage, 'options', runtimeErrors);
      await optionsPage.goto(`chrome-extension://${extensionId}/options.html`, {
        waitUntil: 'domcontentloaded',
      });

      // Verify all 9 provider cards rendered
      const providerCount = await optionsPage.locator('.lo-provider-card').count();
      assert.equal(providerCount, 9, `Expected 9 provider cards, got ${providerCount}`);

      // Select Custom OpenAI-Compatible provider
      const customCard = optionsPage
        .locator('.lo-provider-card')
        .filter({ hasText: 'Custom OpenAI-Compatible' });
      await customCard.click();

      await optionsPage.locator('[data-el="base-url"]').fill(`${baseUrl}/v1`);
      await optionsPage.locator('[data-el="api-key"]').fill('test-key-e2e');
      await optionsPage.locator('[data-el="model-input"]').fill('mock-llm');

      // Test connection against local mock server
      await optionsPage.locator('[data-el="test-btn"]').click();
      const testResult = optionsPage.locator('[data-el="test-result"]');
      await testResult.waitFor({ state: 'visible', timeout: 10000 });
      await optionsPage.waitForFunction(
        () => {
          const el = document.querySelector('[data-el="test-result"]');
          return Boolean(el && el.classList.contains('ok'));
        },
        null,
        { timeout: 10000 },
      );

      // Verify Preferences tab live theme preview & 7 themes
      await optionsPage.locator('.lo-nav-item[data-tab="preferences"]').click();
      const themePillCount = await optionsPage.locator('[data-theme-pill]').count();
      assert.equal(themePillCount, 7, 'Expected 7 theme pills in Options preferences');
      await optionsPage.locator('[data-theme-pill="mask"]').click();
      const previewTheme = await optionsPage
        .locator('[data-el="theme-preview-tr"]')
        .getAttribute('data-theme');
      assert.equal(previewTheme, 'mask', 'Live preview should update to mask theme');
      await optionsPage.locator('[data-theme-pill="left-border"]').click();

      // Save settings
      await optionsPage.locator('[data-el="save-btn"]').click();
      await optionsPage.waitForFunction(
        () => {
          const hint = document.querySelector('[data-el="dirty-hint"]');
          return hint?.textContent?.includes('所有更改已保存');
        },
        null,
        { timeout: 5000 },
      );

      // Reload options page & verify persisted settings
      await optionsPage.reload({ waitUntil: 'domcontentloaded' });
      await optionsPage.waitForFunction(
        (expectedUrl) => {
          const urlInput = document.querySelector('[data-el="base-url"]');
          return urlInput && urlInput.value === expectedUrl;
        },
        `${baseUrl}/v1`,
        { timeout: 5000 },
      );

      assert.equal(await optionsPage.locator('[data-el="base-url"]').inputValue(), `${baseUrl}/v1`);
      assert.equal(await optionsPage.locator('[data-el="api-key"]').inputValue(), 'test-key-e2e');
      assert.equal(await optionsPage.locator('[data-el="model-input"]').inputValue(), 'mock-llm');

      await optionsPage.close();
    });

    /* ---- Suite 3: X-like Tweet Page Floating Ball, Themes (mask blur), Replace, Infinite Scroll & Restore ---- */
    const xPage = await context.newPage();
    attachErrorCollectors(xPage, 'x-fixture', runtimeErrors);

    await runSuite(
      'Suite 3 — X-like Page Floating Ball, Theme Switching (mask blur), React Safety, Infinite Scroll & Restore',
      async () => {
        await xPage.goto(`${baseUrl}/x-fixture.html`, { waitUntil: 'networkidle' });

        // Wait for Immersive Floating Side Ball to mount in Shadow DOM (under strict CSP + Trusted Types)
        await xPage.waitForFunction(
          () => Boolean(document.getElementById('lumina-floating-ball-host')?.shadowRoot?.querySelector('.ball-btn')),
          null,
          { timeout: 8000 },
        );

        // Primary click on Floating Ball translates page
        await xPage.evaluate(() => {
          const ball = document.getElementById('lumina-floating-ball-host')?.shadowRoot?.querySelector('.ball-btn');
          if (!ball) throw new Error('Floating ball button missing');
          ball.click();
        });

        // Wait until floating ball status reaches done (6/6) and title translates
        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
            const title = shadow?.querySelector('.panel-title')?.textContent || '';
            const state = shadow?.querySelector('.ball-btn')?.getAttribute('data-state');
            return state === 'done' && title.includes('已完成 6/6');
          },
          null,
          { timeout: 15000 },
        );

        const initialCheck = await xPage.evaluate(() => {
          const getDoneText = (id) => {
            const el = document.getElementById(id);
            const tr = el?.querySelector('lumina-translation[data-state="done"]');
            return tr?.textContent ?? null;
          };
          return {
            bio: getDoneText('user-bio'),
            tweetEn: getDoneText('tweet-en-text'),
            tweetJa: getDoneText('tweet-ja-text'),
            quoteOuter: getDoneText('tweet-quote-outer'),
            quoteInner: getDoneText('tweet-quote-inner'),
            cardHeadline: getDoneText('card-headline'),
            zh2Char: document.getElementById('tweet-zh-2char')?.querySelector('lumina-translation') !== null,
            zhLong: document.getElementById('tweet-zh-long')?.querySelector('lumina-translation') !== null,
            codeBlock: document.getElementById('code-block')?.querySelector('lumina-translation') !== null,
            notranslate: document.getElementById('notranslate-block')?.querySelector('lumina-translation') !== null,
            docTitle: document.title,
            reactOwnership: window.__verifyReactChildOwnership(),
          };
        });

        assert.ok(initialCheck.bio?.includes('【译文】'), 'UserDescription should be translated');
        assert.ok(initialCheck.tweetEn?.includes('【译文】'), 'English tweet should be translated');
        assert.ok(initialCheck.tweetEn?.includes('🤓'), 'Emoji <img alt="🤓"> should be preserved');
        assert.ok(initialCheck.tweetJa?.includes('【译文】'), 'Japanese tweet should be translated');
        assert.ok(initialCheck.quoteOuter?.includes('【译文】'), 'Outer quote tweet should be translated');
        assert.ok(initialCheck.quoteInner?.includes('【译文】'), 'Inner quote tweet should be translated');
        assert.ok(initialCheck.cardHeadline?.includes('【译文】'), 'Link card headline should be translated');
        assert.ok(initialCheck.docTitle.includes('【译文】X Timeline Fixture'), `Expected translated document.title, got: ${initialCheck.docTitle}`);

        assert.equal(initialCheck.zh2Char, false, '2-char Chinese reply "可以" must NOT be translated');
        assert.equal(initialCheck.zhLong, false, 'Full Chinese tweet must NOT be translated');
        assert.equal(initialCheck.codeBlock, false, '<pre><code> must NOT be translated');
        assert.equal(initialCheck.notranslate, false, '.notranslate must NOT be translated');

        // React Fiber safety check: zero reparenting
        assert.equal(initialCheck.reactOwnership.origWrappers, 0, 'Must have 0 [data-lumina-orig] wrappers');
        assert.deepEqual(initialCheck.reactOwnership.violations, []);

        // Hover floating ball -> quick panel opens -> switch theme to 'mask' (blur mode)
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const dock = shadow?.querySelector('.dock');
          dock?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        });
        await xPage.waitForFunction(
          () => Boolean(document.getElementById('lumina-floating-ball-host')?.shadowRoot?.querySelector('.dock.open')),
          null,
          { timeout: 3000 },
        );

        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const maskChip = shadow?.querySelector('.theme-chip[data-theme="mask"]');
          if (!maskChip) throw new Error('mask theme chip not found');
          maskChip.click();
        });

        const maskCheck = await xPage.evaluate(() => {
          const trs = Array.from(document.querySelectorAll('lumina-translation'));
          const allMask = trs.length > 0 && trs.every((t) => t.getAttribute('data-theme') === 'mask');
          const filter = trs[0] ? getComputedStyle(trs[0]).filter : '';
          return { count: trs.length, allMask, filter };
        });
        assert.equal(maskCheck.allMask, true, 'All <lumina-translation> elements must switch to data-theme="mask"');
        assert.ok(maskCheck.filter.includes('blur'), `Expected blur filter for mask theme, got: ${maskCheck.filter}`);

        // Switch to replace mode via Floating Ball quick panel
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const btn = shadow?.querySelector('.seg-btn[data-mode="replace"]');
          if (!btn) throw new Error('replace seg-btn not found');
          btn.click();
        });

        const replaceCheck = await xPage.evaluate(() => {
          const tweetEl = document.getElementById('tweet-en-text');
          const origSpan = document.getElementById('t1-span-1');
          const trEl = tweetEl?.querySelector('lumina-translation');
          return {
            mode: tweetEl?.getAttribute('data-lumina-mode'),
            origDisplay: origSpan ? getComputedStyle(origSpan).display : null,
            trDisplay: trEl ? getComputedStyle(trEl).display : null,
            trFontSize: trEl ? parseFloat(getComputedStyle(trEl).fontSize) : 0,
            trFilter: trEl ? getComputedStyle(trEl).filter : '',
            reactOwnership: window.__verifyReactChildOwnership(),
          };
        });

        assert.equal(replaceCheck.mode, 'replace');
        assert.equal(replaceCheck.origDisplay, 'none', 'Original span must be hidden in replace mode');
        assert.equal(replaceCheck.trDisplay, 'block', 'Translation must remain visible in replace mode');
        assert.ok(replaceCheck.trFontSize >= 14, `Expected preserved non-zero fontSize, got ${replaceCheck.trFontSize}`);
        assert.equal(replaceCheck.trFilter, 'none', 'Replace mode must never stay blurred');
        assert.deepEqual(replaceCheck.reactOwnership.violations, []);

        // Switch back to bilingual mode & left-border theme
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          shadow?.querySelector('.seg-btn[data-mode="bilingual"]')?.click();
          shadow?.querySelector('.theme-chip[data-theme="left-border"]')?.click();
        });

        const bilingualAgain = await xPage.evaluate(() => {
          const tweetEl = document.getElementById('tweet-en-text');
          const origSpan = document.getElementById('t1-span-1');
          return {
            mode: tweetEl?.getAttribute('data-lumina-mode'),
            origDisplay: origSpan ? getComputedStyle(origSpan).display : null,
          };
        });
        assert.equal(bilingualAgain.mode, 'bilingual');
        assert.notEqual(bilingualAgain.origDisplay, 'none', 'Original span must be visible again in bilingual mode');

        // Infinite scroll / MutationObserver: dynamically append 2 new English tweets
        await xPage.locator('#append-tweets-btn').click();
        await xPage.locator('#dynamic-tweet-2').scrollIntoViewIfNeeded();

        await xPage.waitForFunction(
          () => {
            const d1 = document.querySelector('#dynamic-tweet-1 lumina-translation[data-state="done"]');
            const d2 = document.querySelector('#dynamic-tweet-2 lumina-translation[data-state="done"]');
            return Boolean(d1 && d2);
          },
          null,
          { timeout: 15000 },
        );

        const dynamicCheck = await xPage.evaluate(() => ({
          d1Text: document.querySelector('#dynamic-tweet-1 lumina-translation')?.textContent ?? '',
          d2Text: document.querySelector('#dynamic-tweet-2 lumina-translation')?.textContent ?? '',
          reactOwnership: window.__verifyReactChildOwnership(),
        }));
        assert.ok(dynamicCheck.d1Text.includes('【译文】'), 'Dynamic tweet 1 should auto-translate');
        assert.ok(dynamicCheck.d2Text.includes('【译文】'), 'Dynamic tweet 2 should auto-translate');
        assert.deepEqual(dynamicCheck.reactOwnership.violations, []);

        // Restore original page via Floating Ball
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const btn = shadow?.querySelector('button[data-action="restore-page"]');
          if (!btn) throw new Error('restore-page button not found');
          btn.click();
        });

        const restoredCheck = await xPage.evaluate(() => ({
          translations: document.querySelectorAll('lumina-translation').length,
          luminaBlocks: document.querySelectorAll('[data-lumina-block]').length,
          docTitle: document.title,
          reactOwnership: window.__verifyReactChildOwnership(),
        }));
        assert.equal(restoredCheck.translations, 0, '0 <lumina-translation> should remain after restore');
        assert.equal(restoredCheck.luminaBlocks, 0, '0 [data-lumina-block] should remain after restore');
        assert.equal(restoredCheck.docTitle, 'X Timeline Fixture', 'document.title must restore cleanly');
        assert.deepEqual(restoredCheck.reactOwnership.violations, []);
      },
    );

    /* ---- Suite 4: Selection Popup Streaming & TTS Button ---- */
    await runSuite(
      'Suite 4 — X-like Right-Click & Mouse-Selection Streaming Translation + TTS Button',
      async () => {
        await sendTabMessageFromSW(
          serviceWorker,
          '/x-fixture.html',
          {
            type: 'TRANSLATE_SELECTION_TEXT',
            payload: { text: 'Testing X right-click selection streaming' },
          },
          0,
        );

        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            const res = shadow?.querySelector('.result');
            const cursor = shadow?.querySelector('.cursor');
            return Boolean(res && res.textContent?.includes('【译文】') && !cursor);
          },
          null,
          { timeout: 10000 },
        );

        // Verify TTS button exists in Shadow DOM card with Trusted Types-safe SVG
        const hasTtsBtn = await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          const btn = shadow?.querySelector('button[data-action="tts"]');
          return Boolean(btn && btn.querySelector('svg'));
        });
        assert.equal(hasTtsBtn, true, 'TTS button with SVG icon must exist in selection popup');

        // Verify copy button toggles copied state & retry re-translates
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          const copyBtn = shadow?.querySelector('button[title="复制译文"]');
          if (!copyBtn) throw new Error('Copy button missing');
          copyBtn.click();
        });
        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            return Boolean(shadow?.querySelector('button[title="复制译文"].copied'));
          },
          null,
          { timeout: 5000 },
        );

        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          const retryBtn = shadow?.querySelector('button[title="重新翻译"]');
          if (!retryBtn) throw new Error('Retry button missing');
          retryBtn.click();
        });
        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            const res = shadow?.querySelector('.result');
            const cursor = shadow?.querySelector('.cursor');
            return Boolean(res && res.textContent?.includes('【译文】') && !cursor);
          },
          null,
          { timeout: 10000 },
        );

        await xPage.keyboard.press('Escape');
        await xPage.waitForFunction(
          () => !document.getElementById('lumina-selection-host')?.shadowRoot?.querySelector('.card'),
          null,
          { timeout: 5000 },
        );

        // Real mouse drag selection on tweet text -> trigger button -> streaming card
        const spanLoc = xPage.locator('#t1-span-1');
        await spanLoc.scrollIntoViewIfNeeded();
        const box = await spanLoc.boundingBox();
        assert.ok(box && box.width > 20, 'Tweet span bounding box should be visible');

        await xPage.mouse.move(box.x + 4, box.y + box.height / 2);
        await xPage.mouse.down();
        await xPage.mouse.move(box.x + Math.min(box.width - 4, 130), box.y + box.height / 2, {
          steps: 8,
        });
        await xPage.mouse.up();

        await xPage.waitForFunction(
          () => Boolean(document.getElementById('lumina-selection-host')?.shadowRoot?.querySelector('.trigger-btn')),
          null,
          { timeout: 5000 },
        );

        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          shadow?.querySelector('.trigger-btn')?.click();
        });

        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            const res = shadow?.querySelector('.result');
            const cursor = shadow?.querySelector('.cursor');
            return Boolean(res && res.textContent?.includes('【译文】') && !cursor);
          },
          null,
          { timeout: 10000 },
        );

        await xPage.keyboard.press('Escape');
      },
    );

    /* ---- Suite 5: Hover-Key Single Paragraph Translation + Input Box Space×3 (textarea & contenteditable) ---- */
    await runSuite(
      'Suite 5 — Hover-Key Single Paragraph Toggle (Alt) & Input Box Space×3 Translation + Undo',
      async () => {
        await xPage.reload({ waitUntil: 'networkidle' });
        await xPage.waitForFunction(
          () => Boolean(document.getElementById('lumina-floating-ball-host')),
          null,
          { timeout: 8000 },
        );

        // 5A: Hover ONE tweet (#t1-span-1) and tap Alt -> ONLY that 1 tweet translates
        const tweetSpan = xPage.locator('#t1-span-1');
        await tweetSpan.scrollIntoViewIfNeeded();
        const spanBox = await tweetSpan.boundingBox();
        assert.ok(spanBox, 'Tweet span box must exist');
        await xPage.mouse.move(spanBox.x + 12, spanBox.y + spanBox.height / 2);
        await xPage.keyboard.press('Alt');

        await xPage.waitForFunction(
          () => Boolean(document.querySelector('#tweet-en-text lumina-translation[data-state="done"]')),
          null,
          { timeout: 10000 },
        );

        const singleHoverCheck = await xPage.evaluate(() => ({
          totalTranslations: document.querySelectorAll('lumina-translation').length,
          tweetEnDone: Boolean(document.querySelector('#tweet-en-text lumina-translation[data-state="done"]')),
          tweetJaHas: Boolean(document.querySelector('#tweet-ja-text lumina-translation')),
        }));
        assert.equal(singleHoverCheck.totalTranslations, 1, 'Hover-Alt must translate ONLY the single hovered tweet');
        assert.equal(singleHoverCheck.tweetEnDone, true);
        assert.equal(singleHoverCheck.tweetJaHas, false, 'Other tweets must remain untouched');

        // Tap Alt again -> removes that single tweet's translation
        await xPage.keyboard.press('Alt');
        await xPage.waitForFunction(
          () => document.querySelectorAll('lumina-translation').length === 0,
          null,
          { timeout: 5000 },
        );

        // 5B: Textarea Space×3 -> translates Chinese to English + Undo restores Chinese
        const textarea = xPage.locator('#reply-textarea');
        await textarea.scrollIntoViewIfNeeded();
        await textarea.click();
        await textarea.fill('你好世界');
        await xPage.keyboard.press('Space');
        await xPage.keyboard.press('Space');
        await xPage.keyboard.press('Space');

        await xPage.waitForFunction(
          () => {
            const el = document.getElementById('reply-textarea');
            return Boolean(el && el.value.includes('[EN] 你好世界'));
          },
          null,
          { timeout: 10000 },
        );

        await xPage.waitForFunction(
          () => Boolean(document.getElementById('lumina-input-toast-host')?.shadowRoot?.querySelector('button[data-action="undo"]')),
          null,
          { timeout: 5000 },
        );

        await xPage.evaluate(() => {
          const btn = document
            .getElementById('lumina-input-toast-host')
            ?.shadowRoot?.querySelector('button[data-action="undo"]');
          if (!btn) throw new Error('Undo button missing');
          btn.click();
        });
        assert.equal(await textarea.inputValue(), '你好世界', 'Undo must restore original Chinese text in textarea');

        // 5C: Contenteditable Space×3 -> translates Chinese to English + Undo restores Chinese
        const editable = xPage.locator('#reply-editable');
        await editable.click();
        await xPage.evaluate(() => {
          const el = document.getElementById('reply-editable');
          if (el) el.textContent = '测试富文本输入';
        });
        await xPage.keyboard.press('Space');
        await xPage.keyboard.press('Space');
        await xPage.keyboard.press('Space');

        await xPage.waitForFunction(
          () => {
            const el = document.getElementById('reply-editable');
            return Boolean(el && el.textContent?.includes('[EN] 测试富文本输入'));
          },
          null,
          { timeout: 10000 },
        );

        await xPage.evaluate(() => {
          const btn = document
            .getElementById('lumina-input-toast-host')
            ?.shadowRoot?.querySelector('button[data-action="undo"]');
          if (!btn) throw new Error('Undo button missing for contenteditable');
          btn.click();
        });
        assert.equal(
          await editable.textContent(),
          '测试富文本输入',
          'Undo must restore original Chinese text in contenteditable',
        );
      },
    );

    /* ---- Suite 6: Always-Translate Auto-Start & Persistent Cache ---- */
    await runSuite(
      'Suite 6 — Always-Translate Auto-Start & Persistent Cache in chrome.storage.local',
      async () => {
        // Turn on "始终翻译此网站" via Floating Ball quick panel
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const cb = shadow?.querySelector('input[data-action="always-translate"]');
          if (!cb) throw new Error('always-translate checkbox missing');
          cb.click();
        });

        // Wait for initial auto-start + settings save, then reload page and assert zero-click auto-translation
        await xPage.waitForFunction(
          () => document.querySelectorAll('lumina-translation[data-state="done"]').length >= 6,
          null,
          { timeout: 15000 },
        );

        await xPage.reload({ waitUntil: 'networkidle' });

        await xPage.waitForFunction(
          () => document.querySelectorAll('lumina-translation[data-state="done"]').length >= 6,
          null,
          { timeout: 15000 },
        );

        // Wait briefly for debounced cache persistence (400ms) and verify chrome.storage.local
        await new Promise((r) => setTimeout(r, 650));
        const persistedCacheCount = await serviceWorker.evaluate(async () => {
          const res = await chrome.storage.local.get('lumina_translate_cache_v1');
          const entries = res?.lumina_translate_cache_v1;
          return Array.isArray(entries) ? entries.length : 0;
        });
        assert.ok(
          persistedCacheCount > 0,
          `Expected persisted cache entries in chrome.storage.local, got ${persistedCacheCount}`,
        );

        // Disable always-translate for 127.0.0.1 so subsequent suites start in idle state
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const cb = shadow?.querySelector('input[data-action="always-translate"]');
          if (cb && cb.checked) cb.click();
        });
        await new Promise((r) => setTimeout(r, 200));
      },
    );

    await xPage.close();

    /* ---- Suite 7: Popup Page ---- */
    await runSuite('Suite 7 — Popup Page (Status UI, Theme & Scope Controls, Quick Stream)', async () => {
      const popupPage = await context.newPage();
      attachErrorCollectors(popupPage, 'popup', runtimeErrors);
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      await popupPage.waitForFunction(
        () => {
          const badge = document.querySelector('[data-el="model-badge"]')?.textContent ?? '';
          return badge.includes('mock-llm');
        },
        null,
        { timeout: 5000 },
      );

      const statusText = await popupPage.locator('[data-el="status-text"]').textContent();
      assert.equal(statusText?.trim(), '就绪');

      // Verify theme & scope selectors exist
      const themeOptions = await popupPage.locator('[data-el="theme"] option').count();
      assert.equal(themeOptions, 7, 'Popup theme selector should list all 7 themes');
      assert.equal(await popupPage.locator('[data-el="scope"]').inputValue(), 'main');

      await popupPage.locator('[data-el="quick-input"]').fill('Hello from popup quick translator');
      await popupPage.locator('[data-el="quick-translate"]').click();

      await popupPage.waitForFunction(
        () => {
          const meta = document.querySelector('[data-el="quick-result-meta"]')?.textContent ?? '';
          const text = document.querySelector('[data-el="quick-result-text"]')?.textContent ?? '';
          return (
            (meta.includes('翻译完成') || meta.includes('缓存命中')) &&
            text.includes('【译文】Hello from popup quick translator')
          );
        },
        null,
        { timeout: 10000 },
      );

      await popupPage.close();
    });

    /* ---- Suite 8: Standard Article Page — Smart Main-Area Scope & Clean Restore ---- */
    await runSuite('Suite 8 — Article Page Smart Main-Area Scope (skips header/aside/footer) & Restore', async () => {
      const artPage = await context.newPage();
      attachErrorCollectors(artPage, 'article-fixture', runtimeErrors);
      await artPage.goto(`${baseUrl}/article-fixture.html`, { waitUntil: 'networkidle' });

      await artPage.waitForFunction(
        () => Boolean(document.getElementById('lumina-floating-ball-host')),
        null,
        { timeout: 8000 },
      );

      await sendTabMessageFromSW(
        serviceWorker,
        '/article-fixture.html',
        { type: 'TOGGLE_PAGE_TRANSLATE' },
        0,
      );

      await artPage.waitForFunction(
        () => {
          const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
          const state = shadow?.querySelector('.ball-btn')?.getAttribute('data-state');
          return state === 'done';
        },
        null,
        { timeout: 15000 },
      );

      const artCheck = await artPage.evaluate(() => ({
        h1: document.querySelector('#art-h1 lumina-translation[data-state="done"]')?.textContent ?? null,
        p1: document.querySelector('#art-p1 lumina-translation[data-state="done"]')?.textContent ?? null,
        quote: document.querySelector('#art-quote lumina-translation[data-state="done"]')?.textContent ?? null,
        li1: document.querySelector('#art-li1 lumina-translation[data-state="done"]')?.textContent ?? null,
        li2: document.querySelector('#art-li2 lumina-translation[data-state="done"]')?.textContent ?? null,
        pre: document.querySelector('#art-pre lumina-translation') !== null,
        notranslate: document.querySelector('#art-notranslate lumina-translation') !== null,
        headerTranslated: document.querySelector('#art-header-p lumina-translation') !== null,
        navTranslated: document.querySelector('#art-nav-p lumina-translation') !== null,
        asideTranslated: document.querySelector('#art-aside-p lumina-translation') !== null,
        footerTranslated: document.querySelector('#art-footer-p lumina-translation') !== null,
      }));

      assert.ok(artCheck.h1?.includes('【译文】'), 'h1 should be translated');
      assert.ok(artCheck.p1?.includes('【译文】'), 'p should be translated');
      assert.ok(artCheck.quote?.includes('【译文】'), 'blockquote should be translated');
      assert.ok(artCheck.li1?.includes('【译文】'), 'li1 should be translated');
      assert.ok(artCheck.li2?.includes('【译文】'), 'li2 should be translated');
      assert.equal(artCheck.pre, false, 'pre/code must NOT be translated');
      assert.equal(artCheck.notranslate, false, '.notranslate must NOT be translated');
      assert.equal(artCheck.headerTranslated, false, 'main scope must skip <header>');
      assert.equal(artCheck.navTranslated, false, 'main scope must skip <nav>');
      assert.equal(artCheck.asideTranslated, false, 'main scope must skip <aside>');
      assert.equal(artCheck.footerTranslated, false, 'main scope must skip <footer>');

      // Restore via Floating Ball
      await artPage.evaluate(() => {
        const shadow = document.getElementById('lumina-floating-ball-host')?.shadowRoot;
        shadow?.querySelector('button[data-action="restore-page"]')?.click();
      });

      const afterRestore = await artPage.evaluate(() => ({
        translations: document.querySelectorAll('lumina-translation').length,
        blocks: document.querySelectorAll('[data-lumina-block]').length,
      }));
      assert.equal(afterRestore.translations, 0);
      assert.equal(afterRestore.blocks, 0);

      await artPage.close();
    });

    /* ---- Suite 9: Preview Playground (Standard + X Timeline + Floating Ball + Space×3 Input) ---- */
    await runSuite('Suite 9 — Preview Playground (Floating Ball, X Timeline, Dynamic Tweets & Input Space×3)', async () => {
      viteServer = await createViteServer({
        root: ROOT,
        logLevel: 'silent',
        server: { host: '127.0.0.1', port: 0, strictPort: false },
      });
      await viteServer.listen();
      const addr = viteServer.httpServer?.address();
      const vitePort = typeof addr === 'object' && addr ? addr.port : 5173;
      const previewUrl = `http://127.0.0.1:${vitePort}/`;

      previewBrowser = await chromium.launch({ headless: true });
      const pvPage = await previewBrowser.newPage({ viewport: { width: 1280, height: 900 } });
      attachErrorCollectors(pvPage, 'preview', runtimeErrors);

      await pvPage.goto(previewUrl, { waitUntil: 'networkidle' });

      // Floating ball should be mounted in Preview Playground too
      const hasBall = await pvPage.evaluate(() =>
        Boolean(document.getElementById('lumina-floating-ball-host')?.shadowRoot?.querySelector('.ball-btn')),
      );
      assert.equal(hasBall, true, 'FloatingBall should mount in Preview Playground');

      // Click bilingual translate button in Preview Playground
      await pvPage.locator('[data-el="pv-btn-bilingual"]').click();

      // Scroll down to X timeline section so IntersectionObserver triggers tweets too
      await pvPage.locator('.pv-x-section').scrollIntoViewIfNeeded();

      await pvPage.waitForFunction(
        () => {
          const tweets = document.querySelectorAll('.pv-x-tweet [data-testid="tweetText"]');
          const doneTweets = document.querySelectorAll(
            '.pv-x-tweet [data-testid="tweetText"] lumina-translation[data-state="done"]',
          );
          const bioDone = document.querySelector(
            '[data-testid="UserDescription"] lumina-translation[data-state="done"]',
          );
          const pDone = document.querySelector('.pv-article > p lumina-translation[data-state="done"]');
          return tweets.length >= 3 && doneTweets.length === 2 && Boolean(bioDone) && Boolean(pDone);
        },
        null,
        { timeout: 15000 },
      );

      // Click "加载更多推文" -> verify dynamic tweet auto-translates
      await pvPage.locator('[data-el="pv-load-more-tweets"]').click();
      await pvPage.waitForFunction(
        () => {
          const doneTweets = document.querySelectorAll(
            '.pv-x-tweet [data-testid="tweetText"] lumina-translation[data-state="done"]',
          );
          return doneTweets.length === 3;
        },
        null,
        { timeout: 10000 },
      );

      // Test X reply input Space×3 in zero-key mock engine
      const replyInput = pvPage.locator('[data-el="pv-x-reply-input"]');
      await replyInput.scrollIntoViewIfNeeded();
      await replyInput.click();
      await replyInput.fill('今天天气真好，适合写代码。');
      await pvPage.keyboard.press('Space');
      await pvPage.keyboard.press('Space');
      await pvPage.keyboard.press('Space');

      await pvPage.waitForFunction(
        () => {
          const el = document.querySelector('[data-el="pv-x-reply-input"]');
          return Boolean(el && el.value.includes('The weather is great today'));
        },
        null,
        { timeout: 10000 },
      );

      // Restore
      await pvPage.locator('[data-el="pv-btn-restore"]').click();
      const remaining = await pvPage
        .locator('[data-el="sample-article"] lumina-translation')
        .count();
      assert.equal(remaining, 0, 'Preview restore should remove all article translations');

      await pvPage.close();
    });

    /* ---- Suite 10: YouTube 双语字幕（模拟 watch 页） ---- */
    await runSuite('Suite 10 — YouTube Bilingual Subtitles (timedtext intercept, ASR merge, sync render, modes, SPA switch, DOM fallback, page-translate safety)', async () => {
      const ytStats = { timedtext: [] };
      await installYoutubeRoutes(context, ytStats);

      // 显式写入 YouTube 默认设置（模型已在 Suite 2 指向本地 mock）
      await serviceWorker.evaluate(async () => {
        const key = 'lumina_translate_settings_v1';
        const cur = (await chrome.storage.local.get(key))[key] || {};
        await chrome.storage.local.set({
          [key]: {
            ...cur,
            youtubeEnabled: true,
            youtubeAutoEnable: true,
            youtubeDisplayMode: 'bilingual',
            youtubeBottomOffset: 12,
          },
        });
      });

      const ytPage = await context.newPage();
      attachErrorCollectors(ytPage, 'youtube-fixture', runtimeErrors);

      const readOverlay = () =>
        ytPage.evaluate(() => {
          const host = document.getElementById('lumina-yt-subtitle-host');
          const shadow = host?.shadowRoot;
          const wrap = shadow?.querySelector('.wrap');
          const orig = shadow?.querySelector('.orig');
          const trans = shadow?.querySelector('.trans');
          return {
            exists: Boolean(host),
            videoId: host?.getAttribute('data-video-id') ?? '',
            source: host?.getAttribute('data-source') ?? '',
            track: host?.getAttribute('data-track') ?? '',
            cues: Number(host?.getAttribute('data-cues') ?? 0),
            translated: Number(host?.getAttribute('data-translated') ?? 0),
            visible: wrap?.getAttribute('data-empty') === 'false',
            mode: wrap?.getAttribute('data-mode') ?? '',
            original: orig?.textContent ?? '',
            originalDisplay: orig ? getComputedStyle(orig).display : '',
            translation: trans?.textContent ?? '',
          };
        });

      const waitOverlay = (predicateSource, arg, timeout = 10000) =>
        ytPage.waitForFunction(
          ({ src, value }) => {
            const host = document.getElementById('lumina-yt-subtitle-host');
            const shadow = host?.shadowRoot;
            const state = {
              host,
              videoId: host?.getAttribute('data-video-id') ?? '',
              source: host?.getAttribute('data-source') ?? '',
              track: host?.getAttribute('data-track') ?? '',
              cues: Number(host?.getAttribute('data-cues') ?? 0),
              visible: shadow?.querySelector('.wrap')?.getAttribute('data-empty') === 'false',
              mode: shadow?.querySelector('.wrap')?.getAttribute('data-mode') ?? '',
              original: shadow?.querySelector('.orig')?.textContent ?? '',
              translation: shadow?.querySelector('.trans')?.textContent ?? '',
            };
            // eslint-disable-next-line no-new-func
            return new Function('s', 'v', `return (${src});`)(state, value);
          },
          { src: predicateSource, value: arg },
          { timeout },
        );

      await ytPage.goto(`https://www.youtube.com/watch?v=${YT_VIDEO_A}`, { waitUntil: 'domcontentloaded' });

      // 1) 控制栏按钮注入在原生 CC 右侧，自动开启
      await ytPage.waitForSelector('.ytp-right-controls .lumina-yt-btn[aria-pressed="true"]', { timeout: 10000 });
      const btnInfo = await ytPage.evaluate(() => {
        const btn = document.querySelector('.lumina-yt-btn');
        return {
          prevIsCC: btn?.previousElementSibling?.classList.contains('ytp-subtitles-button') ?? false,
          tooltip: btn?.getAttribute('data-tooltip') ?? '',
          count: document.querySelectorAll('.lumina-yt-btn').length,
        };
      });
      assert.equal(btnInfo.prevIsCC, true, '双语按钮应紧跟原生 CC 按钮');
      assert.equal(btnInfo.count, 1);
      assert.ok(btnInfo.tooltip.includes('双语字幕'));

      // 2) 首屏 XHR 截获 + 缓冲补发：ASR 碎片合并为 3 句
      await waitOverlay('s.source === "timeline" && s.track === "en:asr" && s.cues === 3', null);
      const hiddenNative = await ytPage.evaluate(() =>
        document.getElementById('movie_player').classList.contains('lumina-yt-native-hidden'),
      );
      assert.equal(hiddenNative, true, '开启双语叠加层时应隐藏原生字幕');

      // 3) 随 currentTime 同步渲染双语字幕
      for (const sentence of YT_SENTENCES_A) {
        await ytPage.evaluate((sec) => window.__ytSeek(sec), sentence.start / 1000 + 0.6);
        await waitOverlay(
          's.visible && s.original === v && s.translation === "【字幕】" + v',
          sentence.text,
        );
      }
      // 句间长空隙不显示
      await ytPage.evaluate(() => window.__ytSeek(6.9));
      await waitOverlay('!s.visible', null);

      const vidARequests = mockSubtitleRequests.filter((r) =>
        (r?.lines ?? []).some((l) => l.text === YT_SENTENCES_A[0].text),
      );
      assert.equal(vidARequests.length, 1, '视频 A 三句应在一个批次内翻译完成');
      assert.equal(vidARequests[0].lines.length, 3);

      // 4) 仅译文 / 双语模式经 popup 实时同步
      const popupPage = await context.newPage();
      attachErrorCollectors(popupPage, 'popup-youtube', runtimeErrors);
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
      await popupPage.waitForFunction(() => document.querySelector('[data-el="yt-enabled"]')?.checked === true, null, { timeout: 5000 });
      await popupPage.locator('[data-yt-mode="translation"]').click();

      await ytPage.bringToFront();
      await ytPage.evaluate(() => window.__ytSeek(1.6));
      await waitOverlay('s.mode === "translation" && s.translation === "【字幕】" + v', YT_SENTENCES_A[0].text);
      const translationOnly = await readOverlay();
      assert.equal(translationOnly.originalDisplay, 'none', '仅译文模式应隐藏原文行');

      await popupPage.locator('[data-yt-mode="bilingual"]').click();
      await waitOverlay('s.mode === "bilingual"', null);
      assert.notEqual((await readOverlay()).originalDisplay, 'none');

      // 5) 控制栏按钮关闭 → 移除叠加层、恢复原生字幕；再开启走缓存零请求
      const requestsBeforeToggle = mockSubtitleRequests.length;
      await ytPage.locator('.lumina-yt-btn').click();
      await ytPage.waitForFunction(
        () =>
          document.querySelector('.lumina-yt-btn')?.getAttribute('aria-pressed') === 'false' &&
          !document.getElementById('lumina-yt-subtitle-host') &&
          !document.getElementById('movie_player').classList.contains('lumina-yt-native-hidden'),
        null,
        { timeout: 5000 },
      );
      await ytPage.locator('.lumina-yt-btn').click();
      await ytPage.evaluate(() => window.__ytSeek(4.0));
      await waitOverlay('s.translation === "【字幕】" + v', YT_SENTENCES_A[1].text);
      assert.equal(mockSubtitleRequests.length, requestsBeforeToggle, '重新开启/回看应命中缓存，不再请求模型');

      // 5.1) 拖拽字幕上移，位置持久化到设置；点击字幕框不冒泡到播放器
      const box = ytPage.locator('#lumina-yt-subtitle-host .box');
      const boxRect = await box.boundingBox();
      assert.ok(boxRect, '字幕框应可见');
      await ytPage.evaluate(() => {
        window.__playerClicks = 0;
        document.getElementById('movie_player').addEventListener('click', () => { window.__playerClicks++; });
      });
      await ytPage.mouse.move(boxRect.x + boxRect.width / 2, boxRect.y + boxRect.height / 2);
      await ytPage.mouse.down();
      await ytPage.mouse.move(boxRect.x + boxRect.width / 2, boxRect.y + boxRect.height / 2 - 96, { steps: 6 });
      await ytPage.mouse.up();
      const savedOffset = await serviceWorker.evaluate(async () => {
        const key = 'lumina_translate_settings_v1';
        for (let i = 0; i < 40; i++) {
          const cur = (await chrome.storage.local.get(key))[key] || {};
          if (cur.youtubeBottomOffset > 20) return cur.youtubeBottomOffset;
          await new Promise((r) => setTimeout(r, 50));
        }
        return (await chrome.storage.local.get(key))[key]?.youtubeBottomOffset;
      });
      assert.ok(savedOffset > 25 && savedOffset < 40, `拖拽后位置应持久化（约 32%），实际 ${savedOffset}`);
      assert.equal(await ytPage.evaluate(() => window.__playerClicks), 0, '拖拽字幕不应触发播放器点击（暂停）');

      // 6) popup 全局关闭 YouTube 字幕 → 按钮与叠加层移除；再启用恢复
      await popupPage.locator('[data-el="yt-enabled"]').uncheck();
      await ytPage.waitForFunction(
        () => !document.querySelector('.lumina-yt-btn') && !document.getElementById('lumina-yt-subtitle-host'),
        null,
        { timeout: 5000 },
      );
      await popupPage.locator('[data-el="yt-enabled"]').check();
      await ytPage.waitForSelector('.lumina-yt-btn[aria-pressed="true"]', { timeout: 5000 });
      await popupPage.close();

      // 7) 整页翻译不破坏播放器：只翻标题与简介，播放器内部无译文节点，按钮与字幕仍可用
      await sendTabMessageFromSW(serviceWorker, `v=${YT_VIDEO_A}`, { type: 'TOGGLE_PAGE_TRANSLATE' });
      await ytPage.waitForFunction(
        () =>
          Boolean(document.querySelector('#video-title lumina-translation[data-state="done"]')) &&
          Boolean(document.querySelector('#description-p lumina-translation[data-state="done"]')),
        null,
        { timeout: 10000 },
      );
      const pageSafety = await ytPage.evaluate(() => ({
        inPlayer: document.querySelectorAll('#movie_player lumina-translation, #movie_player [data-lumina-block]').length,
        btn: Boolean(document.querySelector('.ytp-right-controls .lumina-yt-btn')),
        video: Boolean(document.querySelector('#movie_player video')),
      }));
      assert.equal(pageSafety.inPlayer, 0, '整页翻译不应向播放器内部插入译文');
      assert.equal(pageSafety.btn, true);
      assert.equal(pageSafety.video, true);
      await ytPage.evaluate(() => window.__ytSeek(9.0));
      await waitOverlay('s.translation === "【字幕】" + v', YT_SENTENCES_A[2].text);
      await sendTabMessageFromSW(serviceWorker, `v=${YT_VIDEO_A}`, { type: 'TOGGLE_PAGE_TRANSLATE' });
      await ytPage.waitForFunction(() => document.querySelectorAll('lumina-translation').length === 0, null, { timeout: 5000 });

      // 8) SPA 切视频：旧状态清空；直接拉取拿到空响应 → 自动开启原生 CC → 截获 fetch
      await ytPage.evaluate(() => window.__ytSeek(1.0));
      await ytPage.evaluate((vid) => window.__ytNavigate(vid), YT_VIDEO_B);
      await waitOverlay('s.videoId === v', YT_VIDEO_B);
      const afterSwitch = await readOverlay();
      assert.ok(
        !YT_SENTENCES_A.some((x) => afterSwitch.original === x.text),
        '切视频后不应残留上一视频字幕',
      );
      await waitOverlay('s.source === "timeline" && s.track === "en" && s.cues === 2', null);
      await ytPage.evaluate(() => window.__ytSeek(3.5));
      await waitOverlay('s.translation === "【字幕】Manual captions are precise."', null);
      const ccState = await ytPage.evaluate(() => document.getElementById('native-cc').getAttribute('aria-pressed'));
      assert.equal(ccState, 'true', '无法直接拉取字幕时应自动开启原生 CC 以截获时间轴');
      const directB = ytStats.timedtext.filter((t) => t.vid === YT_VIDEO_B && !t.hasPot && t.fmt === 'json3');
      assert.ok(directB.length >= 1, '应先尝试以页面身份直接拉取 json3 字幕');

      // 9) 无字幕轨（直播）→ DOM 兜底实时翻译原生字幕
      await ytPage.evaluate((vid) => window.__ytNavigate(vid), YT_VIDEO_C);
      await waitOverlay('s.videoId === v && s.source === "dom"', YT_VIDEO_C);
      await waitOverlay(
        's.original.startsWith("Live caption line") && s.translation === "【字幕】" + s.original',
        null,
        12000,
      );

      // 10) 切回普通视频，DOM 兜底停用、恢复时间轴模式
      await ytPage.evaluate((vid) => window.__ytNavigate(vid), YT_VIDEO_A);
      await waitOverlay('s.videoId === v && s.source === "timeline" && s.cues === 3', YT_VIDEO_A);

      await ytPage.close();
      await context.unroute('https://www.youtube.com/**');

      // 11) Options 页 YouTube 分区回显持久化设置
      const optPage = await context.newPage();
      attachErrorCollectors(optPage, 'options-youtube', runtimeErrors);
      await optPage.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'domcontentloaded' });
      await optPage.locator('.lo-nav-item[data-tab="youtube"]').click();
      await optPage.waitForFunction(
        () => document.querySelector('[data-el="yt-enabled"]')?.checked === true,
        null,
        { timeout: 5000 },
      );
      const optState = await optPage.evaluate(() => ({
        visible: document.querySelector('.lo-section[data-section="youtube"]')?.classList.contains('active'),
        mode: document.querySelector('[data-el="yt-display-mode"]')?.value,
        offset: Number(document.querySelector('[data-el="yt-offset-range"]')?.value),
        color: document.querySelector('[data-el="yt-color"]')?.value,
      }));
      assert.equal(optState.visible, true);
      assert.equal(optState.mode, 'bilingual');
      assert.ok(optState.offset > 25, 'Options 应回显拖拽保存的位置');
      assert.equal(optState.color, '#ffe08a');
      await optPage.locator('[data-el="yt-display-mode"]').selectOption('translation');
      await optPage.locator('[data-el="save-btn"]').click();
      await optPage.waitForFunction(
        () => document.querySelector('[data-el="dirty-hint"]')?.textContent?.includes('所有更改已保存'),
        null,
        { timeout: 5000 },
      );
      const persistedMode = await serviceWorker.evaluate(async () => {
        const key = 'lumina_translate_settings_v1';
        return (await chrome.storage.local.get(key))[key]?.youtubeDisplayMode;
      });
      assert.equal(persistedMode, 'translation');
      await optPage.close();
    });
  } finally {
    if (previewBrowser) {
      await previewBrowser.close().catch(() => {});
    }
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    if (context) {
      await context.close().catch(() => {});
    }
    if (fixtureServer) {
      await new Promise((resolve) => fixtureServer.close(resolve));
    }
    if (tmpUserDataDir) {
      await rm(tmpUserDataDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;

  console.log('\n----------------------------------------');
  console.log(`E2E Summary: ${passed}/${results.length} suites passed, ${failed} failed, ${runtimeErrors.length} runtime/console errors`);
  if (runtimeErrors.length > 0) {
    console.error('\nCaptured runtime/console errors:');
    for (const err of runtimeErrors) {
      console.error(`  - ${err}`);
    }
  }
  console.log('----------------------------------------\n');

  if (failed > 0 || runtimeErrors.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('\nFatal E2E runner error:', err);
  process.exit(1);
});
