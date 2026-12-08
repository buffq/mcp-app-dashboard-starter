import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  applyHostFonts
} from '@modelcontextprotocol/ext-apps';

export function safeNum(value, fallback = 0) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtCompact(value) {
  const n = safeNum(value, 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-US');
}

export function fmtDelta(val, baselineDate = null) {
  if (!baselineDate) {
    return '<span class="delta neutral">Day-1 baseline saved</span>';
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n === 0) {
    return '<span class="delta neutral">0 vs prev</span>';
  }
  const sign = n > 0 ? '+' : '';
  const cls = n > 0 ? 'up' : 'down';
  return `<span class="delta ${cls}">${sign}${fmtCompact(n)} vs prev</span>`;
}

export function fmtTime(iso) {
  if (!iso) return '--';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return String(iso);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function sourceBadgeInfo(source) {
  switch (source) {
    case 'github-api':
      return { label: 'GitHub API', cls: 'badge-ok' };
    case 'github-html':
      return { label: 'HTML Fallback', cls: 'badge-wait' };
    case 'shields-io':
      return { label: 'Shields Fallback', cls: 'badge-wait' };
    case 'npm-api':
      return { label: 'npm API', cls: 'badge-ok' };
    case 'local-cache':
      return { label: 'Local Cache', cls: 'badge-wait' };
    default:
      return { label: 'Unavailable', cls: 'badge-err' };
  }
}

export function renderTrendSvg(history = [], options = {}) {
  const metric = options.metric || 'totalStars';
  const ariaLabel = options.ariaLabel || '14-day telemetry trend chart';
  const pts = (Array.isArray(history) ? history : []).filter(Boolean).slice(-14);

  if (pts.length === 0) {
    return '<div class="empty-chart">No historical snapshots recorded yet.</div>';
  }

  const w = 680;
  const h = 164;
  const padL = 48;
  const padR = 22;
  const padT = 22;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const values = pts.map((p) => Math.max(0, safeNum(p[metric], 0)));
  const maxVal = Math.max(5, ...values);

  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW;
    const val = values[i];
    const y = padT + plotH - (val / maxVal) * plotH;
    return { x, y, val, date: String(p?.date || '') };
  });

  const gridLines = [0, 0.5, 1]
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const labelVal = fmtCompact(Math.round(maxVal * ratio));
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10">${escapeHtml(labelVal)}</text>
      `;
    })
    .join('');

  const baselineY = (padT + plotH).toFixed(1);
  const areaPath =
    coords.length > 1
      ? `<polygon fill="var(--accent-soft)" points="${coords[0].x.toFixed(1)},${baselineY} ${coords
          .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
          .join(' ')} ${coords[coords.length - 1].x.toFixed(1)},${baselineY}" />`
      : '';

  const lineShape =
    coords.length > 1
      ? `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${coords
          .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
          .join(' ')}" />`
      : `<line x1="${padL}" y1="${coords[0].y.toFixed(1)}" x2="${w - padR}" y2="${coords[0].y.toFixed(1)}" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.6" />`;

  const dots = coords
    .map((c, idx) => {
      const showDateLabel = coords.length <= 7 || idx === 0 || idx === coords.length - 1 || idx % 2 === 0;
      const showValueLabel = coords.length <= 7 || idx === 0 || idx === coords.length - 1 || idx % 3 === 0;
      const dateText = showDateLabel
        ? `<text x="${c.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="10">${escapeHtml(c.date.slice(5))}</text>`
        : '';
      const valText = showValueLabel
        ? `<text x="${c.x.toFixed(1)}" y="${Math.max(13, c.y - 9).toFixed(1)}" text-anchor="middle" fill="var(--text-primary)" font-size="10" font-weight="600">${escapeHtml(fmtCompact(c.val))}</text>`
        : '';
      return `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.2" fill="var(--accent)" stroke="var(--bg-card)" stroke-width="2">
          <title>${escapeHtml(c.date)}: ${escapeHtml(c.val.toLocaleString('en-US'))}</title>
        </circle>
        ${dateText}
        ${valText}
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${w} ${h}" class="trend-svg" role="img" aria-label="${escapeHtml(ariaLabel)}">
      ${gridLines}
      ${areaPath}
      ${lineShape}
      ${dots}
    </svg>
  `;
}

export function bootstrapDashboardApp() {
  const app = new App(
    { name: 'MCP App Telemetry Dashboard', version: '1.0.0' },
    {},
    { autoResize: true }
  );

  let latestData = null;
  let isRefreshing = false;
  let activeChartMetric = 'totalStars';

  function applyHostContext(ctx) {
    if (!ctx) return;
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
    if (ctx.safeAreaInsets) {
      const { top = 0, right = 0, bottom = 0, left = 0 } = ctx.safeAreaInsets;
      document.body.style.padding = `${Math.max(12, top)}px ${Math.max(16, right)}px ${Math.max(16, bottom)}px ${Math.max(16, left)}px`;
    }
  }

  function renderErrorBox(title, err) {
    const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
    const syncBadge = document.getElementById('sync-status');
    if (syncBadge) {
      syncBadge.textContent = `${title}: ${msg}`;
    }
    const root = document.getElementById('dashboard-content');
    if (root) {
      root.innerHTML = `
        <div class="error-box" role="alert">
          <div class="error-title">${escapeHtml(title)}</div>
          <div class="error-msg">${escapeHtml(msg)}</div>
          <div class="error-hint">Click "Sync Now" in the top bar to retry, or inspect the MCP server stderr logs.</div>
        </div>
      `;
    }
  }

  function renderDashboard(data) {
    if (!data) return;
    try {
      latestData = data;
      const root = document.getElementById('dashboard-content');
      if (!root) return;

      const t = data.totals || {};
      const deltas = data.deltas || {};
      const baseline = deltas.baselineDate || null;
      const repos = Array.isArray(data.repos) ? data.repos : [];
      const packages = Array.isArray(data.packages) ? data.packages : [];

      const syncBadge = document.getElementById('sync-status');
      if (syncBadge) {
        const mode = data.refreshedNow ? 'Live sync' : 'Daily snapshot';
        syncBadge.textContent = `${mode} · ${fmtTime(data.syncedAt)}`;
      }

      const warningsHtml =
        Array.isArray(data.warnings) && data.warnings.length > 0
          ? `<div class="warn-banner" role="status">${data.warnings.map(escapeHtml).join(' | ')}</div>`
          : '';

      const healthPct =
        safeNum(t.totalSources) > 0
          ? Math.round((safeNum(t.healthySources) / safeNum(t.totalSources)) * 100)
          : 100;

      const breakdownText = Object.entries(t.sourceBreakdown || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ');

      const reposHtml =
        repos.length > 0
          ? repos
              .map((r) => {
                const badge = sourceBadgeInfo(r.source);
                const metaBits = [r.language, r.license, r.description].filter(Boolean).join(' · ');
                return `
                  <div class="item-row">
                    <div class="item-main">
                      <div class="item-title-line">
                        <span class="dot-status ${r.ok ? 'dot-live' : 'dot-err'}"></span>
                        <strong class="item-name">${escapeHtml(r.handle)}</strong>
                        <span class="pill ${badge.cls}">${escapeHtml(badge.label)}</span>
                      </div>
                      <div class="item-sub">${escapeHtml(metaBits || 'Public GitHub repository telemetry')}</div>
                    </div>
                    <div class="item-metrics">
                      <div class="mini-stat">
                        <span class="mini-label">Stars</span>
                        <span class="mini-val accent-text">${escapeHtml(fmtCompact(r.stars))}</span>
                      </div>
                      <div class="mini-stat">
                        <span class="mini-label">Forks</span>
                        <span class="mini-val">${escapeHtml(fmtCompact(r.forks))}</span>
                      </div>
                      <div class="mini-stat">
                        <span class="mini-label">Open Issues</span>
                        <span class="mini-val">${escapeHtml(fmtCompact(r.openIssues))}</span>
                      </div>
                      <div class="item-actions">
                        <button class="btn-ghost" type="button" data-open-url="${escapeHtml(r.url || '')}">Repo ↗</button>
                        <button class="btn-ghost" type="button" data-open-url="${escapeHtml(r.issuesUrl || '')}">Issues ↗</button>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')
          : '<div class="empty-chart">No repositories configured. Set TRACKED_GITHUB_REPOS to track repos.</div>';

      const packagesHtml =
        packages.length > 0
          ? packages
              .map((p) => {
                const badge = sourceBadgeInfo(p.source);
                return `
                  <div class="pkg-card">
                    <div class="pkg-top">
                      <div>
                        <div class="pkg-name">${escapeHtml(p.name)}</div>
                        <div class="pkg-meta">
                          ${p.version ? `<span class="pill badge-neutral">v${escapeHtml(p.version)}</span>` : ''}
                          <span class="pill ${badge.cls}">${escapeHtml(badge.label)}</span>
                        </div>
                      </div>
                      <button class="btn-ghost" type="button" data-open-url="${escapeHtml(p.url || '')}">npm ↗</button>
                    </div>
                    <div class="pkg-desc">${escapeHtml(p.description || 'Public npm package download telemetry')}</div>
                    <div class="pkg-stats">
                      <div>
                        <strong>${escapeHtml(fmtCompact(p.weeklyDownloads))}</strong>
                        <span>Downloads / 7d</span>
                      </div>
                      <div>
                        <strong>${escapeHtml(p.license || 'OSS')}</strong>
                        <span>License</span>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')
          : '<div class="empty-chart">No npm packages configured. Set TRACKED_NPM_PACKAGES to track packages.</div>';

      const chartMeta =
        activeChartMetric === 'weeklyDownloads'
          ? { key: 'weeklyDownloads', label: '14-day weekly npm downloads trend' }
          : { key: 'totalStars', label: '14-day total GitHub stars trend' };

      root.innerHTML = `
        ${warningsHtml}
        <section class="kpi-grid">
          <div class="kpi-card highlight">
            <div class="kpi-label">Total GitHub Stars</div>
            <div class="kpi-value">${escapeHtml(fmtCompact(t.totalStars))}</div>
            <div class="kpi-foot">
              ${fmtDelta(deltas.totalStars, baseline)}
              <span class="muted">${safeNum(t.repoCount)} repos tracked</span>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Weekly npm Downloads</div>
            <div class="kpi-value">${escapeHtml(fmtCompact(t.weeklyDownloads))}</div>
            <div class="kpi-foot">
              ${fmtDelta(deltas.weeklyDownloads, baseline)}
              <span class="muted">${safeNum(t.packageCount)} packages</span>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Forks &amp; Open Issues</div>
            <div class="kpi-value">${escapeHtml(fmtCompact(t.totalForks))} <span class="unit">forks</span> / ${escapeHtml(fmtCompact(t.totalOpenIssues))} <span class="unit">issues</span></div>
            <div class="kpi-foot">
              ${fmtDelta(deltas.totalForks, baseline)}
              <span class="muted">Community activity</span>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Collector Health</div>
            <div class="kpi-value">${safeNum(t.healthySources)} / ${safeNum(t.totalSources)} <span class="unit">ok</span></div>
            <div class="progress-track">
              <div class="progress-bar" style="width: ${Math.max(4, healthPct)}%"></div>
            </div>
            <div class="kpi-foot">
              <span class="muted">${escapeHtml(breakdownText || 'Ready')}</span>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>GitHub Repositories</h2>
            <span class="panel-note">3-tier resilient collector: GitHub API -&gt; HTML parse -&gt; Shields.io -&gt; Local cache</span>
          </div>
          <div class="item-list">
            ${reposHtml}
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>npm Packages</h2>
            <span class="panel-note">Last 7-day download velocity &amp; latest registry release</span>
          </div>
          <div class="pkg-grid">
            ${packagesHtml}
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>14-Day Telemetry Trend</h2>
              <span class="panel-note">${escapeHtml(data.autoUpdatePolicy || 'Daily rolling snapshots')} · ${Array.isArray(data.history) ? data.history.length : 0} day(s) stored</span>
            </div>
            <div class="tab-group" role="tablist" aria-label="Trend metric selector">
              <button
                type="button"
                class="tab-btn ${activeChartMetric === 'totalStars' ? 'active' : ''}"
                data-chart-metric="totalStars"
                role="tab"
                aria-selected="${activeChartMetric === 'totalStars'}"
              >GitHub Stars</button>
              <button
                type="button"
                class="tab-btn ${activeChartMetric === 'weeklyDownloads' ? 'active' : ''}"
                data-chart-metric="weeklyDownloads"
                role="tab"
                aria-selected="${activeChartMetric === 'weeklyDownloads'}"
              >npm Downloads</button>
            </div>
          </div>
          <div class="chart-wrap">
            ${renderTrendSvg(data.history || [], {
              metric: chartMeta.key,
              ariaLabel: chartMeta.label
            })}
          </div>
        </section>
      `;
    } catch (err) {
      console.error('renderDashboard failed:', err);
      renderErrorBox('Dashboard Render Error', err);
    }
  }

  document.addEventListener('click', async (ev) => {
    const metricBtn = ev.target.closest('[data-chart-metric]');
    if (metricBtn && latestData) {
      const nextMetric = metricBtn.getAttribute('data-chart-metric');
      if (nextMetric && nextMetric !== activeChartMetric) {
        activeChartMetric = nextMetric;
        renderDashboard(latestData);
      }
      return;
    }

    const linkBtn = ev.target.closest('[data-open-url]');
    if (linkBtn) {
      const url = linkBtn.getAttribute('data-open-url');
      if (url && /^https?:\/\//i.test(url)) {
        try {
          await app.openLink({ url });
        } catch (err) {
          console.error('openLink failed:', err);
        }
      }
      return;
    }

    const refreshBtn = ev.target.closest('#btn-refresh');
    if (refreshBtn && !isRefreshing) {
      isRefreshing = true;
      refreshBtn.disabled = true;
      const origText = refreshBtn.textContent;
      refreshBtn.textContent = 'Syncing...';
      try {
        const res = await app.callServerTool({
          name: 'refresh_telemetry_metrics',
          arguments: { forceRefresh: true }
        });
        if (res?.isError) {
          const errMsg = res?.content?.[0]?.text || 'Server tool returned an error';
          if (!latestData) {
            renderErrorBox('Refresh Failed', errMsg);
          } else {
            const syncBadge = document.getElementById('sync-status');
            if (syncBadge) syncBadge.textContent = `Refresh failed: ${errMsg}`;
          }
        } else if (res?.structuredContent) {
          renderDashboard(res.structuredContent);
        } else if (!latestData) {
          renderErrorBox('Refresh Error', 'Tool returned no structuredContent payload');
        }
      } catch (err) {
        if (!latestData) {
          renderErrorBox('Refresh Error', err);
        } else {
          const syncBadge = document.getElementById('sync-status');
          if (syncBadge) syncBadge.textContent = `Refresh failed: ${err?.message || err}`;
        }
      } finally {
        isRefreshing = false;
        refreshBtn.disabled = false;
        refreshBtn.textContent = origText;
      }
    }
  });

  // Register lifecycle handlers BEFORE connecting so no host notification is missed
  app.ontoolinput = () => {
    const syncBadge = document.getElementById('sync-status');
    if (syncBadge && !latestData) {
      syncBadge.textContent = 'Fetching GitHub & npm telemetry...';
    }
  };

  app.ontoolresult = (result) => {
    if (result?.isError) {
      renderErrorBox('Telemetry Fetch Failed', result?.content?.[0]?.text || 'Server returned an unknown error');
      return;
    }
    if (result?.structuredContent) {
      renderDashboard(result.structuredContent);
    } else if (!latestData) {
      renderErrorBox('Missing Telemetry Data', result?.content?.[0]?.text || 'Tool response omitted structuredContent');
    }
  };

  app.ontoolcancelled = () => {
    const syncBadge = document.getElementById('sync-status');
    if (syncBadge && !latestData) {
      syncBadge.textContent = 'Sync cancelled by host';
    }
  };

  app.onhostcontextchanged = (ctx) => {
    try {
      applyHostContext(ctx);
    } catch (err) {
      console.error('applyHostContext failed:', err);
    }
  };

  app.onteardown = async () => ({});

  app
    .connect()
    .then(() => {
      try {
        applyHostContext(app.getHostContext());
      } catch (ctxErr) {
        console.error('applyHostContext failed:', ctxErr);
      }
    })
    .catch((err) => {
      console.error('app.connect failed:', err);
      renderErrorBox('MCP App Initialization Failed', err);
    });

  return app;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  bootstrapDashboardApp();
}
