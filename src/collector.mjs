import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_GITHUB_REPOS = [
  'modelcontextprotocol/servers',
  'modelcontextprotocol/ext-apps'
];

export const DEFAULT_NPM_PACKAGES = [
  '@modelcontextprotocol/sdk',
  '@modelcontextprotocol/ext-apps'
];

export const MAX_HISTORY_DAYS = 90;
export const USER_AGENT = 'mcp-app-dashboard-starter/1.0';

export function getUtcDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

export function getUtcHour(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.getUTCHours();
}

export function safeNum(value, fallback = 0) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

export function parseListEnv(rawValue, fallback) {
  if (!rawValue || typeof rawValue !== 'string') {
    return [...fallback];
  }
  const items = rawValue
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const unique = [...new Set(items)];
  return unique.length > 0 ? unique : [...fallback];
}

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

export function getTrackedConfig(env = process.env) {
  const githubRepos = parseListEnv(env.TRACKED_GITHUB_REPOS, DEFAULT_GITHUB_REPOS).filter((handle) =>
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(handle)
  );
  const npmPackages = parseListEnv(env.TRACKED_NPM_PACKAGES, DEFAULT_NPM_PACKAGES);

  return {
    githubRepos: githubRepos.length > 0 ? githubRepos : [...DEFAULT_GITHUB_REPOS],
    npmPackages,
    githubToken: env.GITHUB_TOKEN?.trim() || null,
    endpoints: {
      githubApi: stripTrailingSlash(env.GITHUB_API_BASE || 'https://api.github.com'),
      githubWeb: stripTrailingSlash(env.GITHUB_WEB_BASE || 'https://github.com'),
      shieldsApi: stripTrailingSlash(env.SHIELDS_API_BASE || 'https://img.shields.io'),
      npmDownloadsApi: stripTrailingSlash(env.NPM_DOWNLOADS_API_BASE || 'https://api.npmjs.org'),
      npmRegistryApi: stripTrailingSlash(env.NPM_REGISTRY_API_BASE || 'https://registry.npmjs.org')
    }
  };
}

export function parseHumanCount(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/,/g, '');
  if (!s) return null;
  const scaled = s.match(/^(\d+(?:\.\d+)?)\s*([kKmMbB])(?:\b|\/|$)/);
  if (scaled) {
    const unit = scaled[2].toLowerCase();
    const multiplier = unit === 'b' ? 1_000_000_000 : unit === 'm' ? 1_000_000 : 1_000;
    return Math.round(Number(scaled[1]) * multiplier);
  }
  const exact = s.match(/^(\d+)(?:\b|\/|$)/);
  if (exact) {
    const n = Number.parseInt(exact[1], 10);
    return Number.isFinite(n) ? n : null;
  }
  const fallbackDigits = s.replace(/[^\d]/g, '');
  if (!fallbackDigits) return null;
  const n = Number.parseInt(fallbackDigits, 10);
  return Number.isFinite(n) ? n : null;
}

export function extractHtmlElementCount(html, idPattern) {
  const tagRegex = new RegExp(`<[^>]+\\bid=["'](?:${idPattern})["'][^>]*>([^<]*)<`, 'i');
  const match = String(html || '').match(tagRegex);
  if (!match) return null;
  const openTag = match[0];
  const titleMatch = openTag.match(/\btitle=["']([^"']+)["']/i);
  if (titleMatch) {
    const parsedTitle = parseHumanCount(titleMatch[1]);
    if (parsedTitle !== null) return parsedTitle;
  }
  return parseHumanCount(match[1]);
}

