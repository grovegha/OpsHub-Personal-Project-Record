/**
 * OpsHub Cashflow Ledger (Edit Transaction, Multi-Select Batch Settle, CSV Export & AI Receipt OCR)
 */

import {
  state,
  callbacks,
  esc,
  formatRp,
  formatBytes,
  showToast,
  showConfirm,
  withScopeParams,
  ownerBadgeHtml,
  api,
  uploadReceiptFile,
  receiptUrl,
  statusBadgeHtml,
  bindModalBackdropClose,
} from './core.js?v=3.6.0';
import { refreshProjectTrigger } from './daily.js?v=3.6.0';

let cashRequest = 0;
let cashPage = 1;

export function renderAdvanceSummaryCards() {
  const wrap = document.getElementById('advance-balances-wrap');
  const relevant = state.parents.filter((p) => p.advance_in > 0 || p.advance_out > 0);
  if (!relevant.length) {
    wrap.innerHTML = `<div class="empty-state">Belum ada Parent Pekerjaan yang menggunakan skema Uang Muka Kantor.</div>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Entitas & Parent Pekerjaan</th>
            <th class="text-right">Dana Masuk</th>
            <th class="text-right">Terpakai</th>
            <th class="text-right">Saldo Akhir</th>
          </tr>
        </thead>
        <tbody>
          ${relevant
            .map((p) => {
              const bal = p.advance_balance;
              let statusNote = '<span class="badge status-PAID">Klop (Rp 0)</span>';
              if (bal > 0) statusNote = `<span class="badge status-ADVANCE_IN">Sisa: ${formatRp(bal)}</span>`;
              if (bal < 0) statusNote = `<span class="badge status-UNPAID">Kurang: ${formatRp(Math.abs(bal))}</span>`;
              return `
                <tr>
                  <td>
                    ${ownerBadgeHtml(p.owner_name)}
                    <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
                    <strong style="margin-left:6px;">${esc(p.title)}</strong>
                  </td>
                  <td class="text-right">${formatRp(p.advance_in)}</td>
                  <td class="text-right">${formatRp(p.advance_out)}</td>
                  <td class="text-right">${statusNote}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function updateBatchBarUi() {
  const bar = document.getElementById('cash-batch-bar');
  const summary = document.getElementById('cash-batch-summary');
  if (!bar) return;

  const selectedRows = (state.lastCashRows || []).filter((r) => state.selectedCashIds.has(Number(r.id)));
  if (!selectedRows.length || state.readOnly) {
    bar.classList.add('hidden');
    return;
  }
  const totalOut = selectedRows.reduce((acc, r) => acc + Number(r.outstanding || 0), 0);
  summary.textContent = `${selectedRows.length} klaim dipilih · Total sisa ${formatRp(totalOut)}`;
  bar.classList.remove('hidden');
}

function currentCashFilterParams() {
  return withScopeParams({
    entity_id: document.getElementById('cash-filter-entity').value || '0',
    status: document.getElementById('cash-filter-status').value || 'ALL',
    search: document.getElementById('cash-search').value.trim(),
    date_from: document.getElementById('cash-date-from').value,
    date_to: document.getElementById('cash-date-to').value,
  });
}

export async function loadCashflowLedger(page = cashPage) {
  const request = ++cashRequest;
  const status = document.getElementById('cash-ledger-status');
  const container = document.getElementById('cash-ledger-table');
  const params = { ...currentCashFilterParams(), page };
  status.textContent = 'Memuat transaksi...';
  container.inert = true;

  let res;
  try {
    res = await api('/cashflow', { params });
  } catch (err) {
    if (request === cashRequest) {
      status.textContent = `Gagal memuat transaksi: ${err.message}`;
      state.lastCashRows = [];
      state.selectedCashIds.clear();
      updateBatchBarUi();
      container.replaceChildren();
      container.inert = false;
    }
    return;
  }
  if (request !== cashRequest) return;
  const pagination = res.pagination;
  if (pagination && page > pagination.last_page) return loadCashflowLedger(pagination.last_page);
  cashPage = pagination?.page || 1;
  container.inert = false;
  status.textContent = '';
  const rows = res.transactions || [];
  state.lastCashRows = rows;

  // Prune selection to current page unpaid reimburse rows
  const validUnpaidIds = new Set(
    rows.filter((r) => r.tx_type === 'REIMBURSE' && Number(r.outstanding) > 0).map((r) => Number(r.id))
  );
  for (const id of Array.from(state.selectedCashIds)) {
    if (!validUnpaidIds.has(id)) state.selectedCashIds.delete(id);
  }

  if (!rows.length) {
    updateBatchBarUi();
    container.innerHTML = `<div class="empty-state">Tidak ada transaksi kas yang sesuai filter.</div>`;
    return;
  }

  const hasSelectable = !state.readOnly && validUnpaidIds.size > 0;
  const allSelected = hasSelectable && Array.from(validUnpaidIds).every((id) => state.selectedCashIds.has(id));

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table mobile-row-table">
        <thead>
          <tr>
            ${
              hasSelectable
                ? `<th class="cash-check-col"><input type="checkbox" id="cash-select-all" class="cash-row-check" title="Pilih semua reimburse belum lunas di halaman ini" ${allSelected ? 'checked' : ''} /></th>`
                : ''
            }
            <th>Tanggal</th>
            <th>Entitas & Parent</th>
            <th>Keterangan & Nota</th>
            <th>Status</th>
            <th class="text-right">Total</th>
            <th class="text-right">Diganti</th>
            <th class="text-right">Sisa Piutang</th>
            ${!state.readOnly ? '<th>Aksi</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((r) => {
              const selectable = r.tx_type === 'REIMBURSE' && Number(r.outstanding) > 0;
              return `
              <tr>
                ${
                  hasSelectable
                    ? `<td class="cash-check-col">
                        ${
                          selectable
                            ? `<input type="checkbox" class="cash-row-check js-cash-check" data-tx-id="${r.id}" ${state.selectedCashIds.has(Number(r.id)) ? 'checked' : ''} />`
                            : ''
                        }
                      </td>`
                    : ''
                }
                <td class="mobile-row-date" style="white-space:nowrap;font-family:var(--font-mono);">${esc(r.tx_date)}<div style="font-size:10.5px;color:var(--text-light);">${r.age_days} hr</div></td>
                <td>
                  <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                    ${ownerBadgeHtml(r.owner_name)}
                    <span class="badge badge-entity" style="background:${esc(r.entity_color)}">${esc(r.entity_code)}</span>
                  </div>
                  <div style="font-weight:600;margin-top:3px;">${esc(r.parent_title)}</div>
                </td>
                <td class="mobile-row-title">
                  <strong>${esc(r.item_label)}</strong>
                  ${r.notes ? `<div style="font-size:11.5px;color:var(--text-muted);">${esc(r.notes)}</div>` : ''}
                  ${
                    r.receipt_key
                      ? `<div><a href="${receiptUrl(r.receipt_key)}" target="_blank" style="font-size:11.5px;color:var(--text);text-decoration:underline;font-weight:600;">Lihat Nota</a></div>`
                      : ''
                  }
                </td>
                <td>${statusBadgeHtml(r.reimburse_status, r.tx_type)}</td>
                <td class="text-right mobile-row-value" style="font-weight:700;">${formatRp(r.amount_total)}</td>
                <td class="text-right" data-mobile-label="Diganti">${r.tx_type === 'REIMBURSE' ? formatRp(r.amount_reimbursed) : '-'}</td>
                <td class="text-right" data-mobile-label="Sisa piutang" style="font-weight:700;color:${r.outstanding > 0 ? 'var(--swiss-red)' : 'var(--success)'};">
                  ${r.tx_type === 'REIMBURSE' ? formatRp(r.outstanding) : '-'}
                </td>
                ${
                  !state.readOnly
                    ? `<td class="mobile-row-actions" style="white-space:nowrap;">
                        ${
                          r.tx_type === 'REIMBURSE'
                            ? `<button type="button" class="btn btn-sm btn-primary" onclick="openSettleModal(${r.id})">Cairkan</button>`
                            : ''
                        }
                        <button type="button" class="btn btn-sm btn-outline" onclick="openEditCashModal(${r.id})">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger" onclick="removeCashTx(${r.id})">Hapus</button>
                      </td>`
                    : ''
                }
              </tr>
            `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
    ${pagination && pagination.last_page > 1 ? `
      <div class="ledger-pagination">
        <button type="button" class="btn btn-outline" data-cash-page="${cashPage - 1}" ${cashPage <= 1 ? 'disabled' : ''}>Sebelumnya</button>
        <span>Halaman ${cashPage} dari ${pagination.last_page} · ${pagination.total} transaksi</span>
        <button type="button" class="btn btn-outline" data-cash-page="${cashPage + 1}" ${cashPage >= pagination.last_page ? 'disabled' : ''}>Berikutnya</button>
      </div>
    ` : ''}
  `;

  updateBatchBarUi();
}

function updateSettlePreview() {
  const maxTotal = Number(document.getElementById('settle-max-total').value || 0);
  const val = Number(document.getElementById('settle-reimbursed-input').value || 0);
  const sisa = Math.max(0, maxTotal - val);
  const el = document.getElementById('settle-live-preview');
  if (val <= 0) {
    el.innerHTML = `<span style="color:var(--swiss-red);">Belum Cair · Sisa ${formatRp(maxTotal)}</span>`;
  } else if (val < maxTotal) {
    el.innerHTML = `<span style="color:var(--warn);">Sebagian · Sisa ${formatRp(sisa)}</span>`;
  } else {
    el.innerHTML = `<span style="color:var(--success);">Lunas · Sisa Rp 0</span>`;
  }
}

function syncScOcrButton() {
  const btn = document.getElementById('btn-sc-ocr');
  if (!btn) return;
  const rk = document.getElementById('sc-receipt-key').value;
  const isImg = Boolean(rk) && !rk.toLowerCase().endsWith('.pdf');
  btn.classList.toggle('hidden', !state.aiEnabled || !isImg);
}

export function openStandaloneCashModal(tx = null) {
  if (state.readOnly) return;
  const parentSel = document.getElementById('sc-parent');
  document.getElementById('sc-file').value = '';

  if (tx) {
    document.getElementById('sc-modal-title').textContent = 'Edit Transaksi Kas';
    document.getElementById('btn-submit-sc').textContent = 'Perbarui';
    document.getElementById('sc-id').value = String(tx.id);
    document.getElementById('sc-reimbursed-date').value = tx.reimbursed_date || '';
    parentSel.value = String(tx.parent_id);
    document.getElementById('sc-date').value = tx.tx_date;
    document.getElementById('sc-type').value = tx.tx_type;
    document.getElementById('sc-label').value = tx.item_label || '';
    document.getElementById('sc-amount').value = String(tx.amount_total || '');
    document.getElementById('sc-reimbursed').value = String(tx.amount_reimbursed || 0);
    document.getElementById('sc-receipt-key').value = tx.receipt_key || '';
    document.getElementById('sc-receipt-status').innerHTML = tx.receipt_key
      ? `<a href="${receiptUrl(tx.receipt_key)}" target="_blank" style="color:var(--text);font-weight:600;text-decoration:underline;">Nota Tersimpan</a>`
      : '';
    document.getElementById('sc-notes').value = tx.notes || '';
  } else {
    document.getElementById('sc-modal-title').textContent = 'Catat Transaksi Kas Mandiri';
    document.getElementById('btn-submit-sc').textContent = 'Simpan';
    document.getElementById('sc-id').value = '';
    document.getElementById('sc-reimbursed-date').value = '';
    document.getElementById('sc-date').value = state.today;
    document.getElementById('sc-type').value = 'ADVANCE_IN';
    document.getElementById('sc-label').value = '';
    document.getElementById('sc-amount').value = '';
    document.getElementById('sc-reimbursed').value = '0';
    document.getElementById('sc-receipt-key').value = '';
    document.getElementById('sc-receipt-status').textContent = '';
    document.getElementById('sc-notes').value = '';
  }

  refreshProjectTrigger(parentSel);
  document.getElementById('sc-reimburse-box').classList.toggle('hidden', document.getElementById('sc-type').value !== 'REIMBURSE');
  syncScOcrButton();
  document.getElementById('modal-standalone-cash').classList.remove('hidden');
}

export function registerCashflowGlobals() {
  window.openSettleModal = function (txId) {
    if (state.readOnly) return;
    const tx = (state.lastCashRows || []).find((x) => Number(x.id) === Number(txId));
    if (!tx) return;
    document.getElementById('settle-tx-id').value = String(tx.id);
    document.getElementById('settle-max-total').value = String(tx.amount_total);
    document.getElementById('settle-item-title').textContent = `[${tx.entity_code}] ${tx.parent_title} — ${tx.item_label}`;
    document.getElementById('settle-total-display').value = formatRp(tx.amount_total);
    document.getElementById('settle-reimbursed-input').value = tx.amount_reimbursed;
    document.getElementById('settle-date').value = tx.reimbursed_date || state.today;
    document.getElementById('settle-notes').value = tx.notes || '';
    updateSettlePreview();
    document.getElementById('modal-settle').classList.remove('hidden');
  };

  window.openEditCashModal = function (txId) {
    if (state.readOnly) return;
    const tx = (state.lastCashRows || []).find((x) => Number(x.id) === Number(txId));
    if (tx) openStandaloneCashModal(tx);
  };

  window.removeCashTx = async function (txId) {
    if (state.readOnly) return;
    const ok = await showConfirm({
      title: 'Hapus Transaksi Kas',
      message: 'Hapus transaksi kas ini secara permanen?',
      okText: 'Hapus',
      danger: true,
    });
    if (!ok) return;
    await api('/cashflow/delete', { method: 'POST', body: { id: txId } });
    state.selectedCashIds.delete(Number(txId));
    showToast('Transaksi kas dihapus.');
    await callbacks.refreshBootstrap();
    await loadCashflowLedger();
  };
}

export function bindCashflowEvents() {
  bindModalBackdropClose('modal-settle');
  bindModalBackdropClose('modal-standalone-cash');
  bindModalBackdropClose('modal-batch-settle');

  const cashFilters = document.getElementById('cash-filter-form');
  cashFilters.addEventListener('submit', (event) => {
    event.preventDefault();
    loadCashflowLedger(1);
  });
  cashFilters.addEventListener('reset', () => setTimeout(() => loadCashflowLedger(1), 0));
  document.getElementById('cash-filter-entity').addEventListener('change', () => loadCashflowLedger(1));
  document.getElementById('cash-filter-status').addEventListener('change', () => loadCashflowLedger(1));

  document.getElementById('btn-cash-this-month').addEventListener('click', () => {
    const first = `${state.today.slice(0, 7)}-01`;
    const next = new Date(`${first}T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1, 0);
    document.getElementById('cash-date-from').value = first;
    document.getElementById('cash-date-to').value = next.toISOString().slice(0, 10);
    loadCashflowLedger(1);
  });
  document.getElementById('btn-cash-unpaid').addEventListener('click', () => {
    document.getElementById('cash-filter-status').value = 'OUTSTANDING';
    loadCashflowLedger(1);
  });

  document.getElementById('btn-export-cash-csv').addEventListener('click', () => {
    const clean = {};
    for (const [k, v] of Object.entries(currentCashFilterParams())) {
      if (v !== '' && v !== null && v !== undefined) clean[k] = v;
    }
    const qs = new URLSearchParams(clean).toString();
    window.location.href = `./opshub-api/cashflow/export-csv?${qs}`;
  });

  // Ledger pagination & checkbox selection
  document.getElementById('cash-ledger-table').addEventListener('click', (event) => {
    const button = event.target.closest('[data-cash-page]');
    if (button) {
      loadCashflowLedger(Number(button.dataset.cashPage));
      return;
    }
  });
  document.getElementById('cash-ledger-table').addEventListener('change', (event) => {
    if (event.target.id === 'cash-select-all') {
      const checked = event.target.checked;
      document.querySelectorAll('#cash-ledger-table .js-cash-check').forEach((cb) => {
        cb.checked = checked;
        const id = Number(cb.dataset.txId);
        if (checked) state.selectedCashIds.add(id);
        else state.selectedCashIds.delete(id);
      });
      updateBatchBarUi();
      return;
    }
    if (event.target.classList.contains('js-cash-check')) {
      const id = Number(event.target.dataset.txId);
      if (event.target.checked) state.selectedCashIds.add(id);
      else state.selectedCashIds.delete(id);
      updateBatchBarUi();
    }
  });

  // Batch settle flow
  document.getElementById('btn-clear-cash-selection').addEventListener('click', () => {
    state.selectedCashIds.clear();
    document.querySelectorAll('#cash-ledger-table .cash-row-check').forEach((cb) => { cb.checked = false; });
    updateBatchBarUi();
  });
  document.getElementById('btn-open-batch-settle').addEventListener('click', () => {
    const selectedRows = (state.lastCashRows || []).filter((r) => state.selectedCashIds.has(Number(r.id)));
    if (!selectedRows.length) return;
    const totalOut = selectedRows.reduce((acc, r) => acc + Number(r.outstanding || 0), 0);
    document.getElementById('batch-settle-desc').textContent =
      `Akan melunasi 100% sebanyak ${selectedRows.length} klaim reimburse dengan total sisa ${formatRp(totalOut)}.`;
    document.getElementById('batch-settle-date').value = state.today;
    document.getElementById('batch-settle-notes').value = '';
    document.getElementById('modal-batch-settle').classList.remove('hidden');
  });
  document.getElementById('btn-close-batch-settle').addEventListener('click', () => {
    document.getElementById('modal-batch-settle').classList.add('hidden');
  });
  document.getElementById('batch-settle-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const txIds = Array.from(state.selectedCashIds);
    if (!txIds.length) return;
    try {
      const res = await api('/cashflow/settle-batch', {
        method: 'POST',
        body: {
          tx_ids: txIds,
          reimbursed_date: document.getElementById('batch-settle-date').value,
          notes: document.getElementById('batch-settle-notes').value,
        },
      });
      document.getElementById('modal-batch-settle').classList.add('hidden');
      state.selectedCashIds.clear();
      showToast(`${res.settled_count} klaim dilunasi (${formatRp(res.settled_amount)}).`);
      await callbacks.refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Single settle modal
  document.getElementById('settle-reimbursed-input').addEventListener('input', updateSettlePreview);
  document.getElementById('btn-settle-full').addEventListener('click', () => {
    document.getElementById('settle-reimbursed-input').value = document.getElementById('settle-max-total').value;
    updateSettlePreview();
  });
  document.getElementById('btn-close-settle').addEventListener('click', () => {
    document.getElementById('modal-settle').classList.add('hidden');
  });
  document.getElementById('settle-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/cashflow/settle', {
        method: 'POST',
        body: {
          tx_id: Number(document.getElementById('settle-tx-id').value),
          amount_reimbursed: Number(document.getElementById('settle-reimbursed-input').value || 0),
          reimbursed_date: document.getElementById('settle-date').value,
          notes: document.getElementById('settle-notes').value,
        },
      });
      document.getElementById('modal-settle').classList.add('hidden');
      showToast('Pencairan reimburse diperbarui.');
      await callbacks.refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Standalone cash modal (create + edit + AI OCR)
  document.getElementById('btn-open-standalone-cash').addEventListener('click', () => openStandaloneCashModal(null));
  document.getElementById('btn-close-sc').addEventListener('click', () => {
    document.getElementById('modal-standalone-cash').classList.add('hidden');
  });
  document.getElementById('sc-type').addEventListener('change', (e) => {
    document.getElementById('sc-reimburse-box').classList.toggle('hidden', e.target.value !== 'REIMBURSE');
  });
  document.getElementById('sc-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const st = document.getElementById('sc-receipt-status');
    st.textContent = 'Mengunggah...';
    try {
      const up = await uploadReceiptFile(f);
      document.getElementById('sc-receipt-key').value = up.receipt_key;
      st.textContent = up.compressed
        ? `Terunggah (${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)})`
        : `Terunggah (${formatBytes(up.finalSize)})`;
      syncScOcrButton();
    } catch (err) {
      st.textContent = err.message;
    }
  });

  document.getElementById('btn-sc-ocr')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const rk = document.getElementById('sc-receipt-key').value;
    if (!rk) return;
    btn.disabled = true;
    const prev = btn.textContent;
    btn.textContent = 'Membaca nota...';
    try {
      const res = await api('/receipts/ocr', { method: 'POST', body: { receipt_key: rk } });
      if (res.item_label) document.getElementById('sc-label').value = res.item_label;
      if (res.amount_total) document.getElementById('sc-amount').value = String(res.amount_total);
      if (res.tx_date) document.getElementById('sc-date').value = res.tx_date;
      if (res.notes) document.getElementById('sc-notes').value = res.notes;
      showToast('Data nota diekstrak oleh AI. Periksa sebelum menyimpan.');
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  document.getElementById('standalone-cash-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const editId = Number(document.getElementById('sc-id').value || 0);
      await api('/cashflow/save', {
        method: 'POST',
        body: {
          id: editId,
          parent_id: Number(document.getElementById('sc-parent').value),
          tx_date: document.getElementById('sc-date').value,
          tx_type: document.getElementById('sc-type').value,
          item_label: document.getElementById('sc-label').value,
          amount_total: Number(document.getElementById('sc-amount').value || 0),
          amount_reimbursed: Number(document.getElementById('sc-reimbursed').value || 0),
          reimbursed_date: document.getElementById('sc-reimbursed-date').value || null,
          receipt_key: document.getElementById('sc-receipt-key').value || null,
          notes: document.getElementById('sc-notes').value,
        },
      });
      document.getElementById('modal-standalone-cash').classList.add('hidden');
      showToast(editId > 0 ? 'Transaksi kas diperbarui.' : 'Transaksi kas tersimpan.');
      await callbacks.refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      showToast(err.message);
    }
  });
}
