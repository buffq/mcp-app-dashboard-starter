# MCP App Dashboard Starter (`SEP-1865`)

[English](./README.md) | **简体中文**

[![CI](https://github.com/buffq/mcp-app-dashboard-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/buffq/mcp-app-dashboard-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-buffq-mcp-app-dashboard-starter-38992fd3/badge.svg)](https://www.tensorblock.co/mcp/servers/github-buffq-mcp-app-dashboard-starter-38992fd3)


一个**零前端框架**（无 React / Vue / Tailwind）、生产就绪的 **MCP App (`SEP-1865`)** 开源启动模板，通过 `esbuild` 打包为单个自包含 HTML 视图与独立 Node.js stdio MCP 服务端。

开箱即可在 **Antigravity**、**Claude Desktop** 或任意支持 SEP-1865 的 MCP App 宿主中渲染交互式开源遥测看板——默认追踪公开 GitHub 仓库（`modelcontextprotocol/servers`、`modelcontextprotocol/ext-apps`）与 npm 包（`@modelcontextprotocol/sdk`、`@modelcontextprotocol/ext-apps`），**无需任何 API Key**。

---

## 核心特性

- **严格适配默认 CSP（`default-src 'none'`）**：通过 `esbuild` 将 `@modelcontextprotocol/ext-apps` SDK 与样式全部内联到单个约 293 KB（远低于 500 KB）的 HTML 文件中，不依赖任何外链脚本、外链样式或前端 `fetch()`。
- **原生宿主主题同步**：完整接入 `applyDocumentTheme`、`applyHostStyleVariables`、`applyHostFonts`，并提供暗色/亮色 CSS 变量回退方案。
- **完整 SEP-1865 与 Antigravity 入口支持**：
  - UI 资源 `ui://telemetry/dashboard.html`（MIME 类型 `text/html;profile=mcp-app`）
  - 看板工具 `open_telemetry_dashboard`（支持侧边栏 `aux_pane` 与全局导航 `global` 双入口）
  - 仅 UI 可见的刷新工具 `refresh_telemetry_metrics`（`visibility: ['app']`），由面板内 **Sync Now** 按钮通过 `app.callServerTool()` 直接调用
- **3 层高可用公开数据采集器**：
  - GitHub：`api.github.com` → `github.com` 页面 HTML 计数解析 → `img.shields.io` JSON 徽章 → 本地快照缓存
  - npm：`api.npmjs.org` + `registry.npmjs.org` → `img.shields.io` 徽章 → 本地快照缓存
- **90 天滚动 `SnapshotStore` 与纯 SVG 趋势图**：按 UTC 日期自动去重、计算较前一日增量（Delta），并提供零依赖的 14 天纯 SVG 折线面积图（`renderTrendSvg`），支持一键切换 GitHub Stars / npm Downloads 曲线。
- **100% 离线确定性自动化测试**：基于原生 `node:test`，覆盖真实 stdio JSON-RPC 握手、内联 JS 语法校验、3 层降级链路、快照去重与 SVG 边界用例。

---

## SEP-1865 架构总览

```mermaid
flowchart LR
    Host["MCP App 宿主 (Antigravity / Claude Desktop)"]
    Server["Stdio MCP 服务端 (server/index.mjs)"]
    Store["SnapshotStore (daily_snapshots.json, 保留 90 天)"]
    Collector["高可用采集器 (collector.mjs)"]
    Iframe["沙箱 Iframe (ui://telemetry/dashboard.html)"]
    Upstream["公开数据源 (GitHub API -> HTML -> Shields.io / npm)"]

    Host -->|"JSON-RPC stdio: initialize, tools/call"| Server
    Host -->|"resources/read (text/html;profile=mcp-app)"| Server
    Server -->|"读写每日历史快照"| Store
    Server -->|"每日首次或 forceRefresh"| Collector
    Collector -->|"3 层降级 + 超时重试"| Upstream
    Host <-->|"postMessage: ui/initialize, ontoolresult, callServerTool"| Iframe
    Iframe -.->|"refresh_telemetry_metrics (visibility: app)"| Host
```

### 运行时生命周期

1. 宿主调用 `open_telemetry_dashboard`（通过侧栏/全局入口传入 `{}`，或在对话中传入 `{ "forceRefresh": true }`）并读取 `ui://telemetry/dashboard.html`。
2. 宿主在隔离的 iframe 中渲染该单文件 HTML，并通过 `hostContext` 注入主题变量与安全边距。
3. `src/ui-app.mjs` 在调用 `app.connect()` **之前**注册 `ontoolinput`、`ontoolresult`、`ontoolcancelled` 和 `onhostcontextchanged`，避免遗漏首帧事件。
4. 点击右上角 **Sync Now** 会通过 `app.callServerTool` 调用仅对 App 可见的 `refresh_telemetry_metrics` 工具，无刷新更新看板状态。
5. 点击任意外链按钮（**Repo ↗**、**Issues ↗**、**npm ↗**）均通过 `app.openLink({ url })` 安全唤起宿主外部浏览器。

---

## 为什么在严格 CSP（`default-src 'none'`）下推荐单文件零框架打包？

MCP App 宿主会将每个 `ui://` 页面隔离在独立或 opaque origin 的 iframe 中，并施加严格的默认内容安全策略：

```text
default-src 'none'
```

在这一约束下：
- 所有外链 `<script src>`、CDN CSS、外部字体以及浏览器端 `fetch()` / WebSocket 默认全部被拦截，除非显式放开 `resourceDomains` 或 `connectDomains`。
- `localStorage`、`IndexedDB` 与 Cookie 在视图重建后会丢失或不可用，因此状态持久化应当交给服务端（即本项目中的 `SnapshotStore`）。
- 若引入重型 SPA 框架与图表库，内联 HTML 体积会迅速膨胀到数 MB，导致每次打开侧栏解析耗时增加并引入额外的 hydration 复杂度。

采用原生 ES Module + `esbuild` + 纯 SVG（`renderTrendSvg`）方案后：
- 最终产物仅为 **约 293 KB 的单文件 HTML**（远低于 10 MiB 资源上限，其中主要体积为官方 `@modelcontextprotocol/ext-apps` 及内置 `zod` 校验库），首屏瞬间渲染。
- **无需申请 `connectDomains` 或 `resourceDomains`**，所有网络请求统一收敛在服务端完成，便于超时控制、限流降级与安全审计。
- 内置 `.error-box` 优雅错误边界，初始化或接口异常时仍能给出清晰可操作的反馈。

---

## 快速开始

### 环境要求

- **Node.js 20+**

### 克隆、构建与测试

```bash
git clone https://github.com/buffq/mcp-app-dashboard-starter.git
cd mcp-app-dashboard-starter
npm install
npm run build
npm test
```

执行 `npm run build` 后，会在 `dist/mcp-app-dashboard/` 生成可直接安装的完整插件目录：

```text
dist/mcp-app-dashboard/
├── plugin.json                        # Antigravity 插件清单
├── mcp_config.json                    # Stdio MCP 服务端配置 (${PLUGIN_ROOT}, ${PLUGIN_DATA})
├── README.md                          # 插件包说明文档
├── assets/
│   └── logo.svg                       # 128x128 矢量图标
├── server/
│   └── index.mjs                      # 单文件打包后的 Node.js stdio 服务端
├── ui/
│   └── dashboard.html                 # 符合 default-src 'none' CSP 的单文件看板 HTML
└── skills/
    └── telemetry-dashboard/
        └── SKILL.md                   # Agent 技能说明
```

---

## 安装到宿主

### 方式一：安装到 Antigravity

将构建产物 `dist/mcp-app-dashboard/` 复制到 `~/.gemini/config/plugins/mcp-app-dashboard/` 即可自动发现加载，无需额外注册：

**macOS / Linux：**
```bash
mkdir -p ~/.gemini/config/plugins
cp -R dist/mcp-app-dashboard ~/.gemini/config/plugins/mcp-app-dashboard
```

**Windows (PowerShell)：**
```powershell
New-Item -ItemType Directory -Force -Path "$HOME\.gemini\config\plugins" | Out-Null
Copy-Item -Recurse -Force .\dist\mcp-app-dashboard "$HOME\.gemini\config\plugins\mcp-app-dashboard"
```

安装后可在左侧全局栏（`global`）或右侧辅助面板 `+` 菜单（`aux_pane`）直接点击 **Telemetry Dashboard**，或在对话中输入 *"Open the Telemetry Dashboard"*。

### 方式二：配置到 Claude Desktop（或其他 MCP App 宿主）

在 `claude_desktop_config.json` 中添加如下配置（请将 `/absolute/path/to/...` 替换为本地绝对路径）：

```json
{
  "mcpServers": {
    "telemetry-dashboard": {
      "command": "node",
      "args": [
        "/absolute/path/to/mcp-app-dashboard-starter/dist/mcp-app-dashboard/server/index.mjs",
        "--data-dir=/absolute/path/to/telemetry-data"
      ],
      "env": {
        "TRACKED_GITHUB_REPOS": "modelcontextprotocol/servers,modelcontextprotocol/ext-apps",
        "TRACKED_NPM_PACKAGES": "@modelcontextprotocol/sdk,@modelcontextprotocol/ext-apps"
      }
    }
  }
}
```

---

## 自定义采集器与看板指标

### 1. 通过环境变量快速配置

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `TRACKED_GITHUB_REPOS` | `modelcontextprotocol/servers,modelcontextprotocol/ext-apps` | 逗号分隔的 `owner/repo` 仓库列表 |
| `TRACKED_NPM_PACKAGES` | `@modelcontextprotocol/sdk,@modelcontextprotocol/ext-apps` | 逗号分隔的 npm 包名列表 |
| `GITHUB_TOKEN` | *（可选）* | 填写后可将 GitHub REST API 限额从 60 次/小时提升至 5,000 次/小时；不填也可通过 3 层降级正常运行 |
| `MCP_DASHBOARD_DATA_DIR` | `~/.mcp-app-dashboard/data` | 未传 `--data-dir` / `PLUGIN_DATA` 时的本地快照保存目录 |
| `MCP_DASHBOARD_UI_HTML` | `../ui/dashboard.html` | 指向本地 HTML 路径，方便开发阶段免重启快速调试 UI |
| `GITHUB_API_BASE` / `NPM_REGISTRY_API_BASE` | 公共接口地址 | 可选覆盖项，适用于 GitHub Enterprise、私有 npm 仓库或离线测试桩 |

### 2. 替换为自定义业务采集器

如需接入你自己的 SaaS 营收、CI 构建或业务指标：

1. 修改 [`src/collector.mjs`](./src/collector.mjs) 中的 `fetchLiveMetrics()`，使用 `safeJsonFetchWithRetry()` 请求目标接口并返回结构化的 `totals` 与明细列表。
2. 调整 `SnapshotStore.getOrSync()` 中的 `compactPoint` 与 `deltas` 字段，自动获得每日去重快照与环比增量。
3. 在 [`src/ui-app.mjs`](./src/ui-app.mjs) 的 `renderDashboard()` 中渲染自定义卡片，并将对应字段名传入 `renderTrendSvg(data.history, { metric: 'yourField' })`。
4. 运行 `npm test` 完成重新打包与回归验证。

---

## 自动化测试说明

```bash
npm test
```

`npm test` 会先执行 `npm run build`，再使用原生 `node:test` 运行 `tests/mcp-app.test.js`。所有用例 **100% 离线、确定性执行**，涵盖：

- 插件构建产物完整性校验（`plugin.json`、`mcp_config.json`、`SKILL.md`、`logo.svg`）。
- 真实子进程 stdio JSON-RPC 握手全链路（`initialize`、`tools/list`、`resources/read`、`tools/call`），由本地 `node:http` 桩服务响应。
- SEP-1865 元数据校验（`_meta.ui.resourceUri`、`com.google.antigravity/ui.entrypoints`、`visibility: ['app']`）。
- 单文件 HTML 校验（`text/html;profile=mcp-app`、体积小于 500 KB、无外链脚本/样式，且通过 `esbuild.transform` 校验内联 ESM 语法合法性）。
- `SnapshotStore` 同日去重、跨日 Delta 增量计算、告警重试冷却与 90 天滚动裁剪。
- GitHub 3 层降级（`github-api` → `github-html` → `shields-io` → `local-cache`）、npm 降级与超时重试策略。
- `renderTrendSvg` 边界测试（0 个、1 个、14 个及超过 14 个数据点）。

---

## 开源协议

[MIT](./LICENSE) © 2026 buffq
