/**
 * OpsHub Modular Bento Dashboard
 * - Calm 3-row shadcn Bento layout (4 KPI + 7-Day Activity Chart + Weekly Calendar + Progress Ring + Tabbed Workspace Feed)
 * - Full iOS/workspace-lanes-style Widget Arrangement: pointer drag-to-reorder, curved corner drag-to-resize,
 *   S/M/L/W size presets, hide/show widgets, 60fps FLIP animations, and per-user localStorage persistence.
 */

import {
  state,
  callbacks,
  esc,
  formatRp,
  addDays,
  ownerBadgeHtml,
  statusBadgeHtml,
  receiptUrl,
  renderProgressBarHtml,
  api,
  showToast,
} from './core.js?v=3.6.2';

const DAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_LONG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const SIZE_PRESETS = [
  { label: 'S', col: 1, row: 1, tip: 'Kecil (1×1)' },
  { label: 'M', col: 2, row: 1, tip: 'Lebar (2×1)' },
  { label: 'L', col: 2, row: 2, tip: 'Besar (2×2)' },
  { label: 'W', col: 4, row: 2, tip: 'Penuh (4×2)' },
];

const WIDGET_META = {
  'kpi-logs': { label: 'Log Hari Ini', hero: true },
  'kpi-projects': { label: 'Proyek Aktif' },
  'kpi-reimburse': { label: 'Piutang Reimburse' },
  'kpi-advance': { label: 'Saldo Uang Muka' },
  'widget-chart': { label: 'Aktivitas 7 Hari' },
  'widget-calendar': { label: 'Kalender Pekan' },
  'widget-progress': { label: 'Progres Proyek' },
  'widget-feed': { label: 'Ringkasan Kerja' },
  'widget-plans': { label: 'Tindak Lanjut (Terpisah)' },
  'widget-projects': { label: 'Proyek Aktif (Terpisah)' },
  'widget-cash': { label: 'Mutasi Kas (Terpisah)' },
};

const DEFAULT_TILES = [
  { id: 'kpi-logs', colSpan: 1, rowSpan: 1, hidden: false },
  { id: 'kpi-projects', colSpan: 1, rowSpan: 1, hidden: false },
  { id: 'kpi-reimburse', colSpan: 1, rowSpan: 1, hidden: false },
  { id: 'kpi-advance', colSpan: 1, rowSpan: 1, hidden: false },
  { id: 'widget-chart', colSpan: 2, rowSpan: 2, hidden: false },
  { id: 'widget-calendar', colSpan: 2, rowSpan: 1, hidden: false },
  { id: 'widget-progress', colSpan: 2, rowSpan: 1, hidden: false },
  { id: 'widget-feed', colSpan: 4, rowSpan: 2, hidden: false },
  { id: 'widget-plans', colSpan: 2, rowSpan: 2, hidden: true },
  { id: 'widget-projects', colSpan: 2, rowSpan: 2, hidden: true },
  { id: 'widget-cash', colSpan: 2, rowSpan: 2, hidden: true },
];

const ICON_ARROW_UP_RIGHT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>';
const ICON_TREND =
  '<svg class="kpi-trend-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>';
const ICON_CHEV_LEFT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
const ICON_CHEV_RIGHT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
const ICON_GRIP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/></svg>';
const ICON_EYE_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
const ICON_PLUS =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';

let editLayout = false;
let calendarOffsetDays = 0;
let activeFeedTab = null; // null -> auto ('plans' if due plans exist else 'projects')
let loadedLayoutUserId = null;
let tilesState = cloneDefaultTiles();
let activeDragState = null;
let activeResizeId = null;

function cloneDefaultTiles() {
  return DEFAULT_TILES.map((t) => ({ ...t }));
}

function clampCol(n) {
  const v = Math.round(Number(n) || 1);
  return Math.min(4, Math.max(1, v));
}

function clampRow(n) {
  const v = Math.round(Number(n) || 1);
  return Math.min(3, Math.max(1, v));
}

function layoutStorageKey() {
  return `opshub:bento-layout:v1:${state.user.id || 'anon'}`;
}

function ensureTilesLoaded() {
  const uid = state.user.id || 'anon';
  if (loadedLayoutUserId === uid) return;
  loadedLayoutUserId = uid;

  try {
    const raw = localStorage.getItem(layoutStorageKey());
    if (!raw) {
      tilesState = cloneDefaultTiles();
      return;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      tilesState = cloneDefaultTiles();
      return;
    }
    const seen = new Set();
    const cleaned = [];
    for (const item of parsed) {
      if (!item || typeof item.id !== 'string' || !WIDGET_META[item.id] || seen.has(item.id)) continue;
      seen.add(item.id);
      cleaned.push({
        id: item.id,
        colSpan: clampCol(item.colSpan),
        rowSpan: clampRow(item.rowSpan),
        hidden: Boolean(item.hidden),
      });
    }
    for (const def of DEFAULT_TILES) {
      if (!seen.has(def.id)) cleaned.push({ ...def });
    }
    tilesState = cleaned;
  } catch {
    tilesState = cloneDefaultTiles();
  }
}

