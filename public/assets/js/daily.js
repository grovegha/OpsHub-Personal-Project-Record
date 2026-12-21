/**
 * OpsHub Daily Report, Project Picker, Work Log Form, Plans & Global Log Search / Project Timeline
 */

import {
  state,
  callbacks,
  esc,
  formatRp,
  formatBytes,
  nowTimeStr,
  addDays,
  showToast,
  showConfirm,
  withScopeParams,
  ownerBadgeHtml,
  api,
  uploadReceiptFile,
  receiptUrl,
  statusBadgeHtml,
  renderProgressBarHtml,
} from './core.js?v=3.6.0';

export const projectFieldIds = ['log-parent-select', 'plan-parent-select', 'sc-parent'];
const workLogDraftFields = [
  'log-parent-select', 'log-time', 'log-description', 'log-output', 'log-external-link',
  'new-parent-entity', 'new-parent-title', 'new-parent-role', 'new-parent-tracking',
];

let workLogUploads = { pending: 0 };
let logSearchState = { parentId: 0, page: 1 };

export function refreshProjectTrigger(select) {
  const trigger = document.getElementById(`${select.id}-trigger`);
  if (!trigger) return;
  const parent = state.parents.find((item) => String(item.id) === select.value);
  trigger.firstElementChild.textContent = parent?.title
    || (select.value === '__NEW__' ? 'Proyek atau rutinitas baru' : 'Pilih proyek atau rutinitas');
  trigger.classList.toggle('is-placeholder', !select.value);
  if (select.value) trigger.removeAttribute('aria-invalid');
}

export function initProjectPicker() {
  const dialog = document.getElementById('project-picker');
  if (!dialog.showModal) return;
  const search = document.getElementById('project-picker-search');
  const results = document.getElementById('project-picker-results');
  const footer = document.getElementById('project-picker-footer');
  let activeSelect;

  function renderResults() {
    const terms = search.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const groups = new Map();
    const completed = [];
    const active = new Map(state.parents.filter((parent) => parent.status === 'ACTIVE').map((parent) => [parent.id, parent]));
    const recent = terms.length ? [] : Array.from(new Set(state.dashboard.recent_logs.map((log) => log.parent_id)))
      .map((id) => active.get(id)).filter(Boolean).slice(0, 3);
    if (recent.length) groups.set('Terakhir dipakai', recent);
    for (const parent of state.parents) {
      const text = [parent.title, parent.entity_name, parent.entity_code, parent.role_tag].join(' ').toLocaleLowerCase();
      if (recent.includes(parent) || !terms.every((term) => text.includes(term))) continue;
      if (parent.status === 'COMPLETED') {
        completed.push(parent);
        continue;
      }
      const group = `[${parent.entity_code}] ${parent.entity_name}`;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(parent);
    }
    if (completed.length) groups.set('Selesai', completed);
    results.innerHTML = [...groups].map(([group, items]) => `
      <div class="project-picker-group">
        <h3>${esc(group)}</h3>
        ${items.map((parent) => `
          <button type="button" class="project-picker-option" data-value="${esc(parent.id)}"
            aria-pressed="${String(parent.id) === activeSelect.value}">
            <strong>${esc(parent.title)}</strong>
            <span>${esc(parent.entity_code)} / ${esc(parent.role_tag)} / ${parent.tracking_mode === 'ROUTINE' ? 'Rutin' : `${Number(parent.progress_pct || 0)}%`}</span>
          </button>
        `).join('')}
      </div>
    `).join('') || '<p class="empty-state" role="status">Tidak ada proyek atau rutinitas yang cocok.</p>';
    results.scrollTop = 0;
  }

  function fitPickerToViewport() {
    const viewport = window.visualViewport;
    if (!dialog.open || !viewport) return;
    dialog.style.setProperty('--picker-viewport-height', `${viewport.height}px`);
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    dialog.style.setProperty('--picker-keyboard-inset', `${inset}px`);
  }

  window.visualViewport?.addEventListener('resize', fitPickerToViewport);
  window.visualViewport?.addEventListener('scroll', fitPickerToViewport);

  function openPicker(select) {
    activeSelect = select;
    search.value = '';
    footer.classList.toggle('hidden', select.id !== 'log-parent-select');
    renderResults();
    dialog.showModal();
    fitPickerToViewport();
    search.focus();
  }

  function choose(value) {
    const select = activeSelect;
    const changed = select.value !== value;
    if (changed) select.value = value;
    dialog.close();
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  for (const fieldId of projectFieldIds) {
    const select = document.getElementById(fieldId);
    const label = document.querySelector(`label[for="${fieldId}"]`);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = `${fieldId}-trigger`;
    trigger.className = 'project-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', dialog.id);
    trigger.innerHTML = '<span></span>';
    label.id = `${fieldId}-label`;
    label.htmlFor = trigger.id;
    trigger.setAttribute('aria-labelledby', `${label.id} ${trigger.id}`);
    select.after(trigger);
    select.hidden = true;
    refreshProjectTrigger(select);
    trigger.addEventListener('click', () => openPicker(select));
    select.addEventListener('change', () => refreshProjectTrigger(select));
    select.addEventListener('invalid', (event) => {
      event.preventDefault();
      trigger.setAttribute('aria-invalid', 'true');
      if (!dialog.open) {
        trigger.focus();
        openPicker(select);
      }
    });
  }

  search.addEventListener('input', renderResults);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
    const options = results.querySelectorAll('button');
    if (!options.length) return;
    event.preventDefault();
    if (event.key === 'Enter' && options.length === 1) {
      choose(options[0].dataset.value);
    } else {
      options[0].focus();
    }
  });
  results.addEventListener('click', (event) => {
    const option = event.target.closest('[data-value]');
    if (option) choose(option.dataset.value);
  });
  document.getElementById('project-picker-close').addEventListener('click', () => dialog.close());
  document.getElementById('project-picker-new').addEventListener('click', () => choose('__NEW__'));
}

