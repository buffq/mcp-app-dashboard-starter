import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const targetPluginDir = path.join(projectRoot, 'dist', 'mcp-app-dashboard');

fs.mkdirSync(path.join(targetPluginDir, 'server'), { recursive: true });
fs.mkdirSync(path.join(targetPluginDir, 'ui'), { recursive: true });
fs.mkdirSync(path.join(targetPluginDir, 'assets'), { recursive: true });
fs.mkdirSync(path.join(targetPluginDir, 'skills', 'telemetry-dashboard'), { recursive: true });

// 1. Generate clean square SVG logo (128x128, transparent background, ~10% margin, light/dark high contrast)
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="MCP App Telemetry Dashboard Logo">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#0ea5e9"/>
    </linearGradient>
  </defs>
  <rect x="12" y="12" width="104" height="104" rx="24" fill="url(#bgGrad)"/>
  <path d="M30 82 L48 64 L64 74 L84 46 L98 54" fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="48" cy="64" r="5" fill="#ffffff"/>
  <circle cx="64" cy="74" r="5" fill="#ffffff"/>
  <circle cx="84" cy="46" r="5.5" fill="#ffffff"/>
  <rect x="30" y="92" width="68" height="5" rx="2.5" fill="#ffffff" opacity="0.45"/>
</svg>
`;
fs.writeFileSync(path.join(targetPluginDir, 'assets', 'logo.svg'), logoSvg, 'utf8');

// 2. Bundle browser UI ES module in memory (zero frameworks, self-contained)
const uiBundle = await esbuild.build({
  entryPoints: [path.join(projectRoot, 'src', 'ui-app.mjs')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: ['es2022'],
  charset: 'utf8',
  minify: true,
  write: false
});
const inlineUiJs = uiBundle.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');

// 3. Emit self-contained single-file HTML (100% CSP default-src 'none' compliant)
const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MCP App Telemetry Dashboard</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg-page: var(--color-background-primary, #0f1117);
      --bg-card: var(--color-background-secondary, rgba(148, 163, 184, 0.08));
      --bg-card-hover: rgba(148, 163, 184, 0.14);
      --text-primary: var(--color-text-primary, #f1f5f9);
      --text-muted: var(--color-text-secondary, #94a3b8);
      --border-subtle: var(--color-border-primary, rgba(148, 163, 184, 0.22));
      --accent: #3b82f6;
      --accent-soft: rgba(59, 130, 246, 0.15);
      --green: #10b981;
      --green-soft: rgba(16, 185, 129, 0.16);
      --amber: #f59e0b;
      --amber-soft: rgba(245, 158, 11, 0.16);
      --red: #ef4444;
      --red-soft: rgba(239, 68, 68, 0.14);
      --radius: var(--border-radius-lg, 12px);
      --font-body: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
    }
    @media (prefers-color-scheme: light) {
      :root:not([data-theme="dark"]) {
        --bg-page: var(--color-background-primary, #ffffff);
        --bg-card: var(--color-background-secondary, #f8fafc);
        --bg-card-hover: #f1f5f9;
        --text-primary: var(--color-text-primary, #0f172a);
        --text-muted: var(--color-text-secondary, #64748b);
        --border-subtle: var(--color-border-primary, #e2e8f0);
      }
    }
    :root[data-theme="light"] {
      --bg-page: var(--color-background-primary, #ffffff);
      --bg-card: var(--color-background-secondary, #f8fafc);
      --bg-card-hover: #f1f5f9;
      --text-primary: var(--color-text-primary, #0f172a);
      --text-muted: var(--color-text-secondary, #64748b);
      --border-subtle: var(--color-border-primary, #e2e8f0);
    }
    :root[data-theme="dark"] {
      --bg-page: var(--color-background-primary, #0f1117);
      --bg-card: var(--color-background-secondary, rgba(148, 163, 184, 0.08));
      --bg-card-hover: rgba(148, 163, 184, 0.14);
      --text-primary: var(--color-text-primary, #f1f5f9);
      --text-muted: var(--color-text-secondary, #94a3b8);
      --border-subtle: var(--color-border-primary, rgba(148, 163, 184, 0.22));
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--font-body);
      background: var(--bg-page);
      color: var(--text-primary);
      padding: 16px;
      line-height: 1.45;
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      margin-bottom: 16px;
      border-bottom: 1px solid var(--border-subtle);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-mark {
      width: 38px;
      height: 38px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .brand-mark svg {
      width: 38px;
      height: 38px;
      display: block;
    }
    .brand h1 {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .status-line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .auto-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--green-soft);
      color: var(--green);
      font-weight: 600;
      font-size: 11px;
    }
    .top-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    button {
      font-family: inherit;
      cursor: pointer;
      transition: background 0.15s ease, filter 0.15s ease, border-color 0.15s ease;
    }
    .btn-primary {
      background: var(--accent);
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 7px 13px;
      font-size: 12.5px;
      font-weight: 600;
    }
    .btn-primary:hover:not(:disabled) { filter: brightness(1.08); }
    .btn-primary:disabled { opacity: 0.6; cursor: wait; }
    .btn-ghost {
      background: transparent;
      color: var(--text-primary);
      border: 1px solid var(--border-subtle);
      border-radius: 7px;
      padding: 5px 10px;
      font-size: 11.5px;
      font-weight: 500;
    }
    .btn-ghost:hover { background: var(--bg-card-hover); }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi-card {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius);
      padding: 13px 14px;
    }
    .kpi-card.highlight {
      border-color: rgba(59, 130, 246, 0.45);
      background: linear-gradient(145deg, var(--accent-soft), var(--bg-card));
    }
    .kpi-label {
      font-size: 12px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .kpi-value {
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 6px;
    }
    .kpi-value .unit {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted);
    }
    .kpi-foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
    }
    .muted { color: var(--text-muted); }
    .delta {
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 11px;
    }
    .delta.up { background: var(--green-soft); color: var(--green); }
    .delta.neutral { background: rgba(148, 163, 184, 0.14); color: var(--text-muted); }
    .delta.down { background: var(--amber-soft); color: var(--amber); }
    .progress-track {
      width: 100%;
      height: 5px;
      background: rgba(148, 163, 184, 0.2);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 6px;
    }
    .progress-bar {
      height: 100%;
      background: var(--green);
      border-radius: 999px;
    }
    .panel {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius);
      padding: 14px;
      margin-bottom: 14px;
    }
    .panel-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }
    .panel-head h2 {
      font-size: 14px;
      font-weight: 700;
    }
    .panel-note {
      font-size: 11.5px;
      color: var(--text-muted);
      display: block;
    }
    .item-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .item-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 11px 12px;
      border-radius: 9px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-page);
    }
    .item-main { flex: 1 1 240px; min-width: 0; }
    .item-title-line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .dot-status {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .dot-live {
      background: var(--green);
      box-shadow: 0 0 6px var(--green);
    }
    .dot-err {
      background: var(--red);
      box-shadow: 0 0 6px var(--red);
    }
    .item-name { font-size: 13.5px; }
    .item-sub {
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 3px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pill {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      font-weight: 600;
    }
    .badge-ok { background: var(--green-soft); color: var(--green); }
    .badge-wait { background: var(--amber-soft); color: var(--amber); }
    .badge-err { background: var(--red-soft); color: var(--red); }
    .badge-neutral { background: rgba(148, 163, 184, 0.16); color: var(--text-muted); }
    .item-metrics {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }
    .mini-stat {
      display: flex;
      flex-direction: column;
      min-width: 62px;
    }
    .mini-label { font-size: 11px; color: var(--text-muted); }
    .mini-val { font-size: 13.5px; font-weight: 700; }
    .accent-text { color: var(--accent); }
    .item-actions { display: flex; gap: 6px; }
    .pkg-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 10px;
    }
    .pkg-card {
      padding: 12px;
      border-radius: 9px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-page);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .pkg-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .pkg-name { font-size: 13px; font-weight: 700; word-break: break-word; }
    .pkg-meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 5px; }
    .pkg-desc {
      font-size: 11.5px;
      color: var(--text-muted);
      flex: 1;
    }
    .pkg-stats {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
    }
    .pkg-stats strong { display: block; font-size: 15px; font-weight: 700; }
    .pkg-stats span { font-size: 11px; color: var(--text-muted); }
    .tab-group {
      display: inline-flex;
      border: 1px solid var(--border-subtle);
      border-radius: 8px;
      overflow: hidden;
      background: var(--bg-page);
    }
    .tab-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      padding: 5px 10px;
      font-size: 11.5px;
      font-weight: 600;
    }
    .tab-btn.active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .chart-wrap { width: 100%; overflow-x: auto; }
    .trend-svg { width: 100%; height: auto; max-height: 175px; display: block; }
    .empty-chart, .skeleton {
      padding: 28px 16px;
      text-align: center;
      color: var(--text-muted);
      font-size: 13px;
    }
    .warn-banner {
      margin-bottom: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--amber-soft);
      color: var(--amber);
      font-size: 12px;
    }
    .error-box {
      margin: 12px 0;
      padding: 16px;
      border-radius: var(--radius);
      border: 1px solid rgba(239, 68, 68, 0.45);
      background: var(--red-soft);
      color: var(--text-primary);
    }
    .error-title {
      font-size: 14px;
      font-weight: 700;
      color: var(--red);
      margin-bottom: 6px;
    }
    .error-msg {
      font-size: 12.5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      word-break: break-word;
      margin-bottom: 8px;
    }
    .error-hint {
      font-size: 12px;
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark">${logoSvg}</span>
      <div>
        <h1>MCP App Telemetry Dashboard</h1>
        <div class="status-line">
          <span class="auto-pill">● SEP-1865</span>
          <span id="sync-status">Connecting to MCP host...</span>
        </div>
      </div>
    </div>
    <div class="top-actions">
      <button class="btn-ghost" type="button" data-open-url="https://github.com/modelcontextprotocol/ext-apps">SEP-1865 Spec ↗</button>
      <button id="btn-refresh" class="btn-primary" type="button">↻ Sync Now</button>
    </div>
  </header>

  <main id="dashboard-content">
    <div class="skeleton">Loading live GitHub repository &amp; npm package telemetry...</div>
  </main>

  <script type="module">${inlineUiJs}</script>
</body>
</html>`;

