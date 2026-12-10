# Lumina Translate — Chrome Web Store 提审填写清单

> 对应发布包：`release/lumina-translate-v1.0.0-cws.zip`（`npm run package:cws` 生成）
> 宣传素材：`release/store-assets/`（`npm run store:assets` 生成）
> 隐私政策：`docs/privacy.html` / `docs/PRIVACY.md`

---

## 0. 上传前检查

- [ ] `npm run typecheck && npm test && npm run package:cws` 全部通过
- [x] 隐私政策已挂到公网 HTTPS（GitHub Pages，`main` 分支 `/docs` 目录）：https://scared-heart.github.io/llm-browser-translator/privacy.html
- [ ] 开发者账号已完成邮箱验证；如需发布到欧盟，需填写 Trader / Non-trader 声明（个人免费开源项目一般选 Non-trader）

---

## 1. Package（上传）

上传 `lumina-translate-v1.0.0-cws.zip`。zip 根目录即 `manifest.json`，共 16 个条目，无 sourcemap / 测试 / 预览文件。

> **名称（Name）与简短描述（Summary）由 manifest 决定，后台不能单独修改：**
> - Name：`Lumina Translate`
> - Summary：`大模型驱动的沉浸式双语网页翻译：整页对照、流式划词翻译、YouTube 双语字幕。自带 API Key，配置仅存本地。`（59 字符，≤132）
>
> 如需英文区展示英文 Summary，需要后续给扩展加 `_locales/en` 与 `_locales/zh_CN` 并在 manifest 用 `__MSG_xxx__`（本次未改，避免扩大改动面）。

---

## 2. Store Listing（商品详情）

| 字段 | 填写 |
| :--- | :--- |
| 语言（Language） | 中文（简体）为默认；可再添加 English 条目，粘贴下方英文详细描述 |
| 类别（Category） | Productivity → **Workflow & Planning**（备选：Productivity → Tools，审核均可接受） |
| 图标 | 自动取 zip 中 `icons/icon128.png`（96×96 主体 + 16px 透明边，符合规范） |
| 截图（1280×800） | 按顺序上传 `01-bilingual-page.png`、`02-selection-translate.png`、`03-youtube-subtitles.png`、`04-settings-providers.png` |
| 小宣传图（440×280） | `promo-small-440x280.png` |
| Marquee（1400×560） | 可选，本次未生成 |
| 官网 / 支持网址 | `https://github.com/Scared-Heart/llm-browser-translator`（支持页可填 `/issues`） |
| 成人内容 | 否 |

### 2.1 商标与关键词红线（务必遵守）

- **不要**在名称、Summary、详细描述、截图里写其他翻译产品的商品名（如 “Immersive Translate / 沉浸式翻译插件平替 / 替代 xxx”）。Chrome 的「冒充 / 关键词堆砌」政策会据此拒审，竞品也可能发起商标投诉。
- 「沉浸式」「双语对照」是通用描述词，可以用；把「轻量平替」的定位改写为功能与差异点：**轻量、开源、自带密钥、无账号无订阅、无中转服务器**。
- 第三方模型服务商名称只在「兼容性说明」处**出现一次**（指称性使用），不要反复堆砌、不要放在标题里、不要做成关键词列表。

### 2.2 详细描述 — 中文（推荐稳妥版，直接粘贴）

