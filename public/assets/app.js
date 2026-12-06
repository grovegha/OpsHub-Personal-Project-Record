/**
 * OpsHub Laravel Edition — Frontend Controller
 * Includes:
 * 1. Client-Side Image Compression (~150-250 KB Canvas JPEG Optimizer)
 * 2. 1-Click JSON Backup Import & Restore
 * 3. Indexed Receipt Proof Appendix for Finance PDF Claims
 */

const state = {
  csrfToken: document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
  mode: '',
  today: new Date().toISOString().slice(0, 10),
  selectedDate: new Date().toISOString().slice(0, 10),
  activeView: 'daily',
  activePeriod: 'monthly',
  entities: [],
  parents: [],
  dailyData: null,
  lastReportData: null,
  logBaseProgress: 0,
  deferredPwaPrompt: null,
};

function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRp(num) {
  const n = Number(num || 0);
  const sign = n < 0 ? '-' : '';
  return sign + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID');
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}

function nowTimeStr() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function addDays(isoDate, delta) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
}

async function api(endpoint, { method = 'GET', params = null, body = null } = {}) {
  let url = `./opshub-api${endpoint}`;
  if (params) {
    const qs = new URLSearchParams(params).toString();
    if (qs) url += `?${qs}`;
  }

  const opts = {
    method,
    headers: {
      Accept: 'application/json',
    },
    credentials: 'same-origin',
  };

  if (state.csrfToken && method !== 'GET') {
    opts.headers['X-CSRF-TOKEN'] = state.csrfToken;
  }

  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    let errText = data.error || data.message || 'Terjadi kesalahan pada permintaan server.';
    if (data.errors) {
      const firstErr = Object.values(data.errors).flat()[0];
      if (firstErr) errText = firstErr;
    }
    throw new Error(errText);
  }
  return data;
}

// =========================================================================
// CLIENT-SIDE RECEIPT IMAGE COMPRESSION (~4MB -> ~180KB)
// =========================================================================
async function compressImageBeforeUpload(file) {
  // Leave PDF or tiny images (< 220 KB) untouched
  if (!file.type.startsWith('image/') || file.size <= 220 * 1024) {
    return { file, compressed: false, originalSize: file.size, finalSize: file.size };
  }

  return new Promise((resolve) => {
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(imgUrl);
      const MAX_SIDE = 1600;
      let { width, height } = img;
      if (width > MAX_SIDE || height > MAX_SIDE) {
        if (width >= height) {
          height = Math.round((height * MAX_SIDE) / width);
          width = MAX_SIDE;
        } else {
          width = Math.round((width * MAX_SIDE) / height);
          height = MAX_SIDE;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      // White background ensures transparent PNG receipts remain legible
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve({ file, compressed: false, originalSize: file.size, finalSize: file.size });
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'nota';
          const compressedFile = new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          resolve({
            file: compressedFile,
            compressed: true,
            originalSize: file.size,
            finalSize: compressedFile.size,
          });
        },
        'image/jpeg',
        0.78
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(imgUrl);
      resolve({ file, compressed: false, originalSize: file.size, finalSize: file.size });
    };
    img.src = imgUrl;
  });
}

async function uploadReceiptFile(rawFile) {
  const prep = await compressImageBeforeUpload(rawFile);
  const fd = new FormData();
  fd.append('file', prep.file);

  const res = await fetch('./opshub-api/receipts/upload', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-CSRF-TOKEN': state.csrfToken,
    },
    body: fd,
    credentials: 'same-origin',
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || data.message || 'Gagal mengunggah nota.');
  }
  return {
    receipt_key: data.receipt_key,
    compressed: prep.compressed,
    originalSize: prep.originalSize,
    finalSize: prep.finalSize,
  };
}

function receiptUrl(receiptKey) {
  return `./opshub-api/receipts/${encodeURIComponent(receiptKey)}`;
}

function statusBadgeHtml(status, txType) {
  const labels = {
    UNPAID: 'Belum Direimburse',
    PARTIAL: 'Direimburse Sebagian',
    PAID: 'Sudah Direimburse',
    ADVANCE_IN: 'Uang Muka Masuk',
    ADVANCE_OUT: 'Pakai Uang Muka',
    NON_REIMBURSE: 'Non-Reimburse',
  };
  const key = txType === 'REIMBURSE' ? status : txType;
  return `<span class="badge status-${esc(key)}">${esc(labels[key] || key)}</span>`;
}

// =========================================================================
// INITIALIZATION & AUTH
// =========================================================================
async function initApp() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPwaPrompt = e;
    document.getElementById('btn-install-pwa').classList.remove('hidden');
  });

  try {
    const auth = await api('/auth/status');
    if (auth.csrf_token) state.csrfToken = auth.csrf_token;
    state.mode = auth.mode || '';

    const envText = auth.mode.includes('SQLITE') ? 'Laravel (SQLite Lokal)' : 'Laravel (MySQL Produksi)';
    document.getElementById('desktop-env-label').textContent = envText;
    document.getElementById('mobile-env-label').textContent = envText;

    if (!auth.authenticated) {
      showAuthScreen(auth.setup_required);
    } else {
      document.getElementById('sidebar-user').textContent = auth.display_name || auth.username;
      await enterApp();
    }
  } catch (err) {
    showAuthScreen(false, err.message);
  }
}

function showAuthScreen(setupRequired, errMsg = '') {
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('setup-form').classList.toggle('hidden', !setupRequired);
  document.getElementById('login-form').classList.toggle('hidden', setupRequired);

  const errBox = document.getElementById('auth-error');
  if (errMsg) {
    errBox.textContent = errMsg;
    errBox.classList.remove('hidden');
  } else {
    errBox.classList.add('hidden');
  }
}

async function enterApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  await refreshBootstrap();
  state.selectedDate = state.today;
  document.getElementById('daily-date').value = state.selectedDate;
  document.getElementById('report-ref-date').value = state.today;
  document.getElementById('log-time').value = nowTimeStr();
  await loadDailyView(state.selectedDate);
}

async function refreshBootstrap() {
  const data = await api('/bootstrap');
  state.today = data.today;
  state.entities = data.entities || [];
  state.parents = data.parents || [];

  const k = data.kpis;
  document.getElementById('kpi-today-logs').textContent = k.today_logs;
  document.getElementById('kpi-active-parents').textContent = `${k.active_parents} Parent Aktif`;
  document.getElementById('kpi-unpaid-reimburse').textContent = formatRp(k.unpaid_reimburse_total);
  document.getElementById('kpi-unpaid-count').textContent = `${k.unpaid_reimburse_count} item belum lunas`;
  document.getElementById('kpi-advance-net').textContent = formatRp(k.advance_net_balance);
  document.getElementById('kpi-due-plans').textContent = k.due_plans_count;

  populateEntitySelects();
  populateParentSelects();
  renderMasterTables();
  renderAdvanceSummaryCards();
}

function populateEntitySelects() {
  const activeEnts = state.entities.filter((e) => Boolean(e.is_active));
  const basicOpts = activeEnts
    .map((e) => `<option value="${e.id}">[${esc(e.code)}] ${esc(e.name)}</option>`)
    .join('');

  document.getElementById('new-parent-entity').innerHTML = basicOpts;
  document.getElementById('mp-entity').innerHTML = basicOpts;

  const filterOpts =
    `<option value="0">Semua Entitas (Gabungan Internal)</option>` +
    state.entities.map((e) => `<option value="${e.id}">Hanya [${esc(e.code)}] ${esc(e.name)}</option>`).join('');
  document.getElementById('report-entity-filter').innerHTML = filterOpts;
  document.getElementById('cash-filter-entity').innerHTML = filterOpts;
}