fs.writeFileSync(path.join(targetPluginDir, 'ui', 'dashboard.html'), html, 'utf8');

// 4. Bundle Node.js MCP Server in memory, then write via Node fs
const serverBundle = await esbuild.build({
  entryPoints: [path.join(projectRoot, 'src', 'server.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: ['node20'],
  charset: 'utf8',
  write: false,
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"
  }
});
fs.writeFileSync(
  path.join(targetPluginDir, 'server', 'index.mjs'),
  serverBundle.outputFiles[0].text,
  'utf8'
);

// 5. Emit plugin.json, mcp_config.json, SKILL.md, and plugin README.md
const pluginManifest = {
  name: 'mcp-app-dashboard',
  displayName: 'MCP App Telemetry Dashboard',
  version: '1.0.0',
  description:
    'Zero-framework SEP-1865 MCP App telemetry dashboard tracking public GitHub repositories and npm packages with resilient fallbacks and 90-day snapshot trends.',
  logo: 'assets/logo.svg',
  author: {
    name: 'buffq',
    url: 'https://github.com/buffq'
  },
  repository: 'https://github.com/buffq/mcp-app-dashboard-starter',
  suggestedPrompts: [
    'Open the Telemetry Dashboard',
    'Refresh live GitHub and npm telemetry metrics',
    'Summarize star and download trends from the telemetry snapshot'
  ]
};
fs.writeFileSync(
  path.join(targetPluginDir, 'plugin.json'),
  JSON.stringify(pluginManifest, null, 2) + '\n',
  'utf8'
);

const mcpConfig = {
  mcpServers: {
    telemetry: {
      command: 'node',
      args: [
        '${PLUGIN_ROOT}/server/index.mjs',
        '--data-dir=${PLUGIN_DATA}'
      ]
    }
  }
};
fs.writeFileSync(
  path.join(targetPluginDir, 'mcp_config.json'),
  JSON.stringify(mcpConfig, null, 2) + '\n',
  'utf8'
);

const skillMd = `---
name: telemetry-dashboard
description: Open or refresh the interactive SEP-1865 MCP App Telemetry Dashboard for tracked public GitHub repositories and npm packages. Use when the user asks to view repository stars, npm weekly downloads, telemetry trends, or open the dashboard.
---

# Telemetry Dashboard Skill

- To open the interactive telemetry dashboard, call \`open_telemetry_dashboard\` with \`{}\` (uses today's cached snapshot if already synced).
- To bypass today's cache and pull fresh live telemetry from GitHub and npm immediately, call \`open_telemetry_dashboard\` with \`{ "forceRefresh": true }\`.
- The dashboard is registered for both the Antigravity side pane (\`aux_pane\`) and left sidebar (\`global\`) entrypoints.
`;
fs.writeFileSync(
  path.join(targetPluginDir, 'skills', 'telemetry-dashboard', 'SKILL.md'),
  skillMd,
  'utf8'
);

const pluginReadme = `# MCP App Telemetry Dashboard Plugin

Ready-to-install Antigravity / MCP App plugin bundle built from \`buffq/mcp-app-dashboard-starter\`.

## Installation

Copy this directory into \`~/.gemini/config/plugins/mcp-app-dashboard/\` to enable it in Antigravity, or configure \`server/index.mjs\` in Claude Desktop's \`claude_desktop_config.json\`.

## Configuration (Optional Environment Variables)

- \`TRACKED_GITHUB_REPOS\`: Comma-separated list of \`owner/repo\` handles (default: \`modelcontextprotocol/servers,modelcontextprotocol/ext-apps\`)
- \`TRACKED_NPM_PACKAGES\`: Comma-separated list of npm package names (default: \`@modelcontextprotocol/sdk,@modelcontextprotocol/ext-apps\`)
- \`GITHUB_TOKEN\`: Optional personal access token to increase GitHub API rate limits (not required; 3-tier fallback handles rate limits automatically)
`;
fs.writeFileSync(path.join(targetPluginDir, 'README.md'), pluginReadme, 'utf8');

const htmlBytes = Buffer.byteLength(html, 'utf8');
const serverBytes = Buffer.byteLength(serverBundle.outputFiles[0].text, 'utf8');
console.log(
  `Built MCP App plugin at ${targetPluginDir} (dashboard.html: ${(htmlBytes / 1024).toFixed(1)} KB, server/index.mjs: ${(serverBytes / 1024).toFixed(1)} KB)`
);
