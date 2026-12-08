import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { SnapshotStore, getUtcHour, safeNum } from './collector.mjs';

// Guardrail: stdio MCP servers must never write non-JSON-RPC output to stdout
console.log = (...args) => console.error('[mcp-app-dashboard]', ...args);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const RESOURCE_URI = 'ui://telemetry/dashboard.html';

export function resolveDataDir(argv = process.argv, env = process.env) {
  const flag = argv.find((a) => a.startsWith('--data-dir='));
  if (flag) {
    const val = flag.slice('--data-dir='.length).trim();
    if (val && !val.includes('${')) return val;
  }
  if (env.PLUGIN_DATA && !env.PLUGIN_DATA.includes('${')) {
    return env.PLUGIN_DATA;
  }
  if (env.MCP_DASHBOARD_DATA_DIR && !env.MCP_DASHBOARD_DATA_DIR.includes('${')) {
    return env.MCP_DASHBOARD_DATA_DIR;
  }
  return path.join(os.homedir(), '.mcp-app-dashboard', 'data');
}

export function resolveUiHtmlPath(env = process.env) {
  if (env.MCP_DASHBOARD_UI_HTML && env.MCP_DASHBOARD_UI_HTML.trim()) {
    return path.resolve(env.MCP_DASHBOARD_UI_HTML.trim());
  }
  return path.resolve(__dirname, '..', 'ui', 'dashboard.html');
}

function fmtInt(value) {
  return safeNum(value, 0).toLocaleString('en-US');
}

export function formatMarkdownSummary(data) {
  const d = data || {};
  const t = d.totals || {};
  const repos = Array.isArray(d.repos) ? d.repos : [];
  const packages = Array.isArray(d.packages) ? d.packages : [];

  const lines = [
    `### Open-Source Telemetry Snapshot (${d.utcDate || '--'})`,
    `- **Synced At**: ${d.syncedAt || '--'} (${d.refreshedNow ? 'live sync' : 'daily snapshot cache'})`,
    `- **GitHub Totals**: ${fmtInt(t.totalStars)} stars | ${fmtInt(t.totalForks)} forks | ${fmtInt(t.totalOpenIssues)} open issues across ${safeNum(t.repoCount)} repos`,
    `- **npm Weekly Downloads**: ${fmtInt(t.weeklyDownloads)} across ${safeNum(t.packageCount)} packages`,
    `- **Source Health**: ${safeNum(t.healthySources)} / ${safeNum(t.totalSources)} healthy`
  ];

  if (repos.length > 0) {
    lines.push('', '#### Tracked GitHub Repositories');
    for (const r of repos) {
      lines.push(
        `- **${r.handle}** (${r.source}): ${fmtInt(r.stars)} stars | ${fmtInt(r.forks)} forks | ${fmtInt(r.openIssues)} open issues`
      );
    }
  }

  if (packages.length > 0) {
    lines.push('', '#### Tracked npm Packages');
    for (const p of packages) {
      const ver = p.version ? ` v${p.version}` : '';
      lines.push(
        `- **${p.name}${ver}** (${p.source}): ${fmtInt(p.weeklyDownloads)} weekly downloads`
      );
    }
  }

  if (Array.isArray(d.warnings) && d.warnings.length > 0) {
    lines.push('', `> Warnings: ${d.warnings.join(' | ')}`);
  }

  return lines.join('\n');
}

const dataDir = resolveDataDir();
const uiHtmlPath = resolveUiHtmlPath();
const store = new SnapshotStore(dataDir);

const server = new McpServer({
  name: 'mcp-app-dashboard-starter',
  version: '1.0.0'
});

registerAppResource(
  server,
  'Telemetry Dashboard UI',
  RESOURCE_URI,
  {
    description: 'Single-file interactive MCP App telemetry dashboard for public GitHub repositories and npm packages.',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false
      }
    }
  },
  async () => {
    const html = fs.readFileSync(uiHtmlPath, 'utf8');
    return {
      contents: [
        {
          uri: RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false
            }
          }
        }
      ]
    };
  }
);

registerAppTool(
  server,
  'open_telemetry_dashboard',
  {
    title: 'Open Telemetry Dashboard',
    description:
      'Opens the interactive SEP-1865 telemetry dashboard tracking public GitHub repositories and npm packages with daily snapshots and 14-day trend charts. Pass forceRefresh=true to bypass today\'s local snapshot cache.',
    inputSchema: {
      forceRefresh: z
        .boolean()
        .optional()
        .describe('Bypass today\'s cached snapshot and fetch live GitHub/npm metrics immediately.')
    },
    annotations: {
      readOnlyHint: true
    },
    _meta: {
      ui: {
        resourceUri: RESOURCE_URI
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Telemetry Dashboard' },
          { type: 'global', title: 'Telemetry Dashboard' }
        ]
      }
    }
  },
  async ({ forceRefresh = false } = {}) => {
    const data = await store.getOrSync({
      forceRefresh: Boolean(forceRefresh),
      syncTrigger: forceRefresh ? 'agent_force_refresh' : 'daily_open'
    });
    return {
      content: [{ type: 'text', text: formatMarkdownSummary(data) }],
      structuredContent: data
    };
  }
);

registerAppTool(
  server,
  'refresh_telemetry_metrics',
  {
    title: 'Refresh Telemetry Metrics',
    description:
      'App-only tool invoked by the dashboard UI Sync button to fetch live GitHub and npm telemetry and update today\'s snapshot.',
    inputSchema: {
      forceRefresh: z.boolean().optional()
    },
    annotations: {
      readOnlyHint: true
    },
    _meta: {
      ui: {
        resourceUri: RESOURCE_URI,
        visibility: ['app']
      }
    }
  },
  async ({ forceRefresh = true } = {}) => {
    const data = await store.getOrSync({
      forceRefresh: Boolean(forceRefresh),
      syncTrigger: 'manual_ui_button'
    });
    return {
      content: [{ type: 'text', text: formatMarkdownSummary(data) }],
      structuredContent: data
    };
  }
);

// Background daily auto-sync timer (checks every 30 min; triggers after 01:00 UTC)
const dailyTimer = setInterval(async () => {
  try {
    if (getUtcHour() >= 1 && store.shouldRefreshDaily(store.readState(), false)) {
      await store.getOrSync({ forceRefresh: false, syncTrigger: 'daily_background' });
    }
  } catch (err) {
    console.error('Background daily sync failed:', err.message);
  }
}, 30 * 60 * 1000);
dailyTimer.unref();

const transport = new StdioServerTransport();
await server.connect(transport);
