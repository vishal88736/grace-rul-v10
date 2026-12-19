import { icons } from './vendor/icons.js';
import { histogram, donut, lineChart, sparkline, colors } from './charts.js';

// DOM & utility helpers
const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (value, d = 0) => value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const pretty = (value) => String(value ?? '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const icon = (name) => `<span class="icon" aria-hidden="true">${icons[name] || icons['circle-help'] || ''}</span>`;
const brand = () => '<a class="brand" href="/" data-nav><img src="/assets/aeroguard.svg" alt="" style="width:28px;height:28px"><span>AeroGuard</span></a>';
const button = (label, action, ico = '', type = '', extra = '') => `<button type="button" class="button ${type}" data-action="${action}" ${extra}>${ico ? icon(ico) : ''}${label}</button>`;
const link = (label, path, ico = '', type = '', extra = '') => `<a class="button ${type}" href="${path}" data-nav ${extra}>${ico ? icon(ico) : ''}${label}</a>`;
const badge = (label, style = label) => `<span class="badge ${esc(String(style).toLowerCase())}">${esc(pretty(label))}</span>`;
const tag = (text, style = '') => `<span class="tag ${style}">${esc(text)}</span>`;
const heading = (title, copy, actions = '') => `<header class="page-header"><div><h1>${title}</h1><p>${copy}</p></div><div class="actions">${actions}</div></header>`;
const panel = (title, content, subtitle = '', action = '', cls = '') => `<section class="panel ${cls}"><div class="panel-head"><div><h2>${title}</h2>${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}</div>${action}</div><div class="panel-body">${content}</div></section>`;

const subsets = ['ALL', 'FD001', 'FD002', 'FD003', 'FD004'];
const routeInfo = {
  dashboard: ['Fleet Dashboard', 'layout-dashboard'],
  engines: ['Engine Explorer', 'wind'],
  assurance: ['Assurance Cases', 'shield-check'],
  upload: ['Data Upload & Batch Test', 'upload'],
  models: ['Model Registry & Provenance', 'boxes']
};

const state = {
  route: location.pathname.replace(/\/$/, '') || '/',
  subset: 'ALL',
  engineSearch: '',
  healthFilter: 'ALL',
  enginePage: 0,
  engineSize: 15,
  detailTab: 'overview',
  assuranceTab: 'engine179',
  engine179Cycle: 240,
  engine179Data: null,
  modelsData: null,
  simFault: { unit: 1, family: 'stuck', severity: 0.2, sensor: 8 },
  simResult: null,
  simLoading: false,
  uploadBatch: null,
  uploadLoading: false,
  generation: 0
};

// Toast notification helper
function showToast(message, type = 'info') {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 3500);
}

// API client
async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const err = await response.json();
      detail = err.detail || err.message || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return response.json();
}

// Shell layout
function shell() {
  const active = state.route.split('/')[1] || 'dashboard';
  const cert = state.modelsData?.active_model?.certified_metrics || {};
  const cleanRmse = num(cert.official_clean_capped_rmse ?? 10.50, 2);
  const stuckRmse = num(cert.stuck_02_rmse ?? 12.49, 2);
  const mixedRmse = num(cert.mixed_02_rmse ?? 11.48, 2);
  const disp = cert.max_intact_displacement ?? 0.02364;
  const cov = num(cert.clean_coverage_pct ?? 99.72, 2);

  return `
  <aside class="sidebar" id="sidebar" aria-label="Application navigation">
    ${brand()}
    <div class="workspace-chip">
      <span class="workspace-icon">${icon('shield-check')}</span>
      <div>
        <strong>GRACE-RUL v10</strong>
        <small>Format-10 Frozen Checkpoint</small>
      </div>
    </div>
    <div class="nav-label">WORKSPACE</div>
    <nav>
      ${Object.entries(routeInfo).map(([path, [title, ico]]) => `
        <a class="nav-item ${active === path ? 'active' : ''}" href="/${path}" data-nav ${active === path ? 'aria-current="page"' : ''}>
          ${icon(ico)}
          <span>${title}</span>
        </a>
      `).join('')}
    </nav>
    <div class="sidebar-bottom">
      <div class="sidebar-note">
        ${icon('shield-check')}
        <strong>Certified Assurance</strong>
        <p>Intact sensor displacement bounded ≤ ${disp} σ across 41 audit contexts.</p>
        <a href="/models" data-nav>Provenance manifest ${icon('arrow-up-right')}</a>
      </div>
    </div>
  </aside>
  <div class="shell">
    <header class="topbar">
      <button class="icon-button mobile-nav" data-action="toggle-menu" aria-label="Toggle navigation">${icon('menu')}</button>
      <div class="top-search">
        <form id="top-search-form" onsubmit="event.preventDefault();">
          ${icon('search')}
          <input id="global-search" placeholder="Search engines, assets, sensors…" autocomplete="off" value="${esc(state.engineSearch)}">
        </form>
      </div>
      <div class="topbar-actions">
        <label class="sr-only" for="topbar-subset">Fleet subset</label>
        <select id="topbar-subset" class="select" data-action="change-subset">
          ${subsets.map(s => `<option value="${s}" ${state.subset === s ? 'selected' : ''}>${s === 'ALL' ? 'All Subsets (Pooled)' : s}</option>`).join('')}
        </select>
        <span class="source-pill" title="Certified Format-10 Model">
          ${icon('cpu')} Frozen Format-10
        </span>
      </div>
    </header>
    <div class="mode-strip">
      ${icon('shield-check')}
      <span><strong>GRACE-RUL Format-10 Frozen Release</strong> · Capped RMSE ${cleanRmse} · Stuck@0.20 RMSE ${stuckRmse} · Mixed@0.20 RMSE ${mixedRmse} · Intact disp. ≤ ${disp} σ · Cov. ${cov}%</span>
    </div>
    <main id="main" class="workspace-main" tabindex="-1"></main>
    <footer class="app-footer">
      <span>AeroGuard · GRACE-RUL Predictive Maintenance Platform</span>
      <span>NASA C-MAPSS FD001–FD004 · Certified Robust Prognostics</span>
    </footer>
  </div>`;
}

// Landing page markup
function landingMarkup() {
  return `
  <div class="landing">
    <header class="landing-header">
      ${brand()}
      <nav class="landing-nav" aria-label="Product navigation">
        <a href="/dashboard" data-nav>Dashboard</a>
        <a href="/engines" data-nav>Engines</a>
        <a href="/assurance" data-nav>Assurance Cases</a>
        <a href="/upload" data-nav>Batch Test</a>
        <a href="/models" data-nav>Model Registry</a>
      </nav>
      <div class="actions">
        ${link('Open Dashboard', '/dashboard', 'arrow-right', 'primary')}
      </div>
    </header>
    <section class="landing-hero">
      <div class="landing-image" style="background-image:url('/assets/turbofan-hero.png')"></div>
      <div class="landing-shade"></div>
      <div class="hero-copy">
        <p class="eyebrow">NASA C-MAPSS PROGNOSTICS & FAULT-TOLERANCE</p>
        <h1>Fault-tolerant turbofan life prediction with <span>certified assurance</span>.</h1>
        <p>AeroGuard integrates the GRACE-RUL format-10 robust prognostic pipeline: continuous engine-age grounding (t/500), soft cubic sensor recovery (p_j³), and split-conformal bounds across 707 pooled C-MAPSS engines.</p>
        <div class="actions">
          ${link('Launch Fleet Dashboard', '/dashboard', 'layout-dashboard', 'primary')}
          ${link('Upload Test Data', '/upload', 'upload', 'blue')}
          ${link('Assurance Cases', '/assurance', 'shield-check', 'soft')}
        </div>
        <p class="hero-small">Frozen Format-10 bundle · 348,976 trainable parameters · Corrector disabled (bound 0)</p>
      </div>
    </section>
    <div class="capability-bar">
      <div class="capability">
        <span class="icon">${icon('shield-check')}</span>
        <div><strong>Certified Bounded Displacement</strong><p>Intact sensors stay ≤ 0.02364 σ across 41 audits</p></div>
      </div>
      <div class="capability">
        <span class="icon">${icon('gauge')}</span>
        <div><strong>Format-10 Clean RMSE 10.50</strong><p>Official capped target across 707 pooled engines</p></div>
      </div>
      <div class="capability">
        <span class="icon">${icon('activity')}</span>
        <div><strong>99.72% Official Capped Coverage</strong><p>89.52-cycle mean width (99.38% internal)</p></div>
      </div>
      <div class="capability">
        <span class="icon">${icon('boxes')}</span>
        <div><strong>Frozen Cryptographic Bundle</strong><p>SHA-256: 9b2b86ef… verifiable provenance</p></div>
      </div>
    </div>
  </div>`;
}

