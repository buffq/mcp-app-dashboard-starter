import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

import {
  SnapshotStore,
  fetchGithubRepoMetrics,
  fetchNpmPackageMetrics,
  parseGithubRepoHtml,
  parseHumanCount,
  safeJsonFetchWithRetry,
  MAX_HISTORY_DAYS
} from '../src/collector.mjs';
import { renderTrendSvg, fmtCompact, fmtDelta, escapeHtml } from '../src/ui-app.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const pluginDir = path.join(projectRoot, 'dist', 'mcp-app-dashboard');
const serverBundlePath = path.join(pluginDir, 'server', 'index.mjs');
const uiHtmlBundlePath = path.join(pluginDir, 'ui', 'dashboard.html');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockResponse({ status = 200, json = null, text = '' } = {}) {
  const ok = status >= 200 && status < 300;
  return {
    ok,
    status,
    async json() {
      if (json !== null) return json;
      return JSON.parse(text);
    },
    async text() {
      return text || (json !== null ? JSON.stringify(json) : '');
    }
  };
}

function startStubTelemetryServer(state) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    state.requests.push(pathname);

    // GitHub REST API: /gh-api/repos/:owner/:repo
    if (pathname.startsWith('/gh-api/repos/')) {
      const handle = pathname.slice('/gh-api/repos/'.length);
      const repoData = state.repos[handle];
      if (!repoData) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not Found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          html_url: `https://github.com/${handle}`,
          description: repoData.description || `Mock repo ${handle}`,
          language: repoData.language || 'TypeScript',
          license: { spdx_id: 'MIT' },
          stargazers_count: repoData.stars,
          forks_count: repoData.forks,
          subscribers_count: repoData.watchers ?? 42,
          open_issues_count: repoData.openIssues,
          pushed_at: '2026-12-08T00:00:00Z'
        })
      );
      return;
    }

    // npm Downloads API: /npm-dl/downloads/point/last-week/:pkg
    if (pathname.startsWith('/npm-dl/downloads/point/last-week/')) {
      const pkg = decodeURIComponent(pathname.slice('/npm-dl/downloads/point/last-week/'.length));
      const pkgData = state.packages[pkg];
      if (!pkgData) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ downloads: pkgData.weeklyDownloads, package: pkg }));
      return;
    }

    // npm Registry API: /npm-reg/:pkg/latest
    if (pathname.startsWith('/npm-reg/') && pathname.endsWith('/latest')) {
      const pkg = decodeURIComponent(pathname.slice('/npm-reg/'.length, -'/latest'.length));
      const pkgData = state.packages[pkg];
      if (!pkgData) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          name: pkg,
          version: pkgData.version,
          description: pkgData.description || `Mock package ${pkg}`,
          license: 'MIT'
        })
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Unhandled stub route: ${pathname}` }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function createStdioMcpClient(scriptPath, args = [], env = {}) {
  const child = spawn(process.execPath, [scriptPath, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...env }
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString('utf8');
  });

  const pending = new Map();
  let stdoutBuf = '';
  const invalidStdoutLines = [];

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        }
      } catch {
        invalidStdoutLines.push(line);
      }
    }
  });

  let nextId = 1;
  function rpc(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout on ${method}. stderr: ${stderrBuf}`));
      }, 15000);

      pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) {
          reject(new Error(`RPC ${method} error: ${JSON.stringify(msg.error)}`));
        } else {
          resolve(msg.result);
        }
      });

      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  function notify(method, params = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  function close() {
    return new Promise((resolve) => {
      if (child.exitCode !== null || child.killed) {
        resolve();
        return;
      }
      child.once('exit', () => resolve());
      child.kill();
    });
  }

  return {
    rpc,
    notify,
    close,
    getStderr: () => stderrBuf,
    getInvalidStdoutLines: () => invalidStdoutLines
  };
}

