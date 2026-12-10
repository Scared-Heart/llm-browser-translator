/**
 * Chrome Web Store 宣传截图生成脚本
 *
 * 流程：起本地模拟 LLM（OpenAI 兼容）+ 演示页 → Playwright 真实加载 dist/ 扩展 →
 *       逐场景截图（1280×800）→ 去 alpha 转 24-bit RGB → 校验尺寸/通道。
 *
 * 用法：npm run build && node scripts/store-assets/capture-store-assets.mjs
 * 依赖：playwright（已在 devDependencies）；去 alpha 与校验用同目录 png-rgb.mjs（纯 Node）
 */
import http from 'node:http';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  ARTICLE_HTML,
  SELECTION_SAMPLE,
  SUBTITLE_LINES,
  buildYoutubeFixture,
  mockTranslate,
} from './demo-content.mjs';
import { flattenPngToRgb, readPngInfo } from './png-rgb.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, 'release', 'store-assets');
const SETTINGS_KEY = 'lumina_translate_settings_v1';
const YT_VIDEO_ID = 'luminaDemo01';
const VIEWPORT = { width: 1280, height: 800 };

/* ---------------- 模拟 LLM 服务（OpenAI 兼容）+ 演示页 ---------------- */

function sendJsonCompletion(res, content) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      id: 'demo',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    }),
  );
}

