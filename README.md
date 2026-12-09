# Lumina Translate

基于 **Manifest V3** 与大语言模型（LLM）驱动的沉浸式双语网页翻译 & 流式划词翻译浏览器扩展。融合 **Immersive Translate（沉浸式翻译）** 的标志性交互体验与 LLM 原生架构，严格兼容 React 虚拟滚动与 CSP / Trusted Types。

## 核心特性

- **9 大模型服务商开箱即用**：内置 OpenAI、DeepSeek、Anthropic Claude、Google Gemini、**SiliconFlow 硅基流动**、**OpenRouter**、**智谱 GLM**、本地 Ollama 与任意 OpenAI 兼容接口，各服务商密钥独立保存在本地 `chrome.storage.local`。
- **沉浸式双语全文翻译 & 7 套译文排版样式**：
  - **7 套视觉主题即时切换**：竖线引用（`left-border`）、虚线下划线（`underline`）、弱化柔光（`weakened`）、微光高亮（`highlight`）、卡片纸感（`paper`）、**模糊学习模式（`mask`，悬停/点击清晰显示）**、极简纯文本（`minimal`）。
  - **智能主内容区域识别**：默认跳过 `<header>`、`<nav>`、`<aside>`、`<footer>` 等噪声区域，专注正文与 X/Twitter 时间线；未检测到主区域时自动优雅回退整页，并支持同步翻译网页标题。
  - **React 零重排（Non-Reparenting）+ 无限滚动**：不重挂载宿主子节点，搭配 `IntersectionObserver` 视口优先调度与 `MutationObserver` 自动翻译动态加载内容，支持 **双语对照 / 仅译文** 实时切换与一键无损恢复。
  - **页面上下文感知（Page Context）**：自动注入页面标题与域名上下文，显著提升专有名词与语境翻译准确度。
- **沉浸式交互增强**：
  - **右侧贴边悬浮球（Floating Ball）**：纯 Shadow DOM 隔离，支持上下拖动并记忆位置、点击一键翻译/恢复、悬停呼出快捷面板（模式切换、7 套样式即时预览、始终翻译/从不翻译当前网站、临时隐藏）。
  - **悬停快捷键单段翻译**：鼠标悬停任意段落或推文时轻按一次 `Alt`（可配置 `Ctrl`/`Shift`/关闭）即可精准单段翻译，再按一次即可撤销。
  - **输入框连按 3 次空格翻译（`Space × 3`）**：在 `<input>`、`<textarea>` 及 `[contenteditable]` 中输入中文后连按 3 次空格即可实时替换为目标语言（默认英文），支持 React/Vue 受控组件与气泡一键 **撤销**。
  - **按站自动翻译（Always Translate）与持久化 LRU 缓存**：命中规则的网站打开即自动翻译；LRU 翻译缓存自动持久化到 `chrome.storage.local`，MV3 Service Worker 休眠重启不丢缓存。
- **Shadow DOM 流式划词翻译 + TTS 朗读**：
  - 基于 `chrome.runtime.Port` 实现逐 Token 实时流式输出，内置 **TTS 语音朗读**、复制与重试，严格零 `.innerHTML` 兼容 Trusted Types。
- **YouTube 双语字幕**（对标沉浸式翻译）：
  - **时间轴预翻译（主策略）**：`MAIN` world 脚本（仅匹配 `*.youtube.com`）拦截播放器 `fetch`/`XHR` 的 `/api/timedtext` 响应，并读取播放器字幕轨，经 `postMessage` 交给内容脚本；支持 `json3`、`srv3` 与旧版 XML。
  - **ASR 碎片合并断句**：自动字幕按逐词时间铺平后，依据句末标点、停顿、字数与时长重新断句，避免译文支离破碎。
  - **滑动预取 + 全轨缓存**：围绕 `video.currentTime` 优先翻译当前及前方若干批（带前后语境），再渐进缓存整条轨道；按「视频 + 源轨 + 目标语言 + 服务商/模型」持久化，拖动进度条与回看零等待；切视频或关闭开关立即中止在途请求。
  - **DOM 兜底**：拿不到字幕时间轴（如直播）时，自动观察原生字幕 DOM 实时翻译并去重。
  - **播放器集成**：控制栏 CC 旁注入双语开关；Shadow DOM 叠加层支持双语 / 仅译文、随窗口与全屏自适应字号、拖拽调整位置；开启时隐藏原生字幕，关闭后恢复。整页翻译自动跳过播放器内部 DOM。
- **交互式预览实验室**：执行 `npm run dev` 即可在浏览器中无需 API Key 直接体验悬浮球、7 套样式、悬停单段翻译、输入框连按三空格翻译、划词卡片、Popup 与设置页。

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
| **SiliconFlow 硅基流动** | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct` | OpenAI SSE |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` | OpenAI SSE |
| **智谱 GLM** | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` | OpenAI SSE |
| **Ollama Local** | `http://localhost:11434/v1` | `qwen2.5:7b` | OpenAI SSE |
| **自定义兼容接口** | 用户自定义 | 用户自定义 | OpenAI SSE |

## 快捷键与快捷交互

- `Alt + L`：打开 Lumina Translate 弹窗（Popup）
- `Alt + T`：沉浸式双语翻译 / 恢复原文
- `Alt + S`：翻译当前选中文本
- **悬停 + 轻按 `Alt`**：单段翻译 / 撤销该段译文（可在设置中切换为 `Control` / `Shift` / 关闭）
- **输入框连按 3 次空格**：实时翻译输入内容并支持气泡一键撤销
- 页面右键菜单：提供 **「Lumina：翻译选中文本」** 与 **「Lumina：沉浸式双语翻译 / 恢复原文」**

> 可在 `chrome://extensions/shortcuts` 中自定义浏览器扩展快捷键。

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
