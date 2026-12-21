/**
 * OpsHub Report Archive (6 Presets + Custom Date Range, Copy WA Summary, CSV Export, AI Summary & A4 Print)
 */

import {
  state,
  esc,
  formatRp,
  showToast,
  withScopeParams,
  api,
  receiptUrl,
  statusBadgeHtml,
  renderProgressBarHtml,
  copyToClipboard,
} from './core.js?v=3.6.0';

let reportRequest = 0;
let printingReport = false;
let restoreOpenReportPrint;

function syncCustomRangeVisibility() {
  const isCustom = state.activePeriod === 'custom';
  document.getElementById('report-ref-date-wrap').classList.toggle('hidden', isCustom);
  document.getElementById('report-custom-start-wrap').classList.toggle('hidden', !isCustom);
  document.getElementById('report-custom-end-wrap').classList.toggle('hidden', !isCustom);
  const entWrap = document.getElementById('report-entity-filter-wrap');
  entWrap.classList.toggle('col-6', !isCustom);
  entWrap.classList.toggle('col-3', isCustom);

  if (isCustom) {
    const startInput = document.getElementById('report-custom-start');
    const endInput = document.getElementById('report-custom-end');
    if (!startInput.value) startInput.value = `${state.today.slice(0, 7)}-01`;
    if (!endInput.value) endInput.value = state.today;
  }
}

function currentReportQueryParams() {
  const params = {
    period_type: state.activePeriod,
    ref_date: document.getElementById('report-ref-date').value || state.today,
    entity_id: document.getElementById('report-entity-filter').value || '0',
  };
  if (state.activePeriod === 'custom') {
    params.start_date = document.getElementById('report-custom-start').value || state.today;
    params.end_date = document.getElementById('report-custom-end').value || params.start_date;
  }
  return withScopeParams(params);
}

function setReportActionButtonsDisabled(disabled) {
  for (const id of ['btn-print-report', 'btn-copy-report-text', 'btn-export-report-csv', 'btn-ai-report-summary']) {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = disabled;
  }
}

export async function loadPeriodReport() {
  restoreOpenReportPrint?.();
  clearReportPrintPrompt();
  syncCustomRangeVisibility();
  const request = ++reportRequest;
  const status = document.getElementById('report-status');
  setReportActionButtonsDisabled(true);
  status.textContent = 'Memuat laporan...';
  state.lastReportData = null;
  state.lastAiSummary = null;
  document.getElementById('report-ai-summary-card').classList.add('hidden');
  document.getElementById('report-ai-summary-card').innerHTML = '';
  document.getElementById('report-output-area').replaceChildren();

  try {
    const report = await api('/reports/period', {
      params: currentReportQueryParams(),
    });
    if (request !== reportRequest) return;
    state.lastReportData = report;
    renderPeriodReportDom();
    status.textContent = '';
    setReportActionButtonsDisabled(printingReport);
  } catch (err) {
    if (request === reportRequest) status.textContent = `Gagal memuat laporan: ${err.message}`;
  }
}

function startReportImages(appendix, loading) {
  const images = Array.from(appendix.querySelectorAll('img[data-src]'));
  for (const image of images) {
    image.loading = loading;
    if (image.complete && !image.naturalWidth) image.removeAttribute('src');
    if (!image.hasAttribute('src')) image.src = image.dataset.src;
  }
  return images;
}

function reportDocumentTitle(meta, claimOnly = false) {
  const label = (iso) => iso.split('-').reverse().join('-');
  let title = meta.period_title;
  if (meta.period_type === 'daily') {
    const date = new Date(`${meta.start_date}T00:00:00Z`);
    const day = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'UTC' }).format(date);
    title = `Daily Report ${day}, ${label(meta.start_date)}`;
  } else if (meta.period_type === 'weekly' || meta.period_type === 'custom') {
    const prefix = meta.period_type === 'weekly' ? 'Weekly Report' : 'Custom Report';
    title = `${prefix} ${label(meta.start_date)} s.d. ${label(meta.end_date)}`;
  }
  return claimOnly ? `Klaim Reimburse - ${title}` : title;
}