```
Lumina Translate 是一款轻量、开源、自带密钥（BYOK）的 AI 双语网页翻译扩展。无需注册账号、无需订阅，直接使用你自己的大模型 API Key，把网页变成原文与译文对照的双语页面。

【核心功能】
• 沉浸式双语网页翻译：译文紧贴原文段落显示，保留原有排版；自动识别正文区域，跳过导航、侧栏与页脚；滚动加载的新内容也会自动翻译。
• 7 种译文样式：竖线引用、虚线下划线、弱化柔光、微光高亮、卡片纸感、模糊学习、极简纯文本，一键切换。
• 流式划词翻译：选中文字即可弹出翻译卡片，译文逐字实时呈现，支持朗读、复制与重新翻译。
• YouTube 双语字幕：按字幕时间轴预翻译，自动合并自动生成字幕的碎片断句，原文与译文同步显示，可拖动位置、切换「双语 / 仅译文」。
• 右侧悬浮球：一键翻译 / 恢复原文，悬停即可切换显示模式、译文样式与站点规则。
• 悬停快捷键单段翻译、输入框连按三次空格翻译、按网站自动翻译。
• 翻译缓存：已翻译内容保存在本地，重复访问无需再次请求，节省 API 费用。

【模型支持】
兼容 OpenAI、Anthropic Claude、Google Gemini、DeepSeek、SiliconFlow、OpenRouter、智谱 GLM、本地 Ollama，以及任何 OpenAI 兼容接口。各服务商的密钥独立保存，可随时切换。

【隐私】
• 没有开发者服务器：翻译请求从你的浏览器直接发送到你自己配置的模型接口。
• API Key、设置与翻译缓存只保存在本机浏览器（chrome.storage.local）。
• 无统计分析、无埋点、无广告，不收集浏览记录。

【快捷键】
Alt+T 整页双语翻译 / 恢复原文；Alt+S 翻译选中文本；Alt+L 打开弹窗。可在 chrome://extensions/shortcuts 自定义。

使用前请在设置页选择模型服务商并填写你自己的 API Key（本地 Ollama 无需 Key）。
```

### 2.3 Detailed description — English

```
Lumina Translate is a lightweight, open-source, bring-your-own-key (BYOK) AI translator that turns any web page into a side-by-side bilingual page. No account, no subscription — just plug in your own LLM API key.

KEY FEATURES
• Bilingual page translation: translations appear right below each original paragraph while keeping the page layout. Main-content detection skips navigation, sidebars and footers; infinitely scrolling content is translated as it loads.
• 7 translation themes: left border, dashed underline, faded, highlight, paper card, blur-to-learn, and minimal text.
• Streaming selection translation: select text to open a translation card that streams results in real time, with read-aloud, copy and retry.
• YouTube bilingual subtitles: time-synced pre-translation, smart merging of auto-generated caption fragments, original + translation shown together, draggable position, bilingual / translation-only modes.
• Floating side button: one-click translate / restore; hover for quick mode, theme and site-rule switches.
• Hover-key paragraph translation, triple-space input translation, and per-site auto translation.
• Local translation cache to avoid repeated requests and save API cost.

MODEL SUPPORT
Works with OpenAI, Anthropic Claude, Google Gemini, DeepSeek, SiliconFlow, OpenRouter, Zhipu GLM, local Ollama, and any OpenAI-compatible endpoint. Keys are stored separately per provider.

PRIVACY
• No developer servers: requests go directly from your browser to the model endpoint you configure.
• API keys, settings and cache are stored only in your browser (chrome.storage.local).
• No analytics, no tracking, no ads, no browsing-history collection.

SHORTCUTS
Alt+T translate page / restore; Alt+S translate selection; Alt+L open popup. Customize at chrome://extensions/shortcuts.

Open Settings, choose a provider and enter your own API key before use (local Ollama needs no key). The UI is currently in Simplified Chinese.
```

---

## 3. Privacy Practices（隐私权规范）

### 3.1 Single purpose description（单一用途）

```
Lumina Translate translates web content for the user with the user's own LLM API key: it shows bilingual (original + translated) text for web pages, selected text, input fields and YouTube subtitles. All features serve this single purpose of in-page translation.
```

中文参考：`使用用户自备的大模型 API Key 翻译网页内容：为网页正文、选中文本、输入框与 YouTube 字幕提供原文 + 译文的双语对照显示。所有功能均服务于“网页内翻译”这一单一用途。`

### 3.2 Permission justifications（逐条粘贴）

**storage**
```
Stores the user's settings locally in chrome.storage.local: per-provider API keys, endpoint URLs and model names, translation preferences, site rules, and an LRU translation cache that avoids re-translating the same text. Nothing is sent to the developer.
```

**activeTab**
```
When the user clicks the toolbar popup, a context-menu item or a keyboard shortcut, the extension acts on the current tab only (e.g. toggling page translation or translating the selected text in that tab).
```

**contextMenus**
```
Adds two right-click menu items: "Translate selected text" and "Bilingual page translation / restore original", so the user can start a translation from the context menu.
```