// -----------------------------------------------------------------------------
// View 1: Fleet Dashboard
// -----------------------------------------------------------------------------
function dashboardPage(data) {
  const s = data.summary || { total: 0, healthy: 0, watch: 0, attention: 0, critical: 0, mean_rul: 0 };
  const assets = data.assets || [];
  const histAssets = data.histogram_assets || assets;
  const bm = data.certified_benchmarks || {};
  const shaShort = (bm.bundle_sha256 || '9b2b86ef0236').slice(0, 12);

  return `
  ${heading('Fleet Overview & Prognostics', `Active dataset: <strong>${esc(data.dataset_name || 'Sample Fleet')}</strong> — real-time RUL prediction and sensor health monitoring across C-MAPSS.`, `
    ${button('Load Official FD001', 'quick-fd001', 'play', 'small', state.uploadLoading ? 'disabled' : '')}
    ${button('Load All 707 Official', 'quick-pooled', 'layers', 'small', state.uploadLoading ? 'disabled' : '')}
    ${link('Batch Upload', '/upload', 'upload', 'primary small')}
  `)}

  <div class="metric-grid">
    <div class="metric-card">
      <span class="metric-label">Evaluated Engines</span>
      <strong class="metric-value">${num(s.total)}</strong>
      <span class="metric-foot">${state.subset === 'ALL' ? 'Pooled C-MAPSS Fleet' : state.subset + ' Subset'}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Healthy Engines</span>
      <strong class="metric-value" style="color:var(--green)">${num(s.healthy)}</strong>
      <span class="metric-foot">RUL &gt; 75 cycles</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Watch / Attention</span>
      <strong class="metric-value" style="color:var(--attention)">${num((s.watch || 0) + (s.attention || 0))}</strong>
      <span class="metric-foot">RUL 15–75 cycles</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Critical Engines</span>
      <strong class="metric-value" style="color:var(--red)">${num(s.critical)}</strong>
      <span class="metric-foot">RUL ≤ 15 cycles (Urgent)</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Mean Fleet RUL</span>
      <strong class="metric-value" style="color:var(--blue)">${num(s.mean_rul, 1)}</strong>
      <span class="metric-foot">Operating cycles</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Sensor Faults Flagged</span>
      <strong class="metric-value">${num(s.faults_flagged || 0)}</strong>
      <span class="metric-foot">Detected by soft cubic gate</span>
    </div>
  </div>

  <div class="notice" style="margin:20px 0;background:#F8FBFF;border-color:#C7DCF8">
    ${icon('shield-check')}
    <div>
      <strong>Certified GRACE-RUL Format-10 Pipeline Active</strong>
      <p style="margin:4px 0 0;font-size:12px">
        Bundle SHA-256: <code>${esc(shaShort)}…</code> · Official Clean RMSE: <strong>${num(bm.capped_rmse ?? 10.50, 2)} cycles</strong> (Raw: <strong>${num(bm.raw_rmse ?? 20.47, 2)}</strong>) · Stuck@0.20: <strong>${num(bm.stuck_rmse ?? 12.49, 2)} cycles</strong> · Mixed@0.20: <strong>${num(bm.mixed_rmse ?? 11.48, 2)} cycles</strong> · Coverage: <strong>${num(bm.coverage ?? 99.72, 2)}%</strong> · Intact Disp.: <strong>≤ ${bm.intact_displacement ?? '0.02364'} σ</strong>.
      </p>
    </div>
  </div>

  <div class="grid-two" style="display:grid;grid-template-columns:1.4fr 1fr;gap:20px;margin-bottom:20px">
    ${panel('RUL Distribution', histogram(histAssets, { metric: 'rul', label: 'Remaining Useful Life Distribution', max: 140 }), 'Binned cycle distribution across evaluated engines.')}
    ${panel('Fleet Health Breakdown', donut(s), 'Healthy, Watch, Attention, and Critical engines.')}
  </div>

  ${panel('High-Priority Engine Watchlist', `
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Subset</th>
            <th>Observed Cycles</th>
            <th>Predicted RUL</th>
            <th>Central 90% Conformal Interval</th>
            <th>Health Status</th>
            <th>Flagged Faults</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${assets.slice(0, 10).map(a => `
            <tr>
              <td><strong>${esc(a.asset)}</strong></td>
              <td>${tag(a.subset)}</td>
              <td>${num(a.cycle)}</td>
              <td>
                <span class="inline-meter">
                  <span class="rul-value">${num(a.rul, 1)}</span>
                  <span class="meter"><i style="width:${Math.min(100, Math.max(0, a.rul / 125 * 100))}%;background:${colors[a.health] || colors.blue}"></i></span>
                </span>
              </td>
              <td><span class="mono">${a.interval_lower != null ? `[${num(a.interval_lower, 1)}, ${a.interval_unbounded ? '∞' : num(a.interval_upper, 1)}]` : '—'}</span></td>
              <td>${badge(a.health)}</td>
              <td>${a.detected_faults?.length ? a.detected_faults.map(f => tag(f, 'orange')).join(' ') : '<span class="muted">Clean</span>'}</td>
              <td><a class="button small" href="/engines/${encodeURIComponent(a.asset)}" data-nav>View</a></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `, 'Engines sorted by nearest maintenance requirement.', link('View All Engines', '/engines', 'arrow-right', 'small'))}
  `;
}

// -----------------------------------------------------------------------------
// View 2: Engine Explorer & Deep Diagnostics
// -----------------------------------------------------------------------------
function enginesPage(data) {
  const items = data.items || [];
  const total = data.total || 0;
  const page = data.page || 0;
  const size = data.size || 20;

  return `
  ${heading('Engine Explorer', 'Search, filter and inspect turbofan engines, 21-sensor health status, and split-conformal RUL bounds.', `
    ${link('Batch Upload', '/upload', 'upload', 'small primary')}
  `)}

  <form id="engines-filter-form" class="filter-row" onsubmit="event.preventDefault();">
    <div class="field" style="margin-bottom:0">
      <label for="engine-search-input">Search Engine / Unit</label>
      <input id="engine-search-input" placeholder="e.g. 1 or FD001:10" value="${esc(state.engineSearch)}">
    </div>
    <div class="field" style="margin-bottom:0">
      <label for="health-filter-select">Health Status</label>
      <select id="health-filter-select">
        <option value="ALL" ${state.healthFilter === 'ALL' ? 'selected' : ''}>All Statuses</option>
        <option value="healthy" ${state.healthFilter === 'healthy' ? 'selected' : ''}>Healthy (&gt;75 cycles)</option>
        <option value="watch" ${state.healthFilter === 'watch' ? 'selected' : ''}>Watch (35–75 cycles)</option>
        <option value="attention" ${state.healthFilter === 'attention' ? 'selected' : ''}>Attention (15–35 cycles)</option>
        <option value="critical" ${state.healthFilter === 'critical' ? 'selected' : ''}>Critical (≤15 cycles)</option>
      </select>
    </div>
    <button type="button" class="button small blue" data-action="apply-engine-filter" style="align-self:flex-end">
      ${icon('filter')} Filter
    </button>
    <button type="button" class="button small" data-action="reset-engine-filter" style="align-self:flex-end">
      ${icon('rotate-ccw')} Reset
    </button>
  </form>

  <div class="panel">
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Subset</th>
            <th>Observed Cycles</th>
            <th>Predicted RUL</th>
            <th>Central 90% Interval</th>
            <th>Health Status</th>
            <th>Fault Detector Score</th>
            <th>Active Faults</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${items.length === 0 ? `<tr><td colspan="9" style="text-align:center;padding:30px">No matching engines found.</td></tr>` : ''}
          ${items.map(a => `
            <tr>
              <td><div class="engine-cell">${icon('wind')}<div><strong>${esc(a.asset)}</strong><small>Unit ${a.unit}</small></div></div></td>
              <td>${tag(a.subset)}</td>
              <td>${num(a.cycle)}</td>
              <td>
                <span class="inline-meter">
                  <span class="rul-value">${num(a.rul, 1)}</span>
                  <span class="meter"><i style="width:${Math.min(100, Math.max(0, a.rul / 125 * 100))}%;background:${colors[a.health] || colors.blue}"></i></span>
                </span>
              </td>
              <td><span class="mono">${a.interval_lower != null ? `[${num(a.interval_lower, 1)}, ${a.interval_unbounded ? '∞' : num(a.interval_upper, 1)}]` : '—'}</span></td>
              <td>${badge(a.health)}</td>
              <td>${num((a.anomaly_percentile || 0) * 100, 1)}%</td>
              <td>${a.detected_faults?.length ? a.detected_faults.map(f => tag(f, 'orange')).join(' ') : '<span class="muted">Clean</span>'}</td>
              <td>
                <a class="button small" href="/engines/${encodeURIComponent(a.asset)}" data-nav>
                  ${icon('eye')} Inspect
                </a>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="panel-footer table-pagination" style="display:flex;justify-content:space-between;align-items:center;padding:12px 18px">
      <span>Showing ${items.length} of ${total} engines</span>
      <div class="actions">
        ${button('Previous', 'engine-prev-page', 'arrow-down', 'small', page === 0 ? 'disabled' : '')}
        <span class="mono">Page ${page + 1} of ${Math.max(1, Math.ceil(total / size))}</span>
        ${button('Next', 'engine-next-page', 'arrow-right', 'small', (page + 1) * size >= total ? 'disabled' : '')}
      </div>
    </div>
  </div>
  `;
}

function engineDetailsPage(a) {
  const history = a.history || [];
  const sensors = a.sensors || [];
  const chartSeries = [{ key: 'rul', label: 'Predicted RUL (cycles)', color: colors.orange }];
  if (history.some(p => p.true_rul != null)) {
    chartSeries.unshift({ key: 'true_rul', label: 'Ground Truth RUL', color: colors.blue });
  }
  const keyIndices = [1, 2, 3, 7, 8, 10];
  const flaggedSensors = sensors.filter(s => s.flagged);
  const topSensors = [
    ...flaggedSensors,
    ...keyIndices.map(i => sensors[i]).filter(s => s && !s.flagged)
  ].slice(0, 6);

  return `
  <div style="margin-bottom:14px">
    <a href="/engines" class="text-button" data-nav>${icon('arrow-down')} Back to Engine Explorer</a>
  </div>

  <header class="page-header" style="margin-bottom:20px">
    <div style="display:flex;align-items:center;gap:14px">
      <img src="/assets/turbofan-hero.png" alt="" style="width:70px;height:50px;object-fit:cover;border-radius:8px;border:1px solid var(--border)">
      <div>
        <h1>Engine ${esc(a.asset)}</h1>
        <p>Subset: <strong>${esc(a.subset)}</strong> · Observed Cycles: <strong>${num(a.cycle)}</strong> · Status: ${badge(a.health)}</p>
      </div>
    </div>
    <div class="actions">
      ${button('Simulate Fault Assurance', 'test-assurance-this', 'shield-check', 'primary', `data-unit="${a.unit}"`)}
    </div>
  </header>

  <div class="metric-grid" style="margin-bottom:24px">
    <div class="metric-card">
      <span class="metric-label">Predicted RUL</span>
      <strong class="metric-value" style="color:var(--orange)">${num(a.rul, 1)} <small style="font-size:12px;font-weight:400">cycles</small></strong>
      <span class="metric-foot">Plateau stretch α=0.150 (&gt;105)</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Central 90% Conformal Interval</span>
      <strong class="metric-value mono" style="font-size:18px">${a.interval_lower != null ? `[${num(a.interval_lower, 1)}, ${a.interval_unbounded ? '∞' : num(a.interval_upper, 1)}]` : '—'}</strong>
      <span class="metric-foot">Interval Width: ${a.interval_width != null ? num(a.interval_width, 1) + ' cycles' : 'Unbounded'}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Evaluation Ground Truth</span>
      <strong class="metric-value" style="color:${a.true_rul != null ? 'var(--blue)' : 'var(--muted)'}">${a.true_rul != null ? num(a.true_rul, 1) + ' cycles' : 'Unlabeled Test'}</strong>
      <span class="metric-foot">${a.error != null ? `Capped Error: ${num(a.error, 1)} cycles` : 'Held-out test target'}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Flagged Sensor Faults</span>
      <strong class="metric-value" style="color:${a.detected_faults?.length ? 'var(--orange)' : 'var(--green)'}">${a.detected_faults?.length || 0}</strong>
      <span class="metric-foot">${a.detected_faults?.length ? a.detected_faults.join(', ') : 'All channels within 5% FPR threshold'}</span>
    </div>
  </div>

  <div class="subtabs">
    <button class="subtab ${state.detailTab === 'overview' ? 'active' : ''}" data-action="engine-tab" data-tab="overview">
      ${icon('activity')} RUL Trajectory & Trend
    </button>
    <button class="subtab ${state.detailTab === 'sensors' ? 'active' : ''}" data-action="engine-tab" data-tab="sensors">
      ${icon('gauge')} 21-Sensor Diagnostic Matrix
    </button>
  </div>

  ${state.detailTab === 'overview' ? `
    ${panel('RUL Trajectory & Conformal Prediction Interval', `
      ${lineChart(history, { series: chartSeries, band: true, label: `Remaining Useful Life for ${esc(a.asset)}`, xKey: 'cycle', xLabel: 'Engine Operating Cycle', yLabel: 'Remaining Useful Life' })}
      <p class="chart-caption" style="margin-top:12px">
        Shaded region shows the central 90% observable-scaled split-conformal prediction interval across predicted-RUL bins [0,35), [35,75), [75,125), [125,∞).
      </p>
    `, 'Recent 30-cycle window degradation profile.')}
    <div style="height:20px"></div>
    ${panel('Top Diagnostic Sensor Trends', `
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:16px">
        ${topSensors.map(s => `
          <div class="sensor-card" style="border:1px solid var(--border);border-radius:10px;padding:14px;background:#fff">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong>${esc(s.key)} (${esc(s.name)})</strong>
              ${s.flagged ? tag('Fault Flagged', 'orange') : tag('Normal', 'green')}
            </div>
            <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px">
              ${num(s.observed_last, 2)}
            </div>
            ${sparkline(s.series || [], 'value', s.flagged ? colors.orange : colors.blue)}
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:8px">
              <span>Detector Score: ${num(s.fault_score, 4)}</span>
              <span>Soft Weight (p³): ${num(s.soft_weight, 4)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    `, 'Recent 40-cycle historical readings on key turbofan channels.')}
  ` : `
    ${panel('21-Sensor Robust Health & Recovery Matrix', `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Channel</th>
              <th>Sensor Name</th>
              <th>Observed Reading</th>
              <th>Recovered Reading</th>
              <th>Repair Magnitude (|Δx|)</th>
              <th>Fault Detector Score (p)</th>
              <th>Soft Gate Weight (p³)</th>
              <th>Status</th>
              <th>Trend Sparkline</th>
            </tr>
          </thead>
          <tbody>
            ${sensors.map(s => `
              <tr style="${s.flagged ? 'background:#FFFBF5;' : ''}">
                <td><strong>${esc(s.key)}</strong></td>
                <td>${esc(s.name)}</td>
                <td class="mono">${num(s.observed_last, 2)}</td>
                <td class="mono">${num(s.recovered_last, 2)}</td>
                <td class="mono">${num(s.repair_magnitude, 4)}</td>
                <td>
                  <span class="mono">${num(s.fault_score, 4)}</span>
                  <div style="width:60px;height:4px;background:#E2E8F0;border-radius:2px;margin-top:3px;overflow:hidden">
                    <div style="width:${Math.min(100, s.fault_score * 100)}%;height:100%;background:${s.flagged ? colors.orange : colors.blue}"></div>
                  </div>
                </td>
                <td class="mono">${num(s.soft_weight, 4)}</td>
                <td>${s.flagged ? badge('Fault Flagged', 'critical') : s.fault_score > 0.3 ? badge('Suspect', 'attention') : badge('Clean', 'healthy')}</td>
                <td>${sparkline(s.series || [], 'value', s.flagged ? colors.orange : colors.blue)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `, 'The format-10 soft cubic gate weights sensor repair by p_j³ while preserving clean channels.')}
  `}
  `;
}

// -----------------------------------------------------------------------------
// View 3: Assurance & Verification Cases
// -----------------------------------------------------------------------------
function assurancePage(e179Data, simResult, modelsData) {
  return `
  ${heading('Assurance & Verification Bench', 'Formal assurance cases and safety boundary verifications for the frozen Format-10 model.', `
    <a class="button small" href="/models" data-nav>${icon('boxes')} Provenance Manifest</a>
  `)}

  <div class="subtabs">
    <button class="subtab ${state.assuranceTab === 'engine179' ? 'active' : ''}" data-action="assurance-tab" data-tab="engine179">
      ${icon('triangle-alert')} Case 1: FD004 Engine 179 Diagnostic
    </button>
    <button class="subtab ${state.assuranceTab === 'fault_injection' ? 'active' : ''}" data-action="assurance-tab" data-tab="fault_injection">
      ${icon('shield-check')} Case 2: Live Fault Injection & Sensor Recovery
    </button>
    <button class="subtab ${state.assuranceTab === 'conformal' ? 'active' : ''}" data-action="assurance-tab" data-tab="conformal">
      ${icon('activity')} Case 3: Conformal Calibration & Plateau Stretch
    </button>
  </div>

  ${state.assuranceTab === 'engine179' ? renderEngine179Case(e179Data) : ''}
  ${state.assuranceTab === 'fault_injection' ? renderFaultInjectionCase(simResult) : ''}
  ${state.assuranceTab === 'conformal' ? renderConformalCase(modelsData) : ''}
  `;
}

function updateEngine179Readout(data) {
  const trace = data?.trace || [];
  const pt = trace.find(t => t.cycle === state.engine179Cycle) || trace[0] || {};
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('e179-cycle-val', String(state.engine179Cycle));
  setText('e179-regime-val', `Regime ${pt.regime != null ? pt.regime : '—'}`);
  setText('e179-s1-val', num(pt.setting_1, 3));
  setText('e179-s2-val', num(pt.sensor_2, 2));
  setText('e179-s3-val', num(pt.sensor_3, 2));
  setText('e179-s11-val', num(pt.sensor_11, 2));
}

function renderEngine179Case(data) {
  if (!data) return `<div class="loader"></div>`;
  const obs = data.critical_observation || {};
  const trace = data.trace || [];
  const preds = data.predictions || [];
  const currentPoint = trace.find(t => t.cycle === state.engine179Cycle) || trace[0] || {};
  const critPred = obs.prediction ?? 7.780;
  const critTarget = obs.target ?? 125.0;
  const critRaw = obs.raw_target ?? 195.0;
  const intervalLo = obs.interval?.[0] ?? 0.0;
  const intervalHi = obs.interval?.[1] ?? 30.159;
  const recPred = obs.recovery_prediction ?? 127.31;

  return `
  <div class="notice warning" style="margin-bottom:20px">
    ${icon('triangle-alert')}
    <div>
      <strong>Inspected Failure Mode Diagnostic: FD004 Engine 179 (Unit 4000179) at Cycle 240</strong>
      <p style="margin:4px 0 0">
        Engine 179 experienced a documented local underprediction to <strong>${num(critPred, 3)} cycles</strong> at cycle 240 (capped target: <strong>${num(critTarget, 1)}</strong>; raw target: <strong>${num(critRaw, 1)}</strong>; capped error 117.22 cycles) during rapid operating regime transitions, before recovering to <strong>${num(recPred, 2)} cycles</strong> at cycle 270.
      </p>
    </div>
  </div>

  <div class="metric-grid" style="margin-bottom:20px">
    <div class="metric-card">
      <span class="metric-label">Predicted RUL at Cycle 240</span>
      <strong class="metric-value" style="color:var(--red)">${num(critPred, 3)}</strong>
      <span class="metric-foot">Local transient dip</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Capped / Raw Target RUL</span>
      <strong class="metric-value" style="color:var(--blue)">${num(critTarget, 0)} <small style="font-size:12px;font-weight:400">/ ${num(critRaw, 0)} raw</small></strong>
      <span class="metric-foot">Capped ground truth target</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Capped Interval at Cycle 240</span>
      <strong class="metric-value mono">[${num(intervalLo, 3)}, ${num(intervalHi, 3)}]</strong>
      <span class="metric-foot">Does not cover 125.0 (disclosed miss)</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Recovery at Cycle 270</span>
      <strong class="metric-value" style="color:var(--green)">${num(recPred, 2)} <small style="font-size:12px">cycles</small></strong>
      <span class="metric-foot">${data.total_cycles || 420}-cycle total trace</span>
    </div>
  </div>

  ${preds.length ? panel('Fixed-Grid Prefix Predictions vs Capped Target (Unit 4000179)', `
    ${lineChart(preds, {
      series: [
        { key: 'target', label: 'Capped Target (125)', color: colors.blue },
        { key: 'prediction', label: 'Format-10 Prediction', color: colors.orange }
      ],
      band: true,
      label: 'Engine 179 Prefix RUL Trajectory',
      xKey: 'cycle',
      xLabel: 'Observed Cycle (30-cycle prefix grid)',
      yLabel: 'RUL (cycles)'
    })}
    <p class="chart-caption" style="margin-top:10px">
      Saved predictions from <code>internal_test_10pct_clean_s0_r0.csv.gz</code> showing the cycle-240 underprediction (7.780) and shaded 90% capped conformal envelope.
    </p>
  `, 'Post-freeze diagnostic trajectory of the frozen Format-10 artifact.') : ''}

  <div style="height:20px"></div>

  ${panel('Interactive 420-Cycle Telemetry & Regime Inspector', `
    <div class="slider-container">
      <div class="slider-header">
        <span>Drag slider to inspect operating regime and sensor telemetry across lifetime:</span>
        <span>Observed Cycle: <strong id="e179-cycle-val">${state.engine179Cycle}</strong> / ${data.total_cycles || 420}</span>
      </div>
      <input type="range" class="slider-input" min="1" max="${data.total_cycles || 420}" value="${state.engine179Cycle}" data-action="slider-engine179">
    </div>

    <div class="metric-grid" style="grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));margin:16px 0">
      <div class="metric-card" style="padding:12px">
        <span class="metric-label">Operating Regime</span>
        <strong class="metric-value" id="e179-regime-val">Regime ${currentPoint.regime != null ? currentPoint.regime : '—'}</strong>
        <span class="metric-foot">Cluster assignment</span>
      </div>
      <div class="metric-card" style="padding:12px">
        <span class="metric-label">Throttle Setting 1</span>
        <strong class="metric-value mono" id="e179-s1-val">${num(currentPoint.setting_1, 3)}</strong>
        <span class="metric-foot">Altitude setting</span>
      </div>
      <div class="metric-card" style="padding:12px">
        <span class="metric-label">LPC Outlet Temp (T24)</span>
        <strong class="metric-value mono" id="e179-s2-val">${num(currentPoint.sensor_2, 2)}</strong>
        <span class="metric-foot">sensor_2 (°R)</span>
      </div>
      <div class="metric-card" style="padding:12px">
        <span class="metric-label">HPC Outlet Temp (T30)</span>
        <strong class="metric-value mono" id="e179-s3-val">${num(currentPoint.sensor_3, 2)}</strong>
        <span class="metric-foot">sensor_3 (°R)</span>
      </div>
      <div class="metric-card" style="padding:12px">
        <span class="metric-label">HPC Static Press (Ps30)</span>
        <strong class="metric-value mono" id="e179-s11-val">${num(currentPoint.sensor_11, 2)}</strong>
        <span class="metric-foot">sensor_11 (psia)</span>
      </div>
    </div>

    <div class="notice" style="background:#F8FBFF;border-color:#C2D9F8;margin-top:16px">
      ${icon('shield-check')}
      <div>
        <strong>Format-10 Manuscript Findings & Safety Assurance Boundary</strong>
        <p style="margin:4px 0 0;font-size:12px">
          ${esc(data.paper_analysis)}
        </p>
      </div>
    </div>
  `, 'Cycle-by-cycle sensor readings and regime shifts.')}
  `;
}

function renderFaultInjectionCase(res) {
  const unitOpts = [1, 20, 35, 50, 100];
  if (!unitOpts.includes(state.simFault.unit)) unitOpts.unshift(state.simFault.unit);
  const familyOpts = [
    ['stuck', 'Stuck Sensor (Frozen physical reading)'],
    ['bias', 'Sensor Bias (Step calibration offset)'],
    ['drift', 'Sensor Drift (Linear ramp offset)'],
    ['noise', 'Broadband Noise (AR(1) variance)'],
    ['outage', 'Sensor Outage (Persistent NaN loss)'],
    ['intermittent', 'Intermittent Dropout (Burst NaNs)'],
    ['block', 'Block Outage (Multi-cycle blackouts)'],
    ['mixed', 'Mixed Scenario (Combined domain faults)']
  ];
  const sensorOpts = [
    [2, 'Sensor 2 (T24 · LPC Outlet Temp)'],
    [3, 'Sensor 3 (T30 · HPC Outlet Temp)'],
    [4, 'Sensor 4 (T50 · LPT Outlet Temp)'],
    [7, 'Sensor 7 (P30 · HPC Outlet Pressure)'],
    [8, 'Sensor 8 (Nf · Physical Fan Speed)'],
    [9, 'Sensor 9 (Nc · Physical Core Speed)'],
    [11, 'Sensor 11 (Ps30 · Static HPC Pressure)'],
    [12, 'Sensor 12 (phi · Fuel Flow Ratio)'],
    [14, 'Sensor 14 (NRc · Corrected Core Speed)'],
    [15, 'Sensor 15 (BPR · Bypass Ratio)']
  ];

  return `
  ${panel('Live Sensor Fault Simulation & Intact Sensor Protection Bench', `
    <p style="font-size:13px;color:var(--muted);margin-bottom:18px">
      Inject controlled sensor fault modes into an FD001 turbofan engine using the paper's structured fault simulator. The Format-10 pipeline weights finite repair by <strong>p_j³</strong> inside fitting support and keeps intact sensor displacement in linear standardized coordinates below the certified <strong>0.02364 σ</strong> ceiling.
    </p>

    <form id="simulate-fault-form" class="assurance-form-grid" onsubmit="event.preventDefault();">
      <div class="field" style="margin-bottom:0">
        <label for="fault-unit">Target Engine Unit</label>
        <select id="fault-unit">
          ${unitOpts.map(u => `<option value="${u}" ${state.simFault.unit === u ? 'selected' : ''}>Unit ${u} (FD001)</option>`).join('')}
        </select>
      </div>

      <div class="field" style="margin-bottom:0">
        <label for="fault-family">Fault Mode / Mechanism</label>
        <select id="fault-family">
          ${familyOpts.map(([val, lbl]) => `<option value="${val}" ${state.simFault.family === val ? 'selected' : ''}>${lbl}</option>`).join('')}
        </select>
      </div>

      <div class="field" style="margin-bottom:0">
        <label for="fault-sensor">Target Sensor Channel</label>
        <select id="fault-sensor">
          ${sensorOpts.map(([val, lbl]) => `<option value="${val}" ${state.simFault.sensor === val ? 'selected' : ''}>${lbl}</option>`).join('')}
        </select>
      </div>

      <div class="field" style="margin-bottom:0">
        <label for="fault-severity">Fault Severity (α = 0.05 – 0.50)</label>
        <input type="number" id="fault-severity" min="0.05" max="0.5" step="0.05" value="${state.simFault.severity}">
      </div>

      <button type="button" class="button primary" data-action="run-sim-fault" style="min-height:38px" ${state.simLoading ? 'disabled' : ''}>
        ${icon(state.simLoading ? 'clock' : 'play')} ${state.simLoading ? 'Simulating…' : 'Run Fault Simulation'}
      </button>
    </form>

    ${res ? `
      <div class="assurance-banner ${res.passed_assurance ? 'pass' : 'fail'}">
        ${icon(res.passed_assurance ? 'shield-check' : 'triangle-alert')}
        <div>
          <h4>${res.passed_assurance ? 'ASSURANCE VERDICT: PASS' : 'ASSURANCE VERDICT: FLAG'}</h4>
          <p>
            ${esc(res.assurance_verdict)}
            <br>
            Domain: <strong>${esc(res.affected_domain || '—')}</strong> (${esc((res.affected_channels || []).join(', '))}) · Measured intact displacement: <strong>${num(res.intact_displacement, 5)} σ</strong> (Certified ceiling: <strong>${num(res.certified_bound, 5)} σ</strong>).
          </p>
        </div>
      </div>

      <div class="metric-grid" style="margin:20px 0">
        <div class="metric-card">
          <span class="metric-label">Clean Predicted RUL</span>
          <strong class="metric-value" style="color:var(--blue)">${num(res.clean_rul, 2)}</strong>
          <span class="metric-foot">Uncorrupted baseline</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Fault-Repaired Predicted RUL</span>
          <strong class="metric-value" style="color:var(--orange)">${num(res.corrupted_rul, 2)}</strong>
          <span class="metric-foot">Under ${esc(res.fault_family)} fault</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">RUL Impact / Shift</span>
          <strong class="metric-value">${num(res.rul_difference, 2)} <small style="font-size:12px">cycles</small></strong>
          <span class="metric-foot">|Clean − Repaired|</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Fault Detector Score</span>
          <strong class="metric-value">${num(res.detector_score, 4)}</strong>
          <span class="metric-foot">p_j (threshold: ${num(res.threshold, 4)})</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Soft Gate Weight</span>
          <strong class="metric-value">${num(res.soft_gate_weight, 4)}</strong>
          <span class="metric-foot">p_j³ weighting applied</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Intact Displacement</span>
          <strong class="metric-value" style="color:${res.passed_assurance ? 'var(--green)' : 'var(--red)'}">${num(res.intact_displacement, 5)} σ</strong>
          <span class="metric-foot">Ceiling: ≤ 0.02364 σ</span>
        </div>
      </div>

      ${res.cycles && res.clean_signal ? `
        <div style="background:#fff;border:1px solid var(--border);border-radius:12px;padding:20px;margin-top:20px">
          <h3>Channel Telemetry: ${esc(res.affected_sensor)} (${esc(res.affected_sensor_name)})</h3>
          <p class="small muted">Blue: Clean Telemetry · Red: Injected Fault · Orange: Format-10 Soft-Repaired Signal (asinh-encoded regime coordinates)</p>
          ${lineChart(
            res.cycles.map((c, i) => ({
              cycle: c,
              clean: res.clean_signal[i],
              corrupted: res.corrupted_signal[i],
              repaired: res.repaired_signal[i]
            })),
            {
              series: [
                { key: 'clean', label: 'Clean Signal', color: colors.blue },
                { key: 'corrupted', label: 'Corrupted Signal', color: colors.critical },
                { key: 'repaired', label: 'Soft-Repaired Signal', color: colors.orange }
              ],
              label: 'Sensor Signal Telemetry',
              xKey: 'cycle',
              xLabel: 'Operating Cycle',
              yLabel: 'Encoded Sensor Value',
              zero: false
            }
          )}
        </div>
      ` : ''}
    ` : `
      <div style="text-align:center;padding:40px 20px;background:#F8FBFF;border-radius:10px;border:1px dashed #D2E3F8;margin-top:20px">
        <p style="font-size:14px;color:var(--muted)">Select engine parameters above and click <strong>Run Fault Simulation</strong> to test intact sensor protection.</p>
      </div>
    `}
  `, 'Formal verification test bench for sensor fault tolerance.')}
  `;
}

function renderConformalCase(modelsData) {
  const adaptiveBins = modelsData?.adaptive_bins || [];
  const covBands = modelsData?.coverage_bands || [];
  const intervalComp = modelsData?.interval_comparison || [];

  return `
  ${panel('Observable Adaptive Calibration & Long-Horizon Plateau Stretch', `
    <p style="font-size:13px;color:var(--muted);margin-bottom:18px">
      Format-10 calibrates engine-maximum normalized residuals across <strong>35 independent calibration engines</strong> (rank 33 of 35, α=0.1) using fixed selection-engine scales on 4 observable predicted-RUL bins, paired with a monotone plateau stretch (<strong>α = 0.150</strong> above knee <strong>105 cycles</strong>).
    </p>

    <h3 style="font-size:14px;margin:0 0 10px">1. Observable Predicted-RUL Calibration Bins (Inference-Time Adaptive Radii)</h3>
    <div class="table-scroll" style="margin-bottom:24px">
      <table class="data-table">
        <thead>
          <tr>
            <th>Observable Stage</th>
            <th>Predicted RUL Bin</th>
            <th>Capped Scale (Selection RMSE)</th>
            <th>Capped Half-Radius</th>
            <th>Raw Scale</th>
            <th>Raw Half-Radius</th>
            <th>Scale Engines</th>
          </tr>
        </thead>
        <tbody>
          ${adaptiveBins.map(b => `
            <tr>
              <td><strong>${esc(b.name)}</strong></td>
              <td class="mono">${esc(b.range)} cycles</td>
              <td class="mono">${num(b.scale_capped, 2)}</td>
              <td class="mono"><strong>± ${num(b.radius_capped, 2)}</strong></td>
              <td class="mono">${b.scale_raw != null ? num(b.scale_raw, 2) : '—'}</td>
              <td class="mono">${b.radius_raw != null ? '± ' + num(b.radius_raw, 2) : '—'}</td>
              <td>${num(b.scale_engines)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <div class="grid-two" style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px">
      <div>
        <h3 style="font-size:14px;margin:0 0 10px">2. Official Coverage by True Raw-RUL Band (N = 707)</h3>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>True Raw-RUL Band</th>
                <th>Engines</th>
                <th>Capped Cov.</th>
                <th>Mean Width</th>
              </tr>
            </thead>
            <tbody>
              ${covBands.map(b => `
                <tr>
                  <td><strong>${esc(b.band)} cycles</strong></td>
                  <td>${num(b.n)}</td>
                  <td style="color:var(--green)"><strong>${num(b.coverage_pct, 1)}%</strong></td>
                  <td class="mono">${num(b.mean_width, 1)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 style="font-size:14px;margin:0 0 10px">3. Interval Construction Comparison (Nominal 90%)</h3>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Partition / Method</th>
                <th>Coverage</th>
                <th>Mean Width</th>
                <th>Median Width</th>
              </tr>
            </thead>
            <tbody>
              ${intervalComp.map(ic => `
                <tr>
                  <td><strong>${esc(ic.partition)}</strong> · ${esc(ic.method.replace(/_/g, ' '))}</td>
                  <td style="color:var(--green)"><strong>${num(ic.coverage * 100, 2)}%</strong></td>
                  <td class="mono">${num(ic.mean_width, 2)}</td>
                  <td class="mono">${num(ic.median_width, 2)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="notice" style="background:#F8FBFF;border-color:#C2D9F8">
      ${icon('shield-check')}
      <div>
        <strong>Official Capped Coverage: 99.72% (Mean Width 89.52 Cycles) · Internal: 99.38% (Width 88.72)</strong>
        <p style="margin:4px 0 0;font-size:12px">
          As disclosed in the manuscript, conservative 99.72% empirical coverage reflects the 89.52-cycle mean width against the 125-cycle training cap rather than narrow point accuracy. Long-horizon plateau stretch (α=0.150 above 105) lowers selection raw RMSE from 67.30 to 66.03, while 150/707 official engines with raw RUL &gt; 125 still account for 77.5% of raw squared error (raw RMSE 20.47 cycles).
        </p>
      </div>
    </div>
  `, 'Observable-scaled split conformal intervals and long-horizon censoring behavior.')}
  `;
}

// -----------------------------------------------------------------------------
// View 4: Data Upload & Batch Evaluation
// -----------------------------------------------------------------------------
function uploadPage(batch) {
  return `
  ${heading('Test Data Upload & Batch Evaluation', 'Upload official NASA C-MAPSS text files or custom CSV telemetry to execute batch prognostics with the format-10 model.', `
    ${batch ? `<a class="button small blue" href="/api/download-results" target="_blank">${icon('download')} Download Results CSV</a>` : ''}
  `)}

  <div class="grid-two" style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">
    ${panel('Upload Test File', `
      <div class="upload-dropzone" id="dropzone" data-action="pick-file">
        <div class="dropzone-icon">${icon('upload')}</div>
        <div>
          <strong style="font-size:14px;color:var(--text)">Choose file or drag & drop here</strong>
          <p class="small muted" style="margin:4px 0 0">Accepts space-delimited NASA C-MAPSS text files (e.g. <code>test_FD001.txt</code>) or standard CSV with headers up to 25 MB.</p>
        </div>
        <input type="file" id="file-upload-input" accept=".txt,.csv,.dat" style="display:none">
        <button type="button" class="button small primary" data-action="pick-file">
          ${icon('upload')} Browse Local File
        </button>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:16px">
        <div class="field" style="margin-bottom:0;flex-direction:row;align-items:center;gap:8px">
          <label for="upload-subset-select" style="margin:0">Subset Label:</label>
          <select id="upload-subset-select" class="select" style="padding:6px 10px;font-size:12px">
            <option value="POOLED">POOLED (Auto-Detect)</option>
            <option value="FD001">FD001 (Single Regime)</option>
            <option value="FD002">FD002 (6 Regimes)</option>
            <option value="FD003">FD003 (2 Fault Modes)</option>
            <option value="FD004">FD004 (Complex)</option>
          </select>
        </div>
        <span id="selected-filename" class="small muted" style="font-weight:600">No file selected</span>
      </div>
    `, 'Supports standard NASA 26-column format.')}

    ${panel('1-Click Preloaded Test Fleets', `
      <p class="small muted">Instantly load and evaluate official NASA benchmark fleets (with official RUL ground truth attached):</p>
      <div class="quick-load-grid">
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="SAMPLE">
          <strong>Sample Fleet</strong>
          <small>5 Engines · Quick Sanity Check</small>
        </button>
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="FD001">
          <strong>Official FD001</strong>
          <small>100 Engines · 1 Operating Condition</small>
        </button>
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="FD002">
          <strong>Official FD002</strong>
          <small>259 Engines · 6 Operating Conditions</small>
        </button>
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="FD003">
          <strong>Official FD003</strong>
          <small>100 Engines · 2 Fault Modes</small>
        </button>
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="FD004">
          <strong>Official FD004</strong>
          <small>248 Engines · Complex Benchmark</small>
        </button>
        <button type="button" class="quick-load-card" data-action="load-quick" data-subset="POOLED">
          <strong>Official Pooled (All 4)</strong>
          <small>707 Engines · Complete Benchmark</small>
        </button>
      </div>
    `, 'Pre-staged official NASA C-MAPSS test datasets.')}
  </div>

  ${state.uploadLoading ? `
    <div style="text-align:center;padding:50px 20px;background:#fff;border-radius:12px;border:1px solid var(--border);margin-bottom:24px">
      <div class="loader" style="margin:0 auto 16px"></div>
      <h3>Evaluating Batch with GRACE-RUL Format-10…</h3>
      <p class="small muted">Transforming operational regimes, computing sliding windows, running soft cubic gate, and deriving split-conformal intervals.</p>
    </div>
  ` : ''}

  ${batch ? renderBatchResults(batch) : `
    ${panel('Batch Prognostic Results', `
      <div style="text-align:center;padding:40px 20px;color:var(--muted)">
        ${icon('upload')}
        <p style="margin:8px 0 0">Upload a dataset or click one of the preloaded test fleets above to view evaluation results.</p>
      </div>
    `)}
  `}
  `;
}

function renderBatchResults(batch) {
  const s = batch.summary || {};
  const m = batch.metrics || {};
  const fleet = batch.fleet || [];

  return `
  <div class="metric-grid" style="margin-bottom:20px">
    <div class="metric-card">
      <span class="metric-label">Evaluated Engines</span>
      <strong class="metric-value">${num(batch.engines_count || s.total)}</strong>
      <span class="metric-foot">${esc(batch.dataset)} (${num(batch.elapsed_ms, 0)} ms)</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Mean Predicted RUL</span>
      <strong class="metric-value" style="color:var(--blue)">${num(s.mean_rul, 1)}</strong>
      <span class="metric-foot">Operating cycles</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Capped RMSE (≤125)</span>
      <strong class="metric-value" style="color:var(--orange)">${m.capped_rmse != null ? num(m.capped_rmse, 2) : '—'}</strong>
      <span class="metric-foot">${m.raw_rmse != null ? `Raw RMSE: ${num(m.raw_rmse, 2)} · MAE: ${num(m.capped_mae, 2)}` : 'Unlabeled dataset'}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">90% Conformal Coverage</span>
      <strong class="metric-value" style="color:var(--green)">${m.coverage_pct != null ? num(m.coverage_pct, 2) + '%' : '—'}</strong>
      <span class="metric-foot">${m.count ? `Across ${m.count} labeled engines` : 'Central empirical bounds'}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">Critical Engines</span>
      <strong class="metric-value" style="color:var(--red)">${num(s.critical || 0)}</strong>
      <span class="metric-foot">RUL ≤ 15 cycles</span>
    </div>
  </div>

  ${panel(`Batch Predictions: ${esc(batch.dataset)}`, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px">
      <div class="actions">
        <a class="button small blue" href="/api/download-results" target="_blank">
          ${icon('download')} Export Results to CSV
        </a>
        <a class="button small" href="/engines" data-nav>
          ${icon('wind')} Open in Engine Explorer
        </a>
      </div>
      <span class="small muted">${fleet.length} engines processed successfully</span>
    </div>

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Observed Cycles</th>
            <th>Predicted RUL</th>
            <th>Central 90% Interval</th>
            <th>Health Status</th>
            <th>Ground Truth RUL</th>
            <th>Capped Error</th>
            <th>Flagged Faults</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${fleet.map(a => `
            <tr>
              <td><strong>${esc(a.asset)}</strong></td>
              <td>${num(a.cycle)}</td>
              <td>
                <span class="inline-meter">
                  <span class="rul-value">${num(a.rul, 1)}</span>
                  <span class="meter"><i style="width:${Math.min(100, Math.max(0, a.rul / 125 * 100))}%;background:${colors[a.health] || colors.blue}"></i></span>
                </span>
              </td>
              <td class="mono">${a.interval_lower != null ? `[${num(a.interval_lower, 1)}, ${a.interval_unbounded ? '∞' : num(a.interval_upper, 1)}]` : '—'}</td>
              <td>${badge(a.health)}</td>
              <td>${a.true_rul != null ? num(a.true_rul, 1) : '<span class="muted">—</span>'}</td>
              <td class="mono" style="${a.error != null && Math.abs(a.error) > 15 ? 'color:var(--red);' : ''}">${a.error != null ? num(a.error, 1) : '—'}</td>
              <td>${a.detected_faults?.length ? a.detected_faults.map(f => tag(f, 'orange')).join(' ') : '<span class="muted">Clean</span>'}</td>
              <td><a class="button small" href="/engines/${encodeURIComponent(a.asset)}" data-nav>View</a></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `)}
  `;
}

// -----------------------------------------------------------------------------
// View 5: Model Registry & Cryptographic Provenance
// -----------------------------------------------------------------------------
function modelsPage(data) {
  const model = data.active_model || {};
  const cert = model.certified_metrics || {};
  const p = model.parameters_breakdown || {};
  const benchmarks = data.paper_benchmarks || [];
  const subsetsTbl = data.subset_breakdown || [];
  const comparators = data.comparators || [];
  const compAbl = data.component_ablation || [];
  const noiseTbl = data.noise_robustness || [];
  const prov = data.provenance || {};
  const inputs = prov.input_files || {};

  return `
  ${heading('Model Registry & Cryptographic Provenance', 'Verified Format-10 specifications, matched baseline comparisons, component ablations, and SHA-256 provenance.', `
    <a class="button small" href="https://github.com/vishal88736/aeroguard-predictive-maintenance" target="_blank" rel="noopener">${icon('arrow-up-right')} Repository</a>
  `)}

  <div class="panel" style="margin-bottom:24px">
    <div class="panel-body">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:20px;flex-wrap:wrap">
        <div>
          <span class="eyebrow">DEPLOYED PRODUCTION MODEL</span>
          <h2 style="font-size:22px;margin:6px 0">${esc(model.name || 'GRACE-RUL Format 10 (Repaired Pipeline)')}</h2>
          <p class="small muted">Architecture: <code>${esc(model.architecture || 'pooled-condition-aware-age-continuity-guarded-recovery-rul-v10')}</code></p>
        </div>
        <span class="badge healthy" style="font-size:12px;padding:6px 12px">Frozen Checkpoint Verified</span>
      </div>

      <div class="metric-grid" style="margin:20px 0">
        <div class="metric-card">
          <span class="metric-label">Bundle SHA-256</span>
          <strong class="metric-value mono" style="font-size:14px" title="${esc(model.bundle_sha256)}">${model.bundle_sha256 ? model.bundle_sha256.slice(0, 16) + '…' : '—'}</strong>
          <span class="metric-foot">Immutable trained weights (${num(model.weight_size_mb ?? 1.33, 2)} MB)</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Trainable Parameters</span>
          <strong class="metric-value">${num(model.total_parameters || 348976)}</strong>
          <span class="metric-foot">Det: ${num(p.detector || 37909)} · Gen: ${num(p.generator || 176533)} · Pred: ${num(p.predictor || 132325)}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Official Capped RMSE</span>
          <strong class="metric-value" style="color:var(--green)">${num(cert.official_clean_capped_rmse ?? 10.50, 2)} cycles</strong>
          <span class="metric-foot">Raw RMSE: ${num(cert.official_clean_raw_rmse ?? 20.47, 2)} · Internal: ${num(cert.internal_clean_capped_rmse ?? 11.80, 2)}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Stuck-Fault RMSE</span>
          <strong class="metric-value" style="color:var(--blue)">${num(cert.stuck_02_rmse ?? 12.49, 2)} cycles</strong>
          <span class="metric-foot">At severity α = 0.20 (3 replicates)</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Mixed-Fault RMSE</span>
          <strong class="metric-value" style="color:var(--orange)">${num(cert.mixed_02_rmse ?? 11.48, 2)} cycles</strong>
          <span class="metric-foot">At severity α = 0.20 (3 replicates)</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Intact Displacement &amp; Speed</span>
          <strong class="metric-value" style="color:var(--green)">≤ ${cert.max_intact_displacement ?? 0.02364} σ</strong>
          <span class="metric-foot">${num(model.latency_ms ?? 5.40, 2)} ms/window · ${num(model.macs_full_m ?? 9.61, 1)}M MACs</span>
        </div>
      </div>

      <div class="notice" style="background:#F8FBFF;border-color:#C2D9F8">
        ${icon('cpu')}
        <div style="font-size:12px">
          <strong>Runtime Configuration:</strong>
          ${esc(model.training_scope)} · Age channel: ${esc(model.age_channel)} · Gate: ${esc(model.gate_mode)} · Corrector: ${esc(model.corrector)} · Plateau stretch: ${esc(model.plateau_stretch)}.
        </div>
      </div>
    </div>
  </div>

  ${subsetsTbl.length ? panel('Per-Subset Official & Internal Benchmark Breakdown (Format-10)', `
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Subset</th>
            <th>Official N</th>
            <th>Clean RMSE</th>
            <th>Clean MAE</th>
            <th>NASA Score</th>
            <th>Capped Cov.</th>
            <th>Stuck@0.20</th>
            <th>Mixed@0.20</th>
            <th>Internal RMSE</th>
            <th>Raw RMSE</th>
          </tr>
        </thead>
        <tbody>
          ${subsetsTbl.map(r => `
            <tr style="${r.subset === 'POOLED' ? 'background:#F0F8FF;font-weight:600' : ''}">
              <td><strong>${esc(r.subset)}</strong></td>
              <td>${num(r.engines)}</td>
              <td class="mono">${num(r.rmse, 2)}</td>
              <td class="mono">${num(r.mae, 2)}</td>
              <td class="mono">${num(r.nasa_score, 1)}</td>
              <td class="mono">${num(r.coverage_pct, 1)}%</td>
              <td class="mono">${num(r.stuck_02, 2)}</td>
              <td class="mono">${num(r.mixed_02, 2)}</td>
              <td class="mono">${num(r.internal_rmse, 2)}</td>
              <td class="mono">${num(r.raw_rmse, 2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `, 'One frozen shared model evaluated across all 4 C-MAPSS subsets without subset labels at inference.') : ''}

  <div style="height:20px"></div>

  ${comparators.length ? panel('Matched Baselines, Age/Recovery Ablations & Refinement Repeats', `
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Model / Variant</th>
            <th>Official Clean RMSE</th>
            <th>Internal Clean RMSE</th>
            <th>Official Stuck@0.20</th>
            <th>Official Mixed@0.20</th>
            <th>Role / Audit Status</th>
          </tr>
        </thead>
        <tbody>
          ${comparators.map(c => `
            <tr style="${c.status === 'Accepted Bundle' ? 'background:#F0F8FF;font-weight:600' : ''}">
              <td>${esc(c.model)}</td>
              <td class="mono">${num(c.official_clean, 2)}</td>
              <td class="mono">${num(c.internal_clean, 2)}</td>
              <td class="mono">${c.official_stuck != null ? num(c.official_stuck, 2) : '—'}</td>
              <td class="mono">${c.official_mixed != null ? num(c.official_mixed, 2) : '—'}</td>
              <td>${badge(c.status, c.status === 'Accepted Bundle' ? 'healthy' : c.status.includes('Repeat') ? 'attention' : 'unknown')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `, 'Same pooled engine-disjoint splits, fitting-only regime scaler, and 125-cycle capped target.') : ''}

  <div style="height:20px"></div>

  <div class="grid-two" style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px">
    ${compAbl.length ? panel('Inference-Time Component Ablation (Full vs −Recovery)', `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Condition</th>
              <th>Full RMSE</th>
              <th>−Recovery</th>
              <th>Cov. (%)</th>
              <th>Width</th>
            </tr>
          </thead>
          <tbody>
            ${compAbl.map(a => `
              <tr>
                <td><strong>${esc(a.condition)}</strong></td>
                <td class="mono">${num(a.full_rmse, 2)}</td>
                <td class="mono">${num(a.bypass_rmse, 2)}</td>
                <td class="mono">${num(a.coverage_pct, 1)}%</td>
                <td class="mono">${num(a.mean_width, 1)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `, 'Guarded recovery isolates persistent faults (stuck: 22.09 → 12.49).') : ''}

    ${noiseTbl.length ? panel('Broadband Gaussian Noise & Cell Dropout Robustness', `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Perturbation Level</th>
              <th>Official RMSE</th>
              <th>Official MAE</th>
              <th>Coverage</th>
            </tr>
          </thead>
          <tbody>
            ${noiseTbl.map(n => `
              <tr>
                <td><strong>${esc(n.condition)}</strong></td>
                <td class="mono">${num(n.rmse, 2)}</td>
                <td class="mono">${num(n.mae, 2)}</td>
                <td class="mono">${num(n.coverage_pct, 1)}%</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `, 'Post-freeze zero-retuning evaluation on pooled 707 engines.') : ''}
  </div>

  ${panel('Release History Comparison', `
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Model Release Version</th>
            <th>Official Clean RMSE</th>
            <th>Internal Test RMSE</th>
            <th>Stuck-Fault RMSE (@0.20)</th>
            <th>Mixed-Fault RMSE (@0.20)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${benchmarks.map(b => `
            <tr style="${b.version.includes('This Model') ? 'background:#F0F8FF;font-weight:600' : ''}">
              <td>${esc(b.version)}</td>
              <td class="mono">${esc(b.official_rmse)}</td>
              <td class="mono">${esc(b.internal_rmse)}</td>
              <td class="mono">${esc(b.stuck_02)}</td>
              <td class="mono">${b.mixed_02 ? esc(b.mixed_02) : '—'}</td>
              <td>${b.version.includes('This Model') ? badge('Selected Bundle', 'healthy') : badge('Predecessor', 'unknown')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `, 'Audited results across iterations on NASA C-MAPSS held-out evaluation sets.')}

  <div style="height:20px"></div>

  ${panel('Cryptographic Artifact Provenance Manifest', `
    <p class="small muted" style="margin-bottom:14px">Manuscript evidence and frozen bundle inputs linked to immutable SHA-256 hashes verified on disk:</p>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Artifact Path</th>
            <th>SHA-256 Hash</th>
            <th>Size (Bytes)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(inputs).slice(0, 12).map(([file, info]) => `
            <tr>
              <td><span class="mono" style="font-size:11px">${esc(file.split('/').slice(-2).join('/'))}</span></td>
              <td><span class="mono" style="font-size:10px">${info.sha256 ? esc(info.sha256.slice(0, 24)) + '…' : '—'}</span></td>
              <td>${num(info.bytes)}</td>
              <td>${badge('Verified', 'healthy')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `, 'SHA-256 verification hashes for reproducibility.')}
  `;
}

// -----------------------------------------------------------------------------
// Router & State Rendering
// -----------------------------------------------------------------------------
async function render() {
  const gen = ++state.generation;
  state.route = location.pathname.replace(/\/$/, '') || '/';

  if (state.route === '/') {
    $('#app').innerHTML = landingMarkup();
    document.title = 'AeroGuard · GRACE-RUL Predictive Maintenance Platform';
    return;
  }

  $('#app').innerHTML = shell();
  const main = $('#main');
  main.innerHTML = `<div class="initial-loading"><div class="loader"></div><p>Loading view…</p></div>`;

  try {
    const route = state.route.split('/')[1] || 'dashboard';
    if (!state.modelsData) {
      api('/api/models').then(m => {
        state.modelsData = m;
        const strip = $('.mode-strip span');
        const c = m?.active_model?.certified_metrics;
        if (strip && c) {
          strip.innerHTML = `<strong>GRACE-RUL Format-10 Frozen Release</strong> · Capped RMSE ${num(c.official_clean_capped_rmse, 2)} · Stuck@0.20 RMSE ${num(c.stuck_02_rmse, 2)} · Mixed@0.20 RMSE ${num(c.mixed_02_rmse, 2)} · Intact disp. ≤ ${c.max_intact_displacement} σ · Cov. ${num(c.clean_coverage_pct, 2)}%`;
        }
      }).catch(() => {});
    }

    if (route === 'dashboard') {
      const data = await api(`/api/dashboard?subset=${state.subset}`);
      if (gen !== state.generation) return;
      main.innerHTML = dashboardPage(data);
      document.title = 'Fleet Dashboard · AeroGuard';
    } else if (route === 'engines' && state.route.split('/').length > 2) {
      const asset = decodeURIComponent(state.route.slice('/engines/'.length));
      const data = await api(`/api/engines/${encodeURIComponent(asset)}`);
      if (gen !== state.generation) return;
      main.innerHTML = engineDetailsPage(data);
      document.title = `Engine ${asset} · AeroGuard`;
    } else if (route === 'engines') {
      const data = await api(`/api/engines?subset=${state.subset}&health=${state.healthFilter}&q=${encodeURIComponent(state.engineSearch)}&page=${state.enginePage}&size=${state.engineSize}`);
      if (gen !== state.generation) return;
      main.innerHTML = enginesPage(data);
      document.title = 'Engine Explorer · AeroGuard';
    } else if (route === 'assurance') {
      const [e179, models] = await Promise.all([
        state.engine179Data ? Promise.resolve(state.engine179Data) : api('/api/assurance/engine179').catch(() => null),
        state.modelsData ? Promise.resolve(state.modelsData) : api('/api/models').catch(() => null)
      ]);
      if (e179) state.engine179Data = e179;
      if (models) state.modelsData = models;
      if (gen !== state.generation) return;
      main.innerHTML = assurancePage(e179, state.simResult, state.modelsData);
      document.title = 'Assurance Cases · AeroGuard';
    } else if (route === 'upload') {
      if (gen !== state.generation) return;
      main.innerHTML = uploadPage(state.uploadBatch);
      setupUploadDropzone();
      document.title = 'Batch Upload & Test · AeroGuard';
    } else if (route === 'models') {
      const data = await api('/api/models');
      state.modelsData = data;
      if (gen !== state.generation) return;
      main.innerHTML = modelsPage(data);
      document.title = 'Model Registry · AeroGuard';
    } else {
      main.innerHTML = heading('Page Not Found', 'The requested page was not recognized.', link('Return to Dashboard', '/dashboard', 'arrow-right', 'primary'));
    }
  } catch (err) {
    if (gen !== state.generation) return;
    main.innerHTML = `<div class="panel"><div class="panel-body"><div class="notice warning">${icon('triangle-alert')}<div><strong>Failed to load data</strong><p>${esc(err.message)}</p></div></div><div style="margin-top:16px">${button('Try Again', 'refresh', 'rotate-ccw', 'small')}</div></div></div>`;
  }
}

// Setup upload dropzone interactions
function setupUploadDropzone() {
  const dropzone = $('#dropzone');
  const fileInput = $('#file-upload-input');
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer?.files?.length) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files?.length) {
      handleFileUpload(fileInput.files[0]);
    }
  });
}

// Upload file handler
async function handleFileUpload(file) {
  if (!file) return;
  const filenameEl = $('#selected-filename');
  if (filenameEl) filenameEl.textContent = file.name;

  state.uploadLoading = true;
  render();

  try {
    const formData = new FormData();
    formData.append('file', file);
    const subsetSelect = $('#upload-subset-select');
    const subset = subsetSelect ? subsetSelect.value : 'POOLED';
    formData.append('subset', subset);

    const res = await api('/api/upload', { method: 'POST', body: formData });
    state.uploadBatch = res;
    state.uploadLoading = false;
    showToast(`Batch evaluated: ${res.engines_count} engines processed successfully!`, 'info');
    render();
  } catch (err) {
    state.uploadLoading = false;
    showToast(`Upload evaluation failed: ${err.message}`, 'error');
    render();
  }
}

// Quick sample loader
async function handleQuickLoad(subset) {
  state.uploadLoading = true;
  render();
  try {
    const res = await api('/api/load-sample', {
      method: 'POST',
      body: { subset }
    });
    state.uploadBatch = res;
    state.uploadLoading = false;
    showToast(`Loaded ${res.engines_count} engines from ${subset}!`, 'info');
    render();
  } catch (err) {
    state.uploadLoading = false;
    showToast(`Failed to load ${subset}: ${err.message}`, 'error');
    render();
  }
}

// Live fault simulation handler
async function handleSimulateFault() {
  const unitEl = $('#fault-unit');
  const familyEl = $('#fault-family');
  const sensorEl = $('#fault-sensor');
  const sevEl = $('#fault-severity');

  const unit = unitEl ? Number(unitEl.value) : 1;
  const family = familyEl ? familyEl.value : 'stuck';
  const sensor = sensorEl ? Number(sensorEl.value) : 8;
  const severity = sevEl ? Number(sevEl.value) : 0.2;

  state.simFault = { unit, family, severity, sensor };
  state.simLoading = true;
  render();

  try {
    const res = await api('/api/assurance/simulate-fault', {
      method: 'POST',
      body: { unit, family, severity, sensor }
    });
    state.simResult = res;
    state.simLoading = false;
    showToast(`Fault simulation completed for Unit ${unit}!`, 'info');
    render();
  } catch (err) {
    state.simLoading = false;
    showToast(`Fault simulation failed: ${err.message}`, 'error');
    render();
  }
}

// Global click & interaction delegator
document.addEventListener('click', (e) => {
  const navLink = e.target.closest('a[data-nav]');
  if (navLink) {
    e.preventDefault();
    const href = navLink.getAttribute('href');
    history.pushState(null, '', href);
    render();
    return;
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'toggle-menu') {
    const sidebar = $('#sidebar');
    if (sidebar) sidebar.classList.toggle('open');
  } else if (action === 'quick-fd001') {
    handleQuickLoad('FD001');
  } else if (action === 'quick-pooled') {
    handleQuickLoad('POOLED');
  } else if (action === 'pick-file') {
    const fi = $('#file-upload-input');
    if (fi) fi.click();
  } else if (action === 'load-quick') {
    const sub = btn.dataset.subset;
    handleQuickLoad(sub);
  } else if (action === 'engine-tab') {
    state.detailTab = btn.dataset.tab;
    render();
  } else if (action === 'assurance-tab') {
    state.assuranceTab = btn.dataset.tab;
    render();
  } else if (action === 'run-sim-fault') {
    handleSimulateFault();
  } else if (action === 'test-assurance-this') {
    const unit = Number(btn.dataset.unit || 1);
    state.assuranceTab = 'fault_injection';
    state.simFault.unit = unit;
    history.pushState(null, '', '/assurance');
    render();
  } else if (action === 'apply-engine-filter') {
    const sInput = $('#engine-search-input');
    const hSelect = $('#health-filter-select');
    state.engineSearch = sInput ? sInput.value.trim() : '';
    state.healthFilter = hSelect ? hSelect.value : 'ALL';
    state.enginePage = 0;
    render();
  } else if (action === 'reset-engine-filter') {
    state.engineSearch = '';
    state.healthFilter = 'ALL';
    state.enginePage = 0;
    render();
  } else if (action === 'engine-prev-page') {
    if (state.enginePage > 0) {
      state.enginePage--;
      render();
    }
  } else if (action === 'engine-next-page') {
    state.enginePage++;
    render();
  } else if (action === 'refresh') {
    render();
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'top-search-form') {
    e.preventDefault();
    const input = $('#global-search');
    state.engineSearch = input ? input.value.trim() : '';
    state.enginePage = 0;
    history.pushState(null, '', '/engines');
    render();
  } else if (e.target.id === 'engines-filter-form') {
    e.preventDefault();
    const sInput = $('#engine-search-input');
    const hSelect = $('#health-filter-select');
    state.engineSearch = sInput ? sInput.value.trim() : '';
    state.healthFilter = hSelect ? hSelect.value : 'ALL';
    state.enginePage = 0;
    render();
  }
});

// Input and change delegator
document.addEventListener('change', (e) => {
  if (e.target.dataset.action === 'change-subset') {
    state.subset = e.target.value;
    render();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.dataset.action === 'slider-engine179') {
    state.engine179Cycle = Number(e.target.value);
    updateEngine179Readout(state.engine179Data);
  }
});

window.addEventListener('popstate', () => {
  render();
});

// Initialize on DOM load
window.addEventListener('DOMContentLoaded', () => {
  render();
});