describe('Build artifacts & plugin manifest', () => {
  it('produces a complete ready-to-install MCP plugin directory', () => {
    const requiredFiles = [
      'plugin.json',
      'mcp_config.json',
      'README.md',
      path.join('assets', 'logo.svg'),
      path.join('ui', 'dashboard.html'),
      path.join('server', 'index.mjs'),
      path.join('skills', 'telemetry-dashboard', 'SKILL.md')
    ];

    for (const rel of requiredFiles) {
      const abs = path.join(pluginDir, rel);
      assert.equal(fs.existsSync(abs), true, `Expected built artifact: ${rel}`);
      assert.ok(fs.statSync(abs).size > 0, `Expected non-empty artifact: ${rel}`);
    }
    assert.ok(
      fs.statSync(uiHtmlBundlePath).size < 500 * 1024,
      'Built ui/dashboard.html must be under 500 KB'
    );

    const pluginManifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
    assert.equal(pluginManifest.name, 'mcp-app-dashboard');
    assert.equal(pluginManifest.logo, 'assets/logo.svg');
    assert.equal(pluginManifest.suggestedPrompts.length, 3);

    const mcpConfig = JSON.parse(fs.readFileSync(path.join(pluginDir, 'mcp_config.json'), 'utf8'));
    assert.equal(mcpConfig.mcpServers.telemetry.command, 'node');
    assert.deepEqual(mcpConfig.mcpServers.telemetry.args, [
      '${PLUGIN_ROOT}/server/index.mjs',
      '--data-dir=${PLUGIN_DATA}'
    ]);
  });
});

