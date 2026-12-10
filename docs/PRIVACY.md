# Lumina Translate 隐私政策 / Privacy Policy

生效日期 / Effective date：2026-12-10
适用版本 / Applies to：Lumina Translate 1.0.0 及之后版本（Chrome 扩展）

---

## 中文版

Lumina Translate（下称「本扩展」）是一款「自带密钥（BYOK）」的大模型网页翻译扩展。本扩展**没有任何开发者自营的服务器**，开发者不会收集、存储、出售或分享你的任何数据。

### 1. 本扩展在本地保存的数据

以下数据**仅保存在你自己浏览器的 `chrome.storage.local` 中**，不会上传给开发者，也不会通过 Chrome 同步到其他设备：

| 数据 | 用途 |
| :--- | :--- |
| 各模型服务商的 API Key、接口地址（Base URL）、模型名称 | 你发起翻译时，由浏览器直连你配置的服务商 |
| 翻译偏好（目标语言、译文样式、显示模式、提示词、术语表、快捷键等） | 保存你的设置 |
| 站点规则（始终翻译 / 从不翻译的网站域名列表）、悬浮球位置 | 按你的规则自动翻译或隐藏 |
| 网页翻译 LRU 缓存、YouTube 字幕译文缓存 | 避免重复请求、节省你的 API 费用 |

你可以随时在设置页的「性能、规则与数据」中清除翻译缓存，或在 `chrome://extensions` 中移除本扩展以删除全部本地数据。

### 2. 何时会把内容发送到第三方

只有在以下情况下，本扩展才会把**需要翻译的文本**发送出去：

- 你主动触发翻译：点击悬浮球 / 弹窗 / 右键菜单 / 快捷键进行整页翻译、划词翻译、悬停单段翻译、输入框翻译；
- 你在设置中开启了「始终翻译此网站」，且当前网站命中你设定的规则；
- 你在 YouTube 开启了双语字幕（含「打开视频时自动开启」设置）。

发送的内容包括：待翻译的网页正文段落 / 选中文本 / 输入框文本 / 视频字幕，以及用于提升译文准确度的**当前页面标题与域名**、你设置的提示词和术语表。

这些请求**从你的浏览器直接发送到你自己配置的 LLM 服务商接口**（例如 OpenAI、DeepSeek、Anthropic、Google Gemini、SiliconFlow、OpenRouter、智谱 GLM、本地 Ollama 或你自定义的兼容接口），并附带你填写的 API Key。开发者不运营任何中转或代理服务器，看不到这些内容。第三方服务商如何处理这些数据，受其各自隐私政策约束，请在选择服务商时自行查阅。若使用本地 Ollama，数据不会离开你的电脑。

在 YouTube 上，为了获得带时间轴的字幕，本扩展会读取播放器已加载的字幕数据，必要时向 YouTube 自身的字幕接口（`youtube.com/api/timedtext`）请求同一视频的字幕轨。该请求只发往 YouTube。

### 3. 本扩展不会做的事

- 不收集、不记录你的浏览历史；
- 不包含任何统计分析、埋点、广告或第三方追踪代码；
- 不出售、不出租、不转让任何用户数据，也不将数据用于广告、信用评估或与翻译无关的任何用途；
- 不加载或执行任何远程代码。

### 4. 权限说明

- `storage`：在本地保存设置、API Key 与翻译缓存；
- `activeTab`、`scripting`：在你操作的当前标签页中注入翻译脚本（例如安装扩展前已打开的页面）；
- `contextMenus`：提供右键菜单「翻译选中文本」「沉浸式双语翻译」；
- 网站访问权限（`https://*/*` 等）：在你访问的网页中显示双语译文、悬浮球与划词卡片，并允许浏览器直连你自定义的任意 LLM 接口地址。

### 5. 儿童隐私

本扩展不面向 13 岁以下儿童，也不会有意收集任何个人信息。

### 6. 政策变更与联系方式

如本政策更新，我们会修改本页面并更新「生效日期」。如有疑问，请在 GitHub 提交 Issue：<https://github.com/Scared-Heart/llm-browser-translator/issues>

---

## English Version

Lumina Translate ("the extension") is a bring-your-own-key (BYOK) AI web translator. **The developer does not operate any server** and does not collect, store, sell, or share any of your data.

### 1. Data stored locally

The following data is stored **only in your browser's `chrome.storage.local`**. It is never sent to the developer and is not synced across devices by Chrome:

| Data | Purpose |
| :--- | :--- |
| API keys, base URLs, and model names for each provider | Lets your browser call the provider you configured when you translate |
| Translation preferences (target language, theme, display mode, prompt, glossary, shortcuts, etc.) | Saves your settings |
| Site rules (always/never translate domain lists), floating button position | Applies your own rules |
| LRU translation cache and YouTube subtitle translation cache | Avoids repeated requests and saves your API cost |

You can clear the translation cache in Settings → "Performance, Rules & Data", or remove the extension in `chrome://extensions` to delete all local data.

### 2. When content is sent to third parties

The extension sends **text to be translated** only when:

- you trigger a translation yourself (floating button, popup, context menu, keyboard shortcut, selection, hover, or input-box translation);
- you enabled "Always translate this site" and the current site matches your rule;
- you turned on bilingual subtitles on YouTube (including the "auto-enable on video open" setting).

What is sent: the page paragraphs / selected text / input-box text / video captions to translate, plus the **current page title and domain** (to improve accuracy), and your custom prompt and glossary.

These requests go **directly from your browser to the LLM provider endpoint you configured** (e.g. OpenAI, DeepSeek, Anthropic, Google Gemini, SiliconFlow, OpenRouter, Zhipu GLM, local Ollama, or your own OpenAI-compatible endpoint), authenticated with the API key you entered. The developer runs no relay or proxy and never sees this content. How each provider handles data is governed by its own privacy policy. With local Ollama, data never leaves your computer.

On YouTube, to obtain time-coded captions, the extension reads caption data already loaded by the player and, when needed, requests the same video's caption track from YouTube's own caption endpoint (`youtube.com/api/timedtext`). That request goes only to YouTube.

### 3. What the extension never does

- It does not collect or log your browsing history.
- It contains no analytics, telemetry, ads, or third-party trackers.
- It does not sell, rent, or transfer user data, and never uses it for advertising, creditworthiness, or anything unrelated to translation.
- It does not load or execute remote code.

### 4. Permissions

- `storage`: save settings, API keys, and translation cache locally.
- `activeTab`, `scripting`: inject the translation script into the tab you are using (e.g. tabs opened before installation).
- `contextMenus`: provide "Translate selection" and "Bilingual page translation" context-menu items.
- Site access (`https://*/*`, etc.): render bilingual translations, the floating button, and the selection card on pages you visit, and allow direct calls to any custom LLM endpoint you configure.

### 5. Children's privacy

The extension is not directed at children under 13 and does not knowingly collect personal information.

### 6. Changes and contact

If this policy changes, this page and its effective date will be updated. Questions: open a GitHub issue at <https://github.com/Scared-Heart/llm-browser-translator/issues>