function persistTiles() {
  try {
    localStorage.setItem(layoutStorageKey(), JSON.stringify(tilesState));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

function formatReadableToday(isoDate) {
  if (!isoDate) return '';
  try {
    return new Date(`${isoDate}T00:00:00`).toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

function parseIsoParts(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

// =========================================================================
// 60FPS FLIP ANIMATOR (HARDWARE-ACCELERATED GRID TRANSITIONS)
// =========================================================================
function snapshotFlip(gridEl) {
  const map = new Map();
  if (!gridEl) return map;
  gridEl.querySelectorAll('[data-bento-id]').forEach((el) => {
    const r = el.getBoundingClientRect();
    map.set(el.dataset.bentoId, { left: r.left, top: r.top, width: r.width, height: r.height });
  });
  return map;
}

function playFlip(gridEl, prevRects, skipId = null) {
  if (!gridEl || !prevRects || !prevRects.size) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  gridEl.querySelectorAll('[data-bento-id]').forEach((el) => {
    const id = el.dataset.bentoId;
    if (!id || id === skipId) return;
    const oldRect = prevRects.get(id);
    if (!oldRect) return;

    const newRect = el.getBoundingClientRect();
    const dx = oldRect.left - newRect.left;
    const dy = oldRect.top - newRect.top;
    const sx = newRect.width > 0 ? oldRect.width / newRect.width : 1;
    const sy = newRect.height > 0 ? oldRect.height / newRect.height : 1;

    const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
    const resized = Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01;
    if (!moved && !resized) return;

    el.getAnimations?.().forEach((anim) => anim.cancel());
    const fromTransform = resized
      ? `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`
      : `translate3d(${dx}px, ${dy}px, 0)`;

    el.animate(
      [
        { transform: fromTransform, transformOrigin: 'top left' },
        { transform: 'translate3d(0, 0, 0) scale(1, 1)', transformOrigin: 'top left' },
      ],
      { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  });
}

// =========================================================================
// SHARED CLEAN FEED ROW RENDERERS (MINIMAL, ZERO NESTED CLUTTER)
// =========================================================================
function entityDotHtml(color, code) {
  return `<span class="entity-dot-tag"><span class="entity-dot" style="background:${esc(color || '#18181b')}"></span>${esc(code)}</span>`;
}

function renderDuePlansRows(limit = 6) {
  if (!state.duePlans.length) {
    return `<div class="bento-empty">Semua rencana terjadwal sudah beres.</div>`;
  }
  return state.duePlans
    .slice(0, limit)
    .map(
      (pl) => `
      <div class="bento-row">
        <div class="bento-row-main">
          <div class="bento-row-title">${esc(pl.plan_text)}</div>
          <div class="bento-row-sub">
            ${ownerBadgeHtml(pl.owner_name)}
            ${entityDotHtml(pl.entity_color, pl.entity_code)}
            <span class="bento-truncate">${esc(pl.parent_title)}</span>
            <span class="mono-num bento-muted-sep">· ${esc(pl.target_date)}</span>
          </div>
        </div>
        ${
          !state.readOnly
            ? `<div class="bento-row-actions">
                <button type="button" class="btn btn-sm btn-primary btn-pill" onclick="jumpAndExecutePlan(${pl.id})">Catat</button>
                <button type="button" class="btn btn-sm btn-outline btn-pill" data-dash-reschedule="${pl.id}">+1 Hr</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

function renderActiveProjectsRows(limit = 6) {
  const activeParents = state.parents.filter((p) => p.status === 'ACTIVE').slice(0, limit);
  if (!activeParents.length) {
    return `<div class="bento-empty">Belum ada proyek atau rutinitas aktif.</div>`;
  }
  return activeParents
    .map(
      (p) => `
      <div class="bento-row bento-row-clickable" data-open-parent-id="${p.id}">
        <div class="bento-row-main">
          <div class="bento-row-top">
            <span class="bento-row-title">${esc(p.title)}</span>
            <span class="mono-num bento-pct-label">${p.tracking_mode === 'ROUTINE' ? `${p.log_count}x rutin` : `${p.progress_pct || 0}%`}</span>
          </div>
          <div class="bento-row-sub">
            ${ownerBadgeHtml(p.owner_name)}
            ${entityDotHtml(p.entity_color, p.entity_code)}
            <span>${esc(p.role_tag)}</span>
          </div>
          ${p.tracking_mode === 'ROUTINE' ? '' : `<div class="bento-row-prog">${renderProgressBarHtml(p.progress_pct || 0, 5)}</div>`}
        </div>
        ${
          !state.readOnly
            ? `<div class="bento-row-actions">
                <button type="button" class="btn btn-sm btn-secondary btn-pill" data-quick-log-parent="${p.id}" title="Catat pekerjaan">+ Log</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

function renderRecentLogsRows(limit = 6) {
  const recentLogs = state.dashboard.recent_logs || [];
  if (!recentLogs.length) {
    return `<div class="bento-empty">Belum ada aktivitas pekerjaan tercatat.</div>`;
  }
  return recentLogs
    .slice(0, limit)
    .map(
      (lg) => `
      <div class="bento-row bento-row-clickable" data-open-log-date="${esc(lg.report_date)}">
        <div class="bento-row-main">
          <div class="bento-row-title bento-clamp-1">${esc(lg.work_description)}</div>
          <div class="bento-row-sub">
            ${ownerBadgeHtml(lg.owner_name)}
            ${entityDotHtml(lg.entity_color, lg.entity_code)}
            <span class="bento-truncate">${esc(lg.parent_title)}</span>
            <span class="mono-num bento-muted-sep">· ${esc(lg.report_date)} ${esc(lg.log_time)}</span>
          </div>
        </div>
        ${
          !state.readOnly
            ? `<div class="bento-row-actions">
                <button type="button" class="btn btn-sm btn-secondary btn-pill" data-dup-recent-log="${lg.id}" title="Salin ke log hari ini">Ulangi</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

function renderRecentCashRows(limit = 6) {
  const recentCash = state.dashboard.recent_cash || [];
  if (!recentCash.length) {
    return `<div class="bento-empty">Belum ada mutasi kas tercatat.</div>`;
  }
  return recentCash
    .slice(0, limit)
    .map(
      (ct) => `
      <div class="bento-row">
        <div class="bento-row-main">
          <div class="bento-row-title">
            ${esc(ct.item_label)}
            ${ct.receipt_key ? `<a href="${receiptUrl(ct.receipt_key)}" target="_blank" class="bento-inline-link">Nota</a>` : ''}
          </div>
          <div class="bento-row-sub">
            ${ownerBadgeHtml(ct.owner_name)}
            ${entityDotHtml(ct.entity_color, ct.entity_code)}
            ${statusBadgeHtml(ct.reimburse_status, ct.tx_type)}
            <span class="mono-num bento-muted-sep">· ${esc(ct.tx_date)}</span>
          </div>
        </div>
        <div class="bento-row-amount">
          <div class="mono-num bento-amt-val">${formatRp(ct.amount_total)}</div>
          ${ct.outstanding > 0 ? `<div class="mono-num bento-amt-due">Sisa ${formatRp(ct.outstanding)}</div>` : ''}
        </div>
      </div>
    `
    )
    .join('');
}

// =========================================================================
// INDIVIDUAL BENTO TILE CONTENT RENDERERS
// =========================================================================
function renderTileBody(tile) {
  const k = state.kpis || {};
  const isLarge = tile.colSpan >= 2 || tile.rowSpan >= 2;
  const isTall = tile.rowSpan >= 2;

  if (tile.id === 'kpi-logs') {
    return `
      <div class="bento-kpi-pad">
        <div class="kpi-label">Log Hari Ini</div>
        <div class="kpi-val ${isLarge ? 'is-lg' : ''}">${k.today_logs ?? 0}</div>
        <div class="kpi-sub">
          ${ICON_TREND}
          <span>${k.month_logs ?? 0} log bulan ini</span>
        </div>
      </div>
    `;
  }

  if (tile.id === 'kpi-projects') {
    return `
      <div class="bento-kpi-pad">
        <div class="kpi-label">Proyek Aktif</div>
        <div class="kpi-val ${isLarge ? 'is-lg' : ''}">${k.active_parents ?? 0}</div>
        <div class="kpi-sub">${k.completed_parents ?? 0} selesai</div>
      </div>
    `;
  }

  if (tile.id === 'kpi-reimburse') {
    const unpaidVal = Number(k.unpaid_reimburse_total || 0);
    return `
      <div class="bento-kpi-pad">
        <div class="kpi-label">Piutang Reimburse</div>
        <div class="kpi-val ${isLarge ? 'is-lg' : ''} ${unpaidVal > 0 ? 'is-alert' : ''}">${formatRp(unpaidVal)}</div>
        <div class="kpi-sub">${k.unpaid_reimburse_count ?? 0} item belum cair</div>
      </div>
    `;
  }

  if (tile.id === 'kpi-advance') {
    return `
      <div class="bento-kpi-pad">
        <div class="kpi-label">Saldo Uang Muka</div>
        <div class="kpi-val ${isLarge ? 'is-lg' : ''}">${formatRp(k.advance_net_balance || 0)}</div>
        <div class="kpi-sub">Masuk ${formatRp(k.advance_in_total || 0)} · Pakai ${formatRp(k.advance_out_total || 0)}</div>
      </div>
    `;
  }

  // 7-Day Monochrome Pill Bar Chart (identical to shadcn / workspace-lanes visual rhythm)
  if (tile.id === 'widget-chart') {
    const series = (state.dashboard.activity_7d || []).length
      ? state.dashboard.activity_7d
      : Array.from({ length: 7 }, (_, i) => ({ date: addDays(state.today, i - 6), count: 0 }));
    const maxVal = Math.max(2, ...series.map((s) => Number(s.count || 0)));
    const totalWeek = series.reduce((acc, s) => acc + Number(s.count || 0), 0);

    return `
      <div class="bento-card-pad">
        <div class="bento-head">
          <div>
            <div class="bento-title">Aktivitas 7 Hari</div>
            ${isTall ? `<div class="bento-subtitle">${totalWeek} log tercatat pekan ini</div>` : ''}
          </div>
          <button type="button" class="card-action-icon" data-nav-view="daily" title="Buka Daily Report" aria-label="Buka Daily Report">
            ${ICON_ARROW_UP_RIGHT}
          </button>
        </div>

        <div class="bento-chart-body">
          ${
            isTall
              ? `<div class="bento-chart-yaxis mono-num">
                  <span>${maxVal}</span>
                  <span>${Math.round(maxVal / 2)}</span>
                  <span>0</span>
                </div>`
              : ''
          }
          <div class="bento-chart-bars">
            ${series
              .map((pt) => {
                const dt = parseIsoParts(pt.date);
                const dayLabel = DAY_SHORT[dt.getDay()];
                const isToday = pt.date === state.today;
                const count = Number(pt.count || 0);
                const pct = count > 0 ? Math.max(16, Math.round((count / maxVal) * 100)) : 0;
                return `
                  <button type="button" class="bento-bar-col" data-open-log-date="${esc(pt.date)}" title="${esc(pt.date)}: ${count} log">
                    <div class="bento-bar-track">
                      ${
                        count > 0
                          ? `<div class="bento-bar-pill ${isToday ? 'is-today' : ''}" style="height:${pct}%;">
                              ${isTall ? `<span class="bento-bar-val mono-num">${count}</span>` : ''}
                            </div>`
                          : `<div class="bento-bar-zero"></div>`
                      }
                    </div>
                    <span class="bento-bar-lbl ${isToday ? 'is-today' : ''}">${dayLabel}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  // Interactive Weekly Calendar Strip
  if (tile.id === 'widget-calendar') {
    const anchorIso = addDays(state.today, calendarOffsetDays);
    const anchorDate = parseIsoParts(anchorIso);
    const monthHeader = `${MONTH_LONG[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;
    const showCount = tile.colSpan >= 3 ? 7 : 5;
    const half = Math.floor(showCount / 2);
    const actMap = state.dashboard.activity_by_date || {};

    const days = Array.from({ length: showCount }, (_, idx) => {
      const iso = addDays(anchorIso, idx - half);
      const dt = parseIsoParts(iso);
      return {
        iso,
        dayNum: dt.getDate(),
        dayName: DAY_SHORT[dt.getDay()],
        isToday: iso === state.today,
        count: Number(actMap[iso] || 0),
      };
    });

    return `
      <div class="bento-card-pad bento-cal-pad">
        <div class="bento-cal-head">
          <button type="button" class="bento-cal-arrow" data-cal-shift="-${showCount}" aria-label="Pekan sebelumnya">${ICON_CHEV_LEFT}</button>
          <button type="button" class="bento-cal-month" data-cal-shift="0" title="Kembali ke hari ini">${esc(monthHeader)}</button>
          <button type="button" class="bento-cal-arrow" data-cal-shift="${showCount}" aria-label="Pekan berikutnya">${ICON_CHEV_RIGHT}</button>
        </div>
        <div class="bento-week-strip" style="grid-template-columns:repeat(${showCount}, minmax(0, 1fr));">
          ${days
            .map(
              (d) => `
              <button type="button" class="bento-week-day ${d.isToday ? 'is-active' : ''}" data-open-log-date="${esc(d.iso)}" title="${esc(d.iso)}${d.count ? ` · ${d.count} log` : ''}">
                <span class="bento-week-dow">${d.dayName}</span>
                <span class="bento-week-num mono-num">${d.dayNum}</span>
                <span class="bento-week-dot ${d.count > 0 ? 'has-logs' : ''}"></span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  // Circular SVG Progress Ring Card
  if (tile.id === 'widget-progress') {
    const pct = Math.min(100, Math.max(0, Number(k.avg_project_progress ?? 0)));
    const projCnt = Number(k.active_project_count ?? 0);
    const dueCnt = Number(k.due_plans_count ?? 0);
    const radius = 24;
    const circ = 2 * Math.PI * radius;
    const offset = circ * (1 - pct / 100);

    return `
      <div class="bento-card-pad bento-prog-card">
        <div class="bento-prog-info">
          <div class="bento-title">Progres Proyek</div>
          <div class="kpi-sub">
            ${ICON_TREND}
            <span>${projCnt} proyek aktif${dueCnt > 0 ? ` · ${dueCnt} tindak lanjut` : ''}</span>
          </div>
        </div>
        <div class="bento-ring-wrap" aria-label="Rata-rata progres proyek ${pct}%">
          <svg class="bento-ring-svg" viewBox="0 0 60 60">
            <circle class="bento-ring-track" cx="30" cy="30" r="${radius}" />
            <circle class="bento-ring-fill" cx="30" cy="30" r="${radius}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />
          </svg>
          <span class="bento-ring-text mono-num">${pct}%</span>
        </div>
      </div>
    `;
  }

  // Unified Tabbed Workspace Feed (Replaces 4 stacked boxes!)
  if (tile.id === 'widget-feed') {
    const dueCount = state.duePlans.length;
    const activeProjCount = state.parents.filter((p) => p.status === 'ACTIVE').length;
    const currentTab = activeFeedTab || (dueCount > 0 ? 'plans' : 'projects');
    const navMap = { plans: 'daily', projects: 'configuration', logs: 'daily', cash: 'cashflow' };
    const limit = tile.rowSpan >= 3 ? 10 : 6;

    let bodyHtml = '';
    if (currentTab === 'plans') bodyHtml = renderDuePlansRows(limit);
    else if (currentTab === 'projects') bodyHtml = renderActiveProjectsRows(limit);
    else if (currentTab === 'logs') bodyHtml = renderRecentLogsRows(limit);
    else bodyHtml = renderRecentCashRows(limit);

    return `
      <div class="bento-card-pad bento-feed-pad">
        <div class="bento-head bento-feed-head">
          <div class="bento-feed-tabs" role="tablist" aria-label="Ringkasan kerja">
            <button type="button" role="tab" aria-selected="${currentTab === 'plans'}" class="bento-tab-pill ${currentTab === 'plans' ? 'is-active' : ''}" data-feed-tab="plans">
              Tindak Lanjut ${dueCount > 0 ? `<span class="bento-tab-cnt">${dueCount}</span>` : ''}
            </button>
            <button type="button" role="tab" aria-selected="${currentTab === 'projects'}" class="bento-tab-pill ${currentTab === 'projects' ? 'is-active' : ''}" data-feed-tab="projects">
              Proyek ${activeProjCount > 0 ? `<span class="bento-tab-cnt">${activeProjCount}</span>` : ''}
            </button>
            <button type="button" role="tab" aria-selected="${currentTab === 'logs'}" class="bento-tab-pill ${currentTab === 'logs' ? 'is-active' : ''}" data-feed-tab="logs">
              Aktivitas
            </button>
            <button type="button" role="tab" aria-selected="${currentTab === 'cash'}" class="bento-tab-pill ${currentTab === 'cash' ? 'is-active' : ''}" data-feed-tab="cash">
              Mutasi Kas
            </button>
          </div>
          <button type="button" class="card-action-icon" data-nav-view="${navMap[currentTab]}" title="Lihat selengkapnya" aria-label="Lihat selengkapnya">
            ${ICON_ARROW_UP_RIGHT}
          </button>
        </div>
        <div class="bento-scroll-list">${bodyHtml}</div>
      </div>
    `;
  }

  // Optional Standalone Tiles (Hidden by default; user can add via Edit Layout)
  if (tile.id === 'widget-plans') {
    return `
      <div class="bento-card-pad bento-feed-pad">
        <div class="bento-head">
          <div class="bento-title">Tindak Lanjut <span class="title-count-pill">${state.duePlans.length}</span></div>
          <button type="button" class="card-action-icon" data-nav-view="daily" title="Buka Daily Report" aria-label="Buka Daily Report">${ICON_ARROW_UP_RIGHT}</button>
        </div>
        <div class="bento-scroll-list">${renderDuePlansRows(tile.rowSpan >= 3 ? 10 : 6)}</div>
      </div>
    `;
  }

  if (tile.id === 'widget-projects') {
    return `
      <div class="bento-card-pad bento-feed-pad">
        <div class="bento-head">
          <div class="bento-title">Progres Proyek Aktif</div>
          <button type="button" class="card-action-icon" data-nav-view="configuration" title="Kelola Proyek" aria-label="Kelola Proyek">${ICON_ARROW_UP_RIGHT}</button>
        </div>
        <div class="bento-scroll-list">${renderActiveProjectsRows(tile.rowSpan >= 3 ? 10 : 6)}</div>
      </div>
    `;
  }

  if (tile.id === 'widget-cash') {
    return `
      <div class="bento-card-pad bento-feed-pad">
        <div class="bento-head">
          <div class="bento-title">Mutasi Kas Terbaru</div>
          <button type="button" class="card-action-icon" data-nav-view="cashflow" title="Buka Buku Kas" aria-label="Buka Buku Kas">${ICON_ARROW_UP_RIGHT}</button>
        </div>
        <div class="bento-scroll-list">${renderRecentCashRows(tile.rowSpan >= 3 ? 10 : 6)}</div>
      </div>
    `;
  }

  return '';
}

function renderTileChrome(tile) {
  const meta = WIDGET_META[tile.id] || { label: tile.id };
  const isHero = Boolean(meta.hero);
  const mdSpan = Math.min(tile.colSpan, 2);

  const editControlsHtml = editLayout
    ? `
      <div class="bento-tile-bar ${isHero ? 'is-hero' : ''}">
        <div class="bento-tile-grip">
          ${ICON_GRIP}
          <span class="mono-num">${tile.colSpan}×${tile.rowSpan}</span>
        </div>
        <div class="bento-tile-btns">
          ${SIZE_PRESETS.map(
            (p) => `
            <button type="button" class="bento-size-pill ${tile.colSpan === p.col && tile.rowSpan === p.row ? 'is-current' : ''}" data-preset-id="${esc(tile.id)}" data-col="${p.col}" data-row="${p.row}" title="${esc(p.tip)}">${p.label}</button>
          `
          ).join('')}
          <button type="button" class="bento-hide-btn" data-hide-tile="${esc(tile.id)}" title="Sembunyikan kartu" aria-label="Sembunyikan ${esc(meta.label)}">${ICON_EYE_OFF}</button>
        </div>
      </div>
      <button type="button" class="bento-resize-handle" data-resize-tile="${esc(tile.id)}" title="Tarik untuk ubah ukuran (${tile.colSpan}×${tile.rowSpan})" aria-label="Ubah ukuran ${esc(meta.label)}">
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
          <path d="M14.5 6.5V10.5C14.5 12.7091 12.7091 14.5 10.5 14.5H6.5" />
        </svg>
      </button>
    `
    : '';

  return `
    <div
      class="bento-tile ${isHero ? 'is-hero' : ''} ${editLayout ? 'is-editing' : ''}"
      data-bento-id="${esc(tile.id)}"
      style="--cs-lg:${tile.colSpan};--cs-md:${mdSpan};--rs:${tile.rowSpan};"
    >
      <div class="bento-tile-inner ${editLayout ? 'is-editing' : ''}">
        ${renderTileBody(tile)}
      </div>
      ${editControlsHtml}
    </div>
  `;
}

// =========================================================================
// MAIN DASHBOARD RENDERER
// =========================================================================
function renderEditBarUi() {
  const bar = document.getElementById('dash-edit-bar');
  const toggleBtn = document.getElementById('btn-dash-edit-layout');
  const hiddenWrap = document.getElementById('dash-hidden-tiles');

  if (toggleBtn) {
    toggleBtn.classList.toggle('is-active', editLayout);
    toggleBtn.setAttribute('aria-pressed', editLayout ? 'true' : 'false');
    toggleBtn.title = editLayout ? 'Selesai atur layout' : 'Atur posisi & ukuran widget';
  }
  if (!bar || !hiddenWrap) return;

  bar.classList.toggle('hidden', !editLayout);
  if (!editLayout) return;

  const hiddenTiles = tilesState.filter((t) => t.hidden);
  if (!hiddenTiles.length) {
    hiddenWrap.innerHTML = '';
    return;
  }
  hiddenWrap.innerHTML = hiddenTiles
    .map((t) => {
      const label = WIDGET_META[t.id]?.label || t.id;
      return `<button type="button" class="bento-show-pill" data-show-tile="${esc(t.id)}">${ICON_PLUS}<span>${esc(label)}</span></button>`;
    })
    .join('');
}

function renderSuperadminMatrix() {
  const isSa = state.user.role === 'SUPERADMIN';
  if (!isSa) return;
  const matrixWrap = document.getElementById('dash-division-matrix-table');
  if (!matrixWrap) return;

  const matrix = state.dashboard.member_matrix || [];
  if (!matrix.length) {
    matrixWrap.innerHTML = `<div class="empty-state">Belum ada akun anggota divisi terdaftar. Tambahkan melalui menu Settings.</div>`;
    return;
  }

  matrixWrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Anggota</th>
            <th class="text-right">Log Hari Ini</th>
            <th class="text-right">Log Bulan Ini</th>
            <th class="text-right">Proyek Aktif</th>
            <th class="text-right">Rata-rata Progres</th>
            <th class="text-right">Saldo Uang Muka</th>
            <th class="text-right">Piutang Reimburse</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${matrix
            .map(
              (m) => `
              <tr>
                <td>
                  <strong>${esc(m.display_name)}</strong>
                  <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);margin-left:4px;">@${esc(m.username)}</span>
                  ${!m.is_active ? `<span class="badge status-NON_REIMBURSE" style="margin-left:4px;">Nonaktif</span>` : ''}
                </td>
                <td class="text-right"><strong>${m.today_logs}</strong></td>
                <td class="text-right">${m.month_logs}</td>
                <td class="text-right">${m.active_parents}</td>
                <td class="text-right">${m.avg_project_progress !== null ? `${m.avg_project_progress}%` : '-'}</td>
                <td class="text-right">${formatRp(m.advance_net)}</td>
                <td class="text-right" style="font-weight:600;color:${m.unpaid_reimburse > 0 ? 'var(--danger)' : 'var(--text)'};">
                  ${formatRp(m.unpaid_reimburse)}
                </td>
                <td class="text-right">
                  <button type="button" class="btn btn-sm btn-pill ${Number(state.targetUserId) === Number(m.user_id) ? 'btn-primary' : 'btn-outline'}" onclick="filterSuperadminMember(${m.user_id})">
                    ${Number(state.targetUserId) === Number(m.user_id) ? 'Dipantau' : 'Pantau'}
                  </button>
                </td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderDashboardView({ animate = false, skipFlipId = null } = {}) {
  ensureTilesLoaded();
  const isSa = state.user.role === 'SUPERADMIN';

  let titleText = 'Dashboard';
  if (isSa) {
    if (Number(state.targetUserId) === 0) {
      titleText = 'Dashboard Divisi';
    } else {
      const m = state.members.find((x) => Number(x.id) === Number(state.targetUserId));
      titleText = m ? `Dashboard — ${m.display_name}` : 'Dashboard Anggota';
    }
  }
  const titleEl = document.getElementById('dash-title');
  const kickerEl = document.getElementById('dash-kicker');
  if (titleEl) titleEl.textContent = titleText;
  if (kickerEl) kickerEl.textContent = formatReadableToday(state.today);

  renderSuperadminMatrix();
  renderEditBarUi();

  const gridEl = document.getElementById('dash-bento-grid');
  if (!gridEl) return;

  const prevRects = animate ? snapshotFlip(gridEl) : null;
  const visibleTiles = tilesState.filter((t) => !t.hidden);

  if (!visibleTiles.length) {
    gridEl.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:36px;">Semua kartu disembunyikan. Klik <strong>Reset Default</strong> untuk mengembalikan widget.</div>`;
    return;
  }

  gridEl.innerHTML = visibleTiles.map(renderTileChrome).join('');

  if (prevRects) {
    playFlip(gridEl, prevRects, skipFlipId);
  }
}

// =========================================================================
// MUTATION HELPERS (RESIZE, HIDE, SHOW, REORDER, RESET)
// =========================================================================
function setTileSize(tileId, colSpan, rowSpan, { commit = true, skipFlipId = null } = {}) {
  const tile = tilesState.find((t) => t.id === tileId);
  if (!tile) return;
  const nextCol = clampCol(colSpan);
  const nextRow = clampRow(rowSpan);
  if (tile.colSpan === nextCol && tile.rowSpan === nextRow) return;
  tile.colSpan = nextCol;
  tile.rowSpan = nextRow;
  if (commit) persistTiles();
  renderDashboardView({ animate: true, skipFlipId });
}

function setTileHidden(tileId, hidden) {
  const tile = tilesState.find((t) => t.id === tileId);
  if (!tile) return;
  if (hidden) {
    const visibleCount = tilesState.filter((t) => !t.hidden).length;
    if (visibleCount <= 1) {
      showToast('Sisakan minimal satu widget di Dashboard.');
      return;
    }
  }
  tile.hidden = hidden;
  persistTiles();
  renderDashboardView({ animate: true });
}

function reorderTiles(sourceId, targetId) {
  if (sourceId === targetId) return false;
  const fromIdx = tilesState.findIndex((t) => t.id === sourceId);
  const toIdx = tilesState.findIndex((t) => t.id === targetId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return false;

  const gridEl = document.getElementById('dash-bento-grid');
  const prevRects = snapshotFlip(gridEl);

  const [moved] = tilesState.splice(fromIdx, 1);
  tilesState.splice(toIdx, 0, moved);

  // Reorder live DOM nodes without wiping active drag state
  if (gridEl) {
    const orderedIds = tilesState.filter((t) => !t.hidden).map((t) => t.id);
    for (const id of orderedIds) {
      const node = gridEl.querySelector(`[data-bento-id="${CSS.escape(id)}"]`);
      if (node) gridEl.appendChild(node);
    }
    playFlip(gridEl, prevRects, sourceId);
  }
  return true;
}

// =========================================================================
// CORNER DRAG-TO-RESIZE HANDLER (IOS 18 CURVED HANDLE + GHOST OUTLINE)
// =========================================================================
function startCornerResize(e, handleBtn, tileId) {
  const gridEl = document.getElementById('dash-bento-grid');
  const tileEl = handleBtn.closest('[data-bento-id]');
  const tile = tilesState.find((t) => t.id === tileId);
  if (!gridEl || !tileEl || !tile) return;

  e.preventDefault();
  e.stopPropagation();

  try { handleBtn.setPointerCapture(e.pointerId); } catch {}

  const startX = e.clientX;
  const startY = e.clientY;
  const startCol = tile.colSpan;
  const startRow = tile.rowSpan;
  let liveCol = startCol;
  let liveRow = startRow;

  const cardRect = tileEl.getBoundingClientRect();
  const startW = cardRect.width;
  const startH = cardRect.height;
  const gridRect = gridEl.getBoundingClientRect();
  const winW = window.innerWidth;
  const activeCols = winW >= 1024 ? 4 : winW >= 640 ? 2 : 1;
  const gap = 16;
  const colStep = Math.max(120, (gridRect.width + gap) / activeCols);
  const rowStep = 138 + gap;
  const maxW = gridRect.width;
  const maxH = 138 * 3 + gap * 2;

  activeResizeId = tileId;
  tileEl.classList.add('is-resizing');

  const ghost = document.createElement('div');
  ghost.className = 'bento-resize-ghost';
  ghost.style.width = `${startW}px`;
  ghost.style.height = `${startH}px`;
  tileEl.appendChild(ghost);

  const badge = document.createElement('div');
  badge.className = 'bento-resize-badge mono-num';
  badge.textContent = `${liveCol} × ${liveRow}`;
  tileEl.appendChild(badge);

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    const nextW = Math.min(maxW, Math.max(140, startW + dx));
    const nextH = Math.min(maxH, Math.max(110, startH + dy));
    ghost.style.width = `${nextW}px`;
    ghost.style.height = `${nextH}px`;

    const deltaCols = activeCols === 1 ? 0 : Math.round(dx / colStep);
    const deltaRows = Math.round(dy / rowStep);
    const nextCol = clampCol(startCol + deltaCols);
    const nextRow = clampRow(startRow + deltaRows);

    if (nextCol !== liveCol || nextRow !== liveRow) {
      liveCol = nextCol;
      liveRow = nextRow;
      badge.textContent = `${liveCol} × ${liveRow}`;

      const prevRects = snapshotFlip(gridEl);
      tile.colSpan = liveCol;
      tile.rowSpan = liveRow;
      tileEl.style.setProperty('--cs-lg', String(liveCol));
      tileEl.style.setProperty('--cs-md', String(Math.min(liveCol, 2)));
      tileEl.style.setProperty('--rs', String(liveRow));
      const gripSpan = tileEl.querySelector('.bento-tile-grip .mono-num');
      if (gripSpan) gripSpan.textContent = `${liveCol}×${liveRow}`;
      playFlip(gridEl, prevRects, tileId);
    }
  };

  const onUp = () => {
    try { handleBtn.releasePointerCapture(e.pointerId); } catch {}
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    activeResizeId = null;
    ghost.remove();
    badge.remove();
    tileEl.classList.remove('is-resizing');
    persistTiles();
    renderDashboardView({ animate: false });
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// =========================================================================
// SMOOTH POINTER DRAG-TO-REORDER HANDLER
// =========================================================================
function startTileDrag(e, tileEl, tileId) {
  if (activeResizeId || e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  const rect = tileEl.getBoundingClientRect();
  const offsetX = startX - rect.left;
  const offsetY = startY - rect.top;

  let started = false;
  let ghostEl = null;
  let changed = false;
  let lastSwap = { overId: '', ts: 0 };

  const onMove = (ev) => {
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
    if (!started) {
      if (dist < 6) return;
      started = true;
      activeDragState = { id: tileId };

      ghostEl = tileEl.cloneNode(true);
      ghostEl.classList.add('bento-drag-overlay');
      ghostEl.style.width = `${rect.width}px`;
      ghostEl.style.height = `${rect.height}px`;
      ghostEl.style.left = `${ev.clientX - offsetX}px`;
      ghostEl.style.top = `${ev.clientY - offsetY}px`;
      document.body.appendChild(ghostEl);
      tileEl.classList.add('is-dragging');
    }

    if (ghostEl) {
      ghostEl.style.left = `${ev.clientX - offsetX}px`;
      ghostEl.style.top = `${ev.clientY - offsetY}px`;
    }

    const els = document.elementsFromPoint(ev.clientX, ev.clientY);
    const overTile = els.find(
      (node) => node.classList?.contains('bento-tile') && !node.classList.contains('bento-drag-overlay')
    );
    const overId = overTile?.dataset?.bentoId;
    if (overId && overId !== tileId) {
      const now = Date.now();
      if (lastSwap.overId === overId && now - lastSwap.ts < 110) return;
      if (reorderTiles(tileId, overId)) {
        changed = true;
        lastSwap = { overId, ts: now };
      }
    }
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (ghostEl) ghostEl.remove();
    tileEl.classList.remove('is-dragging');
    activeDragState = null;
    if (changed) {
      persistTiles();
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// =========================================================================
// EVENT BINDINGS
// =========================================================================
export function bindDashboardEvents() {
  const toggleBtn = document.getElementById('btn-dash-edit-layout');
  const doneBtn = document.getElementById('btn-dash-done-layout');
  const resetBtn = document.getElementById('btn-dash-reset-layout');
  const editBar = document.getElementById('dash-edit-bar');
  const gridEl = document.getElementById('dash-bento-grid');

  toggleBtn?.addEventListener('click', () => {
    editLayout = !editLayout;
    renderDashboardView({ animate: false });
  });

  doneBtn?.addEventListener('click', () => {
    editLayout = false;
    renderDashboardView({ animate: false });
  });

  resetBtn?.addEventListener('click', () => {
    tilesState = cloneDefaultTiles();
    persistTiles();
    renderDashboardView({ animate: true });
    showToast('Susunan widget dikembalikan ke bawaan.');
  });

  editBar?.addEventListener('click', (e) => {
    const showBtn = e.target.closest('[data-show-tile]');
    if (showBtn) {
      setTileHidden(showBtn.dataset.showTile, false);
    }
  });

  // Pointer interactions for drag-to-reorder & corner resize in Edit Mode
  gridEl?.addEventListener('pointerdown', (e) => {
    if (!editLayout) return;
    const resizeBtn = e.target.closest('[data-resize-tile]');
    if (resizeBtn) {
      startCornerResize(e, resizeBtn, resizeBtn.dataset.resizeTile);
      return;
    }
    if (e.target.closest('.bento-tile-btns')) return;
    const tileEl = e.target.closest('[data-bento-id]');
    if (tileEl) {
      startTileDrag(e, tileEl, tileEl.dataset.bentoId);
    }
  });

  // Delegated click handlers for all Bento widgets & Edit controls
  gridEl?.addEventListener('click', async (e) => {
    const presetBtn = e.target.closest('[data-preset-id]');
    if (presetBtn) {
      e.stopPropagation();
      setTileSize(presetBtn.dataset.presetId, Number(presetBtn.dataset.col), Number(presetBtn.dataset.row));
      return;
    }

    const hideBtn = e.target.closest('[data-hide-tile]');
    if (hideBtn) {
      e.stopPropagation();
      setTileHidden(hideBtn.dataset.hideTile, true);
      return;
    }

    if (editLayout) return;

    const navBtn = e.target.closest('[data-nav-view]');
    if (navBtn) {
      e.stopPropagation();
      callbacks.switchView(navBtn.dataset.navView);
      return;
    }

    const tabBtn = e.target.closest('[data-feed-tab]');
    if (tabBtn) {
      e.stopPropagation();
      activeFeedTab = tabBtn.dataset.feedTab;
      renderDashboardView({ animate: false });
      return;
    }

    const calShiftBtn = e.target.closest('[data-cal-shift]');
    if (calShiftBtn) {
      e.stopPropagation();
      const shift = Number(calShiftBtn.dataset.calShift);
      calendarOffsetDays = shift === 0 ? 0 : calendarOffsetDays + shift;
      renderDashboardView({ animate: false });
      return;
    }

    const reschedBtn = e.target.closest('[data-dash-reschedule]');
    if (reschedBtn) {
      e.stopPropagation();
      const planId = Number(reschedBtn.dataset.dashReschedule);
      reschedBtn.disabled = true;
      try {
        const res = await api('/plans/reschedule', { method: 'POST', body: { id: planId, days: 1 } });
        showToast(`Rencana digeser ke ${res.target_date}.`);
        await callbacks.refreshBootstrap();
      } catch (err) {
        showToast(err.message);
        reschedBtn.disabled = false;
      }
      return;
    }

    const quickLogBtn = e.target.closest('[data-quick-log-parent]');
    if (quickLogBtn) {
      e.stopPropagation();
      callbacks.quickLogForParent(Number(quickLogBtn.dataset.quickLogParent));
      return;
    }

    const dupBtn = e.target.closest('[data-dup-recent-log]');
    if (dupBtn) {
      e.stopPropagation();
      const lg = (state.dashboard.recent_logs || []).find(
        (x) => Number(x.id) === Number(dupBtn.dataset.dupRecentLog)
      );
      if (lg) callbacks.duplicateWorkLog(lg);
      return;
    }

    const parentRow = e.target.closest('[data-open-parent-id]');
    if (parentRow) {
      callbacks.openLogSearch({ parentId: Number(parentRow.dataset.openParentId) });
      return;
    }

    const dateTarget = e.target.closest('[data-open-log-date]');
    if (dateTarget) {
      callbacks.switchView('daily', dateTarget.dataset.openLogDate);
    }
  });
}