describe('Real stdio MCP App JSON-RPC handshake & tools', () => {
  let stubServer;
  let baseUrl;
  let tempDataDir;
  let client;
  const stubState = {
    requests: [],
    repos: {
      'modelcontextprotocol/servers': {
        stars: 42150,
        forks: 5120,
        openIssues: 218,
        watchers: 610,
        language: 'TypeScript'
      },
      'modelcontextprotocol/ext-apps': {
        stars: 3480,
        forks: 295,
        openIssues: 24,
        watchers: 95,
        language: 'TypeScript'
      }
    },
    packages: {
      '@modelcontextprotocol/sdk': {
        weeklyDownloads: 1250000,
        version: '1.12.1'
      },
      '@modelcontextprotocol/ext-apps': {
        weeklyDownloads: 48500,
        version: '1.0.2'
      }
    }
  };

  before(async () => {
    const started = await startStubTelemetryServer(stubState);
    stubServer = started.server;
    baseUrl = started.baseUrl;
    tempDataDir = makeTempDir('mcp-app-stdio-');
    client = createStdioMcpClient(
      serverBundlePath,
      [`--data-dir=${tempDataDir}`],
      {
        GITHUB_API_BASE: `${baseUrl}/gh-api`,
        GITHUB_WEB_BASE: `${baseUrl}/gh-web`,
        SHIELDS_API_BASE: `${baseUrl}/shields`,
        NPM_DOWNLOADS_API_BASE: `${baseUrl}/npm-dl`,
        NPM_REGISTRY_API_BASE: `${baseUrl}/npm-reg`
      }
    );
  });

  after(async () => {
    if (client) await client.close();
    if (stubServer) {
      await new Promise((resolve) => stubServer.close(resolve));
    }
    if (tempDataDir && fs.existsSync(tempDataDir)) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it('completes initialize handshake with resources and tools capabilities', async () => {
    const init = await client.rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'node-test-client', version: '1.0.0' }
    });
    client.notify('notifications/initialized');

    assert.equal(init.serverInfo.name, 'mcp-app-dashboard-starter');
    assert.ok(init.capabilities.tools, 'Server must advertise tools capability');
    assert.ok(init.capabilities.resources, 'Server must advertise resources capability');
    assert.deepEqual(client.getInvalidStdoutLines(), []);
  });

  it('advertises SEP-1865 UI metadata, entrypoints, and app-only visibility on tools/list', async () => {
    const res = await client.rpc('tools/list');
    assert.ok(Array.isArray(res.tools));

    const openTool = res.tools.find((t) => t.name === 'open_telemetry_dashboard');
    assert.ok(openTool, 'open_telemetry_dashboard must be registered');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://telemetry/dashboard.html');
    const entrypoints = openTool._meta?.['com.google.antigravity/ui']?.entrypoints || [];
    const types = entrypoints.map((e) => e.type).sort();
    assert.deepEqual(types, ['aux_pane', 'global']);

    const refreshTool = res.tools.find((t) => t.name === 'refresh_telemetry_metrics');
    assert.ok(refreshTool, 'refresh_telemetry_metrics must be registered');
    assert.equal(refreshTool._meta?.ui?.resourceUri, 'ui://telemetry/dashboard.html');
    assert.deepEqual(refreshTool._meta?.ui?.visibility, ['app']);
  });

  it('serves self-contained CSP-safe HTML with valid JS syntax under 500 KB on resources/read', async () => {
    const res = await client.rpc('resources/read', { uri: 'ui://telemetry/dashboard.html' });
    assert.equal(res.contents.length, 1);

    const doc = res.contents[0];
    assert.equal(doc.uri, 'ui://telemetry/dashboard.html');
    assert.equal(doc.mimeType, 'text/html;profile=mcp-app');

    const html = doc.text;
    const htmlBytes = Buffer.byteLength(html, 'utf8');
    assert.ok(htmlBytes > 1000, 'HTML bundle should be non-trivial');
    assert.ok(htmlBytes < 500 * 1024, `HTML bundle must be under 500 KB, got ${htmlBytes} bytes`);

    // Must be self-contained under default-src 'none' CSP
    assert.equal(/<script[^>]+src=/i.test(html), false, 'HTML must not reference external script src');
    assert.equal(/<link[^>]+rel=["']stylesheet["']/i.test(html), false, 'HTML must not reference external stylesheets');
    assert.match(html, /\.error-box\s*\{/, 'HTML must include .error-box error boundary styles');

    // Extract inline ESM script and parse with esbuild to guarantee valid JS syntax
    const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1].length > 100, 'Inline ES module script must be present');

    const syntaxCheck = await esbuild.transform(scriptMatch[1], {
      loader: 'js',
      target: 'es2022',
      format: 'esm'
    });
    assert.ok(syntaxCheck.code.length > 0);
  });

  it('handles tools/call for open_telemetry_dashboard (live then cached) and refresh_telemetry_metrics', async () => {
    // 1. First open with {} (matches entrypoint invocation)
    const first = await client.rpc('tools/call', {
      name: 'open_telemetry_dashboard',
      arguments: {}
    });
    assert.equal(first.isError, undefined);
    assert.equal(first.content?.[0]?.type, 'text');
    assert.match(first.content[0].text, /modelcontextprotocol\/servers/);

    const sc1 = first.structuredContent;
    assert.equal(sc1.refreshedNow, true);
    assert.deepEqual(sc1.warnings, []);
    assert.equal(sc1.totals.totalStars, 42150 + 3480);
    assert.equal(sc1.totals.totalForks, 5120 + 295);
    assert.equal(sc1.totals.weeklyDownloads, 1250000 + 48500);
    assert.equal(sc1.totals.healthySources, 4);
    assert.equal(sc1.history.length, 1);

    // Verify daily_snapshots.json persisted to disk
    const snapshotPath = path.join(tempDataDir, 'daily_snapshots.json');
    assert.equal(fs.existsSync(snapshotPath), true);

    // 2. Second open on same day returns cached daily snapshot
    const reqCountBeforeCacheHit = stubState.requests.length;
    const second = await client.rpc('tools/call', {
      name: 'open_telemetry_dashboard',
      arguments: {}
    });
    assert.equal(second.isError, undefined);
    assert.equal(second.structuredContent.refreshedNow, false);
    assert.equal(stubState.requests.length, reqCountBeforeCacheHit, 'Cached call should not make HTTP requests');

    // 3. Increment stub counters and call app-only refresh_telemetry_metrics
    stubState.repos['modelcontextprotocol/ext-apps'].stars = 3505;
    stubState.packages['@modelcontextprotocol/ext-apps'].weeklyDownloads = 50000;

    const refreshed = await client.rpc('tools/call', {
      name: 'refresh_telemetry_metrics',
      arguments: { forceRefresh: true }
    });
    assert.equal(refreshed.isError, undefined);
    assert.equal(refreshed.structuredContent.refreshedNow, true);
    assert.equal(refreshed.structuredContent.syncTrigger, 'manual_ui_button');
    assert.equal(refreshed.structuredContent.totals.totalStars, 42150 + 3505);
    assert.equal(refreshed.structuredContent.totals.weeklyDownloads, 1250000 + 50000);
    assert.equal(refreshed.structuredContent.history.length, 1, 'Same-day refresh must deduplicate history entry');
    assert.deepEqual(client.getInvalidStdoutLines(), []);
  });
});