export function populateParentSelects() {
  const activeParents = state.parents.filter((p) => p.status !== 'COMPLETED');
  const completedParents = state.parents.filter((p) => p.status === 'COMPLETED');
  const byEnt = {};
  activeParents.forEach((p) => {
    const key = `[${p.entity_code}] ${p.entity_name}`;
    if (!byEnt[key]) byEnt[key] = [];
    byEnt[key].push(p);
  });

  let html = `<option value="">-- Pilih Parent Pekerjaan --</option>`;
  Object.keys(byEnt).forEach((groupLabel) => {
    html += `<optgroup label="${esc(groupLabel)}">`;
    byEnt[groupLabel].forEach((p) => {
      const suffix = p.tracking_mode === 'ROUTINE' ? ' (Rutin)' : ` (${p.progress_pct || 0}%)`;
      html += `<option value="${p.id}">[${esc(p.role_tag)}] ${esc(p.title)}${esc(suffix)}</option>`;
    });
    html += `</optgroup>`;
  });

  if (completedParents.length) {
    html += `<optgroup label="Selesai (COMPLETED)">`;
    completedParents.forEach((p) => {
      html += `<option value="${p.id}">[${esc(p.entity_code)}/${esc(p.role_tag)}] ${esc(p.title)} (100%)</option>`;
    });
    html += `</optgroup>`;
  }

  for (const id of projectFieldIds) {
    const select = document.getElementById(id);
    const previous = select.value;
    select.innerHTML = id === 'log-parent-select'
      ? html + '<option value="__NEW__">+ Buat proyek atau rutinitas</option>'
      : html;
    select.value = Array.from(select.options).some((option) => option.value === previous) ? previous : '';
    refreshProjectTrigger(select);
    if (previous && !select.value) select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

export function setLogProgressUiValue(val, baseVal = null) {
  if (baseVal !== null) {
    state.logBaseProgress = Math.min(100, Math.max(0, Number(baseVal || 0)));
  }
  const clean = Math.min(100, Math.max(0, Math.round(Number(val || 0))));
  document.getElementById('log-progress-slider').value = String(clean);
  document.getElementById('log-progress-num').value = String(clean);

  const fill = document.getElementById('log-prog-bar-fill');
  fill.style.width = `${clean}%`;
  fill.classList.toggle('prog-fill-done', clean >= 100);
  fill.classList.toggle('prog-fill-active', clean < 100);

  const delta = clean - state.logBaseProgress;
  const deltaStr = delta > 0 ? `+${delta}%` : delta < 0 ? `${delta}%` : '0%';
  document.getElementById('log-prog-delta-label').textContent =
    `${state.logBaseProgress}% -> ${clean}% (${deltaStr})`;

  document.getElementById('log-progress-summary').textContent = `${clean}%`;
  document.getElementById('log-auto-complete-wrap').classList.toggle('hidden', clean < 100);
}

export function syncLogProgressVisibility(overrideBase = null, overrideAfter = null) {
  const selVal = document.getElementById('log-parent-select').value;
  const progPanel = document.getElementById('log-progress-panel');

  if (!selVal) {
    progPanel.open = false;
    progPanel.classList.add('hidden');
    return;
  }

  let mode = 'PROJECT';
  let currentPct = 0;

  if (selVal === '__NEW__') {
    mode = document.getElementById('new-parent-tracking').value || 'PROJECT';
    currentPct = 0;
  } else {
    const p = state.parents.find((x) => String(x.id) === String(selVal));
    mode = p?.tracking_mode || 'PROJECT';
    currentPct = Number(p?.progress_pct || 0);
  }

  if (mode === 'ROUTINE') {
    progPanel.open = false;
    progPanel.classList.add('hidden');
  } else {
    progPanel.classList.remove('hidden');
    const base = overrideBase !== null ? overrideBase : currentPct;
    const after = overrideAfter !== null ? overrideAfter : currentPct;
    setLogProgressUiValue(after, base);
  }
}

export function showWorkLogForm() {
  const card = document.getElementById('work-log-form-card');
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'start' });
}

function workLogDraftKey() {
  if (!state.user.id || state.readOnly || document.getElementById('log-edit-id').value
    || document.getElementById('log-from-plan-id').value) return null;
  return `opshub:log-draft:${state.user.id}:${state.selectedDate}`;
}