function handleChat(body, res) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const system = String(messages.find((m) => m.role === 'system')?.content ?? '');
  const user = String([...messages].reverse().find((m) => m.role === 'user')?.content ?? '');

  // 字幕批量：JSON lines → JSON translations
  if (body?.stream !== true && /video subtitle translator/i.test(system)) {
    let lines = [];
    try {
      lines = JSON.parse(user)?.lines ?? [];
    } catch {
      lines = [];
    }
    const content = JSON.stringify({
      translations: lines.map((l) => ({ id: l.id, text: mockTranslate(l.text) })),
    });
    sendJsonCompletion(res, content);
    return;
  }

  // 划词流式：逐块 SSE 输出
  if (body?.stream === true) {
    const translated = mockTranslate(user);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    const chars = [...translated];
    let i = 0;
    const timer = setInterval(() => {
      if (i < chars.length) {
        const delta = chars.slice(i, i + 4).join('');
        i += 4;
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: delta } }] })}\n\n`);
      } else {
        clearInterval(timer);
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }, 12);
    return;
  }

  // 整页批量：<seg id="i">…</seg>
  const segRegex = /<seg\s+id=["']?(\d+)["']?\s*>([\s\S]*?)<\/seg>/gi;
  const segs = [];
  let m;
  while ((m = segRegex.exec(user)) !== null) segs.push({ id: m[1], body: m[2] });
  const content = segs.length
    ? segs.map((s) => `<seg id="${s.id}">${mockTranslate(s.body)}</seg>`).join('\n')
    : mockTranslate(user);
  sendJsonCompletion(res, content);
}

async function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => handleChat(JSON.parse(raw || '{}'), res));
      return;
    }
    if (url.pathname === '/article.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(ARTICLE_HTML);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function installYoutubeRoutes(context) {
  const fixture = buildYoutubeFixture(YT_VIDEO_ID);
  await context.route('https://www.youtube.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/watch') {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture.html });
    } else if (url.pathname === '/yt-fixture.js') {
      await route.fulfill({ status: 200, contentType: 'application/javascript', body: fixture.js });
    } else if (url.pathname === '/api/timedtext') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: fixture.timedtext });
    } else {
      await route.fulfill({ status: 204, body: '' });
    }
  });
}

/* ---------------- 工具函数 ---------------- */

async function sendTabMessage(sw, urlPart, message) {
  return sw.evaluate(
    async ({ urlPart: u, message: msg }) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((t) => (t.url || '').includes(u));
      if (!tab?.id) throw new Error(`tab not found: ${u}`);
      return chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 });
    },
    { urlPart, message },
  );
}

async function patchSettings(sw, patch) {
  await sw.evaluate(
    async ({ key, patch: p }) => {
      const cur = (await chrome.storage.local.get(key))[key] || {};
      await chrome.storage.local.set({ [key]: { ...cur, ...p } });
    },
    { key: SETTINGS_KEY, patch },
  );
}

function describeImage(file) {
  const info = readPngInfo(file);
  return `${info.width}x${info.height} ${info.mode} alpha=${info.hasAlpha}`;
}

/* ---------------- Small Promo Tile 440×280 ---------------- */

async function renderPromoTile() {
  const iconB64 = (await readFile(path.join(DIST_DIR, 'icons', 'icon128.png'))).toString('base64');
  const html = `<!doctype html><html><head><meta charset="UTF-8"><style>
    html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; }
    body { font-family: -apple-system, "PingFang SC", "Segoe UI", sans-serif; color: #fff;
      background:
        radial-gradient(ellipse 70% 60% at 88% 8%, rgba(34,211,238,.45), transparent 70%),
        radial-gradient(ellipse 70% 70% at 6% 100%, rgba(139,92,246,.55), transparent 70%),
        linear-gradient(135deg, #14143d 0%, #23206a 55%, #2f2a8f 100%); }
    .wrap { position: absolute; inset: 0; padding: 34px 34px 0; }
    .row { display: flex; align-items: center; gap: 14px; }
    .icon { width: 72px; height: 72px; margin: -12px; }
    .name { font-size: 30px; font-weight: 700; letter-spacing: .01em; }
    .tag { margin-top: 18px; font-size: 19px; font-weight: 600; line-height: 1.35; }
    .sub { margin-top: 6px; font-size: 13px; color: rgba(255,255,255,.72); }
    .demo { position: absolute; left: 34px; right: 34px; bottom: 26px; padding: 11px 14px; border-radius: 12px;
      background: rgba(255,255,255,.10); border: 1px solid rgba(255,255,255,.16); font-size: 13px; line-height: 1.5; }
    .demo .en { color: rgba(255,255,255,.9); }
    .demo .zh { margin-top: 4px; padding-left: 9px; border-left: 2px solid #67e8f9; color: #c4f1fb; }
  </style></head><body><div class="wrap">
    <div class="row"><img class="icon" src="data:image/png;base64,${iconB64}"><div class="name">Lumina Translate</div></div>
    <div class="tag">AI 沉浸式双语网页翻译</div>
    <div class="sub">自带 API Key · 9 家模型服务商 · 配置仅存本地</div>
    <div class="demo"><div class="en">Read the web in two languages.</div><div class="zh">用两种语言阅读网页。</div></div>
  </div></body></html>`;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 440, height: 280 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(OUT_DIR, 'promo-small-440x280.png') });
  } finally {
    await browser.close();
  }
}

/* ---------------- 主流程 ---------------- */

async function main() {
  await stat(path.join(DIST_DIR, 'manifest.json')).catch(() => {
    throw new Error('dist/ 不存在，请先 npm run build');
  });
  await mkdir(OUT_DIR, { recursive: true });

  const { server, baseUrl } = await startServer();
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'lumina-store-'));
  let context = null;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${DIST_DIR}`,
        `--load-extension=${DIST_DIR}`,
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
        '--lang=zh-CN',
      ],
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      locale: 'zh-CN',
    });
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;

    // 指向本地模拟 LLM（自定义 OpenAI 兼容接口）
    await patchSettings(sw, {
      provider: 'custom',
      baseUrl: `${baseUrl}/v1`,
      apiKey: 'demo-key',
      model: 'demo-model',
      targetLang: 'zh-CN',
      translationTheme: 'left-border',
      displayMode: 'bilingual',
      showFloatingBall: true,
      youtubeEnabled: true,
      youtubeAutoEnable: true,
      youtubeDisplayMode: 'bilingual',
    });

    /* ---- 01 沉浸式双语网页 + 悬浮球快捷面板 ---- */
    {
      const page = await context.newPage();
      await page.goto(`${baseUrl}/article.html`, { waitUntil: 'networkidle' });
      await page.waitForFunction(
        () => Boolean(document.getElementById('lumina-floating-ball-host')?.shadowRoot?.querySelector('.ball-btn')),
        null,
        { timeout: 10000 },
      );
      await sendTabMessage(sw, '/article.html', { type: 'TOGGLE_PAGE_TRANSLATE' });
      await page.waitForFunction(
        () => document.querySelectorAll('[data-lumina-translation]').length >= 4 ||
          document.querySelectorAll('.lumina-translation, [class*="lumina-tr"]').length >= 4,
        null,
        { timeout: 15000 },
      ).catch(() => {});
      await page.waitForTimeout(800);
      await page.locator('.ball-btn').hover();
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT_DIR, '01-bilingual-page.png') });
      await page.close();
    }

    /* ---- 02 流式划词翻译卡片 + TTS ---- */
    {
      const page = await context.newPage();
      await page.goto(`${baseUrl}/article.html`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      // 真实选中第二段首句，让卡片定位到选区下方
      await page.evaluate((sample) => {
        const p = [...document.querySelectorAll('article p')].find((el) => el.textContent.startsWith(sample));
        const textNode = p.firstChild;
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, sample.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }, SELECTION_SAMPLE.en);
      await sendTabMessage(sw, '/article.html', {
        type: 'TRANSLATE_SELECTION_TEXT',
        payload: { text: SELECTION_SAMPLE.en },
      });
      await page.waitForFunction(
        () => {
          const shadow = document.getElementById('lumina-selection-host')?.shadowRoot;
          const res = shadow?.querySelector('.result');
          return Boolean(res && res.textContent.length > 10 && !shadow.querySelector('.cursor'));
        },
        null,
        { timeout: 10000 },
      );
      await page.locator('button[data-action="tts"]').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT_DIR, '02-selection-translate.png') });
      await page.close();
    }

    /* ---- 03 YouTube 双语字幕 ---- */
    {
      await installYoutubeRoutes(context);
      const page = await context.newPage();
      await page.goto(`https://www.youtube.com/watch?v=${YT_VIDEO_ID}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.ytp-right-controls .lumina-yt-btn[aria-pressed="true"]', { timeout: 10000 });
      const target = SUBTITLE_LINES[2];
      await page.evaluate((sec) => window.__ytSeek(sec), target.start / 1000 + 0.8);
      await page.waitForFunction(
        (zh) => {
          const shadow = document.getElementById('lumina-yt-subtitle-host')?.shadowRoot;
          return (shadow?.querySelector('.trans')?.textContent ?? '').includes(zh);
        },
        target.zh,
        { timeout: 15000 },
      );
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT_DIR, '03-youtube-subtitles.png') });
      await page.close();
    }

    /* ---- 04 设置页：9 大服务商 + 7 套译文主题同屏 ---- */
    {
      // 预置为 DeepSeek 已配置状态，避免出现「有未保存的更改」
      await patchSettings(sw, {
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'demo-placeholder-key',
        model: 'deepseek-chat',
        translationTheme: 'paper',
      });
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extId}/options.html`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.lo-provider-card');
      // 把「双语译文排版样式」卡片移到服务商卡片下方，一屏展示两项核心配置（真实 DOM，仅改变排列）
      await page.evaluate(() => {
        const themeCard = document.querySelector('[data-theme-pill]')?.closest('.lo-card');
        const modelSection = document.querySelector('.lo-section[data-section="model"]');
        const providerCard = modelSection?.querySelector('.lo-card');
        if (themeCard && providerCard) providerCard.after(themeCard);
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT_DIR, '04-settings-providers.png') });
      await page.close();
    }
  } finally {
    await context?.close().catch(() => {});
    server.close();
    await rm(userDataDir, { recursive: true, force: true });
  }

  await renderPromoTile();

  for (const name of ['01-bilingual-page.png', '02-selection-translate.png', '03-youtube-subtitles.png', '04-settings-providers.png', 'promo-small-440x280.png']) {
    const file = path.join(OUT_DIR, name);
    flattenPngToRgb(file);
    console.log(`✓ ${name}  ${describeImage(file)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