function renderReportGalleryRows(items, renderCard) {
  const rows = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push(`<div class="receipt-gallery-row">${items.slice(index, index + 2).map(renderCard).join('')}</div>`);
  }
  return rows.join('');
}

function clearReportPrintPrompt() {
  const proceed = document.getElementById('btn-print-missing-attachments');
  proceed.classList.add('hidden');
  proceed.onclick = null;
}

function openReportPrintDialog(report, appendices, missingImages, missingLogo) {
  clearReportPrintPrompt();
  document.getElementById('report-status').textContent = '';
  const collapsed = appendices.filter((appendix) => !appendix.open);
  const placeholders = missingImages.map((image) => {
    const note = document.createElement('p');
    note.className = 'report-print-placeholder';
    note.textContent = `${image.alt}: gambar tidak tersedia saat dicetak.`;
    image.classList.add('report-print-hide');
    image.after(note);
    return note;
  });
  missingLogo?.classList.add('report-print-hide');
  collapsed.forEach((appendix) => { appendix.open = true; });
  const previousTitle = document.title;
  document.title = reportDocumentTitle(report.meta, document.getElementById('chk-claim-only').checked);
  const printMedia = window.matchMedia('print');
  const finishOnMediaChange = (event) => { if (!event.matches) restore(); };
  function restore() {
    document.title = previousTitle;
    collapsed.forEach((appendix) => { appendix.open = false; });
    missingImages.forEach((image) => image.classList.remove('report-print-hide'));
    missingLogo?.classList.remove('report-print-hide');
    placeholders.forEach((note) => note.remove());
    window.removeEventListener('afterprint', restore);
    printMedia.removeEventListener('change', finishOnMediaChange);
    restoreOpenReportPrint = undefined;
  }
  restoreOpenReportPrint = restore;
  window.addEventListener('afterprint', restore, { once: true });
  printMedia.addEventListener('change', finishOnMediaChange);
  try {
    window.print();
  } catch {
    restore();
    document.getElementById('report-status').textContent = 'Dialog cetak tidak bisa dibuka. Coba cetak lagi.';
  }
}

async function printPeriodReport() {
  if (!state.lastReportData || printingReport) return;
  restoreOpenReportPrint?.();
  clearReportPrintPrompt();
  const report = state.lastReportData;
  const content = document.getElementById('report-output-area').firstElementChild;
  const status = document.getElementById('report-status');
  const appendices = Array.from(document.querySelectorAll('#report-output-area .receipt-appendix-page:not(.claim-only-active)'))
    .filter((section) => section.getClientRects().length);
  const attachments = appendices.flatMap((appendix) => startReportImages(appendix, 'eager'));
  const brandMark = content?.querySelector('.report-brand-mark');
  const images = brandMark ? [brandMark, ...attachments] : attachments;
  const decoded = new Set();
  const stillCurrent = () => state.lastReportData === report && content?.isConnected && state.activeView === 'reports';
  printingReport = true;
  setReportActionButtonsDisabled(true);
  status.textContent = attachments.length ? 'Menyiapkan lampiran untuk dicetak...' : '';
  let timer;
  try {
    await Promise.race([
      Promise.allSettled(images.map(async (image) => {
        await image.decode();
        decoded.add(image);
      })),
      new Promise((resolve) => { timer = setTimeout(resolve, 12000); }),
    ]);
    if (!stillCurrent()) return;
    const missing = attachments.filter((image) => !decoded.has(image));
    const missingLogo = decoded.has(brandMark) ? null : brandMark;
    if (missing.length) {
      const refs = missing.slice(0, 6).map((image) => image.alt).join(', ');
      const more = missing.length > 6 ? ` dan ${missing.length - 6} lainnya` : '';
      status.textContent = `Gambar belum tersedia: ${refs}${more}. Kamu bisa mencoba lagi atau tetap mencetak dengan penanda di posisi lampiran.`;
      const proceed = document.getElementById('btn-print-missing-attachments');
      proceed.classList.remove('hidden');
      proceed.onclick = () => {
        if (!stillCurrent()) return;
        const stillMissing = missing.filter((image) => !decoded.has(image));
        openReportPrintDialog(report, appendices, stillMissing, decoded.has(brandMark) ? null : missingLogo);
      };
      return;
    }
    openReportPrintDialog(report, appendices, [], missingLogo);
  } finally {
    clearTimeout(timer);
    printingReport = false;
    setReportActionButtonsDisabled(!state.lastReportData);
  }
}