**scripting**
```
Used as a fallback to inject the extension's own bundled content script and CSS (content.js / content.css) into the active tab when it was opened before the extension was installed or updated, so translation works without reloading the page. Only packaged files are injected; no remote or dynamically generated code is executed.
```

**Host permissions（`https://*/*`、`http://localhost/*`、`http://127.0.0.1/*`，以及内容脚本匹配 `http(s)://*/*`）**
```
The core feature is translating whatever web page the user is reading, so the content script must run on arbitrary http/https pages to render bilingual text, the floating button and the selection-translation card. Host access is also needed so the background service worker can send translation requests directly to the LLM endpoint the user configures, which can be any HTTPS domain (official providers or the user's own OpenAI-compatible server) or a local model server on localhost/127.0.0.1 (e.g. Ollama). Page text is only sent when the user triggers a translation or enables auto-translation for that site.
```

**YouTube 内容脚本（`*://*.youtube.com/*`，`world: MAIN`，`document_start`）** — 写在 Host permission 理由末尾或提审备注里：
```
On youtube.com only, a small packaged script runs in the page's MAIN world at document_start to observe the player's own caption responses (/api/timedtext) and read the caption track list. It passes the caption text to the extension via window.postMessage so subtitles can be translated in sync with the video. It does not modify page requests or send data anywhere other than the user's configured LLM endpoint.
```

### 3.3 Remote code（远程代码）

选择 **No, I am not using remote code**。

```
All JavaScript is bundled in the package. The extension does not load external scripts, does not use eval/new Function, and only exchanges JSON/text data with the user's configured LLM API.
```

### 3.4 Data usage（数据使用勾选）

| 数据类型 | 是否勾选 | 说明 |
| :--- | :--- | :--- |
| Personally identifiable information | 否 | |
| Health information | 否 | |
| Financial and payment information | 否 | |
| Authentication information | 否（见下方备注） | |
| Personal communications | 否 | |
| Location | 否 | |
| Web history | 否 | 不记录浏览历史；仅把当前页标题与域名作为翻译上下文随请求发送 |
| User activity | 否 | 无点击、键盘记录或埋点 |
| **Website content** | **是** | 待翻译的网页文本 / 选中文本 / 字幕，仅在用户触发翻译时直连用户自配的 LLM API |

> 备注：API Key 是用户自己填写、仅存本地、只作为鉴权头发往用户自选服务商，开发者不接收。多数同类扩展不勾选 Authentication information；若审核反馈要求更保守，可补勾并说明 “user-provided API key, stored locally, sent only to the user-selected provider for authentication”。

**三项合规声明全部勾选：**
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL：** https://scared-heart.github.io/llm-browser-translator/privacy.html

---

## 4. Distribution（分发）

| 字段 | 填写 |
| :--- | :--- |
| Payments | Free of charge |
| Visibility | **Public**（如需先灰度，可先选 Unlisted 拿链接自测，再改 Public） |
| Regions | All regions |
| 发布时机 | 建议勾选「审核通过后手动发布（Defer publish）」，确认后再上线 |

---

## 5. 给审核员的测试说明（Test instructions，可选但强烈建议填写）

审核员没有 API Key 时会无法验证核心功能，容易被以「功能无法使用」退回。

```
This extension requires the user's own LLM API key (BYOK).
To test:
1. Open the extension Options page → "模型与 API 配置" (Model & API).
2. Choose "DeepSeek" (or OpenAI) and paste this temporary test key: <TEMP_TEST_KEY：仅在 CWS 后台提交时填写真实临时 Key（低额度、审核后吊销），切勿写入本仓库>
3. Click "测试连接" (Test connection), then "保存设置" (Save).
4. Open any English article and press Alt+T (or click the floating button on the right edge) to see bilingual translation.
5. Select text to see the streaming translation card; open a YouTube video with captions to see bilingual subtitles.
The UI language is Simplified Chinese.
```

---

## 6. 提交后

- 首次审核通常数日；若被拒，邮件会给出具体政策条款，按条修改后重新提交。
- 每次发版：`manifest.json` 的 `version` 递增 → `npm run package:cws` → 后台 Package 页上传新 zip。
