# MCP App Dashboard Starter (`SEP-1865`)

**English** | [简体中文](./README_CN.md)

[![CI](https://github.com/buffq/mcp-app-dashboard-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/buffq/mcp-app-dashboard-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![Glama MCP Server](https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter/badges/score.svg)](https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-buffq-mcp-app-dashboard-starter-38992fd3/badge.svg)](https://www.tensorblock.co/mcp/servers/github-buffq-mcp-app-dashboard-starter-38992fd3)


A **zero-framework** (no React, no Vue, no Tailwind), production-ready **MCP App (`SEP-1865`)** starter template that bundles into a single self-contained HTML UI and a standalone Node.js stdio MCP server.

Out of the box, it renders an interactive open-source telemetry dashboard inside **Antigravity**, **Claude Desktop**, or any SEP-1865 compliant MCP App host — tracking public GitHub repositories (`modelcontextprotocol/servers`, `modelcontextprotocol/ext-apps`) and npm packages (`@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`) with **zero API keys required**.

---

## Highlights

- **Strict CSP Compliant (`default-src 'none'`)**: Single-file HTML UI (~293 KB, well under 500 KB) with minified `@modelcontextprotocol/ext-apps` SDK and CSS inlined via `esbuild`. No external CDN scripts, stylesheets, or browser `fetch()` needed.
- **Native Host Theme Sync**: Integrates `applyDocumentTheme`, `applyHostStyleVariables`, and `applyHostFonts` with responsive light/dark CSS variable fallbacks.
- **Full SEP-1865 + Antigravity Entrypoints**:
  - Resource `ui://telemetry/dashboard.html` (`text/html;profile=mcp-app`)
  - Tool `open_telemetry_dashboard` (side pane `aux_pane` + sidebar `global` entrypoints)
  - App-only tool `refresh_telemetry_metrics` (`visibility: ['app']`) invoked directly from the UI's **Sync Now** button via `app.callServerTool()`
- **3-Tier Resilient Public Collector**:
  - GitHub: `api.github.com` → `github.com` HTML counter parser → `img.shields.io` JSON badges → local cache
  - npm: `api.npmjs.org` + `registry.npmjs.org` → `img.shields.io` badge → local cache
- **90-Day Rolling `SnapshotStore`**: Daily UTC snapshot deduplication, day-over-day delta math, and a pure inline SVG 14-day trend sparkline (`renderTrendSvg`) with interactive Stars / Downloads metric switching.
- **100% Offline Deterministic Tests**: Native `node:test` suite covering the real stdio JSON-RPC handshake, HTML bundle syntax verification, fallback tiers, snapshot deduplication, and SVG chart edge cases.

---

## Architecture (`SEP-1865`)

```mermaid
flowchart LR
    Host["MCP App Host (Antigravity / Claude Desktop)"]
    Server["Stdio MCP Server (server/index.mjs)"]
    Store["SnapshotStore (daily_snapshots.json, 90d)"]
    Collector["Resilient Collector (collector.mjs)"]
    Iframe["Sandboxed Iframe (ui://telemetry/dashboard.html)"]
    Upstream["Public APIs (GitHub API -> HTML -> Shields.io / npm)"]

    Host -->|"JSON-RPC stdio: initialize, tools/call"| Server
    Host -->|"resources/read (text/html;profile=mcp-app)"| Server
    Server -->|"Reads/writes daily history"| Store
    Server -->|"On daily miss or forceRefresh"| Collector
    Collector -->|"3-tier fallback + retry/timeout"| Upstream
    Host <-->|"postMessage: ui/initialize, ontoolresult, callServerTool"| Iframe
    Iframe -.->|"refresh_telemetry_metrics (visibility: app)"| Host
```

### How the Lifecycle Works

1. The host invokes `open_telemetry_dashboard` (with `{}` from the side pane / sidebar entrypoint, or `{ "forceRefresh": true }` from a chat prompt) and reads `ui://telemetry/dashboard.html`.
2. The host renders the single-file HTML inside an isolated iframe and injects theme tokens via `hostContext`.
3. `src/ui-app.mjs` registers `ontoolinput`, `ontoolresult`, `ontoolcancelled`, and `onhostcontextchanged` **before** calling `app.connect()` so no notification is missed.
4. Clicking **Sync Now** calls `app.callServerTool({ name: 'refresh_telemetry_metrics', arguments: { forceRefresh: true } })`, which is hidden from the LLM (`visibility: ['app']`) and updates the UI in place.
5. Clicking any **Repo ↗**, **Issues ↗**, or **npm ↗** button delegates safely to `app.openLink({ url })`.

---

## Why Single-File Zero-Framework Bundling Matters Under Strict CSP

MCP App hosts isolate every `ui://` document in a sandboxed iframe on a unique/opaque origin with a strict default Content Security Policy:

```text
default-src 'none'
```

Under this policy:
- External `<script src="https://...">`, external `<link rel="stylesheet">`, web fonts, and direct browser `fetch()` / WebSocket calls are **blocked by default** unless you explicitly request `resourceDomains` or `connectDomains`.
- `localStorage`, `IndexedDB`, and cookies are unavailable or discarded when the view reloads, so persistent history belongs on the MCP server (`SnapshotStore`).
- Pulling a heavy framework runtime + CSS build + charting library inflates the inline HTML resource, slows iframe parse time, and introduces hydration overhead on every view open.

By pairing vanilla ES modules with `esbuild` and pure inline SVG (`renderTrendSvg`), this starter produces:
- A **single ~293 KB HTML document** (well under the 10 MiB resource limit and easy to audit, with most bytes coming from the official `@modelcontextprotocol/ext-apps` + `zod` schema validator).
- **Zero `connectDomains` or `resourceDomains` required** — all upstream HTTP calls stay server-side where timeouts, retries, rate-limit fallbacks, and optional credentials are centrally audited.
- **Instant first paint** and clean error boundaries (`.error-box`) if initialization or tool execution fails.

---

## Quick Start

### Prerequisites

- **Node.js 20+** (`node -v`)

### Clone, Build, and Test

```bash
git clone https://github.com/buffq/mcp-app-dashboard-starter.git
cd mcp-app-dashboard-starter
npm install
npm run build
npm test
```

`npm run build` outputs a complete, self-contained plugin directory at `dist/mcp-app-dashboard/`:

```text
dist/mcp-app-dashboard/
├── plugin.json                        # Antigravity plugin manifest
├── mcp_config.json                    # Stdio MCP server config (${PLUGIN_ROOT}, ${PLUGIN_DATA})
├── README.md                          # Plugin bundle usage notes
├── assets/
│   └── logo.svg                       # 128x128 vector icon
├── server/
│   └── index.mjs                      # Bundled standalone Node.js stdio MCP server
├── ui/
│   └── dashboard.html                 # Single-file CSP-safe MCP App HTML document
└── skills/
    └── telemetry-dashboard/
        └── SKILL.md                   # Agent skill instructions
```

---

## Installation

### Option 1: Antigravity Plugin

Copy the built `dist/mcp-app-dashboard/` folder into Antigravity's auto-discovered plugins directory:

**macOS / Linux:**
```bash
mkdir -p ~/.gemini/config/plugins
cp -R dist/mcp-app-dashboard ~/.gemini/config/plugins/mcp-app-dashboard
```

**Windows (PowerShell):**
```powershell
New-Item -ItemType Directory -Force -Path "$HOME\.gemini\config\plugins" | Out-Null
Copy-Item -Recurse -Force .\dist\mcp-app-dashboard "$HOME\.gemini\config\plugins\mcp-app-dashboard"
```

Antigravity automatically discovers `plugin.json` — no separate registration step is needed. Open **Telemetry Dashboard** from the left sidebar (`global`), the side pane `+` menu (`aux_pane`), or ask the agent: *"Open the Telemetry Dashboard"*.

### Option 2: Claude Desktop (or any MCP App Host)

Add the bundled server to your `claude_desktop_config.json` (replace `/absolute/path/to/...` with your local path):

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

## Customizing Collectors & UI

### 1. Configure via Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `TRACKED_GITHUB_REPOS` | `modelcontextprotocol/servers,modelcontextprotocol/ext-apps` | Comma-separated `owner/repo` list to track |
| `TRACKED_NPM_PACKAGES` | `@modelcontextprotocol/sdk,@modelcontextprotocol/ext-apps` | Comma-separated npm package names to track |
| `GITHUB_TOKEN` | *(optional)* | Increases GitHub REST API rate limit from 60/hr to 5,000/hr; not required |
| `MCP_DASHBOARD_DATA_DIR` | `~/.mcp-app-dashboard/data` | Override snapshot storage directory when `--data-dir` / `PLUGIN_DATA` is unset |
| `MCP_DASHBOARD_UI_HTML` | `../ui/dashboard.html` | Point the server at a local HTML path for rapid UI iteration without restarting |
| `GITHUB_API_BASE` / `NPM_REGISTRY_API_BASE` | Public endpoints | Optional overrides for GitHub Enterprise, private registries, or offline stubs |

### 2. Swap In Your Own Data Collector

To monitor your own SaaS metrics, CI pipelines, or internal services:

1. Edit `fetchLiveMetrics()` in [`src/collector.mjs`](./src/collector.mjs) to fetch your endpoints using `safeJsonFetchWithRetry()` and return normalized `totals` + item arrays.
2. Update `compactPoint` and `deltas` inside `SnapshotStore.getOrSync()` so daily snapshots track your custom KPIs.
3. Render your domain cards in `renderDashboard()` inside [`src/ui-app.mjs`](./src/ui-app.mjs) and pass any numeric field name to `renderTrendSvg(data.history, { metric: 'yourField' })`.
4. Rebuild and verify with `npm test`.

---

## Testing

```bash
npm test
```

`npm test` runs `npm run build` followed by `node --test tests/mcp-app.test.js`. The suite runs **100% offline** (no real internet traffic) and validates:

- Complete plugin bundle manifest (`plugin.json`, `mcp_config.json`, `SKILL.md`, `logo.svg`).
- Real stdio JSON-RPC handshake (`initialize`, `notifications/initialized`, `tools/list`, `resources/read`, `tools/call`) against the bundled `dist/mcp-app-dashboard/server/index.mjs` backed by an in-process `node:http` stub server.
- SEP-1865 tool metadata (`_meta.ui.resourceUri`, `com.google.antigravity/ui.entrypoints`, `visibility: ['app']`).
- HTML resource MIME type (`text/html;profile=mcp-app`), bundle size (< 500 KB), zero external script/stylesheet links, and JS syntax validity via `esbuild.transform`.
- `SnapshotStore` same-day deduplication, day-over-day delta math, warning retry cooldown, and 90-day rolling retention cap.
- GitHub 3-tier fallback (`github-api` → `github-html` → `shields-io` → `local-cache`), npm fallback, and HTTP retry behavior.
- `renderTrendSvg` edge cases (`0`, `1`, `14`, and `20` data points).

---

## Project Structure

```text
mcp-app-dashboard-starter/
├── .github/workflows/ci.yml   # GitHub Actions CI (Node 20 & 22 matrix)
├── scripts/
│   └── build.mjs              # Single-file HTML + Node server esbuild bundler
├── src/
│   ├── collector.mjs          # Public GitHub & npm collector + 3-tier fallback + SnapshotStore
│   ├── server.mjs             # SEP-1865 stdio MCP App server
│   └── ui-app.mjs             # Zero-framework browser UI + renderTrendSvg
├── tests/
│   └── mcp-app.test.js        # Offline node:test unit & stdio E2E test suite
├── CHANGELOG.md
├── LICENSE
├── package.json
├── README.md
└── README_CN.md
```

## Glama MCP Server Listing

`mcp-app-dashboard-starter` is listed in the [Glama MCP Server Directory](https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter):

<a href="https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter/badge" alt="mcp-app-dashboard-starter MCP server" />
</a>

- Browse the SEP-1865 tool and resource definitions and check the quality score on [Glama](https://glama.ai/mcp/servers/buffq/mcp-app-dashboard-starter)
- Test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## License

[MIT](./LICENSE) © 2026 buffq