function buildPlainTextReportSummary(res, claimOnly = false) {
  if (state.lastAiSummary?.whatsapp_text && !claimOnly) {
    return state.lastAiSummary.whatsapp_text;
  }

  const m = res.meta;
  const s = res.summary;
  const lines = [];
  lines.push(`*${reportDocumentTitle(m, claimOnly)}*`);
  lines.push(`Periode: ${m.start_date} s/d ${m.end_date}`);
  lines.push(`Pelapor: ${m.owner_label || state.user.displayName}`);
  lines.push('');

  if (claimOnly) {
    lines.push('*Rekap Klaim Reimburse Belum Lunas:*');
    (res.outstanding_reimbursements || []).forEach((o, idx) => {
      lines.push(`${idx + 1}. [${o.entity_code}] ${o.tx_date} - ${o.item_label} (${o.parent_title}) : Sisa ${formatRp(o.outstanding)}`);
    });
    lines.push('');
    lines.push(`Total Sisa Klaim: ${formatRp(s.reimburse_unpaid)}`);
    return lines.join('\n');
  }

  lines.push(`Ringkasan: ${s.total_logs} log (${s.active_days} hari aktif, ${s.touched_parents} proyek/rutinitas)`);
  if (s.reimburse_total > 0 || s.advance_out > 0) {
    lines.push(`Keuangan: Reimburse ${formatRp(s.reimburse_total)} (Sisa ${formatRp(s.reimburse_unpaid)}) | Saldo Uang Muka ${formatRp(s.advance_net)}`);
  }

  (res.entities_breakdown || []).forEach((ent) => {
    lines.push('');
    lines.push(`*[${ent.entity_code}] ${ent.entity_name}*`);
    ent.parents.forEach((pr) => {
      const tag = pr.tracking_mode === 'ROUTINE'
        ? `Rutin ${pr.execution_count}x`
        : `${pr.period_end_pct}% (${pr.period_delta_pct >= 0 ? '+' : ''}${pr.period_delta_pct}%)`;
      lines.push(`- ${pr.parent_title} [${tag}]`);
      pr.logs.slice(0, 8).forEach((lg) => {
        const oneLine = String(lg.work_description || '').replace(/\s+/g, ' ').trim();
        const out = lg.output_summary ? ` -> ${lg.output_summary}` : '';
        lines.push(`  • ${oneLine}${out}`);
      });
      if (pr.logs.length > 8) {
        lines.push(`  • (+${pr.logs.length - 8} catatan lainnya)`);
      }
    });
  });

  if ((res.forward_plans || []).length) {
    lines.push('');
    lines.push('*Rencana Lanjutan:*');
    res.forward_plans.slice(0, 6).forEach((fp) => {
      lines.push(`- [${fp.target_date}] [${fp.entity_code}] ${fp.plan_text}`);
    });
  }

  return lines.join('\n');
}

async function copyReportSummaryText() {
  if (!state.lastReportData) return;
  const claimOnly = document.getElementById('chk-claim-only').checked;
  const text = buildPlainTextReportSummary(state.lastReportData, claimOnly);
  try {
    await copyToClipboard(text);
    showToast('Ringkasan laporan disalin ke clipboard.');
  } catch {
    showToast('Gagal menyalin ringkasan.');
  }
}

function exportReportCsv() {
  if (!state.lastReportData) return;
  const params = currentReportQueryParams();
  params.claim_only = document.getElementById('chk-claim-only').checked ? '1' : '0';
  const qs = new URLSearchParams(params).toString();
  window.location.href = `./opshub-api/reports/export-csv?${qs}`;
}