export function saveWorkLogDraft() {
  const key = workLogDraftKey();
  if (!key) return;
  const fields = Object.fromEntries(workLogDraftFields.map((id) => [id, document.getElementById(id).value]));
  try {
    if (fields['log-parent-select'] || fields['log-description'].trim() || fields['log-output'] || fields['log-external-link']) {
      localStorage.setItem(key, JSON.stringify(fields));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Keep form usable when storage is unavailable.
  }
}

export function restoreWorkLogDraft() {
  const key = workLogDraftKey();
  if (!key) return;
  let fields;
  try {
    fields = JSON.parse(localStorage.getItem(key));
  } catch {
    return;
  }
  if (!fields) return;
  for (const id of workLogDraftFields) {
    if (typeof fields[id] === 'string') document.getElementById(id).value = fields[id];
  }
  const select = document.getElementById('log-parent-select');
  document.getElementById('inline-new-parent-box').classList.toggle('hidden', select.value !== '__NEW__');
  refreshProjectTrigger(select);
  syncLogProgressVisibility();
  document.getElementById('log-extra-option').open = Boolean(fields['log-output'] || fields['log-external-link']);
  document.getElementById('log-save-status').textContent = 'Draf dari perangkat ini dipulihkan.';
}

export function resetWorkLogForm() {
  workLogUploads = { pending: 0 };
  document.getElementById('btn-submit-work-log').disabled = false;
  document.getElementById('work-log-form').inert = false;
  document.getElementById('log-edit-id').value = '';
  document.getElementById('log-from-plan-id').value = '';
  document.getElementById('from-plan-banner').classList.add('hidden');
  document.getElementById('log-form-heading').textContent = 'Catat Pekerjaan';
  document.getElementById('btn-cancel-edit-log').classList.add('hidden');
  document.getElementById('btn-submit-work-log').textContent = 'Simpan Pekerjaan';
  const select = document.getElementById('log-parent-select');
  select.value = '';
  refreshProjectTrigger(select);
  document.getElementById('log-save-status').textContent = '';
  document.getElementById('log-ai-result')?.classList.add('hidden');
  const aiStatus = document.getElementById('log-ai-status');
  if (aiStatus) aiStatus.textContent = '';
  document.querySelectorAll('#work-log-form .log-option').forEach((option) => { option.open = false; });
  document.getElementById('inline-new-parent-box').classList.add('hidden');
  document.getElementById('new-parent-title').value = '';
  document.getElementById('new-parent-tracking').value = 'PROJECT';
  document.getElementById('log-progress-panel').classList.add('hidden');
  document.getElementById('log-auto-complete').checked = true;
  state.logBaseProgress = 0;
  document.getElementById('log-time').value = nowTimeStr();
  document.getElementById('log-description').value = '';
  document.getElementById('log-output').value = '';
  document.getElementById('log-external-link').value = '';
  document.getElementById('log-doc-status').textContent = '';
  document.getElementById('log-doc-cards').innerHTML = '';
  document.getElementById('log-doc-files').value = '';
  document.getElementById('log-cash-rows').innerHTML = '';
}

export function resetPlanForm() {
  document.getElementById('plan-edit-id').value = '';
  document.getElementById('plan-text').value = '';
  document.getElementById('plan-target-date').value = addDays(state.selectedDate, 1);
  document.getElementById('btn-submit-plan').textContent = '+ Tambah Plan';
  document.getElementById('btn-cancel-plan-edit').classList.add('hidden');
}

export async function loadDailyView(dateStr) {
  if (state.selectedDate !== dateStr) {
    state.selectedDate = dateStr;
    resetWorkLogForm();
    restoreWorkLogDraft();
  }
  document.getElementById('daily-date').value = dateStr;
  document.getElementById('label-logs-date').textContent = dateStr;
  document.getElementById('log-form-date').textContent = new Date(`${dateStr}T00:00:00`).toLocaleDateString('id-ID', { dateStyle: 'long' });
  if (!document.getElementById('plan-edit-id').value) {
    document.getElementById('plan-target-date').value = addDays(dateStr, 1);
  }

  const data = await api('/daily', { params: withScopeParams({ date: dateStr }) });
  if (state.selectedDate !== dateStr) return;
  state.dailyData = data;

  document.getElementById('daily-time').value = (data.report.report_time || '17:00').slice(0, 5);
  document.getElementById('daily-general-note').value = data.report.general_note || '';

  renderCarryoverBox(data.carryover_plans || []);
  renderDailyLogsList(data.work_logs || []);
  renderTomorrowPlansList(data.tomorrow_plans || []);
}

function renderCarryoverBox(plans) {
  const box = document.getElementById('carryover-container');
  const list = document.getElementById('carryover-list');
  if (!plans.length) {
    box.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  list.innerHTML = plans
    .map(
      (p) => `
      <div class="plan-row" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:3px;">
            ${ownerBadgeHtml(p.owner_name)}
            <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
            <span class="badge badge-role">${esc(p.role_tag)}</span>
            <strong style="font-size:13px;">${esc(p.parent_title)}</strong>
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);">Target: ${esc(p.target_date)}</span>
          </div>
          <div style="font-size:13px;">${esc(p.plan_text)}</div>
        </div>
        ${
          !state.readOnly
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-primary" onclick="usePlanAsWorkLog(${p.id})">Eksekusi</button>
                <button type="button" class="btn btn-sm btn-outline" onclick="reschedulePlanItem(${p.id}, 1)" title="Geser ke besok">+1 Hr</button>
                <button type="button" class="btn btn-sm btn-outline" onclick="editPlanItem(${p.id}, 'carryover')">Edit</button>
                <button type="button" class="btn btn-sm btn-outline" onclick="changePlanStatus(${p.id}, 'CANCELLED')">Batal</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

export function createCashEntryRowDom(initial = {}) {
  const row = document.createElement('div');
  row.className = 'cash-entry-row';
  const cashId = initial.id || '';
  const txType = initial.tx_type || 'REIMBURSE';
  const amt = initial.amount_total !== undefined ? initial.amount_total : '';
  const reimb = initial.amount_reimbursed !== undefined ? initial.amount_reimbursed : 0;
  const reimbDate = initial.reimbursed_date || '';
  const label = initial.item_label || '';
  const rKey = initial.receipt_key || '';
  const notes = initial.notes || '';
  const isImageKey = rKey && !String(rKey).toLowerCase().endsWith('.pdf');

  row.innerHTML = `
    <div class="form-grid" style="align-items:end;">
      <div class="col-4">
        <label class="field-label">Jenis Kas</label>
        <select class="ce-type">
          <option value="REIMBURSE" ${txType === 'REIMBURSE' ? 'selected' : ''}>Klaim Reimburse</option>
          <option value="ADVANCE_OUT" ${txType === 'ADVANCE_OUT' ? 'selected' : ''}>Pakai Uang Muka</option>
          <option value="ADVANCE_IN" ${txType === 'ADVANCE_IN' ? 'selected' : ''}>Uang Muka Masuk</option>
          <option value="NON_REIMBURSE" ${txType === 'NON_REIMBURSE' ? 'selected' : ''}>Non-Reimburse</option>
        </select>
      </div>
      <div class="col-4">
        <label class="field-label">Keterangan</label>
        <input type="text" class="ce-label" value="${esc(label)}" placeholder="Item pengeluaran..." required />
      </div>
      <div class="col-4">
        <label class="field-label">Nominal (Rp)</label>
        <input type="number" class="ce-amount" min="0" step="any" value="${esc(amt)}" placeholder="0" required />
      </div>

      <div class="col-4 ce-reimb-wrap ${txType === 'REIMBURSE' ? '' : 'hidden'}">
        <label class="field-label">Sudah Diganti (Rp)</label>
        <input type="number" class="ce-reimbursed" min="0" step="any" value="${esc(reimb)}" placeholder="0" />
      </div>

      <div class="col-4">
        <label class="field-label">Nota / Bukti</label>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="file" class="ce-file" accept="image/*,application/pdf" style="font-size:11.5px;padding:5px;" />
          <input type="hidden" class="ce-receipt-key" value="${esc(rKey)}" />
        </div>
        <div class="ce-receipt-info" style="font-size:11px;margin-top:3px;color:var(--text-muted);display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${rKey ? `<a href="${receiptUrl(rKey)}" target="_blank" style="color:var(--text);font-weight:600;">Nota Tersimpan</a>` : ''}
          ${state.aiEnabled && isImageKey ? `<button type="button" class="btn btn-sm btn-outline ce-ocr-btn">Baca Nota</button>` : ''}
        </div>
      </div>

      <div class="col-4" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div class="ce-live-status" style="font-size:11.5px;font-weight:700;"></div>
        <button type="button" class="btn btn-sm btn-danger ce-remove">Hapus</button>
      </div>
      <input type="hidden" class="ce-id" value="${esc(cashId)}" />
      <input type="hidden" class="ce-reimbursed-date" value="${esc(reimbDate)}" />
      <input type="hidden" class="ce-notes" value="${esc(notes)}" />
    </div>
  `;

  const typeSel = row.querySelector('.ce-type');
  const labelInput = row.querySelector('.ce-label');
  const amtInput = row.querySelector('.ce-amount');
  const reimbWrap = row.querySelector('.ce-reimb-wrap');
  const reimbInput = row.querySelector('.ce-reimbursed');
  const liveStatus = row.querySelector('.ce-live-status');
  const fileInput = row.querySelector('.ce-file');
  const keyInput = row.querySelector('.ce-receipt-key');
  const notesInput = row.querySelector('.ce-notes');
  const infoBox = row.querySelector('.ce-receipt-info');

  function refreshLiveBadge() {
    const t = typeSel.value;
    reimbWrap.classList.toggle('hidden', t !== 'REIMBURSE');
    const total = Number(amtInput.value || 0);
    const paid = Number(reimbInput.value || 0);
    if (t !== 'REIMBURSE') {
      liveStatus.innerHTML = statusBadgeHtml(t, t);
      return;
    }
    let st = 'UNPAID';
    if (paid > 0 && paid < total) st = 'PARTIAL';
    else if (total > 0 && paid >= total) st = 'PAID';
    const sisa = Math.max(0, total - paid);
    liveStatus.innerHTML = `${statusBadgeHtml(st, 'REIMBURSE')} ${sisa > 0 ? `<div style="color:var(--swiss-red);margin-top:2px;">Sisa: ${formatRp(sisa)}</div>` : ''}`;
  }

  async function runRowOcr(btn) {
    const rk = keyInput.value;
    if (!rk) return;
    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = 'Membaca...';
    try {
      const res = await api('/receipts/ocr', { method: 'POST', body: { receipt_key: rk } });
      if (res.item_label && !labelInput.value.trim()) labelInput.value = res.item_label;
      if (res.amount_total && (!amtInput.value || Number(amtInput.value) <= 0)) amtInput.value = String(res.amount_total);
      if (res.notes && !notesInput.value.trim()) notesInput.value = res.notes;
      refreshLiveBadge();
      showToast('Hasil OCR nota dimasukkan. Periksa sebelum menyimpan.');
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  infoBox.addEventListener('click', (e) => {
    const ocrBtn = e.target.closest('.ce-ocr-btn');
    if (ocrBtn) runRowOcr(ocrBtn);
  });

  typeSel.addEventListener('change', refreshLiveBadge);
  amtInput.addEventListener('input', refreshLiveBadge);
  reimbInput.addEventListener('input', refreshLiveBadge);
  row.querySelector('.ce-remove').addEventListener('click', () => row.remove());

  fileInput.addEventListener('change', async () => {
    if (!fileInput.files || !fileInput.files[0]) return;
    const uploads = workLogUploads;
    uploads.pending++;
    fileInput.disabled = true;
    infoBox.textContent = 'Mengunggah...';
    try {
      const up = await uploadReceiptFile(fileInput.files[0]);
      if (uploads !== workLogUploads || !row.isConnected) return;
      keyInput.value = up.receipt_key;
      const sizeNote = up.compressed
        ? ` (${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)})`
        : ` (${formatBytes(up.finalSize)})`;
      const canOcr = state.aiEnabled && !String(up.receipt_key).toLowerCase().endsWith('.pdf');
      infoBox.innerHTML = `<a href="${receiptUrl(up.receipt_key)}" target="_blank" style="color:var(--text);font-weight:600;">Terunggah${esc(sizeNote)}</a>`
        + (canOcr ? ` <button type="button" class="btn btn-sm btn-outline ce-ocr-btn">Baca Nota (AI)</button>` : '');
    } catch (err) {
      infoBox.textContent = err.message;
    } finally {
      fileInput.disabled = false;
      uploads.pending--;
    }
  });

  refreshLiveBadge();
  return row;
}

function createWorkDocCardDom({ file_key, caption = '', is_pdf = false, sizeInfo = '' }) {
  const card = document.createElement('div');
  card.className = 'doc-item-card';
  const pdfFlag = is_pdf || String(file_key).toLowerCase().endsWith('.pdf');
  const url = receiptUrl(file_key);

  card.innerHTML = `
    <input type="hidden" class="wd-file-key" value="${esc(file_key)}" />
    <div class="doc-item-thumb">
      ${
        pdfFlag
          ? `<a href="${url}" target="_blank" style="font-weight:700;font-size:12px;color:var(--text);text-decoration:underline;">PDF (${esc(file_key.slice(-10))})</a>`
          : `<a href="${url}" target="_blank" style="width:100%;height:100%;display:block;"><img src="${url}" alt="Bukti Kerja" /></a>`
      }
    </div>
    ${sizeInfo ? `<div style="font-size:10.5px;color:var(--success);font-weight:600;">${esc(sizeInfo)}</div>` : ''}
    <input type="text" class="wd-caption" value="${esc(caption)}" placeholder="Keterangan bukti..." style="padding:6px 8px;font-size:12px;" />
    <button type="button" class="btn btn-sm btn-danger wd-remove" style="width:100%;">Hapus</button>
  `;

  card.querySelector('.wd-remove').addEventListener('click', () => card.remove());
  return card;
}

async function handleWorkDocFilesUpload(filesList) {
  if (state.readOnly) return;
  const files = Array.from(filesList || []);
  if (!files.length) return;
  const statusEl = document.getElementById('log-doc-status');
  const grid = document.getElementById('log-doc-cards');
  document.getElementById('log-evidence-option').open = true;
  const uploads = workLogUploads;
  uploads.pending++;
  statusEl.textContent = `Mengunggah ${files.length} berkas...`;

  let failures = 0;
  for (const rawFile of files) {
    try {
      const up = await uploadReceiptFile(rawFile);
      if (uploads !== workLogUploads) return;
      const sizeText = up.compressed
        ? `${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)}`
        : formatBytes(up.finalSize);
      grid.appendChild(
        createWorkDocCardDom({
          file_key: up.receipt_key,
          caption: '',
          is_pdf: rawFile.type === 'application/pdf',
          sizeInfo: sizeText,
        })
      );
    } catch {
      if (uploads !== workLogUploads) return;
      failures++;
    }
  }
  uploads.pending--;
  const uploaded = grid.childElementCount;
  statusEl.textContent = `${uploaded} bukti terlampir.` + (failures ? ` ${failures} berkas gagal diunggah. Coba unggah lagi.` : '');
}

function renderDailyLogsList(logs) {
  const container = document.getElementById('daily-logs-list');
  if (!logs.length) {
    container.innerHTML = `<div class="empty-state">Belum ada pekerjaan tercatat pada tanggal ini.</div>`;
    return;
  }

  container.innerHTML = logs
    .map((lg) => {
      const cashHtml = (lg.cash_entries || [])
        .map(
          (ce) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:var(--surface-subtle);border:1px solid var(--border);border-radius:6px;margin-top:6px;font-size:12px;">
            <div>
              ${statusBadgeHtml(ce.reimburse_status, ce.tx_type)}
              <strong style="margin-left:6px;">${esc(ce.item_label)}</strong>
              ${ce.receipt_key ? `<a href="${receiptUrl(ce.receipt_key)}" target="_blank" style="margin-left:8px;color:var(--text);text-decoration:underline;font-weight:600;">Nota</a>` : ''}
            </div>
            <div class="mono-num" style="font-weight:700;">
              ${formatRp(ce.amount_total)}
              ${
                ce.tx_type === 'REIMBURSE' && ce.outstanding > 0
                  ? `<span style="color:var(--swiss-red);font-weight:600;margin-left:6px;">(Sisa: ${formatRp(ce.outstanding)})</span>`
                  : ''
              }
            </div>
          </div>
        `
        )
        .join('');

      return `
        <div class="log-item">
          <div class="log-meta">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${ownerBadgeHtml(lg.owner_name)}
              <span style="font-family:var(--font-mono);font-weight:700;background:var(--primary);color:var(--on-primary);padding:2px 7px;border-radius:4px;font-size:11.5px;">${esc((lg.log_time || '').slice(0, 5))}</span>
              <span class="badge badge-entity" style="background:${esc(lg.entity_color)}">${esc(lg.entity_code)}</span>
              <span class="badge badge-role">${esc(lg.role_tag)}</span>
              <strong style="font-size:13.5px;">${esc(lg.parent_title)}</strong>
              ${
                lg.tracking_mode === 'ROUTINE'
                  ? `<span class="badge status-NON_REIMBURSE">Rutin</span>`
                  : lg.progress_after !== null && lg.progress_after !== undefined
                    ? `<span class="badge ${lg.progress_after >= 100 ? 'status-PAID' : 'badge-role'}">${lg.progress_before ?? lg.progress_after}% -> ${lg.progress_after}%</span>`
                    : ''
              }
            </div>
            ${
              !state.readOnly
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-outline" onclick="duplicateDailyWorkLog(${lg.id})" title="Salin ke log baru">Duplikat</button>
                    <button type="button" class="btn btn-sm btn-outline" onclick="editWorkLog(${lg.id})">Edit</button>
                    <button type="button" class="btn btn-sm btn-danger" onclick="removeWorkLog(${lg.id})">Hapus</button>
                  </div>`
                : ''
            }
          </div>
          <div style="white-space:pre-line;color:var(--text);margin-top:4px;">${esc(lg.work_description)}</div>
          ${lg.output_summary ? `<div style="margin-top:6px;font-size:12px;font-weight:600;color:var(--text-muted);">Output: ${esc(lg.output_summary)}</div>` : ''}
          ${
            lg.external_link
              ? `<div style="margin-top:4px;font-size:12px;"><a href="${esc(lg.external_link)}" target="_blank" rel="noopener noreferrer" style="color:var(--text);text-decoration:underline;font-weight:600;">${esc(lg.external_link)}</a></div>`
              : ''
          }
          ${
            (lg.attachments || []).length
              ? `<div class="log-doc-strip">
                  ${lg.attachments
                    .map((att, idx) => {
                      const u = receiptUrl(att.file_key);
                      const isPdf = att.is_pdf || String(att.file_key).toLowerCase().endsWith('.pdf');
                      const cap = att.caption ? esc(att.caption) : `Bukti #${idx + 1}`;
                      return isPdf
                        ? `<a href="${u}" target="_blank" class="log-doc-pill">[PDF] ${cap}</a>`
                        : `<a href="${u}" target="_blank" class="log-doc-pill"><img src="${u}" alt="${cap}" /><span>${cap}</span></a>`;
                    })
                    .join('')}
                </div>`
              : ''
          }
          ${cashHtml}
        </div>
      `;
    })
    .join('');
}