function populateParentSelects(selectedParentId = '') {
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
      const sel = String(p.id) === String(selectedParentId) ? 'selected' : '';
      const suffix = p.tracking_mode === 'ROUTINE' ? ' (Rutin)' : ` (${p.progress_pct || 0}%)`;
      html += `<option value="${p.id}" ${sel}>[${esc(p.role_tag)}] ${esc(p.title)}${esc(suffix)}</option>`;
    });
    html += `</optgroup>`;
  });

  if (completedParents.length) {
    html += `<optgroup label="Selesai (COMPLETED)">`;
    completedParents.forEach((p) => {
      const sel = String(p.id) === String(selectedParentId) ? 'selected' : '';
      html += `<option value="${p.id}" ${sel}>[${esc(p.entity_code)}/${esc(p.role_tag)}] ${esc(p.title)} (100%)</option>`;
    });
    html += `</optgroup>`;
  }

  const logSelectHtml = html + `<option value="__NEW__">+ Buat Parent Pekerjaan Baru Langsung...</option>`;
  document.getElementById('log-parent-select').innerHTML = logSelectHtml;
  document.getElementById('plan-parent-select').innerHTML = html;
  document.getElementById('sc-parent').innerHTML = html;

  if (selectedParentId) {
    document.getElementById('log-parent-select').value = String(selectedParentId);
  }
}

function renderProgressBarHtml(pct, heightPx = 8) {
  const safePct = Math.min(100, Math.max(0, Number(pct || 0)));
  const cls = safePct >= 100 ? 'prog-fill-done' : 'prog-fill-active';
  return `
    <div class="prog-track" style="height:${heightPx}px;">
      <div class="prog-fill ${cls}" style="width:${safePct}%;"></div>
    </div>
  `;
}

function setLogProgressUiValue(val, baseVal = null) {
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
  const deltaStr = delta > 0 ? `+${delta}%` : delta < 0 ? `${delta}%` : 'tetap';
  document.getElementById('log-prog-delta-label').textContent =
    `Awal: ${state.logBaseProgress}% -> Sekarang: ${clean}% (${deltaStr})`;

  document.getElementById('log-auto-complete-wrap').classList.toggle('hidden', clean < 100);
}

function syncLogProgressVisibility(overrideBase = null, overrideAfter = null) {
  const selVal = document.getElementById('log-parent-select').value;
  const progPanel = document.getElementById('log-progress-panel');
  const routNotice = document.getElementById('log-routine-notice');

  if (!selVal) {
    progPanel.classList.add('hidden');
    routNotice.classList.add('hidden');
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
    progPanel.classList.add('hidden');
    routNotice.classList.remove('hidden');
  } else {
    routNotice.classList.add('hidden');
    progPanel.classList.remove('hidden');
    const base = overrideBase !== null ? overrideBase : currentPct;
    const after = overrideAfter !== null ? overrideAfter : currentPct;
    setLogProgressUiValue(after, base);
  }
}

// =========================================================================
// VIEW NAVIGATION
// =========================================================================
function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.view-section').forEach((s) => s.classList.add('hidden'));
  document.getElementById(`view-${viewName}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  if (viewName === 'daily') {
    loadDailyView(state.selectedDate);
  } else if (viewName === 'reports') {
    loadPeriodReport();
  } else if (viewName === 'cashflow') {
    loadCashflowLedger();
  } else if (viewName === 'master') {
    renderMasterTables();
  }
}

// =========================================================================
// VIEW 1: DAILY REPORT, INLINE CASHFLOW & NEXT-DAY PLAN
// =========================================================================
async function loadDailyView(dateStr) {
  state.selectedDate = dateStr;
  document.getElementById('daily-date').value = dateStr;
  document.getElementById('label-logs-date').textContent = dateStr;
  document.getElementById('plan-target-date').value = addDays(dateStr, 1);

  const data = await api('/daily', { params: { date: dateStr } });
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
      <div class="plan-row" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <div>
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:3px;">
            <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
            <span class="badge badge-role">${esc(p.role_tag)}</span>
            <strong style="font-size:13px;">${esc(p.parent_title)}</strong>
            <span style="font-size:11.5px;color:#64748b;">(Target: ${esc(p.target_date)})</span>
          </div>
          <div style="font-size:13px;color:#1e293b;">${esc(p.plan_text)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-sm btn-primary" onclick="usePlanAsWorkLog(${p.id})">Eksekusi Jadi Log</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="changePlanStatus(${p.id}, 'CANCELLED')">Batalkan</button>
        </div>
      </div>
    `
    )
    .join('');
}

window.usePlanAsWorkLog = function (planId) {
  const plan = (state.dailyData?.carryover_plans || []).find((x) => Number(x.id) === Number(planId));
  if (!plan) return;
  resetWorkLogForm();
  document.getElementById('log-parent-select').value = String(plan.parent_id);
  syncLogProgressVisibility();
  document.getElementById('log-description').value = plan.plan_text;
  document.getElementById('log-from-plan-id').value = String(plan.id);
  document.getElementById('from-plan-text').textContent = `Mengeksekusi Rencana: "${plan.plan_text}"`;
  document.getElementById('from-plan-banner').classList.remove('hidden');
  document.getElementById('work-log-form-card').scrollIntoView({ behavior: 'smooth' });
};

window.changePlanStatus = async function (planId, status) {
  await api('/plans/status', { method: 'POST', body: { id: planId, status } });
  showToast('Status rencana diperbarui.');
  await refreshBootstrap();
  await loadDailyView(state.selectedDate);
};

window.removePlanItem = async function (planId) {
  await api('/plans/delete', { method: 'POST', body: { id: planId } });
  showToast('Rencana dihapus.');
  await refreshBootstrap();
  await loadDailyView(state.selectedDate);
};

