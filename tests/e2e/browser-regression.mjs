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
  </body>
</html>`;

function mockTranslateText(text) {
  const trimmed = text.trim();
  if (trimmed === 'Hello') return '你好';
  return `【译文】${trimmed}`;
}

function handleMockChatCompletions(body, res) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const userMessage =
    [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const text = typeof userMessage === 'string' ? userMessage : '';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (body?.stream === true) {
    const translated = mockTranslateText(text);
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
      .map((seg) => `<seg id="${seg.id}">${mockTranslateText(seg.body)}</seg>`)
      .join('\n');
  } else {
    content = mockTranslateText(text);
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
  // Verify dist/ build exists before running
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
    await runSuite('Suite 2 — Options Page (Custom Provider, Test Connection, Persist)', async () => {
      const optionsPage = await context.newPage();
      attachErrorCollectors(optionsPage, 'options', runtimeErrors);
      await optionsPage.goto(`chrome-extension://${extensionId}/options.html`, {
        waitUntil: 'domcontentloaded',
      });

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

    /* ---- Suite 3: X-like Tweet Page Right-Click / Full-Page Translation ---- */
    const xPage = await context.newPage();
    attachErrorCollectors(xPage, 'x-fixture', runtimeErrors);

    await runSuite(
      'Suite 3 — X-like Tweet Page Translation, React Safety, Replace Mode, Infinite Scroll & Restore',
      async () => {
        await xPage.goto(`${baseUrl}/x-fixture.html`, { waitUntil: 'networkidle' });

        // Trigger page translation through background SW (exact path of right-click context menu)
        const toggleRes = await sendTabMessageFromSW(
          serviceWorker,
          '/x-fixture.html',
          { type: 'TOGGLE_PAGE_TRANSLATE' },
          0,
        );
        assert.ok(toggleRes && toggleRes.total > 0, 'TOGGLE_PAGE_TRANSLATE should find translatable blocks');

        // Wait until status pill reaches completion
        await xPage.waitForFunction(
          () => {
            const host = document.getElementById('lumina-status-host');
            const label = host?.shadowRoot?.querySelector('.label')?.textContent || '';
            return label.includes('已完成');
          },
          null,
          { timeout: 15000 },
        );

        // Assert all expected X blocks got translated, while Chinese / code / notranslate were skipped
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
            pillLabel:
              document.getElementById('lumina-status-host')?.shadowRoot?.querySelector('.label')
                ?.textContent ?? '',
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

        assert.equal(initialCheck.zh2Char, false, '2-char Chinese reply "可以" must NOT be translated');
        assert.equal(initialCheck.zhLong, false, 'Full Chinese tweet must NOT be translated');
        assert.equal(initialCheck.codeBlock, false, '<pre><code> must NOT be translated');
        assert.equal(initialCheck.notranslate, false, '.notranslate must NOT be translated');
        assert.ok(initialCheck.pillLabel.includes('已完成 6/6'), `Unexpected pill label: ${initialCheck.pillLabel}`);

        // React Fiber safety check: zero reparenting
        assert.equal(initialCheck.reactOwnership.origWrappers, 0, 'Must have 0 [data-lumina-orig] wrappers');
        assert.deepEqual(
          initialCheck.reactOwnership.violations,
          [],
          `React child ownership violated: ${JSON.stringify(initialCheck.reactOwnership.violations)}`,
        );

        // Switch to replace mode via status pill button
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-status-host')?.shadowRoot;
          const btn = Array.from(shadow?.querySelectorAll('button') ?? []).find((b) =>
            b.textContent?.includes('切至仅译文'),
          );
          if (!btn) throw new Error('切至仅译文 button not found');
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
            reactOwnership: window.__verifyReactChildOwnership(),
          };
        });

        assert.equal(replaceCheck.mode, 'replace');
        assert.equal(replaceCheck.origDisplay, 'none', 'Original span must be hidden in replace mode');
        assert.equal(replaceCheck.trDisplay, 'block', 'Translation must remain visible in replace mode');
        assert.ok(replaceCheck.trFontSize >= 14, `Expected preserved non-zero fontSize, got ${replaceCheck.trFontSize}`);
        assert.deepEqual(replaceCheck.reactOwnership.violations, []);

        // Switch back to bilingual mode
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-status-host')?.shadowRoot;
          const btn = Array.from(shadow?.querySelectorAll('button') ?? []).find((b) =>
            b.textContent?.includes('切至双语'),
          );
          if (!btn) throw new Error('切至双语 button not found');
          btn.click();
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

        // Restore original page via status pill
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-status-host')?.shadowRoot;
          const btn = Array.from(shadow?.querySelectorAll('button') ?? []).find((b) =>
            b.textContent?.includes('恢复原文'),
          );
          if (!btn) throw new Error('恢复原文 button not found');
          btn.click();
        });

        const restoredCheck = await xPage.evaluate(() => ({
          translations: document.querySelectorAll('lumina-translation').length,
          luminaBlocks: document.querySelectorAll('[data-lumina-block]').length,
          statusHost: document.getElementById('lumina-status-host') !== null,
          reactOwnership: window.__verifyReactChildOwnership(),
        }));
        assert.equal(restoredCheck.translations, 0, '0 <lumina-translation> should remain after restore');
        assert.equal(restoredCheck.luminaBlocks, 0, '0 [data-lumina-block] should remain after restore');
        assert.equal(restoredCheck.statusHost, false, 'Status pill host should be unmounted');
        assert.deepEqual(restoredCheck.reactOwnership.violations, []);
      },
    );

    /* ---- Suite 4: X-like Right-Click Selection & Mouse-Selection Streaming ---- */
    await runSuite(
      'Suite 4 — X-like Right-Click Selection & Mouse-Selection Streaming Translation',
      async () => {
        // 4A: Right-click context menu path (TRANSLATE_SELECTION_TEXT from background SW)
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

        // Click retry button and verify translation completes again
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

        // Close with Escape
        await xPage.keyboard.press('Escape');
        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            return !shadow?.querySelector('.card');
          },
          null,
          { timeout: 5000 },
        );

        // 4B: Real mouse drag selection on tweet text -> trigger button -> streaming card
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

        // Wait for floating trigger button in Shadow DOM
        await xPage.waitForFunction(
          () => {
            const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
            return Boolean(shadow?.querySelector('.trigger-btn'));
          },
          null,
          { timeout: 5000 },
        );

        // Click trigger button -> streaming translation card renders
        await xPage.evaluate(() => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          const trigger = shadow?.querySelector('.trigger-btn');
          if (!trigger) throw new Error('Trigger button missing');
          trigger.click();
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

    await xPage.close();

    /* ---- Suite 5: Popup Page ---- */
    await runSuite('Suite 5 — Popup Page (Status UI & Quick Streaming Translator)', async () => {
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

    /* ---- Suite 6: Standard Article Page Regression ---- */
    await runSuite('Suite 6 — Standard Article Page Translation & Clean Restore', async () => {
      const artPage = await context.newPage();
      attachErrorCollectors(artPage, 'article-fixture', runtimeErrors);
      await artPage.goto(`${baseUrl}/article-fixture.html`, { waitUntil: 'networkidle' });

      await sendTabMessageFromSW(
        serviceWorker,
        '/article-fixture.html',
        { type: 'TOGGLE_PAGE_TRANSLATE' },
        0,
      );

      await artPage.waitForFunction(
        () => {
          const host = document.getElementById('lumina-status-host');
          const label = host?.shadowRoot?.querySelector('.label')?.textContent ?? '';
          return label.includes('已完成');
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
      }));

      assert.ok(artCheck.h1?.includes('【译文】'), 'h1 should be translated');
      assert.ok(artCheck.p1?.includes('【译文】'), 'p should be translated');
      assert.ok(artCheck.quote?.includes('【译文】'), 'blockquote should be translated');
      assert.ok(artCheck.li1?.includes('【译文】'), 'li1 should be translated');
      assert.ok(artCheck.li2?.includes('【译文】'), 'li2 should be translated');
      assert.equal(artCheck.pre, false, 'pre/code must NOT be translated');
      assert.equal(artCheck.notranslate, false, '.notranslate must NOT be translated');

      // Restore
      await artPage.evaluate(() => {
        const shadow = document.getElementById('lumina-status-host')?.shadowRoot;
        const btn = Array.from(shadow?.querySelectorAll('button') ?? []).find((b) =>
          b.textContent?.includes('恢复原文'),
        );
        btn?.click();
      });

      const afterRestore = await artPage.evaluate(() => ({
        translations: document.querySelectorAll('lumina-translation').length,
        blocks: document.querySelectorAll('[data-lumina-block]').length,
      }));
      assert.equal(afterRestore.translations, 0);
      assert.equal(afterRestore.blocks, 0);

      await artPage.close();
    });

    /* ---- Suite 7: Preview Playground (including X timeline section) ---- */
    await runSuite('Suite 7 — Preview Playground (Standard + X Timeline + Dynamic Tweets)', async () => {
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

      // Restore
      await pvPage.locator('[data-el="pv-btn-restore"]').click();
      const remaining = await pvPage.locator('lumina-translation').count();
      assert.equal(remaining, 0, 'Preview restore should remove all translations');

      await pvPage.close();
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
