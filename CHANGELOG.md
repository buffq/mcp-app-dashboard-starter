# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-08

### Added
- Zero-framework, single-file MCP App (`SEP-1865`) starter template built with `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, and `esbuild`.
- `src/collector.mjs`: Public GitHub repository and npm package telemetry collector with zero required API keys, environment-driven target configuration (`TRACKED_GITHUB_REPOS`, `TRACKED_NPM_PACKAGES`), 3-tier resilient GitHub fallback (`api.github.com` -> `github.com` HTML parse -> `img.shields.io` -> local cache), timeout & retry helpers, and `SnapshotStore` with 90-day rolling daily snapshots and delta computation.
- `src/server.mjs`: Stdio MCP App server registering `ui://telemetry/dashboard.html` (`text/html;profile=mcp-app`), `open_telemetry_dashboard` (with `aux_pane` and `global` Antigravity entrypoints), and app-only `refresh_telemetry_metrics` (`visibility: ['app']`).
- `src/ui-app.mjs`: Vanilla ES module browser dashboard with host theme & CSS variable synchronization (`applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`), pure SVG 14-day trend sparkline (`renderTrendSvg`), interactive metric switcher, clickable external links (`app.openLink`), live in-UI refresh (`app.callServerTool`), and `.error-box` error boundary.
- `scripts/build.mjs`: Self-contained `esbuild` bundler outputting a ready-to-install plugin directory (`dist/mcp-app-dashboard/`) with `plugin.json`, `mcp_config.json`, `ui/dashboard.html`, `server/index.mjs`, `assets/logo.svg`, and `skills/telemetry-dashboard/SKILL.md`.
- `tests/mcp-app.test.js`: 100% offline deterministic test suite using `node:test`, including real stdio JSON-RPC handshake verification, HTML bundle validation, `SnapshotStore` dedup & delta tests, 3-tier fallback tests, and `renderTrendSvg` edge cases.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) testing Node 20 and Node 22.
- Comprehensive English (`README.md`) and Chinese (`README_CN.md`) documentation.