async function generateAiReportSummary() {
  if (!state.lastReportData) return;
  const btn = document.getElementById('btn-ai-report-summary');
  const card = document.getElementById('report-ai-summary-card');
  const status = document.getElementById('report-status');
  if (!btn) return;

  btn.disabled = true;
  status.textContent = 'Menyusun ringkasan eksekutif AI...';
  try {
    const res = await api('/reports/ai-summary', {
      method: 'POST',
      body: currentReportQueryParams(),
    });
    state.lastAiSummary = res.summary;
    const sum = res.summary;
    card.innerHTML = `
      <div class="card-header">
        <h3 class="card-title">Ringkasan Eksekutif AI (${esc((res.provider || 'AI').toUpperCase())})</h3>
        <div class="no-print" style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="btn-copy-ai-wa" class="btn btn-sm btn-outline">Salin Format WA</button>
          <button type="button" id="btn-close-ai-summary" class="btn btn-sm btn-outline">Tutup</button>
        </div>
      </div>
      <p style="font-weight:700;font-size:13.5px;margin-bottom:8px;">${esc(sum.headline)}</p>
      ${sum.highlights?.length ? `
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Sorotan Utama</div>
        <ul class="ai-summary-list">${sum.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
      ` : ''}
      ${sum.followups?.length ? `
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Tindak Lanjut & Risiko</div>
        <ul class="ai-summary-list">${sum.followups.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ` : ''}
      ${sum.cash_note ? `<p style="font-size:12.5px;color:var(--text-muted);margin-top:6px;"><strong>Keuangan:</strong> ${esc(sum.cash_note)}</p>` : ''}
    `;
    card.classList.remove('hidden');
    card.querySelector('#btn-copy-ai-wa')?.addEventListener('click', async () => {
      await copyToClipboard(sum.whatsapp_text || sum.headline);
      showToast('Teks WhatsApp AI disalin.');
    });
    card.querySelector('#btn-close-ai-summary')?.addEventListener('click', () => {
      card.classList.add('hidden');
      state.lastAiSummary = null;
    });
    status.textContent = '';
  } catch (err) {
    status.textContent = err.message;
  } finally {
    btn.disabled = !state.lastReportData;
  }
}

export function renderPeriodReportDom() {
  const res = state.lastReportData;
  if (!res) return;
  restoreOpenReportPrint?.();
  clearReportPrintPrompt();
  document.getElementById('report-status').textContent = '';

  const includeWorkDocs = document.getElementById('chk-include-work-docs').checked;
  const includeReceipts = document.getElementById('chk-include-receipts').checked;
  const claimOnly = document.getElementById('chk-claim-only').checked;
  const claimOnlyClass = claimOnly ? 'claim-only-active' : '';

  const m = res.meta;
  const isDaily = m.period_type === 'daily';
  const title = reportDocumentTitle(m, claimOnly);
  const s = res.summary;
  const out = document.getElementById('report-output-area');

  const selectedEntityObj = state.entities.find((e) => String(e.id) === String(m.entity_id));
  const entityScopeText = selectedEntityObj
    ? `[${selectedEntityObj.code}] ${selectedEntityObj.name}`
    : 'Konsolidasi Lintas Entitas';
  const scopeLabel = `${m.owner_label || state.user.displayName} · ${entityScopeText}`;

  const entitiesHtml = (res.entities_breakdown || []).length
    ? res.entities_breakdown
        .map(
          (ent) => `
          <div class="card report-entity hide-in-claim-only ${claimOnlyClass}">
            <div class="card-header report-section-heading">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${m.is_consolidated_division ? `<span class="badge badge-owner">${esc(ent.owner_name)}</span>` : ''}
                <span class="badge badge-entity" style="background:${esc(ent.entity_color)};">${esc(ent.entity_code)}</span>
                <strong style="font-size:15px;">${esc(ent.entity_name)}</strong>
              </div>
              <div style="font-size:12px;color:var(--text-muted);">
                <strong>${ent.log_count}</strong> Log · Reimburse: <strong>${formatRp(ent.reimburse_total)}</strong>
                ${ent.reimburse_outstanding > 0 ? `<span style="color:var(--swiss-red);font-weight:700;"> (Sisa: ${formatRp(ent.reimburse_outstanding)})</span>` : ''}
              </div>
            </div>

            ${ent.parents
              .map(
                (pr) => `
                <section class="report-project">
                  <div class="report-project-heading">
                    <div>
                      <span class="badge badge-role">${esc(pr.role_tag)}</span>
                      <strong style="font-size:13.5px;margin-left:6px;">${esc(pr.parent_title)}</strong>
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                      ${
                        pr.tracking_mode === 'ROUTINE'
                          ? `<span class="badge status-NON_REIMBURSE">Rutin (${pr.execution_count}x)</span>`
                          : `<div style="min-width:190px;">
                              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:3px;">
                                <span>${pr.period_end_pct}%</span>
                                <span style="color:${pr.period_delta_pct > 0 ? 'var(--success)' : 'var(--text-light)'};">
                                  ${pr.period_delta_pct > 0 ? `+${pr.period_delta_pct}%` : pr.period_delta_pct < 0 ? `${pr.period_delta_pct}%` : '0%'}
                                </span>
                              </div>
                              ${renderProgressBarHtml(pr.period_end_pct, 6)}
                            </div>`
                      }
                      <span style="font-family:var(--font-mono);font-size:11px;font-weight:700;color:var(--text-muted);">${esc(pr.parent_status)}</span>
                    </div>
                  </div>

                  ${
                    pr.logs.length
                      ? `<div class="table-wrap">
                          <table class="data-table">
                            <thead>
                              <tr>
                                <th class="report-log-time ${isDaily ? 'is-daily' : ''}">${isDaily ? 'Jam' : 'Tanggal & Jam'}</th>
                                <th>Pekerjaan</th>
                                <th class="report-log-output">Hasil</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${pr.logs
                                .map(
                                  (lg) => `
                                  <tr>
                                    <td style="white-space:nowrap;font-family:var(--font-mono);">${isDaily ? '' : `${esc(lg.report_date)} `}${esc((lg.log_time || '').slice(0, 5))}</td>
                                    <td>
                                      <div style="white-space:pre-line;">${esc(lg.work_description)}</div>
                                      ${
                                        (lg.doc_refs || []).length
                                          ? `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">${lg.doc_refs.map((dr) => `<span class="badge badge-doc">#${esc(dr)}</span>`).join('')}</div>`
                                          : ''
                                      }
                                      ${
                                        lg.external_link
                                          ? `<div style="margin-top:3px;font-size:11.5px;"><a href="${esc(lg.external_link)}" target="_blank" style="color:var(--text);text-decoration:underline;">${esc(lg.external_link)}</a></div>`
                                          : ''
                                      }
                                    </td>
                                    <td>
                                      ${lg.output_summary ? `<div>${esc(lg.output_summary)}</div>` : '<span style="color:var(--text-light);">-</span>'}
                                      ${
                                        pr.tracking_mode !== 'ROUTINE' && lg.progress_after !== null && lg.progress_after !== undefined
                                          ? `<div style="font-family:var(--font-mono);font-size:11px;font-weight:700;color:var(--text-muted);margin-top:2px;">${lg.progress_before ?? lg.progress_after}% -> ${lg.progress_after}%</div>`
                                          : ''
                                      }
                                    </td>
                                  </tr>
                                `
                                )
                                .join('')}
                            </tbody>
                          </table>
                        </div>`
                      : '<div style="font-size:12px;color:var(--text-light);">Hanya mutasi kas pada periode ini.</div>'
                  }

                  ${
                    pr.cash_items.length
                      ? `<div class="report-project-cash" style="margin-top:8px;background:var(--surface-subtle);padding:8px 12px;border-radius:6px;border:1px solid var(--border);">
                          ${pr.cash_items
                            .map(
                              (ci) => `
                              <div class="report-cash-row" style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;gap:8px;">
                                <span>
                                  <span style="font-family:var(--font-mono);">${esc(ci.tx_date)}</span>
                                  ${statusBadgeHtml(ci.reimburse_status, ci.tx_type)}
                                  ${ci.receipt_ref ? `<span class="badge badge-ref">#${esc(ci.receipt_ref)}</span>` : ''}
                                  ${esc(ci.item_label)}
                                </span>
                                <strong class="mono-num">${formatRp(ci.amount_total)} ${ci.outstanding > 0 ? `(Sisa: ${formatRp(ci.outstanding)})` : ''}</strong>
                              </div>
                            `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                </section>
              `
              )
              .join('')}
          </div>
        `
        )
        .join('')
    : `<div class="card"><div class="empty-state">Tidak ada aktivitas maupun mutasi kas pada periode ini.</div></div>`;

  const outstandingHtml = (res.outstanding_reimbursements || []).length
    ? `
      <div class="card">
        <div class="card-header report-section-heading">
          <h3 class="card-title">Rekapitulasi Klaim Reimburse Belum Lunas</h3>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Ref</th>
                <th>Entitas & Parent</th>
                <th>Keterangan</th>
                <th>Umur</th>
                <th class="text-right">Total</th>
                <th class="text-right">Cair</th>
                <th class="text-right">Sisa Tagihan</th>
              </tr>
            </thead>
            <tbody>
              ${res.outstanding_reimbursements
                .map(
                  (o) => `
                  <tr>
                    <td style="white-space:nowrap;font-family:var(--font-mono);">${esc(o.tx_date)}</td>
                    <td>${o.receipt_ref ? `<span class="badge badge-ref">#${esc(o.receipt_ref)}</span>` : '-'}</td>
                    <td>
                      ${m.is_consolidated_division ? `<span class="badge badge-owner">${esc(o.owner_name)}</span> ` : ''}
                      <strong>[${esc(o.entity_code)}]</strong> ${esc(o.parent_title)}
                    </td>
                    <td>${esc(o.item_label)} ${statusBadgeHtml(o.reimburse_status, 'REIMBURSE')}</td>
                    <td>${o.age_days} hr</td>
                    <td class="text-right">${formatRp(o.amount_total)}</td>
                    <td class="text-right">${formatRp(o.amount_reimbursed)}</td>
                    <td class="text-right" style="font-weight:700;color:var(--swiss-red);">${formatRp(o.outstanding)}</td>
                  </tr>
                `
                )
                .join('')}
              <tr class="report-total-row" style="background:var(--surface-alt);font-weight:700;">
                <td colspan="7" class="text-right">TOTAL SISA TAGIHAN REIMBURSE</td>
                <td class="text-right" style="color:var(--swiss-red);font-size:13.5px;">${formatRp(s.reimburse_unpaid)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  const fwdHtml = (res.forward_plans || []).length
    ? `
      <div class="card hide-in-claim-only ${claimOnlyClass}">
        <div class="card-header report-section-heading">
          <h3 class="card-title">Rencana Kerja Lanjutan</h3>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:120px;">Target</th>
                <th style="width:240px;">Entitas & Parent</th>
                <th>Rencana Tindakan</th>
              </tr>
            </thead>
            <tbody>
              ${res.forward_plans
                .map(
                  (fp) => `
                  <tr>
                    <td style="font-family:var(--font-mono);">${esc(fp.target_date)}</td>
                    <td>
                      ${m.is_consolidated_division ? `<span class="badge badge-owner">${esc(fp.owner_name)}</span> ` : ''}
                      <strong>[${esc(fp.entity_code)}]</strong> ${esc(fp.parent_title)}
                    </td>
                    <td>${esc(fp.plan_text)}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  const workDocItems = res.work_evidence_gallery || [];
  const workEvidenceAppendixHtml =
    includeWorkDocs && workDocItems.length
      ? `
      <details class="card receipt-appendix-page hide-in-claim-only ${claimOnlyClass}">
        <summary>
          <h3 class="card-title">Lampiran Bukti Pekerjaan</h3>
          <span style="font-family:var(--font-mono);font-size:11.5px;font-weight:700;">${workDocItems.length} Berkas</span>
        </summary>
        <div class="receipt-gallery-grid">
          ${renderReportGalleryRows(workDocItems, (wd) => `
              <div class="receipt-proof-card">
                <div class="receipt-proof-header">
                  <div>
                    <span class="badge badge-doc">#${esc(wd.doc_ref)}</span>
                    <strong style="margin-left:6px;font-size:12px;font-family:var(--font-mono);">${esc(wd.report_date)} ${esc(wd.log_time)}</strong>
                  </div>
                  <span class="badge badge-role">${esc(wd.role_tag)}</span>
                </div>
                <div style="font-size:12px;margin-bottom:8px;">
                  <div>
                    ${m.is_consolidated_division ? `<span class="badge badge-owner">${esc(wd.owner_name)}</span> ` : ''}
                    <strong>[${esc(wd.entity_code)}]</strong> ${esc(wd.parent_title)}
                  </div>
                  ${wd.caption ? `<div style="font-weight:600;margin-top:2px;">${esc(wd.caption)}</div>` : ''}
                </div>
                <div class="receipt-proof-img-wrap">
                  ${
                    wd.is_pdf
                      ? `<div style="text-align:center;padding:24px;">
                          <div style="font-weight:700;margin-bottom:4px;">Dokumen PDF</div>
                          <a href="${receiptUrl(wd.file_key)}" target="_blank" style="color:var(--text);font-size:12px;">Buka PDF</a>
                        </div>`
                      : `<img data-src="${receiptUrl(wd.file_key)}" alt="Bukti #${esc(wd.doc_ref)}" decoding="async" />`
                  }
                </div>
              </div>
            `)}
        </div>
      </details>
    `
      : '';

  const galleryItems = res.receipt_gallery || [];
  const receiptAppendixHtml =
    includeReceipts && galleryItems.length
      ? `
      <details class="card receipt-appendix-page report-receipts">
        <summary>
          <h3 class="card-title">Lampiran Bukti Nota Kas</h3>
          <span style="font-family:var(--font-mono);font-size:11.5px;font-weight:700;">${galleryItems.length} Lampiran</span>
        </summary>
        <div class="receipt-gallery-grid">
          ${renderReportGalleryRows(galleryItems, (gi) => `
              <div class="receipt-proof-card">
                <div class="receipt-proof-header">
                  <div>
                    <span class="badge badge-ref">#${esc(gi.receipt_ref)}</span>
                    <strong style="margin-left:6px;font-size:12px;font-family:var(--font-mono);">${esc(gi.tx_date)}</strong>
                  </div>
                  <div class="mono-num" style="font-weight:700;font-size:13px;">${formatRp(gi.amount_total)}</div>
                </div>
                <div style="font-size:12px;margin-bottom:8px;">
                  <div>
                    ${m.is_consolidated_division ? `<span class="badge badge-owner">${esc(gi.owner_name)}</span> ` : ''}
                    <strong>[${esc(gi.entity_code)}]</strong> ${esc(gi.parent_title)}
                  </div>
                  <div>${esc(gi.item_label)} ${statusBadgeHtml(gi.reimburse_status, gi.tx_type)}</div>
                  ${gi.outstanding > 0 ? `<div style="color:var(--swiss-red);font-weight:700;">Sisa: ${formatRp(gi.outstanding)}</div>` : ''}
                </div>
                <div class="receipt-proof-img-wrap">
                  ${
                    gi.is_pdf
                      ? `<div style="text-align:center;padding:24px;">
                          <div style="font-weight:700;margin-bottom:4px;">Nota PDF</div>
                          <a href="${receiptUrl(gi.receipt_key)}" target="_blank" style="color:var(--text);font-size:12px;">Buka PDF</a>
                        </div>`
                      : `<img data-src="${receiptUrl(gi.receipt_key)}" alt="Nota #${esc(gi.receipt_ref)}" decoding="async" />`
                  }
                </div>
              </div>
            `)}
        </div>
      </details>
    `
      : '';

  out.innerHTML = `
    <div class="card report-cover" style="border-top:3px solid var(--primary);">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
        <div class="report-heading">
          <img class="report-brand-mark" src="./assets/brand/opshub-mark-mono.svg" width="28" height="28" alt="OpsHub" />
          <div>
            <div style="font-family:var(--font-mono);font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text-light);">${esc(scopeLabel)}</div>
            <h2 style="font-size:19px;font-weight:800;letter-spacing:-0.02em;margin-top:2px;">${esc(title)}</h2>
          </div>
        </div>
        <div class="report-export-time">Diekspor ${esc(m.generated_at)}</div>
      </div>

      <div class="kpi-grid" style="margin-top:16px;margin-bottom:0;">
        <div class="kpi-card" style="background:var(--surface-subtle);">
          <div class="kpi-label">Volume Eksekusi</div>
          <div class="kpi-val">${s.total_logs} Log</div>
          <div class="kpi-sub">${s.active_days} Hari Aktif · ${s.touched_parents} Parent</div>
        </div>
        <div class="kpi-card" style="background:var(--surface-subtle);">
          <div class="kpi-label">Plan vs Actual</div>
          <div class="kpi-val">${s.plan_completion_pct !== null ? s.plan_completion_pct + '%' : '-'}</div>
          <div class="kpi-sub">${s.plans_done} / ${s.plans_total} selesai</div>
        </div>
        <div class="kpi-card" style="background:var(--surface-subtle);">
          <div class="kpi-label">Total Reimburse</div>
          <div class="kpi-val">${formatRp(s.reimburse_total)}</div>
          <div class="kpi-sub" style="color:${s.reimburse_unpaid > 0 ? 'var(--swiss-red)' : 'var(--success)'};font-weight:600;">
            Sisa: ${formatRp(s.reimburse_unpaid)}
          </div>
        </div>
        <div class="kpi-card" style="background:var(--surface-subtle);">
          <div class="kpi-label">Cash Advance Net</div>
          <div class="kpi-val">${formatRp(s.advance_net)}</div>
          <div class="kpi-sub">Masuk ${formatRp(s.advance_in)} · Pakai ${formatRp(s.advance_out)}</div>
        </div>
      </div>
    </div>

    ${entitiesHtml}
    ${outstandingHtml}
    ${fwdHtml}
    ${workEvidenceAppendixHtml}
    ${receiptAppendixHtml}
  `;
}

export function bindReportEvents() {
  document.querySelectorAll('#report-period-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#report-period-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activePeriod = btn.dataset.period;
      syncCustomRangeVisibility();
      loadPeriodReport();
    });
  });

  document.getElementById('btn-refresh-report').addEventListener('click', loadPeriodReport);
  document.getElementById('report-entity-filter').addEventListener('change', loadPeriodReport);
  document.getElementById('report-ref-date').addEventListener('change', loadPeriodReport);
  document.getElementById('report-custom-start').addEventListener('change', loadPeriodReport);
  document.getElementById('report-custom-end').addEventListener('change', loadPeriodReport);
  document.getElementById('chk-include-work-docs').addEventListener('change', renderPeriodReportDom);
  document.getElementById('chk-include-receipts').addEventListener('change', renderPeriodReportDom);
  document.getElementById('chk-claim-only').addEventListener('change', renderPeriodReportDom);

  document.getElementById('report-output-area').addEventListener('toggle', (event) => {
    const appendix = event.target;
    if (appendix.matches('.receipt-appendix-page') && appendix.open && !printingReport) {
      startReportImages(appendix, 'lazy');
    }
  }, true);

  document.getElementById('btn-print-report').addEventListener('click', printPeriodReport);
  document.getElementById('btn-copy-report-text').addEventListener('click', copyReportSummaryText);
  document.getElementById('btn-export-report-csv').addEventListener('click', exportReportCsv);
  document.getElementById('btn-ai-report-summary')?.addEventListener('click', generateAiReportSummary);
}
