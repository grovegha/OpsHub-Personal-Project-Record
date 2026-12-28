/**
 * OpsHub Dashboard View (Interactive Bento Cards & Division Matrix)
 */

import {
  state,
  callbacks,
  esc,
  formatRp,
  ownerBadgeHtml,
  statusBadgeHtml,
  receiptUrl,
  renderProgressBarHtml,
  api,
  showToast,
} from './core.js?v=3.6.1';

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

export function renderDashboardView() {
  const k = state.kpis || {};
  const isSa = state.user.role === 'SUPERADMIN';

  let titleText = 'Dashboard';
  if (isSa) {
    if (Number(state.targetUserId) === 0) {
      titleText = 'Dashboard Konsolidasi Divisi';
    } else {
      const m = state.members.find((x) => Number(x.id) === Number(state.targetUserId));
      titleText = m ? `Dashboard — ${m.display_name}` : 'Dashboard Anggota';
    }
  }
  document.getElementById('dash-title').textContent = titleText;
  document.getElementById('dash-kicker').textContent = formatReadableToday(state.today);

  document.getElementById('kpi-today-logs').textContent = k.today_logs ?? 0;
  document.getElementById('kpi-month-logs').textContent = `${k.month_logs ?? 0} log bulan ini`;
  document.getElementById('kpi-active-parents').textContent = k.active_parents ?? 0;
  document.getElementById('kpi-completed-parents').textContent = `${k.completed_parents ?? 0} selesai`;

  const unpaidVal = Number(k.unpaid_reimburse_total || 0);
  const unpaidEl = document.getElementById('kpi-unpaid-reimburse');
  unpaidEl.textContent = formatRp(unpaidVal);
  unpaidEl.classList.toggle('is-alert', unpaidVal > 0);
  document.getElementById('kpi-unpaid-count').textContent = `${k.unpaid_reimburse_count ?? 0} item belum cair`;

  document.getElementById('kpi-advance-net').textContent = formatRp(k.advance_net_balance || 0);
  document.getElementById('kpi-advance-flow').textContent =
    `Masuk ${formatRp(k.advance_in_total || 0)} · Pakai ${formatRp(k.advance_out_total || 0)}`;
  document.getElementById('kpi-due-plans').textContent = k.due_plans_count ?? 0;

  // 1. Superadmin Division Matrix
  if (isSa) {
    const matrixWrap = document.getElementById('dash-division-matrix-table');
    const matrix = state.dashboard.member_matrix || [];
    if (!matrix.length) {
      matrixWrap.innerHTML = `<div class="empty-state">Belum ada akun anggota divisi terdaftar. Tambahkan melalui menu Settings.</div>`;
    } else {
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
                    <td class="text-right" style="font-weight:700;color:${m.unpaid_reimburse > 0 ? 'var(--swiss-red)' : 'var(--text)'};">
                      ${formatRp(m.unpaid_reimburse)}
                    </td>
                    <td class="text-right">
                      <button type="button" class="btn btn-sm ${Number(state.targetUserId) === Number(m.user_id) ? 'btn-primary' : 'btn-outline'}" onclick="filterSuperadminMember(${m.user_id})">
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
  }

  // 2. Active Projects Progress (Clickable Timeline + Quick Log)
  const projWrap = document.getElementById('dash-active-projects');
  const activeParents = state.parents.filter((p) => p.status === 'ACTIVE').slice(0, 6);
  if (!activeParents.length) {
    projWrap.innerHTML = `<div class="empty-state">Belum ada proyek atau rutinitas aktif.</div>`;
  } else {
    projWrap.innerHTML = activeParents
      .map(
        (p) => `
        <div class="feed-item feed-item-interactive" data-open-parent-id="${p.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:${p.tracking_mode === 'ROUTINE' ? '0' : '8px'};flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap;">
              ${ownerBadgeHtml(p.owner_name)}
              <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
              <span style="font-size:13.5px;font-weight:500;color:var(--text);">${esc(p.title)}</span>
              <span class="badge badge-role">${esc(p.role_tag)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <span class="mono-num" style="font-size:12px;font-weight:600;color:var(--text-muted);">
                ${p.tracking_mode === 'ROUTINE' ? `${p.log_count}x rutin` : `${p.progress_pct || 0}%`}
              </span>
              ${
                !state.readOnly
                  ? `<button type="button" class="btn btn-sm btn-secondary btn-pill" data-quick-log-parent="${p.id}" title="Catat pekerjaan untuk proyek ini">+ Log</button>`
                  : ''
              }
            </div>
          </div>
          ${p.tracking_mode === 'ROUTINE' ? '' : renderProgressBarHtml(p.progress_pct || 0, 6)}
        </div>
      `
      )
      .join('');
  }

  // 3. Due / Carryover Plans (with 1-click Reschedule +1 day)
  const plansWrap = document.getElementById('dash-due-plans');
  if (!state.duePlans.length) {
    plansWrap.innerHTML = `<div class="empty-state">Tidak ada rencana jatuh tempo hari ini.</div>`;
  } else {
    plansWrap.innerHTML = state.duePlans
      .slice(0, 6)
      .map(
        (pl) => `
        <div class="feed-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:500;color:var(--text);margin-bottom:4px;">${esc(pl.plan_text)}</div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--text-muted);">
              ${ownerBadgeHtml(pl.owner_name)}
              <span class="badge badge-entity" style="background:${esc(pl.entity_color)}">${esc(pl.entity_code)}</span>
              <span>${esc(pl.parent_title)}</span>
              <span class="mono-num" style="color:var(--text-light);">· ${esc(pl.target_date)}</span>
            </div>
          </div>
          ${
            !state.readOnly
              ? `<div style="display:flex;gap:6px;flex-shrink:0;">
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

  // 4. Recent Logs (Click to view date or duplicate to today)
  const logsWrap = document.getElementById('dash-recent-logs');
  const recentLogs = state.dashboard.recent_logs || [];
  if (!recentLogs.length) {
    logsWrap.innerHTML = `<div class="empty-state">Belum ada riwayat pekerjaan tercatat.</div>`;
  } else {
    logsWrap.innerHTML = recentLogs
      .slice(0, 6)
      .map(
        (lg) => `
        <div class="feed-item feed-item-interactive" data-open-log-date="${esc(lg.report_date)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;">
              ${ownerBadgeHtml(lg.owner_name)}
              <span class="badge badge-entity" style="background:${esc(lg.entity_color)}">${esc(lg.entity_code)}</span>
              <span style="font-size:13.5px;font-weight:500;color:var(--text);">${esc(lg.parent_title)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <span class="mono-num" style="font-size:11.5px;color:var(--text-light);">${esc(lg.report_date)} ${esc(lg.log_time)}</span>
              ${
                !state.readOnly
                  ? `<button type="button" class="btn btn-sm btn-secondary btn-pill" data-dup-recent-log="${lg.id}" title="Salin ke log baru hari ini">Ulangi</button>`
                  : ''
              }
            </div>
          </div>
          <div style="font-size:13px;color:var(--text-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
            ${esc(lg.work_description)}
          </div>
        </div>
      `
      )
      .join('');
  }

  // 5. Recent Cashflow
  const cashWrap = document.getElementById('dash-recent-cash');
  const recentCash = state.dashboard.recent_cash || [];
  if (!recentCash.length) {
    cashWrap.innerHTML = `<div class="empty-state">Belum ada transaksi kas tercatat.</div>`;
  } else {
    cashWrap.innerHTML = recentCash
      .slice(0, 6)
      .map(
        (ct) => `
        <div class="feed-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:500;color:var(--text);margin-bottom:4px;">
              ${esc(ct.item_label)}
              ${ct.receipt_key ? `<a href="${receiptUrl(ct.receipt_key)}" target="_blank" style="margin-left:6px;font-size:12px;color:var(--text-muted);text-decoration:underline;text-underline-offset:2px;">Nota</a>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${ownerBadgeHtml(ct.owner_name)}
              <span class="badge badge-entity" style="background:${esc(ct.entity_color)}">${esc(ct.entity_code)}</span>
              ${statusBadgeHtml(ct.reimburse_status, ct.tx_type)}
              <span class="mono-num" style="font-size:11.5px;color:var(--text-light);">${esc(ct.tx_date)}</span>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div class="mono-num" style="font-weight:600;font-size:13.5px;color:var(--text);">${formatRp(ct.amount_total)}</div>
            ${ct.outstanding > 0 ? `<div class="mono-num" style="font-size:11.5px;color:var(--danger);font-weight:500;">Sisa ${formatRp(ct.outstanding)}</div>` : ''}
          </div>
        </div>
      `
      )
      .join('');
  }
}

export function bindDashboardEvents() {
  document.getElementById('dash-active-projects')?.addEventListener('click', (e) => {
    const quickBtn = e.target.closest('[data-quick-log-parent]');
    if (quickBtn) {
      e.stopPropagation();
      callbacks.quickLogForParent(Number(quickBtn.dataset.quickLogParent));
      return;
    }
    const card = e.target.closest('[data-open-parent-id]');
    if (card) {
      callbacks.openLogSearch({ parentId: Number(card.dataset.openParentId) });
    }
  });

  document.getElementById('dash-recent-logs')?.addEventListener('click', (e) => {
    const dupBtn = e.target.closest('[data-dup-recent-log]');
    if (dupBtn) {
      e.stopPropagation();
      const lg = (state.dashboard.recent_logs || []).find((x) => Number(x.id) === Number(dupBtn.dataset.dupRecentLog));
      if (lg) callbacks.duplicateWorkLog(lg);
      return;
    }
    const item = e.target.closest('[data-open-log-date]');
    if (item) {
      callbacks.switchView('daily', item.dataset.openLogDate);
    }
  });

  document.getElementById('dash-due-plans')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-dash-reschedule]');
    if (!btn) return;
    const planId = Number(btn.dataset.dashReschedule);
    btn.disabled = true;
    try {
      const res = await api('/plans/reschedule', { method: 'POST', body: { id: planId, days: 1 } });
      showToast(`Rencana digeser ke ${res.target_date}.`);
      await callbacks.refreshBootstrap();
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
    }
  });
}