describe('SnapshotStore daily dedup, 90-day retention & delta math', () => {
  it('deduplicates same-day entries and computes accurate day-over-day deltas', async () => {
    const dir = makeTempDir('mcp-app-store-');
    try {
      let stars = 1000;
      let forks = 100;
      let openIssues = 20;
      let downloads = 5000;

      const store = new SnapshotStore(dir, {
        metricsFetcher: async ({ now }) => ({
          syncedAt: now.toISOString(),
          utcDate: now.toISOString().slice(0, 10),
          config: { githubRepos: ['org/a'], npmPackages: ['pkg-a'] },
          totals: {
            repoCount: 1,
            packageCount: 1,
            healthySources: 2,
            totalSources: 2,
            totalStars: stars,
            totalForks: forks,
            totalWatchers: 10,
            totalOpenIssues: openIssues,
            weeklyDownloads: downloads,
            activityScore: stars + forks + Math.round(downloads / 1000),
            sourceBreakdown: { 'github-api': 1, 'npm-api': 1 }
          },
          repos: [],
          packages: [],
          warnings: []
        })
      });

      // Day 1 morning
      const day1a = await store.getOrSync({ now: new Date('2026-12-01T08:00:00Z') });
      assert.equal(day1a.refreshedNow, true);
      assert.equal(day1a.history.length, 1);
      assert.equal(day1a.deltas.baselineDate, null);
      assert.equal(day1a.deltas.totalStars, 0);

      // Day 1 afternoon forceRefresh updates same-day point in place
      stars = 1025;
      downloads = 5500;
      const day1b = await store.getOrSync({ forceRefresh: true, now: new Date('2026-12-01T16:00:00Z') });
      assert.equal(day1b.history.length, 1, 'Same UTC date must deduplicate');
      assert.equal(day1b.history[0].totalStars, 1025);
      assert.equal(day1b.deltas.baselineDate, null);

      // Day 2: positive star/download delta, negative open issues delta
      stars = 1100;
      forks = 112;
      openIssues = 15;
      downloads = 7000;
      const day2 = await store.getOrSync({ now: new Date('2026-12-02T09:00:00Z') });
      assert.equal(day2.refreshedNow, true);
      assert.equal(day2.history.length, 2);
      assert.equal(day2.deltas.baselineDate, '2026-12-01');
      assert.equal(day2.deltas.totalStars, 75);
      assert.equal(day2.deltas.totalForks, 12);
      assert.equal(day2.deltas.totalOpenIssues, -5);
      assert.equal(day2.deltas.weeklyDownloads, 1500);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces 90-day rolling history cap and warning refresh cooldown', async () => {
    const dir = makeTempDir('mcp-app-cap-');
    try {
      let dayCounter = 0;
      const store = new SnapshotStore(dir, {
        metricsFetcher: async ({ now }) => {
          dayCounter += 1;
          return {
            syncedAt: now.toISOString(),
            utcDate: now.toISOString().slice(0, 10),
            totals: {
              totalStars: 100 + dayCounter,
              totalForks: 10,
              totalOpenIssues: 2,
              weeklyDownloads: 1000 + dayCounter * 10,
              activityScore: 111 + dayCounter
            },
            repos: [],
            packages: [],
            warnings: []
          };
        }
      });

      const startMs = Date.UTC(2026, 0, 1, 12, 0, 0);
      let lastRes = null;
      for (let i = 0; i < 95; i++) {
        const ts = new Date(startMs + i * 24 * 60 * 60 * 1000);
        lastRes = await store.getOrSync({ now: ts });
      }
      assert.equal(lastRes.history.length, MAX_HISTORY_DAYS);
      assert.equal(lastRes.history[0].date, '2026-01-06');
      assert.equal(lastRes.history[MAX_HISTORY_DAYS - 1].date, '2026-04-05');

      // Warning cooldown behavior
      const stateWithWarn = {
        latest: {
          utcDate: '2026-04-05',
          syncedAt: '2026-04-05T12:00:00.000Z',
          warnings: ['temporary timeout']
        },
        history: []
      };
      assert.equal(
        store.shouldRefreshDaily(stateWithWarn, false, new Date('2026-04-05T12:00:30.000Z')),
        false,
        'Should wait 60s before retrying after warnings'
      );
      assert.equal(
        store.shouldRefreshDaily(stateWithWarn, false, new Date('2026-04-05T12:01:05.000Z')),
        true,
        'Should auto-retry after 60s when warnings were present'
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('GitHub 3-tier fallback, npm fallback, and retry behavior', () => {
  it('parses human counts and GitHub HTML counters accurately', () => {
    assert.equal(parseHumanCount('12,345'), 12345);
    assert.equal(parseHumanCount('4.2k'), 4200);
    assert.equal(parseHumanCount('1.5M'), 1500000);
    assert.equal(parseHumanCount(null), null);

    const sampleHtml = `
      <span id="repo-stars-counter-star" title="14,820">14.8k</span>
      <span id="repo-network-counter" title="1,205">1.2k</span>
      <span id="issues-repo-tab-count">87</span>
      <span id="repo-watchers-counter" title="210">210</span>
    `;
    const parsed = parseGithubRepoHtml(sampleHtml, 'org/demo');
    assert.deepEqual(parsed, { stars: 14820, forks: 1205, watchers: 210, openIssues: 87 });
  });

  it('retries transient 503 errors once and skips retry on 404 client errors', async () => {
    let calls503 = 0;
    const res = await safeJsonFetchWithRetry(
      'https://example.test/flaky',
      {},
      {
        timeoutMs: 3000,
        retries: 1,
        retryDelayMs: 10,
        fetchImpl: async () => {
          calls503 += 1;
          if (calls503 === 1) return createMockResponse({ status: 503 });
          return createMockResponse({ status: 200, json: { ok: true } });
        }
      }
    );
    assert.equal(calls503, 2);
    assert.deepEqual(res, { ok: true });

    let calls404 = 0;
    await assert.rejects(
      () =>
        safeJsonFetchWithRetry(
          'https://example.test/missing',
          {},
          {
            timeoutMs: 3000,
            retries: 2,
            retryDelayMs: 10,
            fetchImpl: async () => {
              calls404 += 1;
              return createMockResponse({ status: 404 });
            }
          }
        ),
      /HTTP 404/
    );
    assert.equal(calls404, 1, 'Non-429 4xx responses should fail fast without retrying');
  });

  it('falls back cleanly through Tier 1 (API) -> Tier 2 (HTML) -> Tier 3 (Shields) -> Tier 4 (Local Cache)', async () => {
    const handle = 'modelcontextprotocol/ext-apps';

    // Tier 1: GitHub API
    const t1 = await fetchGithubRepoMetrics(handle, {
      retryDelayMs: 5,
      fetchImpl: async (url) => {
        if (url.includes('api.github.com')) {
          return createMockResponse({
            status: 200,
            json: {
              html_url: `https://github.com/${handle}`,
              stargazers_count: 3500,
              forks_count: 300,
              subscribers_count: 80,
              open_issues_count: 19,
              language: 'TypeScript',
              license: { spdx_id: 'MIT' }
            }
          });
        }
        throw new Error(`Unexpected call: ${url}`);
      }
    });
    assert.equal(t1.ok, true);
    assert.equal(t1.source, 'github-api');
    assert.equal(t1.stars, 3500);

    // Tier 2: GitHub API 403 -> GitHub HTML parse
    const t2 = await fetchGithubRepoMetrics(handle, {
      retryDelayMs: 5,
      fetchImpl: async (url) => {
        if (url.includes('api.github.com')) {
          return createMockResponse({ status: 403 });
        }
        if (url.startsWith('https://github.com/')) {
          return createMockResponse({
            status: 200,
            text: `
              <span id="repo-stars-counter-star" title="3,512">3.5k</span>
              <span id="repo-network-counter" title="305">305</span>
              <span id="issues-repo-tab-count">21</span>
            `
          });
        }
        throw new Error(`Unexpected call: ${url}`);
      }
    });
    assert.equal(t2.ok, true);
    assert.equal(t2.source, 'github-html');
    assert.equal(t2.stars, 3512);
    assert.equal(t2.forks, 305);
    assert.equal(t2.openIssues, 21);

    // Tier 3: GitHub API 403 + HTML 500 -> Shields.io JSON badges
    const t3 = await fetchGithubRepoMetrics(handle, {
      retryDelayMs: 5,
      fetchImpl: async (url) => {
        if (url.includes('api.github.com')) return createMockResponse({ status: 403 });
        if (url.startsWith('https://github.com/')) return createMockResponse({ status: 500 });
        if (url.includes('img.shields.io/github/stars/')) {
          return createMockResponse({ status: 200, json: { value: '3.6k' } });
        }
        if (url.includes('img.shields.io/github/forks/')) {
          return createMockResponse({ status: 200, json: { value: '310' } });
        }
        if (url.includes('img.shields.io/github/issues-raw/')) {
          return createMockResponse({ status: 200, json: { value: '18' } });
        }
        return createMockResponse({ status: 404 });
      }
    });
    assert.equal(t3.ok, true);
    assert.equal(t3.source, 'shields-io');
    assert.equal(t3.stars, 3600);
    assert.equal(t3.forks, 310);
    assert.equal(t3.openIssues, 18);

    // Tier 4: All network sources fail -> Local cache preserves previous counts
    const cachedState = {
      latest: {
        repos: [
          {
            ok: true,
            handle,
            stars: 3490,
            forks: 299,
            watchers: 77,
            openIssues: 15
          }
        ]
      }
    };
    const t4 = await fetchGithubRepoMetrics(handle, {
      cachedState,
      retryDelayMs: 5,
      fetchImpl: async () => createMockResponse({ status: 503 })
    });
    assert.equal(t4.ok, true);
    assert.equal(t4.fromCache, true);
    assert.equal(t4.source, 'local-cache');
    assert.equal(t4.stars, 3490);

    // Total outage without cache returns graceful unavailable object + warning
    const t5 = await fetchGithubRepoMetrics(handle, {
      retryDelayMs: 5,
      fetchImpl: async () => createMockResponse({ status: 503 })
    });
    assert.equal(t5.ok, false);
    assert.equal(t5.source, 'unavailable');
    assert.match(t5.warning, /unavailable/);
  });

  it('falls back to Shields.io and local cache for npm packages', async () => {
    const pkg = '@modelcontextprotocol/ext-apps';

    const shieldsFallback = await fetchNpmPackageMetrics(pkg, {
      retryDelayMs: 5,
      fetchImpl: async (url) => {
        if (url.includes('img.shields.io/npm/dw/')) {
          return createMockResponse({ status: 200, json: { value: '49.2k/week' } });
        }
        return createMockResponse({ status: 503 });
      }
    });
    assert.equal(shieldsFallback.ok, true);
    assert.equal(shieldsFallback.source, 'shields-io');
    assert.equal(shieldsFallback.weeklyDownloads, 49200);

    const cacheFallback = await fetchNpmPackageMetrics(pkg, {
      retryDelayMs: 5,
      cachedState: {
        latest: {
          packages: [{ ok: true, name: pkg, weeklyDownloads: 47000, version: '1.0.1' }]
        }
      },
      fetchImpl: async () => createMockResponse({ status: 503 })
    });
    assert.equal(cacheFallback.ok, true);
    assert.equal(cacheFallback.fromCache, true);
    assert.equal(cacheFallback.source, 'local-cache');
    assert.equal(cacheFallback.weeklyDownloads, 47000);
  });
});

describe('renderTrendSvg & UI formatting edge cases', () => {
  it('renders placeholder for 0 points (empty, null, undefined)', () => {
    for (const empty of [[], null, undefined]) {
      const out = renderTrendSvg(empty);
      assert.match(out, /empty-chart/);
      assert.equal(out.includes('<svg'), false);
    }
  });

  it('renders single-point baseline chart cleanly without NaN coordinates', () => {
    const out = renderTrendSvg([{ date: '2026-12-08', totalStars: 45630, weeklyDownloads: 120000 }]);
    assert.match(out, /<svg[^>]+class="trend-svg"/);
    assert.equal((out.match(/<circle\b/g) || []).length, 1);
    assert.equal(out.includes('<polyline'), false, 'Single point uses dashed reference line instead of polyline');
    assert.match(out, /stroke-dasharray="4 4"/);
    assert.match(out, /12-08/);
    assert.match(out, /45\.6k/);
    assert.equal(out.includes('NaN'), false);
  });

  it('renders 14-point chart and slices >14 points to the latest 14 days', () => {
    const twentyDays = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      totalStars: 1000 + i * 50,
      weeklyDownloads: 25000 + i * 1000
    }));

    const out14 = renderTrendSvg(twentyDays.slice(-14), { metric: 'totalStars' });
    assert.match(out14, /<polyline\b/);
    assert.match(out14, /<polygon\b/);
    assert.equal((out14.match(/<circle\b/g) || []).length, 14);
    assert.equal(out14.includes('NaN'), false);
    assert.equal(out14.includes('Infinity'), false);

    const outSliced = renderTrendSvg(twentyDays, { metric: 'weeklyDownloads' });
    assert.equal((outSliced.match(/<circle\b/g) || []).length, 14);
    assert.equal(outSliced.includes('2026-11-01'), false, 'Points older than 14 days must be excluded');
    assert.equal(outSliced.includes('2026-11-20'), true, 'Latest point must be included');
  });

  it('formats numbers, deltas, and escapes HTML safely', () => {
    assert.equal(fmtCompact(950), '950');
    assert.equal(fmtCompact(14800), '14.8k');
    assert.equal(fmtCompact(1250000), '1.3M');
    assert.match(fmtDelta(0, null), /Day-1 baseline saved/);
    assert.match(fmtDelta(42, '2026-12-07'), /class="delta up".*\+42 vs prev/);
    assert.match(fmtDelta(-5, '2026-12-07'), /class="delta down".*-5 vs prev/);
    assert.equal(escapeHtml('<script>"&\'</script>'), '&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;');
  });
});