function createCashEntryRowDom(initial = {}) {
  const row = document.createElement('div');
  row.className = 'cash-entry-row';
  const txType = initial.tx_type || 'REIMBURSE';
  const amt = initial.amount_total !== undefined ? initial.amount_total : '';
  const reimb = initial.amount_reimbursed !== undefined ? initial.amount_reimbursed : 0;
  const label = initial.item_label || '';
  const rKey = initial.receipt_key || '';
  const notes = initial.notes || '';

  row.innerHTML = `
    <div class="form-grid" style="align-items:end;">
      <div class="col-4">
        <label class="field-label">Jenis Arus Kas</label>
        <select class="ce-type">
          <option value="REIMBURSE" ${txType === 'REIMBURSE' ? 'selected' : ''}>Talangan Pribadi (Klaim Reimburse)</option>
          <option value="ADVANCE_OUT" ${txType === 'ADVANCE_OUT' ? 'selected' : ''}>Pakai Saldo Uang Muka Kantor</option>
          <option value="ADVANCE_IN" ${txType === 'ADVANCE_IN' ? 'selected' : ''}>Terima Uang Muka Kantor (Drop Dana)</option>
          <option value="NON_REIMBURSE" ${txType === 'NON_REIMBURSE' ? 'selected' : ''}>Biaya Kerja Pribadi Non-Reimburse</option>
        </select>
      </div>
      <div class="col-4">
        <label class="field-label">Keterangan Pengeluaran / Kas</label>
        <input type="text" class="ce-label" value="${esc(label)}" placeholder="Contoh: Bensin & tol lapangan" required />
      </div>
      <div class="col-4">
        <label class="field-label">Nominal Total (Rp)</label>
        <input type="number" class="ce-amount" min="0" step="any" value="${esc(amt)}" placeholder="0" required />
      </div>

      <div class="col-4 ce-reimb-wrap ${txType === 'REIMBURSE' ? '' : 'hidden'}">
        <label class="field-label">Sudah Diganti Kantor (Rp)</label>
        <input type="number" class="ce-reimbursed" min="0" step="any" value="${esc(reimb)}" placeholder="0 jika belum" />
      </div>

      <div class="col-4">
        <label class="field-label">Foto Nota / Bukti (Otomatis Kompres)</label>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="file" class="ce-file" accept="image/*,application/pdf" style="font-size:11.5px;padding:5px;" />
          <input type="hidden" class="ce-receipt-key" value="${esc(rKey)}" />
        </div>
        <div class="ce-receipt-info" style="font-size:11px;margin-top:3px;color:#0284c7;">
          ${rKey ? `<a href="${receiptUrl(rKey)}" target="_blank">Nota Tersimpan (${esc(rKey.slice(-12))})</a>` : ''}
        </div>
      </div>

      <div class="col-4" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div class="ce-live-status" style="font-size:11.5px;font-weight:700;"></div>
        <button type="button" class="btn btn-sm btn-danger ce-remove">Hapus</button>
      </div>
      <input type="hidden" class="ce-notes" value="${esc(notes)}" />
    </div>
  `;

  const typeSel = row.querySelector('.ce-type');
  const amtInput = row.querySelector('.ce-amount');
  const reimbWrap = row.querySelector('.ce-reimb-wrap');
  const reimbInput = row.querySelector('.ce-reimbursed');
  const liveStatus = row.querySelector('.ce-live-status');
  const fileInput = row.querySelector('.ce-file');
  const keyInput = row.querySelector('.ce-receipt-key');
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
    liveStatus.innerHTML = `${statusBadgeHtml(st, 'REIMBURSE')} ${sisa > 0 ? `<div style="color:#dc2626;margin-top:2px;">Sisa: ${formatRp(sisa)}</div>` : ''}`;
  }

  typeSel.addEventListener('change', refreshLiveBadge);
  amtInput.addEventListener('input', refreshLiveBadge);
  reimbInput.addEventListener('input', refreshLiveBadge);
  row.querySelector('.ce-remove').addEventListener('click', () => row.remove());

  fileInput.addEventListener('change', async () => {
    if (!fileInput.files || !fileInput.files[0]) return;
    infoBox.textContent = 'Mengompresi & mengunggah nota...';
    try {
      const up = await uploadReceiptFile(fileInput.files[0]);
      keyInput.value = up.receipt_key;
      const sizeNote = up.compressed
        ? ` (${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)})`
        : ` (${formatBytes(up.finalSize)})`;
      infoBox.innerHTML = `<a href="${receiptUrl(up.receipt_key)}" target="_blank">Nota Terunggah${esc(sizeNote)}</a>`;
    } catch (err) {
      infoBox.textContent = err.message;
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
          ? `<a href="${url}" target="_blank" style="font-weight:700;font-size:12px;color:#0369a1;text-decoration:none;">Dokumen PDF (${esc(file_key.slice(-10))})</a>`
          : `<a href="${url}" target="_blank" style="width:100%;height:100%;display:block;"><img src="${url}" alt="Bukti Kerja" /></a>`
      }
    </div>
    ${sizeInfo ? `<div style="font-size:10.5px;color:#059669;font-weight:600;">${esc(sizeInfo)}</div>` : ''}
    <input type="text" class="wd-caption" value="${esc(caption)}" placeholder="Keterangan bukti (opsional)..." style="padding:6px 8px;font-size:12px;" />
    <button type="button" class="btn btn-sm btn-danger wd-remove" style="width:100%;">Hapus Bukti</button>
  `;

  card.querySelector('.wd-remove').addEventListener('click', () => card.remove());
  return card;
}

async function handleWorkDocFilesUpload(filesList) {
  const files = Array.from(filesList || []);
  if (!files.length) return;
  const statusEl = document.getElementById('log-doc-status');
  const grid = document.getElementById('log-doc-cards');
  statusEl.textContent = `Mengompresi & mengunggah ${files.length} berkas bukti kerja...`;

  let uploadedCount = 0;
  for (const rawFile of files) {
    try {
      const up = await uploadReceiptFile(rawFile);
      const sizeText = up.compressed
        ? `Dikompresi: ${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)}`
        : `Ukuran: ${formatBytes(up.finalSize)}`;
      grid.appendChild(
        createWorkDocCardDom({
          file_key: up.receipt_key,
          caption: '',
          is_pdf: rawFile.type === 'application/pdf',
          sizeInfo: sizeText,
        })
      );
      uploadedCount++;
    } catch (err) {
      alert(`Gagal mengunggah ${rawFile.name}: ${err.message}`);
    }
  }
  statusEl.textContent = uploadedCount > 0 ? `${uploadedCount} bukti kerja berhasil dilampirkan.` : '';
}

function resetWorkLogForm() {
  document.getElementById('log-edit-id').value = '';
  document.getElementById('log-from-plan-id').value = '';
  document.getElementById('from-plan-banner').classList.add('hidden');
  document.getElementById('log-form-heading').textContent = '2 & 3. Tambah Eksekusi Pekerjaan & Cashflow';
  document.getElementById('btn-cancel-edit-log').classList.add('hidden');
  document.getElementById('btn-submit-work-log').textContent = 'Simpan ke Daily Report';
  document.getElementById('log-parent-select').value = '';
  document.getElementById('inline-new-parent-box').classList.add('hidden');
  document.getElementById('new-parent-title').value = '';
  document.getElementById('new-parent-tracking').value = 'PROJECT';
  document.getElementById('log-progress-panel').classList.add('hidden');
  document.getElementById('log-routine-notice').classList.add('hidden');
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

function renderDailyLogsList(logs) {
  const container = document.getElementById('daily-logs-list');
  if (!logs.length) {
    container.innerHTML = `<div style="padding:18px;text-align:center;color:#64748b;border:1px dashed #cbd5e1;border-radius:8px;">Belum ada pekerjaan tercatat pada tanggal ini.</div>`;
    return;
  }

  container.innerHTML = logs
    .map((lg) => {
      const cashHtml = (lg.cash_entries || [])
        .map(
          (ce) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;margin-top:6px;font-size:12.5px;">
            <div>
              ${statusBadgeHtml(ce.reimburse_status, ce.tx_type)}
              <strong style="margin-left:6px;">${esc(ce.item_label)}</strong>
              ${ce.receipt_key ? `<a href="${receiptUrl(ce.receipt_key)}" target="_blank" style="margin-left:8px;color:#0284c7;font-weight:600;">[Lihat Nota]</a>` : ''}
            </div>
            <div style="font-weight:700;">
              ${formatRp(ce.amount_total)}
              ${
                ce.tx_type === 'REIMBURSE' && ce.outstanding > 0
                  ? `<span style="color:#dc2626;font-weight:600;margin-left:6px;">(Belum Cair: ${formatRp(ce.outstanding)})</span>`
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
              <span style="font-family:monospace;font-weight:700;background:#0f172a;color:#fff;padding:2px 7px;border-radius:5px;font-size:12px;">${esc((lg.log_time || '').slice(0, 5))}</span>
              <span class="badge badge-entity" style="background:${esc(lg.entity_color)}">${esc(lg.entity_code)} — ${esc(lg.entity_name)}</span>
              <span class="badge badge-role">${esc(lg.role_tag)}</span>
              <strong style="font-size:14px;">${esc(lg.parent_title)}</strong>
              ${
                lg.tracking_mode === 'ROUTINE'
                  ? `<span class="badge status-NON_REIMBURSE">Rutinitas</span>`
                  : lg.progress_after !== null && lg.progress_after !== undefined
                    ? `<span class="badge ${lg.progress_after >= 100 ? 'status-PAID' : 'status-ADVANCE_IN'}">Progres: ${lg.progress_before ?? lg.progress_after}% -> ${lg.progress_after}%</span>`
                    : ''
              }
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-sm btn-outline" onclick="editWorkLog(${lg.id})">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" onclick="removeWorkLog(${lg.id})">Hapus</button>
            </div>
          </div>
          <div style="white-space:pre-line;color:#1e293b;margin-top:4px;">${esc(lg.work_description)}</div>
          ${lg.output_summary ? `<div style="margin-top:6px;font-size:12.5px;color:#0369a1;font-weight:600;">Output: ${esc(lg.output_summary)}</div>` : ''}
          ${
            lg.external_link
              ? `<div style="margin-top:5px;font-size:12px;"><a href="${esc(lg.external_link)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:600;">Tautan Bukti Eksternal: ${esc(lg.external_link)}</a></div>`
              : ''
          }
          ${
            (lg.attachments || []).length
              ? `<div class="log-doc-strip">
                  ${lg.attachments
                    .map((att, idx) => {
                      const u = receiptUrl(att.file_key);
                      const isPdf = att.is_pdf || String(att.file_key).toLowerCase().endsWith('.pdf');
                      const cap = att.caption ? esc(att.caption) : `Bukti Kerja #${idx + 1}`;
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

window.editWorkLog = function (logId) {
  const lg = (state.dailyData?.work_logs || []).find((x) => Number(x.id) === Number(logId));
  if (!lg) return;
  resetWorkLogForm();
  document.getElementById('log-edit-id').value = String(lg.id);
  document.getElementById('log-form-heading').textContent = 'Edit Eksekusi Pekerjaan & Cashflow';
  document.getElementById('btn-cancel-edit-log').classList.remove('hidden');
  document.getElementById('btn-submit-work-log').textContent = 'Perbarui Log Pekerjaan';
  document.getElementById('log-parent-select').value = String(lg.parent_id);
  syncLogProgressVisibility(lg.progress_before ?? null, lg.progress_after ?? null);
  document.getElementById('log-time').value = (lg.log_time || '09:00').slice(0, 5);
  document.getElementById('log-description').value = lg.work_description || '';
  document.getElementById('log-output').value = lg.output_summary || '';
  document.getElementById('log-external-link').value = lg.external_link || '';

  const docBox = document.getElementById('log-doc-cards');
  (lg.attachments || []).forEach((att) => {
    docBox.appendChild(createWorkDocCardDom(att));
  });

  const cashBox = document.getElementById('log-cash-rows');
  (lg.cash_entries || []).forEach((ce) => {
    cashBox.appendChild(createCashEntryRowDom(ce));
  });
  document.getElementById('work-log-form-card').scrollIntoView({ behavior: 'smooth' });
};

window.removeWorkLog = async function (logId) {
  if (!confirm('Hapus catatan pekerjaan ini beserta item kas yang melekat?')) return;
  await api('/daily/log/delete', { method: 'POST', body: { id: logId } });
  showToast('Log pekerjaan dihapus.');
  await refreshBootstrap();
  await loadDailyView(state.selectedDate);
};

function renderTomorrowPlansList(plans) {
  const wrap = document.getElementById('tomorrow-plans-list');
  if (!plans.length) {
    wrap.innerHTML = `<div style="font-size:12.5px;color:#64748b;">Belum ada rencana besok yang ditulis pada laporan tanggal ini.</div>`;
    return;
  }
  wrap.innerHTML = plans
    .map(
      (p) => `
      <div class="plan-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div>
          <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
          <strong style="margin-left:5px;">${esc(p.parent_title)}</strong>
          <span style="font-size:12px;color:#64748b;margin-left:6px;">Target: ${esc(p.target_date)} | Status: ${esc(p.status)}</span>
          <div style="margin-top:3px;">${esc(p.plan_text)}</div>
        </div>
        <button type="button" class="btn btn-sm btn-danger" onclick="removePlanItem(${p.id})">Hapus</button>
      </div>
    `
    )
    .join('');
}

// =========================================================================
// VIEW 2: AUTOMATED MULTI-PERIOD REPORTS + RECEIPT GALLERY APPENDIX
// =========================================================================
async function loadPeriodReport() {
  const refDate = document.getElementById('report-ref-date').value || state.today;
  const entityId = document.getElementById('report-entity-filter').value || '0';

  const res = await api('/reports/period', {
    params: {
      period_type: state.activePeriod,
      ref_date: refDate,
      entity_id: entityId,
    },
  });

  state.lastReportData = res;
  renderPeriodReportDom();
}

function renderPeriodReportDom() {
  const res = state.lastReportData;
  if (!res) return;

  const includeWorkDocs = document.getElementById('chk-include-work-docs').checked;
  const includeReceipts = document.getElementById('chk-include-receipts').checked;
  const claimOnly = document.getElementById('chk-claim-only').checked;
  const claimOnlyClass = claimOnly ? 'claim-only-active' : '';

  const m = res.meta;
  const s = res.summary;
  const out = document.getElementById('report-output-area');

  const selectedEntityObj = state.entities.find((e) => String(e.id) === String(m.entity_id));
  const scopeLabel = selectedEntityObj
    ? `Laporan Terisolasi Khusus: [${selectedEntityObj.code}] ${selectedEntityObj.name}`
    : 'Laporan Konsolidasi Lintas Entitas (Internal Owner)';

  const entitiesHtml = (res.entities_breakdown || []).length
    ? res.entities_breakdown
        .map(
          (ent) => `
          <div class="card hide-in-claim-only ${claimOnlyClass}">
            <div class="card-header" style="border-bottom:2px solid ${esc(ent.entity_color)};padding-bottom:10px;">
              <div>
                <span class="badge badge-entity" style="background:${esc(ent.entity_color)};font-size:12px;">${esc(ent.entity_code)}</span>
                <strong style="font-size:16px;margin-left:8px;">${esc(ent.entity_name)}</strong>
              </div>
              <div style="font-size:12.5px;color:#475569;">
                <strong>${ent.log_count}</strong> Aktivitas | Klaim Reimburse: <strong>${formatRp(ent.reimburse_total)}</strong>
                ${ent.reimburse_outstanding > 0 ? `<span style="color:#dc2626;font-weight:700;"> (Belum Cair: ${formatRp(ent.reimburse_outstanding)})</span>` : ''}
              </div>
            </div>

            ${ent.parents
              .map(
                (pr) => `
                <div style="margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid #e2e8f0;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:10px;">
                    <div>
                      <span class="badge badge-role">${esc(pr.role_tag)}</span>
                      <strong style="font-size:14px;margin-left:6px;">Parent: ${esc(pr.parent_title)}</strong>
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                      ${
                        pr.tracking_mode === 'ROUTINE'
                          ? `<span class="badge status-NON_REIMBURSE">Rutinitas Berkelanjutan (${pr.execution_count}x Eksekusi)</span>`
                          : `<div style="min-width:210px;">
                              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;margin-bottom:3px;">
                                <span>Progres: ${pr.period_end_pct}%</span>
                                <span style="color:${pr.period_delta_pct > 0 ? '#059669' : '#64748b'};">
                                  ${pr.period_delta_pct > 0 ? `+${pr.period_delta_pct}% periode ini` : pr.period_delta_pct < 0 ? `${pr.period_delta_pct}%` : 'Stabil'}
                                </span>
                              </div>
                              ${renderProgressBarHtml(pr.period_end_pct, 8)}
                            </div>`
                      }
                      <span style="font-size:11.5px;font-weight:700;color:#475569;">Status: ${esc(pr.parent_status)}</span>
                    </div>
                  </div>

                  ${
                    pr.logs.length
                      ? `<div class="table-wrap">
                          <table class="data-table">
                            <thead>
                              <tr>
                                <th style="width:130px;">Tanggal & Jam</th>
                                <th>Deskripsi Eksekusi</th>
                                <th style="width:240px;">Output / Hasil</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${pr.logs
                                .map(
                                  (lg) => `
                                  <tr>
                                    <td style="white-space:nowrap;font-family:monospace;">${esc(lg.report_date)} ${(lg.log_time || '').slice(0, 5)}</td>
                                    <td>
                                      <div style="white-space:pre-line;">${esc(lg.work_description)}</div>
                                      ${
                                        (lg.doc_refs || []).length
                                          ? `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">${lg.doc_refs.map((dr) => `<span class="badge badge-doc">#${esc(dr)}</span>`).join('')}</div>`
                                          : ''
                                      }
                                      ${
                                        lg.external_link
                                          ? `<div style="margin-top:3px;font-size:11.5px;"><a href="${esc(lg.external_link)}" target="_blank" style="color:#0284c7;">Link: ${esc(lg.external_link)}</a></div>`
                                          : ''
                                      }
                                    </td>
                                    <td>
                                      ${lg.output_summary ? `<div>${esc(lg.output_summary)}</div>` : '<span style="color:#94a3b8;">-</span>'}
                                      ${
                                        pr.tracking_mode !== 'ROUTINE' && lg.progress_after !== null && lg.progress_after !== undefined
                                          ? `<div style="font-size:11px;font-weight:700;color:#0284c7;margin-top:2px;">Capaian: ${lg.progress_before ?? lg.progress_after}% -> ${lg.progress_after}%</div>`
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
                      : '<div style="font-size:12px;color:#64748b;">Tidak ada log aktivitas teks (hanya transaksi kas).</div>'
                  }

                  ${
                    pr.cash_items.length
                      ? `<div style="margin-top:8px;background:#f8fafc;padding:8px 12px;border-radius:6px;border:1px solid #e2e8f0;">
                          <div style="font-size:11.5px;font-weight:700;color:#475569;margin-bottom:4px;">Rincian Arus Kas pada Parent Ini:</div>
                          ${pr.cash_items
                            .map(
                              (ci) => `
                              <div style="display:flex;justify-content:space-between;font-size:12.5px;padding:3px 0;gap:8px;">
                                <span>
                                  [${esc(ci.tx_date)}] ${statusBadgeHtml(ci.reimburse_status, ci.tx_type)}
                                  ${ci.receipt_ref ? `<span class="badge badge-ref">#${esc(ci.receipt_ref)}</span>` : ''}
                                  ${esc(ci.item_label)}
                                </span>
                                <strong>${formatRp(ci.amount_total)} ${ci.outstanding > 0 ? `(Sisa: ${formatRp(ci.outstanding)})` : ''}</strong>
                              </div>
                            `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                </div>
              `
              )
              .join('')}
          </div>
        `
        )
        .join('')
    : `<div class="card"><p style="color:#64748b;text-align:center;">Tidak ada data aktivitas maupun kas pada rentang periode ini.</p></div>`;

  const outstandingHtml = (res.outstanding_reimbursements || []).length
    ? `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Daftar Klaim Reimburse Belum Lunas (Rekapitulasi Penagihan Finance)</h3>
            <p class="card-subtitle">Setiap kode referensi (#N-xx) merujuk langsung ke bukti fisik pada halaman Lampiran Bukti Nota.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Ref Nota</th>
                <th>Entitas & Parent</th>
                <th>Keterangan Biaya</th>
                <th>Umur</th>
                <th class="text-right">Total Keluar</th>
                <th class="text-right">Sudah Cair</th>
                <th class="text-right">Sisa Tagihan</th>
              </tr>
            </thead>
            <tbody>
              ${res.outstanding_reimbursements
                .map(
                  (o) => `
                  <tr>
                    <td style="white-space:nowrap;">${esc(o.tx_date)}</td>
                    <td>${o.receipt_ref ? `<span class="badge badge-ref">#${esc(o.receipt_ref)}</span>` : '<span style="color:#94a3b8;">Tanpa Nota</span>'}</td>
                    <td><strong>[${esc(o.entity_code)}]</strong> ${esc(o.parent_title)}</td>
                    <td>${esc(o.item_label)} ${statusBadgeHtml(o.reimburse_status, 'REIMBURSE')}</td>
                    <td>${o.age_days} hr</td>
                    <td class="text-right">${formatRp(o.amount_total)}</td>
                    <td class="text-right">${formatRp(o.amount_reimbursed)}</td>
                    <td class="text-right" style="font-weight:700;color:#dc2626;">${formatRp(o.outstanding)}</td>
                  </tr>
                `
                )
                .join('')}
              <tr style="background:#f8fafc;font-weight:700;">
                <td colspan="7" class="text-right">TOTAL SISA TAGIHAN REIMBURSE PERIODE INI</td>
                <td class="text-right" style="color:#dc2626;font-size:14px;">${formatRp(s.reimburse_unpaid)}</td>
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
        <h3 class="card-title" style="margin-bottom:10px;">Rencana Kerja Lanjutan (Next Action Plan)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:120px;">Target Tanggal</th>
                <th style="width:240px;">Entitas & Parent</th>
                <th>Rencana Tindakan</th>
              </tr>
            </thead>
            <tbody>
              ${res.forward_plans
                .map(
                  (fp) => `
                  <tr>
                    <td>${esc(fp.target_date)}</td>
                    <td><strong>[${esc(fp.entity_code)}]</strong> ${esc(fp.parent_title)}</td>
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

  // Lampiran A: Dokumentasi & Bukti Pekerjaan Terindeks (#D-xx)
  const workDocItems = res.work_evidence_gallery || [];
  const workEvidenceAppendixHtml =
    includeWorkDocs && workDocItems.length
      ? `
      <div class="card receipt-appendix-page hide-in-claim-only ${claimOnlyClass}">
        <div class="card-header" style="border-bottom:2px solid #0369a1;padding-bottom:10px;">
          <div>
            <h3 class="card-title">Lampiran Dokumentasi & Bukti Eksekusi Pekerjaan (#D-xx)</h3>
            <p class="card-subtitle">${esc(m.period_title)} — ${esc(scopeLabel)}</p>
          </div>
          <div style="font-size:12px;font-weight:700;color:#0369a1;">Total Dokumentasi: ${workDocItems.length} Berkas</div>
        </div>

        <div class="receipt-gallery-grid">
          ${workDocItems
            .map(
              (wd) => `
              <div class="receipt-proof-card">
                <div class="receipt-proof-header">
                  <div>
                    <span class="badge badge-doc">#${esc(wd.doc_ref)}</span>
                    <strong style="margin-left:6px;font-size:12.5px;">${esc(wd.report_date)} ${esc(wd.log_time)}</strong>
                  </div>
                  <span class="badge badge-role">${esc(wd.role_tag)}</span>
                </div>
                <div style="font-size:12px;margin-bottom:8px;color:#334155;">
                  <div><strong>[${esc(wd.entity_code)}]</strong> ${esc(wd.parent_title)}</div>
                  ${wd.caption ? `<div style="font-weight:600;color:#0f172a;margin-top:2px;">Keterangan: ${esc(wd.caption)}</div>` : ''}
                  ${wd.output_summary ? `<div style="color:#0369a1;">Output: ${esc(wd.output_summary)}</div>` : ''}
                </div>
                <div class="receipt-proof-img-wrap">
                  ${
                    wd.is_pdf
                      ? `<div style="text-align:center;padding:24px;">
                          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;">Dokumen Kerja Format PDF</div>
                          <a href="${receiptUrl(wd.file_key)}" target="_blank" style="color:#0284c7;font-size:12px;">Buka Dokumen PDF (${esc(wd.file_key)})</a>
                        </div>`
                      : `<img src="${receiptUrl(wd.file_key)}" alt="Dokumentasi #${esc(wd.doc_ref)}" loading="eager" />`
                  }
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `
      : '';

  // Lampiran B: Bukti Nota Kas Terindeks (#N-xx)
  const galleryItems = res.receipt_gallery || [];
  const receiptAppendixHtml =
    includeReceipts && galleryItems.length
      ? `
      <div class="card receipt-appendix-page">
        <div class="card-header" style="border-bottom:2px solid #0f172a;padding-bottom:10px;">
          <div>
            <h3 class="card-title">Lampiran Bukti Nota & Dokumen Transaksi Terindeks</h3>
            <p class="card-subtitle">${esc(m.period_title)} — ${esc(scopeLabel)}</p>
          </div>
          <div style="font-size:12px;font-weight:700;">Total Bukti: ${galleryItems.length} Lampiran</div>
        </div>

        <div class="receipt-gallery-grid">
          ${galleryItems
            .map(
              (gi) => `
              <div class="receipt-proof-card">
                <div class="receipt-proof-header">
                  <div>
                    <span class="badge badge-ref">#${esc(gi.receipt_ref)}</span>
                    <strong style="margin-left:6px;font-size:12.5px;">${esc(gi.tx_date)}</strong>
                  </div>
                  <div style="font-weight:700;font-size:13px;">${formatRp(gi.amount_total)}</div>
                </div>
                <div style="font-size:12px;margin-bottom:8px;color:#334155;">
                  <div><strong>[${esc(gi.entity_code)}]</strong> ${esc(gi.parent_title)}</div>
                  <div>${esc(gi.item_label)} ${statusBadgeHtml(gi.reimburse_status, gi.tx_type)}</div>
                  ${gi.outstanding > 0 ? `<div style="color:#dc2626;font-weight:700;">Sisa Belum Cair: ${formatRp(gi.outstanding)}</div>` : ''}
                </div>
                <div class="receipt-proof-img-wrap">
                  ${
                    gi.is_pdf
                      ? `<div style="text-align:center;padding:24px;">
                          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;">Dokumen Format PDF</div>
                          <a href="${receiptUrl(gi.receipt_key)}" target="_blank" style="color:#0284c7;font-size:12px;">Buka Dokumen PDF (${esc(gi.receipt_key)})</a>
                        </div>`
                      : `<img src="${receiptUrl(gi.receipt_key)}" alt="Bukti #${esc(gi.receipt_ref)}" loading="eager" />`
                  }
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `
      : '';

  out.innerHTML = `
    <div class="card" style="border-top:4px solid #0f172a;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
        <div>
          <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;color:#0284c7;">${esc(scopeLabel)}</div>
          <h2 style="font-size:20px;font-weight:800;margin-top:2px;">
            ${claimOnly ? ' Pengajuan Klaim Reimburse — ' : ''}${esc(m.period_title)}
          </h2>
          <div style="font-size:12.5px;color:#475569;">Rentang Tanggal: <strong>${esc(m.start_date)}</strong> s/d <strong>${esc(m.end_date)}</strong></div>
        </div>
        <div style="font-size:11.5px;color:#64748b;text-align:right;">
          Dihasilkan Sistem:<br/><strong>${esc(m.generated_at)}</strong>
        </div>
      </div>

      <div class="kpi-grid" style="margin-top:16px;margin-bottom:0;">
        <div class="kpi-card" style="background:#f8fafc;">
          <div class="kpi-label">Volume Eksekusi</div>
          <div class="kpi-val">${s.total_logs} Log</div>
          <div class="kpi-sub">${s.active_days} Hari Aktif | ${s.touched_parents} Parent</div>
        </div>
        <div class="kpi-card" style="background:#f8fafc;">
          <div class="kpi-label">Ketepatan Plan vs Actual</div>
          <div class="kpi-val">${s.plan_completion_pct !== null ? s.plan_completion_pct + '%' : '-'}</div>
          <div class="kpi-sub">${s.plans_done} selesai dari ${s.plans_total} rencana</div>
        </div>
        <div class="kpi-card" style="background:#f8fafc;">
          <div class="kpi-label">Total Klaim Reimburse</div>
          <div class="kpi-val">${formatRp(s.reimburse_total)}</div>
          <div class="kpi-sub" style="color:${s.reimburse_unpaid > 0 ? '#dc2626' : '#059669'};font-weight:600;">
            Belum Diganti: ${formatRp(s.reimburse_unpaid)}
          </div>
        </div>
        <div class="kpi-card" style="background:#f8fafc;">
          <div class="kpi-label">Mutasi Cash Advance</div>
          <div class="kpi-val">${formatRp(s.advance_net)}</div>
          <div class="kpi-sub">Masuk ${formatRp(s.advance_in)} | Pakai ${formatRp(s.advance_out)}</div>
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

// =========================================================================
// VIEW 3: CASHFLOW, REIMBURSEMENT & CASH ADVANCE LEDGER
// =========================================================================
function renderAdvanceSummaryCards() {
  const wrap = document.getElementById('advance-balances-wrap');
  const relevant = state.parents.filter((p) => p.advance_in > 0 || p.advance_out > 0);
  if (!relevant.length) {
    wrap.innerHTML = `<div style="font-size:12.5px;color:#64748b;">Belum ada Parent Pekerjaan yang menggunakan skema Uang Muka Kantor (Cash Advance).</div>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Entitas & Parent Pekerjaan</th>
            <th class="text-right">Dana Masuk (Drop)</th>
            <th class="text-right">Terpakai</th>
            <th class="text-right">Posisi Saldo Akhir</th>
          </tr>
        </thead>
        <tbody>
          ${relevant
            .map((p) => {
              const bal = p.advance_balance;
              let statusNote = '<span class="badge status-PAID">Klop (Rp 0)</span>';
              if (bal > 0) statusNote = `<span class="badge status-ADVANCE_IN">Sisa Pegangan: ${formatRp(bal)}</span>`;
              if (bal < 0) statusNote = `<span class="badge status-UNPAID">Kurang Dana / Klaim: ${formatRp(Math.abs(bal))}</span>`;
              return `
                <tr>
                  <td>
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

async function loadCashflowLedger() {
  const entityId = document.getElementById('cash-filter-entity').value || '0';
  const status = document.getElementById('cash-filter-status').value || 'ALL';
  const res = await api('/cashflow', { params: { entity_id: entityId, status } });
  const rows = res.transactions || [];
  state._lastCashRows = rows;

  const container = document.getElementById('cash-ledger-table');
  if (!rows.length) {
    container.innerHTML = `<div style="padding:16px;text-align:center;color:#64748b;">Tidak ada transaksi kas yang sesuai filter.</div>`;
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Entitas & Parent</th>
            <th>Keterangan & Bukti</th>
            <th>Status</th>
            <th class="text-right">Total</th>
            <th class="text-right">Sudah Diganti</th>
            <th class="text-right">Sisa Piutang</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
              <tr>
                <td style="white-space:nowrap;">${esc(r.tx_date)}<div style="font-size:11px;color:#64748b;">${r.age_days} hari lalu</div></td>
                <td>
                  <span class="badge badge-entity" style="background:${esc(r.entity_color)}">${esc(r.entity_code)}</span>
                  <div style="font-weight:600;margin-top:3px;">${esc(r.parent_title)}</div>
                </td>
                <td>
                  <strong>${esc(r.item_label)}</strong>
                  ${r.notes ? `<div style="font-size:11.5px;color:#64748b;">Catatan: ${esc(r.notes)}</div>` : ''}
                  ${
                    r.receipt_key
                      ? `<div><a href="${receiptUrl(r.receipt_key)}" target="_blank" style="font-size:12px;color:#0284c7;font-weight:600;">Lihat Foto Nota</a></div>`
                      : ''
                  }
                </td>
                <td>${statusBadgeHtml(r.reimburse_status, r.tx_type)}</td>
                <td class="text-right" style="font-weight:700;">${formatRp(r.amount_total)}</td>
                <td class="text-right">${r.tx_type === 'REIMBURSE' ? formatRp(r.amount_reimbursed) : '-'}</td>
                <td class="text-right" style="font-weight:700;color:${r.outstanding > 0 ? '#dc2626' : '#059669'};">
                  ${r.tx_type === 'REIMBURSE' ? formatRp(r.outstanding) : '-'}
                </td>
                <td style="white-space:nowrap;">
                  ${
                    r.tx_type === 'REIMBURSE'
                      ? `<button type="button" class="btn btn-sm btn-primary" onclick="openSettleModal(${r.id})">Update Cair</button>`
                      : ''
                  }
                  <button type="button" class="btn btn-sm btn-danger" onclick="removeCashTx(${r.id})">Hapus</button>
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

window.openSettleModal = function (txId) {
  const tx = (state._lastCashRows || []).find((x) => Number(x.id) === Number(txId));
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

function updateSettlePreview() {
  const maxTotal = Number(document.getElementById('settle-max-total').value || 0);
  const val = Number(document.getElementById('settle-reimbursed-input').value || 0);
  const sisa = Math.max(0, maxTotal - val);
  const el = document.getElementById('settle-live-preview');
  if (val <= 0) {
    el.innerHTML = `<span style="color:#dc2626;">Status: Belum Direimburse (Sisa Piutang ${formatRp(maxTotal)})</span>`;
  } else if (val < maxTotal) {
    el.innerHTML = `<span style="color:#d97706;">Status: Direimburse Sebagian (Sisa Piutang ${formatRp(sisa)})</span>`;
  } else {
    el.innerHTML = `<span style="color:#059669;">Status: Sudah Direimburse Lunas (Sisa Rp 0)</span>`;
  }
}

window.removeCashTx = async function (txId) {
  if (!confirm('Hapus transaksi kas ini?')) return;
  await api('/cashflow/delete', { method: 'POST', body: { id: txId } });
  showToast('Transaksi kas dihapus.');
  await refreshBootstrap();
  await loadCashflowLedger();
};

// =========================================================================
// VIEW 4: MASTER PARENTS, ENTITIES & BACKUP RESTORE
// =========================================================================
function renderMasterTables() {
  const pWrap = document.getElementById('master-parents-table');
  if (!state.parents.length) {
    pWrap.innerHTML = `<div style="color:#64748b;font-size:13px;">Belum ada Parent Pekerjaan. Tambahkan di atas atau langsung dari form Daily Report.</div>`;
  } else {
    pWrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Entitas</th>
              <th>Parent Pekerjaan</th>
              <th>Fungsi</th>
              <th style="min-width:160px;">Progres / Mode</th>
              <th>Status</th>
              <th class="text-right">Jumlah Log</th>
              <th class="text-right">Piutang Reimburse</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${state.parents
              .map(
                (p) => `
                <tr>
                  <td><span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span> ${esc(p.entity_name)}</td>
                  <td><strong>${esc(p.title)}</strong>${p.description ? `<div style="font-size:11.5px;color:#64748b;">${esc(p.description)}</div>` : ''}</td>
                  <td><span class="badge badge-role">${esc(p.role_tag)}</span></td>
                  <td>
                    ${
                      p.tracking_mode === 'ROUTINE'
                        ? `<span class="badge status-NON_REIMBURSE">Rutinitas (${p.log_count}x)</span>`
                        : `<div>
                            <div style="font-size:11.5px;font-weight:700;margin-bottom:3px;">${p.progress_pct || 0}%</div>
                            ${renderProgressBarHtml(p.progress_pct || 0, 7)}
                          </div>`
                    }
                  </td>
                  <td><strong>${esc(p.status)}</strong></td>
                  <td class="text-right">${p.log_count}</td>
                  <td class="text-right" style="color:${p.unpaid_reimburse > 0 ? '#dc2626' : '#475569'};font-weight:600;">${formatRp(p.unpaid_reimburse)}</td>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-sm btn-outline" onclick="editMasterParent(${p.id})">Edit</button>
                    <button type="button" class="btn btn-sm btn-danger" onclick="deleteMasterParent(${p.id})">Hapus</button>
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

  const eWrap = document.getElementById('master-entities-table');
  eWrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Kode</th>
            <th>Nama Entitas / Domain</th>
            <th>Kategori</th>
            <th class="text-right">Jumlah Parent</th>
            <th>Status</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${state.entities
            .map(
              (e) => `
              <tr>
                <td><span class="badge badge-entity" style="background:${esc(e.color_hex)}">${esc(e.code)}</span></td>
                <td><strong>${esc(e.name)}</strong></td>
                <td>${esc(e.entity_type)}</td>
                <td class="text-right">${Number(e.parent_count || 0)}</td>
                <td>${e.is_active ? '<span class="badge status-PAID">Aktif</span>' : '<span class="badge status-NON_REIMBURSE">Arsip</span>'}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-sm btn-outline" onclick="editMasterEntity(${e.id})">Ubah</button>
                  <button type="button" class="btn btn-sm btn-danger" onclick="deleteMasterEntity(${e.id})">Hapus</button>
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

function resetMasterParentForm() {
  document.getElementById('mp-id').value = '';
  document.getElementById('mp-title').value = '';
  document.getElementById('mp-desc').value = '';
  document.getElementById('mp-tracking').value = 'PROJECT';
  document.getElementById('mp-progress').value = '0';
  document.getElementById('mp-prog-wrap').classList.remove('hidden');
  document.getElementById('mp-status').value = 'ACTIVE';
  document.getElementById('btn-submit-mp').textContent = 'Simpan Parent';
  document.getElementById('btn-cancel-mp').classList.add('hidden');
}

function resetMasterEntityForm() {
  document.getElementById('me-id').value = '';
  document.getElementById('me-code').value = '';
  document.getElementById('me-name').value = '';
  document.getElementById('me-type').value = 'CORPORATE';
  document.getElementById('me-active').value = '1';
  document.getElementById('me-color').value = '#2563eb';
  document.getElementById('btn-submit-me').textContent = 'Simpan Entitas';
  document.getElementById('btn-cancel-me').classList.add('hidden');
}

window.editMasterParent = function (id) {
  const p = state.parents.find((x) => Number(x.id) === Number(id));
  if (!p) return;
  document.getElementById('mp-id').value = String(p.id);
  document.getElementById('mp-entity').value = String(p.entity_id);
  document.getElementById('mp-title').value = p.title;
  document.getElementById('mp-role').value = p.role_tag;
  document.getElementById('mp-tracking').value = p.tracking_mode || 'PROJECT';
  document.getElementById('mp-progress').value = String(p.progress_pct || 0);
  document.getElementById('mp-prog-wrap').classList.toggle('hidden', p.tracking_mode === 'ROUTINE');
  document.getElementById('mp-status').value = p.status;
  document.getElementById('mp-desc').value = p.description || '';
  document.getElementById('btn-submit-mp').textContent = 'Perbarui Parent';
  document.getElementById('btn-cancel-mp').classList.remove('hidden');
  document.getElementById('master-parent-form').scrollIntoView({ behavior: 'smooth' });
};

window.deleteMasterParent = async function (id) {
  const p = state.parents.find((x) => Number(x.id) === Number(id));
  if (!p) return;
  if (!confirm(`Hapus Parent Pekerjaan "${p.title}"? (Hanya diizinkan bila belum ada riwayat log atau kas)`)) return;
  try {
    await api('/parents/delete', { method: 'POST', body: { id } });
    showToast('Parent Pekerjaan berhasil dihapus.');
    await refreshBootstrap();
  } catch (err) {
    alert(err.message);
  }
};

window.editMasterEntity = function (id) {
  const e = state.entities.find((x) => Number(x.id) === Number(id));
  if (!e) return;
  document.getElementById('me-id').value = String(e.id);
  document.getElementById('me-code').value = e.code;
  document.getElementById('me-name').value = e.name;
  document.getElementById('me-type').value = e.entity_type;
  document.getElementById('me-active').value = e.is_active ? '1' : '0';
  document.getElementById('me-color').value = e.color_hex || '#2563eb';
  document.getElementById('btn-submit-me').textContent = 'Perbarui Entitas';
  document.getElementById('btn-cancel-me').classList.remove('hidden');
  document.getElementById('master-entity-form').scrollIntoView({ behavior: 'smooth' });
};

window.deleteMasterEntity = async function (id) {
  const e = state.entities.find((x) => Number(x.id) === Number(id));
  if (!e) return;
  if (!confirm(`Hapus permanen entitas "[${e.code}] ${e.name}"?`)) return;
  try {
    await api('/entities/delete', { method: 'POST', body: { id } });
    resetMasterEntityForm();
    showToast(`Entitas [${e.code}] berhasil dihapus.`);
    await refreshBootstrap();
  } catch (err) {
    alert(err.message);
  }
};

// =========================================================================
// EVENT LISTENERS BINDING
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/auth/setup', {
        method: 'POST',
        body: {
          display_name: document.getElementById('setup-display').value,
          username: document.getElementById('setup-username').value,
          password: document.getElementById('setup-password').value,
        },
      });
      state.csrfToken = res.csrf_token;
      document.getElementById('sidebar-user').textContent = res.display_name;
      await enterApp();
      showToast('Akun pemilik berhasil diaktifkan.');
    } catch (err) {
      showAuthScreen(true, err.message);
    }
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/auth/login', {
        method: 'POST',
        body: {
          username: document.getElementById('login-username').value,
          password: document.getElementById('login-password').value,
        },
      });
      state.csrfToken = res.csrf_token;
      document.getElementById('sidebar-user').textContent = res.display_name || res.username;
      await enterApp();
    } catch (err) {
      showAuthScreen(false, err.message);
    }
  });

  const doLogout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    location.reload();
  };
  document.getElementById('btn-logout-desktop').addEventListener('click', doLogout);
  document.getElementById('btn-logout-mobile').addEventListener('click', doLogout);

  document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('daily-date').addEventListener('change', (e) => {
    if (e.target.value) loadDailyView(e.target.value);
  });
  document.getElementById('btn-prev-day').addEventListener('click', () => {
    loadDailyView(addDays(state.selectedDate, -1));
  });
  document.getElementById('btn-today').addEventListener('click', () => {
    loadDailyView(state.today);
  });
  document.getElementById('btn-next-day').addEventListener('click', () => {
    loadDailyView(addDays(state.selectedDate, 1));
  });

  document.getElementById('btn-save-daily-header').addEventListener('click', async () => {
    await api('/daily/header', {
      method: 'POST',
      body: {
        report_date: state.selectedDate,
        report_time: document.getElementById('daily-time').value,
        general_note: document.getElementById('daily-general-note').value,
      },
    });
    showToast('Header tanggal & catatan harian disimpan.');
  });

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

  document.getElementById('mp-tracking').addEventListener('change', (e) => {
    document.getElementById('mp-prog-wrap').classList.toggle('hidden', e.target.value === 'ROUTINE');
  });

  document.getElementById('btn-clear-from-plan').addEventListener('click', () => {
    document.getElementById('log-from-plan-id').value = '';
    document.getElementById('from-plan-banner').classList.add('hidden');
  });

  document.getElementById('btn-cancel-edit-log').addEventListener('click', resetWorkLogForm);

  // Work Evidence Multi-File Picker + Ctrl+V Screenshot Paste
  const docFileInput = document.getElementById('log-doc-files');
  document.getElementById('btn-pick-work-docs').addEventListener('click', () => {
    docFileInput.value = '';
    docFileInput.click();
  });
  docFileInput.addEventListener('change', () => {
    handleWorkDocFilesUpload(docFileInput.files);
  });

  document.getElementById('work-log-form').addEventListener('paste', (e) => {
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
      showToast('Tangkapan layar terdeteksi, mengompresi & mengunggah...');
      handleWorkDocFilesUpload(imgFiles);
    }
  });

  document.getElementById('btn-add-cash-row').addEventListener('click', () => {
    document.getElementById('log-cash-rows').appendChild(createCashEntryRowDom());
  });

  document.getElementById('work-log-form').addEventListener('submit', async (e) => {
    e.preventDefault();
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
        tx_type: row.querySelector('.ce-type').value,
        item_label: row.querySelector('.ce-label').value,
        amount_total: Number(row.querySelector('.ce-amount').value || 0),
        amount_reimbursed: Number(row.querySelector('.ce-reimbursed').value || 0),
        receipt_key: row.querySelector('.ce-receipt-key').value,
        notes: row.querySelector('.ce-notes').value,
      });
    });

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
      resetWorkLogForm();
      showToast('Pekerjaan, dokumentasi, & cashflow tersimpan.');
      await refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/plans/save', {
        method: 'POST',
        body: {
          source_date: state.selectedDate,
          target_date: document.getElementById('plan-target-date').value,
          parent_id: Number(document.getElementById('plan-parent-select').value),
          plan_text: document.getElementById('plan-text').value,
        },
      });
      document.getElementById('plan-text').value = '';
      showToast('Rencana besok berhasil dijadwalkan.');
      await refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch (err) {
      alert(err.message);
    }
  });

  // Report controls + Appendix toggles
  document.querySelectorAll('#report-period-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#report-period-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activePeriod = btn.dataset.period;
      loadPeriodReport();
    });
  });
  document.getElementById('btn-refresh-report').addEventListener('click', loadPeriodReport);
  document.getElementById('report-entity-filter').addEventListener('change', loadPeriodReport);
  document.getElementById('report-ref-date').addEventListener('change', loadPeriodReport);
  document.getElementById('chk-include-work-docs').addEventListener('change', renderPeriodReportDom);
  document.getElementById('chk-include-receipts').addEventListener('change', renderPeriodReportDom);
  document.getElementById('chk-claim-only').addEventListener('change', renderPeriodReportDom);
  document.getElementById('btn-print-report').addEventListener('click', () => window.print());

  // Cashflow Ledger
  document.getElementById('cash-filter-entity').addEventListener('change', loadCashflowLedger);
  document.getElementById('cash-filter-status').addEventListener('change', loadCashflowLedger);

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
    showToast('Status pencairan reimburse diperbarui.');
    await refreshBootstrap();
    await loadCashflowLedger();
  });

  // Standalone Cash Modal + Receipt Compression
  document.getElementById('btn-open-standalone-cash').addEventListener('click', () => {
    document.getElementById('sc-date').value = state.today;
    document.getElementById('sc-receipt-key').value = '';
    document.getElementById('sc-receipt-status').textContent = '';
    document.getElementById('sc-file').value = '';
    document.getElementById('modal-standalone-cash').classList.remove('hidden');
  });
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
    st.textContent = 'Mengompresi & mengunggah nota...';
    try {
      const up = await uploadReceiptFile(f);
      document.getElementById('sc-receipt-key').value = up.receipt_key;
      const info = up.compressed
        ? `Terunggah (${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)})`
        : `Terunggah (${formatBytes(up.finalSize)})`;
      st.textContent = info;
    } catch (err) {
      st.textContent = err.message;
    }
  });
  document.getElementById('standalone-cash-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/cashflow/save', {
        method: 'POST',
        body: {
          parent_id: Number(document.getElementById('sc-parent').value),
          tx_date: document.getElementById('sc-date').value,
          tx_type: document.getElementById('sc-type').value,
          item_label: document.getElementById('sc-label').value,
          amount_total: Number(document.getElementById('sc-amount').value || 0),
          amount_reimbursed: Number(document.getElementById('sc-reimbursed').value || 0),
          receipt_key: document.getElementById('sc-receipt-key').value || null,
          notes: document.getElementById('sc-notes').value,
        },
      });
      document.getElementById('modal-standalone-cash').classList.add('hidden');
      document.getElementById('sc-label').value = '';
      document.getElementById('sc-amount').value = '';
      showToast('Transaksi kas mandiri berhasil disimpan.');
      await refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      alert(err.message);
    }
  });

  // Master Parent & Entity Forms
  document.getElementById('btn-cancel-mp').addEventListener('click', resetMasterParentForm);
  document.getElementById('btn-cancel-me').addEventListener('click', resetMasterEntityForm);

  document.getElementById('master-parent-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/parents/save', {
      method: 'POST',
      body: {
        id: Number(document.getElementById('mp-id').value || 0),
        entity_id: Number(document.getElementById('mp-entity').value),
        title: document.getElementById('mp-title').value,
        role_tag: document.getElementById('mp-role').value,
        tracking_mode: document.getElementById('mp-tracking').value,
        progress_pct: Number(document.getElementById('mp-progress').value || 0),
        status: document.getElementById('mp-status').value,
        description: document.getElementById('mp-desc').value,
      },
    });
    resetMasterParentForm();
    showToast('Parent Pekerjaan disimpan.');
    await refreshBootstrap();
  });

  document.getElementById('master-entity-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/entities/save', {
        method: 'POST',
        body: {
          id: Number(document.getElementById('me-id').value || 0),
          code: document.getElementById('me-code').value,
          name: document.getElementById('me-name').value,
          entity_type: document.getElementById('me-type').value,
          color_hex: document.getElementById('me-color').value,
          is_active: document.getElementById('me-active').value === '1',
        },
      });
      resetMasterEntityForm();
      showToast('Entitas berhasil disimpan.');
      await refreshBootstrap();
    } catch (err) {
      alert(err.message);
    }
  });

  // Feature #1: Import & Restore Backup (.JSON)
  const importInput = document.getElementById('input-import-backup');
  document.getElementById('btn-trigger-import').addEventListener('click', () => {
    importInput.value = '';
    importInput.click();
  });
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    if (
      !confirm(
        `Pulihkan database dari file "${file.name}"? Seluruh transaksi saat ini akan digantikan secara atomik dengan isi file backup tersebut.`
      )
    ) {
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('./opshub-api/backup/import', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-CSRF-TOKEN': state.csrfToken,
        },
        body: fd,
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.message || 'Gagal memulihkan backup.');
      }
      const r = data.restored;
      showToast(`Restore sukses: ${r.entities} Entitas, ${r.parents} Parent, ${r.logs} Log, ${r.cash} Kas.`);
      await refreshBootstrap();
      switchView('daily');
    } catch (err) {
      alert(err.message);
    }
  });

  // Reset & PWA Install (Protected with explicit keyword)
  document.getElementById('btn-clear-data').addEventListener('click', async () => {
    const typed = prompt('PERINGATAN KERAS: Seluruh log kerja, transaksi kas, plan, dan parent pekerjaan akan dihapus.\nKetik HAPUS (huruf besar) untuk melanjutkan:');
    if (typed !== 'HAPUS') {
      if (typed !== null) showToast('Penghapusan dibatalkan.');
      return;
    }
    await api('/demo/clear', { method: 'POST' });
    showToast('Seluruh data transaksi telah dibersihkan.');
    await refreshBootstrap();
    switchView('daily');
  });

  document.getElementById('btn-install-pwa').addEventListener('click', async () => {
    if (!state.deferredPwaPrompt) return;
    state.deferredPwaPrompt.prompt();
    await state.deferredPwaPrompt.userChoice;
    state.deferredPwaPrompt = null;
    document.getElementById('btn-install-pwa').classList.add('hidden');
  });

  initApp();
});
