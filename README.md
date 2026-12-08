# Lumina Translate

基于 **Manifest V3** 与大语言模型（LLM）驱动的沉浸式双语网页翻译 & 流式划词翻译浏览器扩展。

## 核心特性

- **多服务商原生支持**：内置 OpenAI、DeepSeek、Anthropic Claude、Google Gemini、本地 Ollama 与任意 OpenAI 兼容接口（中转 / SiliconFlow / OpenRouter / vLLM），各服务商密钥独立保存在本地 `chrome.storage.local`。
- **沉浸式双语全文翻译**：
  - `IntersectionObserver` 视口优先调度，随滚动按需翻译；
  - 相邻短段落自动合并分批 + 可配置并发队列（默认 6 段/批、3 并发），兼顾低延迟与 Token 成本；
  - 支持 **双语对照 / 仅译文** 实时切换，不重挂载宿主子节点（兼容 X/Twitter 等 React 虚拟滚动站点），搭配 `MutationObserver` 自动翻译无限滚动新增内容，随时一键无损恢复原文；
  - 自动跳过 `<pre>`、`<code>`、`<script>`、`<style>`、表单控件、`[translate="no"]`、`.notranslate` 及已是目标语言的段落。
- **Shadow DOM 流式划词翻译**：
  - 基于 `chrome.runtime.Port` 实现逐 Token 实时流式输出，支持划词图标 / 选中即译 / 关闭三种模式；
  - 完全隔离在 Shadow DOM 内，避免被宿主网站 CSS 污染，并自动适配亮色/暗色主题与视口防溢出。
- **翻译风格、自定义 Prompt 与术语表**：内置「自然流畅」「学术专业」「简洁直译」「技术文档」「自定义 Prompt」五种模式，支持 `术语 => 译文` 专属术语表与有界 LRU 翻译缓存。
- **交互式预览实验室**：执行 `npm run dev` 即可在浏览器中无需 API Key 直接体验真实划词卡片、双语对照、Popup 弹窗与设置页。

## 快速安装（Chrome / Edge / Arc / Brave）

1. 安装依赖并构建扩展：
   ```bash
   npm install
   npm run build
   ```
2. 打开浏览器扩展管理页：
   - Chrome / Arc / Brave：`chrome://extensions`
   - Edge：`edge://extensions`
3. 开启右上角 **开发者模式（Developer mode）**。
4. 点击 **加载已解压的扩展程序（Load unpacked）**，选择本项目生成的 `dist/` 目录。
5. 点击扩展图标 → 右上角齿轮进入设置页，选择模型服务商并填写 API Key（本地 Ollama 无需填写 Key），点击 **测试连接** 验证后即可使用。

## 支持的模型服务商

| 服务商 | 默认 Base URL | 默认推荐模型 | 流式协议 |
| :--- | :--- | :--- | :--- |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o-mini` | OpenAI SSE |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` | OpenAI SSE |
| **Anthropic Claude** | `https://api.anthropic.com/v1` | `claude-3-5-haiku-latest` | Messages SSE |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.0-flash` | `streamGenerateContent?alt=sse` |
| **Ollama Local** | `http://localhost:11434/v1` | `qwen2.5:7b` | OpenAI SSE |
| **自定义兼容接口** | 用户自定义 | 用户自定义 | OpenAI SSE |

## 快捷键与右键菜单

- `Alt + L`：打开 Lumina Translate 弹窗（Popup）
- `Alt + T`：沉浸式双语翻译 / 恢复原文
- `Alt + S`：翻译当前选中文本
- 页面右键菜单：提供 **「Lumina：翻译选中文本」** 与 **「Lumina：沉浸式双语翻译 / 恢复原文」**

> 可在 `chrome://extensions/shortcuts` 中自定义快捷键。

## 开发与测试命令

```bash
# 启动交互式预览实验室（内置免 Key 模拟引擎 + 真实 LLM API 切换）
npm run dev

# 构建可直接加载的 MV3 扩展到 dist/
npm run build

# TypeScript 严格类型检查
npm run typecheck

# 运行 Vitest 单元测试
npm run test

# 运行 Playwright 真实 Chromium MV3 扩展端到端回归测试
npm run test:e2e
```