export function parseGithubRepoHtml(html, repoHandle) {
  const text = String(html || '');
  const escapedHandle = String(repoHandle || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const issuesJsonRegex = new RegExp(`/${escapedHandle}/issues"[^}]{0,300}"count"\\s*:\\s*(\\d+)`, 'i');

  const stars =
    extractHtmlElementCount(text, 'repo-stars-counter-star|repo-stars-counter-unstar') ??
    parseHumanCount(text.match(/"stargazerCount"\s*:\s*(\d+)/)?.[1]);
  const forks =
    extractHtmlElementCount(text, 'repo-network-counter') ??
    parseHumanCount(text.match(/"forksCount"\s*:\s*(\d+)/)?.[1]);
  const openIssues =
    extractHtmlElementCount(text, 'issues-repo-tab-count') ??
    parseHumanCount(text.match(issuesJsonRegex)?.[1]);
  const watchers =
    extractHtmlElementCount(text, 'repo-watchers-counter') ??
    parseHumanCount(text.match(/"watcherCount"\s*:\s*(\d+)/)?.[1]);

  if (stars === null && forks === null) {
    throw new Error(`Unable to parse repository counters from HTML for ${repoHandle}`);
  }

  return {
    stars: stars ?? 0,
    forks: forks ?? 0,
    watchers: watchers ?? 0,
    openIssues: openIssues ?? 0
  };
}

export async function safeJsonFetch(url, options = {}, timeoutMs = 8000, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function safeJsonFetchWithRetry(url, options = {}, retryOptions = {}) {
  const cfg =
    typeof retryOptions === 'number'
      ? { timeoutMs: retryOptions }
      : retryOptions || {};
  const timeoutMs = cfg.timeoutMs ?? 7000;
  const retries = cfg.retries ?? 1;
  const retryDelayMs = cfg.retryDelayMs ?? 200;
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;

  const startedAt = Date.now();
  let attempt = 0;

  while (true) {
    const remaining = timeoutMs - (Date.now() - startedAt);
    if (remaining <= 0) {
      throw new Error(`Timeout budget exhausted for ${url}`);
    }
    try {
      return await safeJsonFetch(url, options, remaining, fetchImpl);
    } catch (err) {
      const status = err?.status;
      const isNonRetryable4xx =
        (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) ||
        (/HTTP 4\d\d/.test(err?.message || '') && !/HTTP 429/.test(err?.message || ''));

      const timeLeft = timeoutMs - (Date.now() - startedAt) - retryDelayMs;
      if (attempt >= retries || isNonRetryable4xx || timeLeft < 500) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

export async function safeTextFetch(url, options = {}, timeoutMs = 8000, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.text();
}

function loadStateFromDisk(dataDir) {
  if (!dataDir) return null;
  try {
    const filePath = path.join(dataDir, 'daily_snapshots.json');
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // Ignore corrupt or unreadable cache files
  }
  return null;
}

export function readCachedRepoCounts(repoHandle, dataDir = null, cachedState = null) {
  const state = cachedState || loadStateFromDisk(dataDir);
  if (!state || !Array.isArray(state.latest?.repos)) return null;
  const match = state.latest.repos.find(
    (repo) => repo && repo.handle === repoHandle && (repo.ok || repo.fromCache)
  );
  if (!match) return null;
  return {
    stars: safeNum(match.stars, 0),
    forks: safeNum(match.forks, 0),
    watchers: safeNum(match.watchers, 0),
    openIssues: safeNum(match.openIssues, 0),
    description: match.description || '',
    language: match.language || null,
    license: match.license || null,
    pushedAt: match.pushedAt || null
  };
}

export function readCachedPackageCounts(pkgName, dataDir = null, cachedState = null) {
  const state = cachedState || loadStateFromDisk(dataDir);
  if (!state || !Array.isArray(state.latest?.packages)) return null;
  const match = state.latest.packages.find(
    (pkg) => pkg && pkg.name === pkgName && (pkg.ok || pkg.fromCache)
  );
  if (!match) return null;
  return {
    weeklyDownloads: safeNum(match.weeklyDownloads, 0),
    version: match.version || null,
    description: match.description || '',
    license: match.license || null
  };
}

function encodeNpmPath(pkgName) {
  if (pkgName.startsWith('@') && pkgName.includes('/')) {
    const [scope, name] = pkgName.slice(1).split('/');
    return `@${encodeURIComponent(scope)}/${encodeURIComponent(name)}`;
  }
  return encodeURIComponent(pkgName);
}

export async function fetchGithubRepoMetrics(repoHandle, options = {}) {
  const {
    dataDir = null,
    cachedState = null,
    env = process.env,
    fetchImpl = globalThis.fetch,
    timeoutMs = 5000,
    retryDelayMs = 150
  } = options;

  const cfg = getTrackedConfig(env);
  const { githubApi, githubWeb, shieldsApi } = cfg.endpoints;
  const repoUrl = `${githubWeb}/${repoHandle}`;
  const issuesUrl = `${repoUrl}/issues`;

  const apiHeaders = {
    'User-Agent': USER_AGENT,
    Accept: 'application/vnd.github+json'
  };
  if (cfg.githubToken) {
    apiHeaders.Authorization = `Bearer ${cfg.githubToken}`;
  }

  // Tier 1: GitHub REST API (with retry on 5xx/429/transient errors)
  let apiError = null;
  try {
    const gh = await safeJsonFetchWithRetry(
      `${githubApi}/repos/${repoHandle}`,
      { headers: apiHeaders },
      { timeoutMs, retries: 1, retryDelayMs, fetchImpl }
    );
    return {
      ok: true,
      source: 'github-api',
      fromCache: false,
      handle: repoHandle,
      url: gh.html_url || repoUrl,
      issuesUrl: `${gh.html_url || repoUrl}/issues`,
      description: gh.description || '',
      language: gh.language || null,
      license: gh.license?.spdx_id || null,
      stars: safeNum(gh.stargazers_count, 0),
      forks: safeNum(gh.forks_count, 0),
      watchers: safeNum(gh.subscribers_count ?? gh.watchers_count, 0),
      openIssues: safeNum(gh.open_issues_count, 0),
      pushedAt: gh.pushed_at || null
    };
  } catch (err) {
    apiError = err;
  }

  // Tier 2: Public GitHub repository HTML parse (resilient against unauthenticated 60/hr 403 limits)
  try {
    const html = await safeTextFetch(
      repoUrl,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml'
        }
      },
      timeoutMs,
      fetchImpl
    );
    const parsed = parseGithubRepoHtml(html, repoHandle);
    return {
      ok: true,
      source: 'github-html',
      fromCache: false,
      handle: repoHandle,
      url: repoUrl,
      issuesUrl,
      description: '',
      language: null,
      license: null,
      ...parsed,
      pushedAt: null
    };
  } catch {
    // Proceed to Tier 3
  }

  // Tier 3: Shields.io JSON badges
  try {
    const [starsRes, forksRes, issuesRes] = await Promise.allSettled([
      safeJsonFetch(`${shieldsApi}/github/stars/${repoHandle}.json`, {}, Math.min(timeoutMs, 4000), fetchImpl),
      safeJsonFetch(`${shieldsApi}/github/forks/${repoHandle}.json`, {}, Math.min(timeoutMs, 4000), fetchImpl),
      safeJsonFetch(`${shieldsApi}/github/issues-raw/${repoHandle}.json`, {}, Math.min(timeoutMs, 4000), fetchImpl)
    ]);

    const stars = starsRes.status === 'fulfilled' ? parseHumanCount(starsRes.value?.value) : null;
    const forks = forksRes.status === 'fulfilled' ? parseHumanCount(forksRes.value?.value) : null;
    const openIssues = issuesRes.status === 'fulfilled' ? parseHumanCount(issuesRes.value?.value) : null;

    if (stars === null && forks === null) {
      throw new Error('Shields.io badges returned no numeric counters');
    }

    return {
      ok: true,
      source: 'shields-io',
      fromCache: false,
      handle: repoHandle,
      url: repoUrl,
      issuesUrl,
      description: '',
      language: null,
      license: null,
      stars: stars ?? 0,
      forks: forks ?? 0,
      watchers: 0,
      openIssues: openIssues ?? 0,
      pushedAt: null
    };
  } catch {
    // Proceed to Tier 4 (local cache)
  }

  // Tier 4: Local snapshot cache fallback
  const cached = readCachedRepoCounts(repoHandle, dataDir, cachedState);
  if (cached) {
    return {
      ok: true,
      source: 'local-cache',
      fromCache: true,
      handle: repoHandle,
      url: repoUrl,
      issuesUrl,
      ...cached
    };
  }

  return {
    ok: false,
    source: 'unavailable',
    fromCache: false,
    handle: repoHandle,
    url: repoUrl,
    issuesUrl,
    description: '',
    language: null,
    license: null,
    stars: 0,
    forks: 0,
    watchers: 0,
    openIssues: 0,
    pushedAt: null,
    warning: `GitHub ${repoHandle} unavailable: ${apiError?.message || 'unknown error'}`
  };
}

export async function fetchNpmPackageMetrics(pkgName, options = {}) {
  const {
    dataDir = null,
    cachedState = null,
    env = process.env,
    fetchImpl = globalThis.fetch,
    timeoutMs = 5000,
    retryDelayMs = 150
  } = options;

  const cfg = getTrackedConfig(env);
  const { npmDownloadsApi, npmRegistryApi, shieldsApi } = cfg.endpoints;
  const encodedPath = encodeNpmPath(pkgName);
  const npmUrl = `https://www.npmjs.com/package/${encodedPath}`;
  const headers = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json'
  };

  const [downloadsRes, registryRes] = await Promise.allSettled([
    safeJsonFetchWithRetry(
      `${npmDownloadsApi}/downloads/point/last-week/${encodedPath}`,
      { headers },
      { timeoutMs, retries: 1, retryDelayMs, fetchImpl }
    ),
    safeJsonFetchWithRetry(
      `${npmRegistryApi}/${encodedPath}/latest`,
      { headers },
      { timeoutMs, retries: 1, retryDelayMs, fetchImpl }
    )
  ]);

  let weeklyDownloads =
    downloadsRes.status === 'fulfilled' && downloadsRes.value?.downloads !== undefined
      ? safeNum(downloadsRes.value.downloads, 0)
      : null;

  const meta = registryRes.status === 'fulfilled' ? registryRes.value : null;
  let source = 'npm-api';

  // Fallback to Shields.io npm weekly downloads badge if api.npmjs.org failed
  if (weeklyDownloads === null) {
    try {
      const badge = await safeJsonFetch(
        `${shieldsApi}/npm/dw/${encodedPath}.json`,
        {},
        Math.min(timeoutMs, 4000),
        fetchImpl
      );
      const parsed = parseHumanCount(badge?.value);
      if (parsed !== null) {
        weeklyDownloads = parsed;
        source = 'shields-io';
      }
    } catch {
      // Proceed to cache check
    }
  }

  if (weeklyDownloads !== null || meta) {
    const cached = readCachedPackageCounts(pkgName, dataDir, cachedState);
    return {
      ok: true,
      source,
      fromCache: false,
      name: pkgName,
      url: npmUrl,
      version: meta?.version || cached?.version || null,
      description: meta?.description || cached?.description || '',
      license: typeof meta?.license === 'string' ? meta.license : meta?.license?.type || cached?.license || null,
      weeklyDownloads: weeklyDownloads ?? cached?.weeklyDownloads ?? 0
    };
  }

  const cached = readCachedPackageCounts(pkgName, dataDir, cachedState);
  if (cached) {
    return {
      ok: true,
      source: 'local-cache',
      fromCache: true,
      name: pkgName,
      url: npmUrl,
      ...cached
    };
  }

  const reason =
    downloadsRes.status === 'rejected'
      ? downloadsRes.reason?.message
      : registryRes.status === 'rejected'
        ? registryRes.reason?.message
        : 'unknown error';

  return {
    ok: false,
    source: 'unavailable',
    fromCache: false,
    name: pkgName,
    url: npmUrl,
    version: null,
    description: '',
    license: null,
    weeklyDownloads: 0,
    warning: `npm ${pkgName} unavailable: ${reason}`
  };
}

export async function fetchLiveMetrics(options = {}) {
  const {
    dataDir = null,
    cachedState = null,
    env = process.env,
    fetchImpl = globalThis.fetch,
    now = new Date(),
    timeoutMs = 5000,
    retryDelayMs = 150
  } = options;

  const cfg = getTrackedConfig(env);

  const [repos, packages] = await Promise.all([
    Promise.all(
      cfg.githubRepos.map((handle) =>
        fetchGithubRepoMetrics(handle, {
          dataDir,
          cachedState,
          env,
          fetchImpl,
          timeoutMs,
          retryDelayMs
        })
      )
    ),
    Promise.all(
      cfg.npmPackages.map((pkgName) =>
        fetchNpmPackageMetrics(pkgName, {
          dataDir,
          cachedState,
          env,
          fetchImpl,
          timeoutMs,
          retryDelayMs
        })
      )
    )
  ]);

  const warnings = [];
  for (const repo of repos) {
    if (repo.warning) warnings.push(repo.warning);
  }
  for (const pkg of packages) {
    if (pkg.warning) warnings.push(pkg.warning);
  }

  const sourceBreakdown = {};
  for (const item of [...repos, ...packages]) {
    const key = item.source || 'unavailable';
    sourceBreakdown[key] = (sourceBreakdown[key] || 0) + 1;
  }

  const totalStars = repos.reduce((sum, r) => sum + safeNum(r.stars), 0);
  const totalForks = repos.reduce((sum, r) => sum + safeNum(r.forks), 0);
  const totalWatchers = repos.reduce((sum, r) => sum + safeNum(r.watchers), 0);
  const totalOpenIssues = repos.reduce((sum, r) => sum + safeNum(r.openIssues), 0);
  const weeklyDownloads = packages.reduce((sum, p) => sum + safeNum(p.weeklyDownloads), 0);
  const activityScore = totalStars + totalForks + Math.round(weeklyDownloads / 1000);

  const allSources = [...repos, ...packages];
  const healthySources = allSources.filter((item) => item.ok).length;
  const timestamp = now instanceof Date ? now : new Date(now);

  return {
    syncedAt: timestamp.toISOString(),
    utcDate: getUtcDate(timestamp),
    config: {
      githubRepos: cfg.githubRepos,
      npmPackages: cfg.npmPackages
    },
    totals: {
      repoCount: repos.length,
      packageCount: packages.length,
      healthySources,
      totalSources: allSources.length,
      totalStars,
      totalForks,
      totalWatchers,
      totalOpenIssues,
      weeklyDownloads,
      activityScore,
      sourceBreakdown
    },
    repos,
    packages,
    warnings
  };
}

export class SnapshotStore {
  constructor(dataDir, options = {}) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'daily_snapshots.json');
    this.env = options.env || process.env;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.metricsFetcher = options.metricsFetcher || fetchLiveMetrics;
  }

  readState() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && Array.isArray(parsed.history)) {
          return parsed;
        }
      }
    } catch {
      // Fall back to empty state on read/parse errors
    }
    return { latest: null, history: [] };
  }

  writeState(state) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf8');
    } catch (err) {
      console.error('SnapshotStore write warning:', err.message);
    }
  }

  shouldRefreshDaily(state, forceRefresh = false, now = new Date()) {
    if (forceRefresh || !state?.latest) return true;
    const nowDate = now instanceof Date ? now : new Date(now);
    const todayUtc = getUtcDate(nowDate);
    if (state.latest.utcDate !== todayUtc) return true;

    const ageMs = nowDate.getTime() - new Date(state.latest.syncedAt).getTime();
    if (!Number.isFinite(ageMs)) return true;

    if (Array.isArray(state.latest.warnings) && state.latest.warnings.length > 0 && ageMs >= 60 * 1000) {
      return true;
    }
    return ageMs >= 24 * 60 * 60 * 1000;
  }

  async getOrSync({ forceRefresh = false, syncTrigger = 'auto', now = new Date() } = {}) {
    const nowDate = now instanceof Date ? now : new Date(now);
    const state = this.readState();
    let refreshedNow = false;

    if (this.shouldRefreshDaily(state, forceRefresh, nowDate)) {
      const live = await this.metricsFetcher({
        dataDir: this.dataDir,
        cachedState: state,
        env: this.env,
        fetchImpl: this.fetchImpl,
        now: nowDate
      });
      live.syncTrigger = syncTrigger;
      state.latest = live;

      const compactPoint = {
        date: live.utcDate,
        syncedAt: live.syncedAt,
        totalStars: safeNum(live.totals?.totalStars),
        totalForks: safeNum(live.totals?.totalForks),
        totalOpenIssues: safeNum(live.totals?.totalOpenIssues),
        weeklyDownloads: safeNum(live.totals?.weeklyDownloads),
        activityScore: safeNum(live.totals?.activityScore)
      };

      if (!Array.isArray(state.history)) {
        state.history = [];
      }
      const existingIdx = state.history.findIndex((entry) => entry?.date === live.utcDate);
      if (existingIdx !== -1) {
        state.history[existingIdx] = compactPoint;
      } else {
        state.history.push(compactPoint);
      }

      state.history.sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')));
      if (state.history.length > MAX_HISTORY_DAYS) {
        state.history = state.history.slice(-MAX_HISTORY_DAYS);
      }

      this.writeState(state);
      refreshedNow = true;
    }

    const latest = state.latest || {};
    const latestDate = latest.utcDate || getUtcDate(nowDate);
    const historyList = Array.isArray(state.history) ? state.history : [];
    const prevPoints = historyList.filter((h) => h && typeof h.date === 'string' && h.date < latestDate);
    const prev = prevPoints.length > 0 ? prevPoints[prevPoints.length - 1] : null;
    const lt = latest.totals || {};

    const deltas = prev
      ? {
          baselineDate: prev.date ?? null,
          totalStars: safeNum(lt.totalStars) - safeNum(prev.totalStars),
          totalForks: safeNum(lt.totalForks) - safeNum(prev.totalForks),
          totalOpenIssues: safeNum(lt.totalOpenIssues) - safeNum(prev.totalOpenIssues),
          weeklyDownloads: safeNum(lt.weeklyDownloads) - safeNum(prev.weeklyDownloads),
          activityScore: safeNum(lt.activityScore) - safeNum(prev.activityScore)
        }
      : {
          baselineDate: null,
          totalStars: 0,
          totalForks: 0,
          totalOpenIssues: 0,
          weeklyDownloads: 0,
          activityScore: 0
        };

    return {
      ...latest,
      refreshedNow,
      autoUpdatePolicy: 'Auto-syncs on first daily open + 90-day local rolling snapshot history',
      deltas,
      history: historyList
    };
  }
}