function renderTomorrowPlansList(plans) {
  const wrap = document.getElementById('tomorrow-plans-list');
  if (!plans.length) {
    wrap.innerHTML = `<div class="empty-state">Belum ada rencana lanjutan dari tanggal ini.</div>`;
    return;
  }
  wrap.innerHTML = plans
    .map(
      (p) => `
      <div class="plan-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
            ${ownerBadgeHtml(p.owner_name)}
            <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
            <strong>${esc(p.parent_title)}</strong>
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);">Target: ${esc(p.target_date)} · ${esc(p.status)}</span>
          </div>
          <div style="margin-top:3px;">${esc(p.plan_text)}</div>
        </div>
        ${
          !state.readOnly
            ? `<div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-sm btn-outline" onclick="editPlanItem(${p.id}, 'tomorrow')">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" onclick="removePlanItem(${p.id})">Hapus</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

export async function quickLogForParent(parentId) {
  if (state.readOnly) return;
  await callbacks.switchView('daily', state.today);
  resetWorkLogForm();
  const select = document.getElementById('log-parent-select');
  select.value = String(parentId);
  refreshProjectTrigger(select);
  syncLogProgressVisibility();
  showWorkLogForm();
  document.getElementById('log-description').focus();
}

export async function duplicateWorkLogPayload(lg) {
  if (state.readOnly || !lg) return;
  await callbacks.switchView('daily', state.today);
  resetWorkLogForm();
  const select = document.getElementById('log-parent-select');
  select.value = String(lg.parent_id);
  refreshProjectTrigger(select);
  syncLogProgressVisibility();
  document.getElementById('log-time').value = nowTimeStr();
  document.getElementById('log-description').value = lg.work_description || '';
  document.getElementById('log-output').value = lg.output_summary || '';
  document.getElementById('log-external-link').value = lg.external_link || '';
  document.getElementById('log-extra-option').open = Boolean(lg.output_summary || lg.external_link);
  saveWorkLogDraft();
  showWorkLogForm();
  document.getElementById('log-save-status').textContent = 'Disalin sebagai log baru. Periksa lalu simpan.';
  document.getElementById('log-description').focus();
}

// =========================================================================
// GLOBAL WORK LOG SEARCH & PROJECT TIMELINE DIALOG
// =========================================================================
export function openLogSearchDialog({ parentId = 0, q = '' } = {}) {
  const dialog = document.getElementById('dialog-log-search');
  if (!dialog) return;
  logSearchState = { parentId: Number(parentId || 0), page: 1 };
  document.getElementById('ls-query').value = q;
  document.getElementById('ls-date-from').value = '';
  document.getElementById('ls-date-to').value = '';
  document.getElementById('log-search-parent-summary').classList.add('hidden');
  document.getElementById('btn-log-search-quick-add').classList.toggle('hidden', !logSearchState.parentId || state.readOnly);

  if (logSearchState.parentId > 0) {
    const p = state.parents.find((x) => Number(x.id) === logSearchState.parentId);
    document.getElementById('log-search-title').textContent = p ? p.title : 'Timeline Proyek';
    document.getElementById('log-search-subtitle').textContent = p ? `[${p.entity_code}] ${p.entity_name} · ${p.role_tag}` : '';
  } else {
    document.getElementById('log-search-title').textContent = 'Cari Riwayat Pekerjaan';
    document.getElementById('log-search-subtitle').textContent = 'Telusuri seluruh log kerja lintas tanggal dan proyek.';
  }

  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute('open', 'open');
  runLogSearch(1);
}

async function runLogSearch(page = 1) {
  logSearchState.page = page;
  const statusEl = document.getElementById('log-search-status');
  const resultsEl = document.getElementById('log-search-results');
  const summaryEl = document.getElementById('log-search-parent-summary');
  statusEl.textContent = 'Mencari riwayat pekerjaan...';

  try {
    const res = await api('/logs/search', {
      params: withScopeParams({
        q: document.getElementById('ls-query').value.trim(),
        parent_id: logSearchState.parentId || '',
        date_from: document.getElementById('ls-date-from').value,
        date_to: document.getElementById('ls-date-to').value,
        page,
      }),
    });
    statusEl.textContent = '';

    if (res.parent_summary) {
      const ps = res.parent_summary;
      document.getElementById('log-search-title').textContent = ps.title;
      document.getElementById('log-search-subtitle').textContent =
        `[${ps.entity_code}] ${ps.entity_name} · ${ps.role_tag} · ${ps.status}`;
      summaryEl.innerHTML = `
        <div class="parent-summary-grid">
          <div>
            <span style="color:var(--text-muted);">Status / Progres</span>
            <strong>${ps.tracking_mode === 'ROUTINE' ? `${ps.log_count}x Rutin` : `${ps.progress_pct}%`}</strong>
          </div>
          <div>
            <span style="color:var(--text-muted);">Total Log</span>
            <strong>${ps.log_count} Log</strong>
          </div>
          <div>
            <span style="color:var(--text-muted);">Piutang Reimburse</span>
            <strong style="color:${ps.reimburse_unpaid > 0 ? 'var(--swiss-red)' : 'var(--text)'};">${formatRp(ps.reimburse_unpaid)}</strong>
          </div>
          <div>
            <span style="color:var(--text-muted);">Saldo Uang Muka</span>
            <strong>${formatRp(ps.advance_balance)}</strong>
          </div>
        </div>
        ${ps.tracking_mode === 'PROJECT' ? `<div style="margin-top:6px;">${renderProgressBarHtml(ps.progress_pct, 6)}</div>` : ''}
        ${
          (ps.pending_plans || []).length
            ? `<div style="margin-top:8px;font-size:12px;color:var(--text-muted);">
                <strong>Rencana Aktif (${ps.pending_plans.length}):</strong>
                ${ps.pending_plans.slice(0, 3).map((pl) => `<div style="margin-top:2px;">• [${esc(pl.target_date)}] ${esc(pl.plan_text)}</div>`).join('')}
              </div>`
            : ''
        }
      `;
      summaryEl.classList.remove('hidden');
    } else {
      summaryEl.classList.add('hidden');
    }

    const logs = res.logs || [];
    if (!logs.length) {
      resultsEl.innerHTML = `<div class="empty-state">Tidak ada log pekerjaan yang cocok.</div>`;
      return;
    }

    const pg = res.pagination;
    resultsEl.innerHTML = logs
      .map(
        (lg) => `
        <div class="feed-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${ownerBadgeHtml(lg.owner_name)}
              <span style="font-family:var(--font-mono);font-weight:700;font-size:11.5px;">${esc(lg.report_date)} ${esc(lg.log_time)}</span>
              <span class="badge badge-entity" style="background:${esc(lg.entity_color)}">${esc(lg.entity_code)}</span>
              <strong style="font-size:12.5px;">${esc(lg.parent_title)}</strong>
              ${
                lg.tracking_mode !== 'ROUTINE' && lg.progress_after !== null
                  ? `<span class="badge badge-role">${lg.progress_before ?? lg.progress_after}% -> ${lg.progress_after}%</span>`
                  : ''
              }
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-sm btn-outline" data-ls-jump-date="${esc(lg.report_date)}">Buka Hari</button>
              ${!state.readOnly ? `<button type="button" class="btn btn-sm btn-outline" data-ls-dup-idx="${logs.indexOf(lg)}">Duplikat</button>` : ''}
            </div>
          </div>
          <div style="white-space:pre-line;font-size:13px;">${esc(lg.work_description)}</div>
          ${lg.output_summary ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">Output: ${esc(lg.output_summary)}</div>` : ''}
          ${lg.cash_count > 0 ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Kas terkait: ${lg.cash_count} item (${formatRp(lg.cash_total)})</div>` : ''}
        </div>
      `
      )
      .join('')
      + (pg && pg.last_page > 1
        ? `<div class="ledger-pagination">
            <button type="button" class="btn btn-outline" data-ls-page="${pg.page - 1}" ${pg.page <= 1 ? 'disabled' : ''}>Sebelumnya</button>
            <span>Halaman ${pg.page} dari ${pg.last_page} · ${pg.total} log</span>
            <button type="button" class="btn btn-outline" data-ls-page="${pg.page + 1}" ${pg.page >= pg.last_page ? 'disabled' : ''}>Berikutnya</button>
          </div>`
        : '');

    resultsEl._logs = logs;
  } catch (err) {
    statusEl.textContent = `Gagal mencari: ${err.message}`;
  }
}

function initWorkLogSuggestions() {
  const button = document.getElementById('btn-suggest-log');
  if (!button) return;
  const status = document.getElementById('log-ai-status');
  const result = document.getElementById('log-ai-result');
  const description = document.getElementById('log-description');
  const project = document.getElementById('log-parent-select');
  const output = document.getElementById('log-output');
  let pending;
  const context = () => JSON.stringify([
    state.selectedDate, description.value, output.value, project.value,
    document.getElementById('log-edit-id').value, document.getElementById('log-from-plan-id').value,
  ]);

  button.addEventListener('click', async () => {
    const note = description.value.trim();
    if (!note) {
      status.textContent = 'Tulis catatan pekerjaan dulu.';
      description.focus();
      return;
    }
    const before = context();
    pending = null;
    button.disabled = true;
    result.classList.add('hidden');
    status.textContent = 'Menyiapkan saran AI...';
    try {
      const draft = await api('/daily/log/suggest', {
        method: 'POST', body: { note, parent_id: Number(project.value) || null },
      });
      if (before !== context()) {
        status.textContent = 'Form telah berubah. Minta saran lagi untuk catatan yang sekarang.';
        return;
      }
      pending = { draft, before };
      const parent = state.parents.find((item) => item.id === Number(draft.parent_id));
      document.getElementById('log-ai-project').textContent = parent ? `Proyek: ${parent.title}` : 'Pilih proyek sendiri.';
      document.getElementById('log-ai-description').textContent = draft.description;
      document.getElementById('log-ai-output').textContent = draft.output ? `Hasil: ${draft.output}` : '';
      document.getElementById('log-ai-follow-up').textContent = draft.follow_up ? `Tindak lanjut: ${draft.follow_up}` : '';
      status.textContent = 'Periksa saran sebelum dipakai.';
      result.classList.remove('hidden');
    } catch (err) {
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('btn-apply-log-suggestion').addEventListener('click', () => {
    if (!pending || pending.before !== context()) {
      status.textContent = 'Form telah berubah. Minta saran lagi untuk catatan yang sekarang.';
      result.classList.add('hidden');
      return;
    }
    const { draft } = pending;
    if (!project.value && Array.from(project.options).some((option) => option.value === String(draft.parent_id))) {
      project.value = String(draft.parent_id);
      project.dispatchEvent(new Event('change', { bubbles: true }));
    }
    description.value = draft.description;
    if (!output.value && draft.output) {
      output.value = draft.output;
      document.getElementById('log-extra-option').open = true;
    }
    const planText = document.getElementById('plan-text');
    if (draft.follow_up && !planText.value) {
      planText.value = draft.follow_up;
      const planParent = document.getElementById('plan-parent-select');
      if (!planParent.value && Number(project.value)) {
        planParent.value = project.value;
        refreshProjectTrigger(planParent);
      }
    }
    saveWorkLogDraft();
    result.classList.add('hidden');
    status.textContent = 'Saran sudah masuk ke form. Periksa sebelum menyimpan.';
    description.focus();
  });
}

export function registerDailyGlobals() {
  window.jumpAndExecutePlan = async function (planId) {
    await callbacks.switchView('daily', state.today);
    window.usePlanAsWorkLog(planId);
  };

  window.usePlanAsWorkLog = function (planId) {
    if (state.readOnly) return;
    const plan = (state.dailyData?.carryover_plans || []).find((x) => Number(x.id) === Number(planId));
    if (!plan) return;
    resetWorkLogForm();
    const select = document.getElementById('log-parent-select');
    select.value = String(plan.parent_id);
    refreshProjectTrigger(select);
    syncLogProgressVisibility();
    document.getElementById('log-description').value = plan.plan_text;
    document.getElementById('log-from-plan-id').value = String(plan.id);
    document.getElementById('from-plan-text').textContent = `Rencana: "${plan.plan_text}"`;
    document.getElementById('from-plan-banner').classList.remove('hidden');
    showWorkLogForm();
  };

  window.reschedulePlanItem = async function (planId, days = 1) {
    if (state.readOnly) return;
    try {
      const res = await api('/plans/reschedule', { method: 'POST', body: { id: planId, days } });
      showToast(`Rencana digeser ke ${res.target_date}.`);
      await callbacks.refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch (err) {
      showToast(err.message);
    }
  };

  window.editPlanItem = function (planId, source = 'tomorrow') {
    if (state.readOnly) return;
    const list = source === 'carryover'
      ? (state.dailyData?.carryover_plans || [])
      : (state.dailyData?.tomorrow_plans || []);
    const plan = list.find((x) => Number(x.id) === Number(planId));
    if (!plan) return;
    document.getElementById('plan-edit-id').value = String(plan.id);
    const parentSel = document.getElementById('plan-parent-select');
    parentSel.value = String(plan.parent_id);
    refreshProjectTrigger(parentSel);
    document.getElementById('plan-target-date').value = plan.target_date;
    document.getElementById('plan-text').value = plan.plan_text;
    document.getElementById('btn-submit-plan').textContent = 'Simpan Plan';
    document.getElementById('btn-cancel-plan-edit').classList.remove('hidden');
    document.getElementById('plan-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('plan-text').focus();
  };

  window.changePlanStatus = async function (planId, status) {
    await api('/plans/status', { method: 'POST', body: { id: planId, status } });
    showToast('Status rencana diperbarui.');
    await callbacks.refreshBootstrap();
    await loadDailyView(state.selectedDate);
  };

  window.removePlanItem = async function (planId) {
    const ok = await showConfirm({
      title: 'Hapus Rencana',
      message: 'Hapus rencana kerja lanjutan ini?',
      okText: 'Hapus',
      danger: true,
    });
    if (!ok) return;
    await api('/plans/delete', { method: 'POST', body: { id: planId } });
    showToast('Rencana dihapus.');
    await callbacks.refreshBootstrap();
    await loadDailyView(state.selectedDate);
  };

  window.duplicateDailyWorkLog = function (logId) {
    const lg = (state.dailyData?.work_logs || []).find((x) => Number(x.id) === Number(logId));
    if (lg) duplicateWorkLogPayload(lg);
  };

  window.editWorkLog = function (logId) {
    if (state.readOnly) return;
    const lg = (state.dailyData?.work_logs || []).find((x) => Number(x.id) === Number(logId));
    if (!lg) return;
    resetWorkLogForm();
    document.getElementById('log-edit-id').value = String(lg.id);
    document.getElementById('log-form-heading').textContent = 'Edit Pekerjaan';
    document.getElementById('btn-cancel-edit-log').classList.remove('hidden');
    document.getElementById('btn-submit-work-log').textContent = 'Perbarui Log';
    const select = document.getElementById('log-parent-select');
    select.value = String(lg.parent_id);
    refreshProjectTrigger(select);
    syncLogProgressVisibility(lg.progress_before ?? null, lg.progress_after ?? null);
    document.getElementById('log-time').value = (lg.log_time || '09:00').slice(0, 5);
    document.getElementById('log-description').value = lg.work_description || '';
    document.getElementById('log-output').value = lg.output_summary || '';
    document.getElementById('log-external-link').value = lg.external_link || '';

    document.getElementById('log-extra-option').open = Boolean(lg.output_summary || lg.external_link);
    document.getElementById('log-evidence-option').open = Boolean(lg.attachments?.length);
    document.getElementById('log-cash-option').open = Boolean(lg.cash_entries?.length);
    const docBox = document.getElementById('log-doc-cards');
    (lg.attachments || []).forEach((att) => {
      docBox.appendChild(createWorkDocCardDom(att));
    });

    const cashBox = document.getElementById('log-cash-rows');
    (lg.cash_entries || []).forEach((ce) => {
      cashBox.appendChild(createCashEntryRowDom(ce));
    });
    showWorkLogForm();
  };

  window.removeWorkLog = async function (logId) {
    if (state.readOnly) return;
    const ok = await showConfirm({
      title: 'Hapus Pekerjaan',
      message: 'Hapus catatan pekerjaan ini beserta item kas yang melekat? Progres proyek dan rencana terkait akan diselaraskan otomatis.',
      okText: 'Hapus',
      danger: true,
    });
    if (!ok) return;
    await api('/daily/log/delete', { method: 'POST', body: { id: logId } });
    showToast('Log pekerjaan dihapus.');
    await callbacks.refreshBootstrap();
    await loadDailyView(state.selectedDate);
  };
}

export function bindDailyEvents() {
  initProjectPicker();
  initWorkLogSuggestions();

  document.getElementById('btn-open-log-search')?.addEventListener('click', () => openLogSearchDialog());
  document.getElementById('log-search-close')?.addEventListener('click', () => document.getElementById('dialog-log-search').close());
  document.getElementById('btn-log-search-quick-add')?.addEventListener('click', () => {
    document.getElementById('dialog-log-search').close();
    if (logSearchState.parentId > 0) quickLogForParent(logSearchState.parentId);
  });
  document.getElementById('log-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runLogSearch(1);
  });
  document.getElementById('log-search-results')?.addEventListener('click', (e) => {
    const pageBtn = e.target.closest('[data-ls-page]');
    if (pageBtn) {
      runLogSearch(Number(pageBtn.dataset.lsPage));
      return;
    }
    const jumpBtn = e.target.closest('[data-ls-jump-date]');
    if (jumpBtn) {
      document.getElementById('dialog-log-search').close();
      callbacks.switchView('daily', jumpBtn.dataset.lsJumpDate);
      return;
    }
    const dupBtn = e.target.closest('[data-ls-dup-idx]');
    if (dupBtn) {
      const logs = document.getElementById('log-search-results')._logs || [];
      const lg = logs[Number(dupBtn.dataset.lsDupIdx)];
      document.getElementById('dialog-log-search').close();
      if (lg) duplicateWorkLogPayload(lg);
    }
  });

  // Daily date controls
  document.getElementById('daily-date').addEventListener('change', (e) => {
    if (e.target.value) callbacks.switchView('daily', e.target.value);
  });
  document.getElementById('btn-prev-day').addEventListener('click', () => {
    callbacks.switchView('daily', addDays(state.selectedDate, -1));
  });
  document.getElementById('btn-today').addEventListener('click', () => {
    callbacks.switchView('daily', state.today);
  });
  document.getElementById('btn-next-day').addEventListener('click', () => {
    callbacks.switchView('daily', addDays(state.selectedDate, 1));
  });

  document.getElementById('btn-save-daily-header').addEventListener('click', async () => {
    try {
      await api('/daily/header', {
        method: 'POST',
        body: {
          report_date: state.selectedDate,
          report_time: document.getElementById('daily-time').value,
          general_note: document.getElementById('daily-general-note').value,
        },
      });
      showToast('Identitas tanggal disimpan.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Work log form controls
  const workLogForm = document.getElementById('work-log-form');
  workLogForm.addEventListener('input', (event) => {
    if (workLogDraftFields.includes(event.target.id)) saveWorkLogDraft();
  });
  workLogForm.addEventListener('change', (event) => {
    if (workLogDraftFields.includes(event.target.id)) saveWorkLogDraft();
  });
  workLogForm.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      workLogForm.requestSubmit();
    }
  });
  workLogForm.addEventListener('invalid', (event) => {
    const option = event.target.closest('.log-option');
    if (option) option.open = true;
  }, true);

  document.getElementById('log-parent-select').addEventListener('change', (e) => {
    const isNew = e.target.value === '__NEW__';
    document.getElementById('inline-new-parent-box').classList.toggle('hidden', !isNew);
    syncLogProgressVisibility();
    if (isNew) document.getElementById('new-parent-title').focus();
  });

  document.getElementById('new-parent-tracking').addEventListener('change', () => {
    syncLogProgressVisibility();
  });

  document.getElementById('log-progress-slider').addEventListener('input', (e) => {
    setLogProgressUiValue(e.target.value);
  });
  document.getElementById('log-progress-num').addEventListener('input', (e) => {
    setLogProgressUiValue(e.target.value);
  });
  document.querySelectorAll('#log-progress-panel .chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => setLogProgressUiValue(chip.dataset.pct));
  });

  document.getElementById('btn-clear-from-plan').addEventListener('click', () => {
    document.getElementById('log-from-plan-id').value = '';
    document.getElementById('from-plan-banner').classList.add('hidden');
  });

  document.getElementById('btn-cancel-edit-log').addEventListener('click', () => {
    resetWorkLogForm();
    restoreWorkLogDraft();
  });

  // Work evidence picker + Ctrl+V screenshot paste
  const docFileInput = document.getElementById('log-doc-files');
  document.getElementById('btn-pick-work-docs').addEventListener('click', () => {
    docFileInput.value = '';
    docFileInput.click();
  });
  docFileInput.addEventListener('change', () => {
    handleWorkDocFilesUpload(docFileInput.files);
  });

  workLogForm.addEventListener('paste', (e) => {
    if (state.readOnly) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => {
        const blob = it.getAsFile();
        return blob
          ? new File([blob], `screenshot_${Date.now()}.png`, { type: blob.type || 'image/png' })
          : null;
      })
      .filter(Boolean);

    if (imgFiles.length > 0) {
      e.preventDefault();
      showToast('Mengunggah tangkapan layar...');
      handleWorkDocFilesUpload(imgFiles);
    }
  });

  document.getElementById('btn-add-cash-row').addEventListener('click', () => {
    document.getElementById('log-cash-rows').appendChild(createCashEntryRowDom());
  });

  workLogForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submit = document.getElementById('btn-submit-work-log');
    const status = document.getElementById('log-save-status');
    if (submit.disabled) return;
    if (workLogUploads.pending) {
      status.textContent = 'Tunggu sampai bukti selesai diunggah sebelum menyimpan.';
      return;
    }
    const uploads = workLogUploads;
    const draftKey = workLogDraftKey();
    const savedDate = state.selectedDate;
    let submittedDraft;
    if (draftKey) {
      try { submittedDraft = localStorage.getItem(draftKey); } catch { /* ignore */ }
    }
    const selVal = document.getElementById('log-parent-select').value;
    let parentId = 0;
    let newParent = null;

    if (selVal === '__NEW__') {
      newParent = {
        entity_id: Number(document.getElementById('new-parent-entity').value),
        title: document.getElementById('new-parent-title').value,
        role_tag: document.getElementById('new-parent-role').value,
        tracking_mode: document.getElementById('new-parent-tracking').value,
      };
    } else {
      parentId = Number(selVal);
    }

    const progPanelVisible = !document.getElementById('log-progress-panel').classList.contains('hidden');
    const progressAfterVal = progPanelVisible
      ? Number(document.getElementById('log-progress-num').value || 0)
      : null;

    const workAttachments = [];
    document.querySelectorAll('#log-doc-cards .doc-item-card').forEach((card) => {
      const fk = card.querySelector('.wd-file-key')?.value;
      if (fk) {
        workAttachments.push({
          file_key: fk,
          caption: card.querySelector('.wd-caption')?.value || '',
        });
      }
    });

    const cashEntries = [];
    document.querySelectorAll('#log-cash-rows .cash-entry-row').forEach((row) => {
      cashEntries.push({
        id: Number(row.querySelector('.ce-id')?.value || 0) || null,
        tx_type: row.querySelector('.ce-type').value,
        item_label: row.querySelector('.ce-label').value,
        amount_total: Number(row.querySelector('.ce-amount').value || 0),
        amount_reimbursed: Number(row.querySelector('.ce-reimbursed').value || 0),
        reimbursed_date: row.querySelector('.ce-reimbursed-date')?.value || null,
        receipt_key: row.querySelector('.ce-receipt-key').value,
        notes: row.querySelector('.ce-notes').value,
      });
    });

    submit.disabled = true;
    e.currentTarget.inert = true;
    const form = e.currentTarget;
    status.textContent = 'Menyimpan pekerjaan...';
    try {
      await api('/daily/log/save', {
        method: 'POST',
        body: {
          id: Number(document.getElementById('log-edit-id').value || 0),
          report_date: state.selectedDate,
          log_time: document.getElementById('log-time').value,
          parent_id: parentId,
          new_parent: newParent,
          work_description: document.getElementById('log-description').value,
          output_summary: document.getElementById('log-output').value,
          progress_after: progressAfterVal,
          auto_complete_parent: document.getElementById('log-auto-complete').checked,
          external_link: document.getElementById('log-external-link').value,
          attachments: workAttachments,
          from_plan_id: document.getElementById('log-from-plan-id').value || null,
          cash_entries: cashEntries,
        },
      });
    } catch (err) {
      if (uploads === workLogUploads) status.textContent = `Gagal menyimpan: ${err.message}`;
      else showToast(`Gagal menyimpan pekerjaan pada ${savedDate}.`);
      return;
    } finally {
      if (uploads === workLogUploads) {
        submit.disabled = false;
        form.inert = false;
      }
    }

    if (draftKey) {
      try {
        if (localStorage.getItem(draftKey) === submittedDraft) localStorage.removeItem(draftKey);
      } catch {
        // Server save already succeeded.
      }
    }
    if (uploads === workLogUploads) {
      resetWorkLogForm();
      if (!draftKey) restoreWorkLogDraft();
      status.textContent = 'Pekerjaan tersimpan.';
    }
    try {
      await callbacks.refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch {
      showToast('Pekerjaan tersimpan. Daftar belum berhasil diperbarui.');
    }
  });

  // Plans form (create & edit)
  document.getElementById('btn-cancel-plan-edit').addEventListener('click', resetPlanForm);
  document.getElementById('plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const editId = Number(document.getElementById('plan-edit-id').value || 0);
      await api('/plans/save', {
        method: 'POST',
        body: {
          id: editId,
          source_date: state.selectedDate,
          target_date: document.getElementById('plan-target-date').value,
          parent_id: Number(document.getElementById('plan-parent-select').value),
          plan_text: document.getElementById('plan-text').value,
        },
      });
      resetPlanForm();
      showToast(editId > 0 ? 'Rencana kerja diperbarui.' : 'Rencana kerja disimpan.');
      await callbacks.refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch (err) {
      showToast(err.message);
    }
  });
}
