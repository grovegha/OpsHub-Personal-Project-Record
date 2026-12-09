/**
 * OpsHub v3.0 — Swiss / Shadcn Edition Frontend Controller
 * - Multi-User Silo & Superadmin Read-Only Division Monitoring
 * - Dashboard Bento Overview & Division Productivity/Cashflow Matrix
 * - Client-Side Receipt Image Compression (~150-250 KB Canvas JPEG Optimizer)
 * - Multi-Period Report Generator (Daily -> Annual) with #D-xx & #N-xx Appendices
 */

const state = {
  csrfToken: document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
  mode: '',
  user: {
    id: null,
    username: '',
    displayName: '',
    role: 'MEMBER',
  },
  readOnly: false,
  canClaimSuperadmin: false,
  targetUserId: 0,
  members: [],
  managedUsers: [],
  today: new Date().toISOString().slice(0, 10),
  selectedDate: new Date().toISOString().slice(0, 10),
  activeView: 'dashboard',
  activePeriod: 'monthly',
  entities: [],
  parents: [],
  duePlans: [],
  kpis: {},
  dashboard: {
    recent_logs: [],
    recent_cash: [],
    member_matrix: [],
  },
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
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
}

function withScopeParams(params = {}) {
  if (state.user.role === 'SUPERADMIN') {
    return { target_user_id: state.targetUserId, ...params };
  }
  return params;
}

function isConsolidatedSuperadmin() {
  return state.user.role === 'SUPERADMIN' && Number(state.targetUserId) === 0;
}

function ownerBadgeHtml(ownerName) {
  if (!isConsolidatedSuperadmin() || !ownerName) return '';
  return `<span class="badge badge-owner">${esc(ownerName)}</span>`;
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
    throw new Error(data.error || data.message || 'Gagal mengunggah berkas.');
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
    UNPAID: 'Belum Cair',
    PARTIAL: 'Sebagian',
    PAID: 'Lunas',
    ADVANCE_IN: 'Drop Dana',
    ADVANCE_OUT: 'Pakai Kas',
    NON_REIMBURSE: 'Non-Reimburse',
  };
  const key = txType === 'REIMBURSE' ? status : txType;
  return `<span class="badge status-${esc(key)}">${esc(labels[key] || key)}</span>`;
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

// =========================================================================
// INITIALIZATION, AUTH & ROLE STATE
// =========================================================================
function setSessionUserFromAuth(authPayload) {
  state.user.id = authPayload.user_id || null;
  state.user.username = authPayload.username || '';
  state.user.displayName = authPayload.display_name || authPayload.username || 'User';
  state.user.role = authPayload.role === 'SUPERADMIN' ? 'SUPERADMIN' : 'MEMBER';
  state.readOnly = state.user.role === 'SUPERADMIN';
  state.canClaimSuperadmin = Boolean(authPayload.can_claim_superadmin);
}

function applyRoleUiState() {
  const isSa = state.user.role === 'SUPERADMIN';
  state.readOnly = isSa;
  document.body.classList.toggle('is-readonly', isSa);

  const roleText = isSa ? 'SUPERADMIN' : 'MEMBER';
  ['desktop-role-pill', 'mobile-role-pill'].forEach((id) => {
    const pill = document.getElementById(id);
    if (pill) {
      pill.textContent = roleText;
      pill.classList.toggle('is-superadmin', isSa);
    }
  });

  document.getElementById('sidebar-user').textContent = state.user.displayName;
  document.getElementById('sidebar-handle').textContent = `@${state.user.username}`;
  document.getElementById('settings-session-user').textContent = `${state.user.displayName} (@${state.user.username})`;
  document.getElementById('settings-session-role').textContent = isSa
    ? 'SUPERADMIN · READ-ONLY MONITORING'
    : 'MEMBER · WORKSPACE AKTIF';
  document.getElementById('prof-display').value = state.user.displayName;

  document.getElementById('daily-time').disabled = isSa;
  document.getElementById('daily-general-note').disabled = isSa;

  document.getElementById('sa-monitor-bar').classList.toggle('hidden', !isSa);
  document.getElementById('dash-division-matrix-card').classList.toggle('hidden', !isSa);
  document.getElementById('sa-user-management-card').classList.toggle('hidden', !isSa);
  document.getElementById('sa-restore-controls').classList.toggle('hidden', !isSa);
  document.getElementById('claim-superadmin-card').classList.toggle('hidden', !state.canClaimSuperadmin);
}

async function initApp() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPwaPrompt = e;
    document.getElementById('btn-install-pwa')?.classList.remove('hidden');
  });

  try {
    const auth = await api('/auth/status');
    if (auth.csrf_token) state.csrfToken = auth.csrf_token;
    state.mode = auth.mode || '';

    if (!auth.authenticated) {
      showAuthScreen(auth.setup_required);
    } else {
      setSessionUserFromAuth(auth);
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
  await refreshBootstrap();
  state.selectedDate = state.today;
  document.getElementById('daily-date').value = state.selectedDate;
  document.getElementById('report-ref-date').value = state.today;
  document.getElementById('log-time').value = nowTimeStr();
  restoreWorkLogDraft();
  switchView('dashboard');
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
}

async function refreshBootstrap() {
  const data = await api('/bootstrap', { params: withScopeParams() });
  state.today = data.today;
  state.readOnly = Boolean(data.read_only);
  state.canClaimSuperadmin = Boolean(data.can_claim_superadmin);
  state.members = data.members || [];
  state.entities = data.entities || [];
  state.parents = data.parents || [];
  state.duePlans = data.due_plans || [];
  state.kpis = data.kpis || {};
  state.dashboard = data.dashboard || { recent_logs: [], recent_cash: [], member_matrix: [] };

  applyRoleUiState();
  populateSuperadminMemberFilter();
  populateEntitySelects();
  populateParentSelects();
  if (state.activeView === 'dashboard') renderDashboardView();
  if (state.activeView === 'configuration') renderMasterTables();
  if (state.activeView === 'cashflow') renderAdvanceSummaryCards();
}

function populateSuperadminMemberFilter() {
  if (state.user.role !== 'SUPERADMIN') return;
  const sel = document.getElementById('sa-member-filter');
  const current = String(state.targetUserId || 0);

  let html = `<option value="0">Semua Anggota Divisi (Konsolidasi)</option>`;
  state.members.forEach((m) => {
    const inactiveTag = m.is_active ? '' : ' [Nonaktif]';
    const selected = String(m.id) === current ? 'selected' : '';
    html += `<option value="${m.id}" ${selected}>${esc(m.display_name)} (@${esc(m.username)})${inactiveTag}</option>`;
  });
  sel.innerHTML = html;
}

function populateEntitySelects() {
  const activeEnts = state.entities.filter((e) => Boolean(e.is_active));
  const basicOpts = activeEnts
    .map((e) => `<option value="${e.id}">[${esc(e.code)}] ${esc(e.name)}</option>`)
    .join('');

  document.getElementById('new-parent-entity').innerHTML = basicOpts;
  document.getElementById('mp-entity').innerHTML = basicOpts;

  const filterOpts =
    `<option value="0">Semua Entitas</option>` +
    state.entities
      .map((e) => {
        const ownerSuffix = isConsolidatedSuperadmin() ? ` — ${e.owner_name}` : '';
        return `<option value="${e.id}">[${esc(e.code)}] ${esc(e.name)}${esc(ownerSuffix)}</option>`;
      })
      .join('');
  for (const id of ['report-entity-filter', 'cash-filter-entity']) {
    const filter = document.getElementById(id);
    const previous = filter.value;
    filter.innerHTML = filterOpts;
    if (Array.from(filter.options).some((option) => option.value === previous)) filter.value = previous;
  }
}

const projectFieldIds = ['log-parent-select', 'plan-parent-select', 'sc-parent'];

function refreshProjectTrigger(select) {
  const trigger = document.getElementById(`${select.id}-trigger`);
  if (!trigger) return;
  const parent = state.parents.find((item) => String(item.id) === select.value);
  trigger.firstElementChild.textContent = parent?.title
    || (select.value === '__NEW__' ? 'Proyek atau rutinitas baru' : 'Pilih proyek atau rutinitas');
  trigger.classList.toggle('is-placeholder', !select.value);
  if (select.value) trigger.removeAttribute('aria-invalid');
}

function initProjectPicker() {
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

function populateParentSelects() {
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

// =========================================================================
// VIEW NAVIGATION (6 VIEWS)
// =========================================================================
function switchView(viewName, dailyDate = state.selectedDate) {
  closeMobileSidebar();
  const changedView = state.activeView !== viewName;
  state.activeView = viewName;
  document.querySelectorAll('.view-section').forEach((s) => s.classList.add('hidden'));
  const targetSection = document.getElementById(`view-${viewName}`);
  if (targetSection) targetSection.classList.remove('hidden');

  document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  if (changedView) window.scrollTo(0, 0);

  if (viewName === 'dashboard') {
    renderDashboardView();
  } else if (viewName === 'daily') {
    return loadDailyView(dailyDate);
  } else if (viewName === 'reports') {
    loadPeriodReport();
  } else if (viewName === 'cashflow') {
    renderAdvanceSummaryCards();
    loadCashflowLedger();
  } else if (viewName === 'configuration') {
    renderMasterTables();
  } else if (viewName === 'settings') {
    loadSettingsView();
  }
}

// =========================================================================
// VIEW A: DASHBOARD UTAMA
// =========================================================================
function renderDashboardView() {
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
  document.getElementById('dash-kicker').textContent = `01 / WORKSPACE · ${state.today}`;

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

  // 2. Active Projects Progress
  const projWrap = document.getElementById('dash-active-projects');
  const activeParents = state.parents.filter((p) => p.status === 'ACTIVE').slice(0, 6);
  if (!activeParents.length) {
    projWrap.innerHTML = `<div class="empty-state">Belum ada Parent Pekerjaan aktif.</div>`;
  } else {
    projWrap.innerHTML = activeParents
      .map(
        (p) => `
        <div class="feed-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${ownerBadgeHtml(p.owner_name)}
              <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
              <span class="badge badge-role">${esc(p.role_tag)}</span>
              <strong style="font-size:13px;">${esc(p.title)}</strong>
            </div>
            <span style="font-family:var(--font-mono);font-size:11.5px;font-weight:700;">
              ${p.tracking_mode === 'ROUTINE' ? `${p.log_count}x Rutin` : `${p.progress_pct || 0}%`}
            </span>
          </div>
          ${p.tracking_mode === 'ROUTINE' ? '' : renderProgressBarHtml(p.progress_pct || 0, 6)}
        </div>
      `
      )
      .join('');
  }

  // 3. Due / Carryover Plans
  const plansWrap = document.getElementById('dash-due-plans');
  if (!state.duePlans.length) {
    plansWrap.innerHTML = `<div class="empty-state">Tidak ada antrean rencana jatuh tempo hari ini.</div>`;
  } else {
    plansWrap.innerHTML = state.duePlans
      .slice(0, 6)
      .map(
        (pl) => `
        <div class="feed-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-bottom:3px;">
              ${ownerBadgeHtml(pl.owner_name)}
              <span class="badge badge-entity" style="background:${esc(pl.entity_color)}">${esc(pl.entity_code)}</span>
              <strong style="font-size:12.5px;">${esc(pl.parent_title)}</strong>
              <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);">${esc(pl.target_date)}</span>
            </div>
            <div style="font-size:12.5px;">${esc(pl.plan_text)}</div>
          </div>
          ${
            !state.readOnly
              ? `<button type="button" class="btn btn-sm btn-primary" onclick="jumpAndExecutePlan(${pl.id})">Catat dari rencana</button>`
              : ''
          }
        </div>
      `
      )
      .join('');
  }

  // 4. Recent Logs
  const logsWrap = document.getElementById('dash-recent-logs');
  const recentLogs = state.dashboard.recent_logs || [];
  if (!recentLogs.length) {
    logsWrap.innerHTML = `<div class="empty-state">Belum ada riwayat log pekerjaan tercatat.</div>`;
  } else {
    logsWrap.innerHTML = recentLogs
      .slice(0, 6)
      .map(
        (lg) => `
        <div class="feed-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              ${ownerBadgeHtml(lg.owner_name)}
              <span class="badge badge-entity" style="background:${esc(lg.entity_color)}">${esc(lg.entity_code)}</span>
              <strong style="font-size:12.5px;">${esc(lg.parent_title)}</strong>
            </div>
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);">${esc(lg.report_date)} ${esc(lg.log_time)}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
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
        <div class="feed-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:3px;">
              ${ownerBadgeHtml(ct.owner_name)}
              <span class="badge badge-entity" style="background:${esc(ct.entity_color)}">${esc(ct.entity_code)}</span>
              ${statusBadgeHtml(ct.reimburse_status, ct.tx_type)}
              <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);">${esc(ct.tx_date)}</span>
            </div>
            <div style="font-size:12.5px;font-weight:600;">
              ${esc(ct.item_label)}
              ${ct.receipt_key ? `<a href="${receiptUrl(ct.receipt_key)}" target="_blank" style="margin-left:6px;font-size:11.5px;color:var(--text);text-decoration:underline;">Nota</a>` : ''}
            </div>
          </div>
          <div style="text-align:right;">
            <div class="mono-num" style="font-weight:700;font-size:13px;">${formatRp(ct.amount_total)}</div>
            ${ct.outstanding > 0 ? `<div class="mono-num" style="font-size:11px;color:var(--swiss-red);font-weight:600;">Sisa ${formatRp(ct.outstanding)}</div>` : ''}
          </div>
        </div>
      `
      )
      .join('');
  }
}

window.filterSuperadminMember = async function (userId) {
  state.targetUserId = Number(userId || 0);
  await refreshBootstrap();
  if (state.activeView !== 'dashboard' && state.activeView !== 'configuration' && state.activeView !== 'settings') {
    switchView(state.activeView);
  }
};

window.jumpAndExecutePlan = async function (planId) {
  await switchView('daily', state.today);
  window.usePlanAsWorkLog(planId);
};

// =========================================================================
// VIEW B: DAILY REPORT & PLAN
// =========================================================================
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
  const deltaStr = delta > 0 ? `+${delta}%` : delta < 0 ? `${delta}%` : '0%';
  document.getElementById('log-prog-delta-label').textContent =
    `${state.logBaseProgress}% -> ${clean}% (${deltaStr})`;

  document.getElementById('log-progress-summary').textContent = `${clean}%`;
  document.getElementById('log-auto-complete-wrap').classList.toggle('hidden', clean < 100);
}

function syncLogProgressVisibility(overrideBase = null, overrideAfter = null) {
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

async function loadDailyView(dateStr) {
  if (state.selectedDate !== dateStr) {
    state.selectedDate = dateStr;
    resetWorkLogForm();
    restoreWorkLogDraft();
  }
  document.getElementById('daily-date').value = dateStr;
  document.getElementById('label-logs-date').textContent = dateStr;
  document.getElementById('log-form-date').textContent = new Date(`${dateStr}T00:00:00`).toLocaleDateString('id-ID', { dateStyle: 'long' });
  document.getElementById('plan-target-date').value = addDays(dateStr, 1);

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
            ? `<div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-sm btn-primary" onclick="usePlanAsWorkLog(${p.id})">Eksekusi</button>
                <button type="button" class="btn btn-sm btn-outline" onclick="changePlanStatus(${p.id}, 'CANCELLED')">Batal</button>
              </div>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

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

let workLogUploads = { pending: 0 };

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
        <div class="ce-receipt-info" style="font-size:11px;margin-top:3px;color:var(--text-muted);">
          ${rKey ? `<a href="${receiptUrl(rKey)}" target="_blank" style="color:var(--text);font-weight:600;">Nota Tersimpan</a>` : ''}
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
    liveStatus.innerHTML = `${statusBadgeHtml(st, 'REIMBURSE')} ${sisa > 0 ? `<div style="color:var(--swiss-red);margin-top:2px;">Sisa: ${formatRp(sisa)}</div>` : ''}`;
  }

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
      infoBox.innerHTML = `<a href="${receiptUrl(up.receipt_key)}" target="_blank" style="color:var(--text);font-weight:600;">Terunggah${esc(sizeNote)}</a>`;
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

function showWorkLogForm() {
  const card = document.getElementById('work-log-form-card');
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'start' });
}

const workLogDraftFields = [
  'log-parent-select', 'log-time', 'log-description', 'log-output', 'log-external-link',
  'new-parent-entity', 'new-parent-title', 'new-parent-role', 'new-parent-tracking',
];

function workLogDraftKey() {
  if (!state.user.id || state.readOnly || document.getElementById('log-edit-id').value
    || document.getElementById('log-from-plan-id').value) return null;
  return `opshub:log-draft:${state.user.id}:${state.selectedDate}`;
}

function saveWorkLogDraft() {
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
    // Keep the form usable when browser storage is unavailable.
  }
}

function restoreWorkLogDraft() {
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

function resetWorkLogForm() {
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
                ? `<div style="display:flex;gap:6px;">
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
  if (!confirm('Hapus catatan pekerjaan ini beserta item kas yang melekat?')) return;
  await api('/daily/log/delete', { method: 'POST', body: { id: logId } });
  showToast('Log pekerjaan dihapus.');
  await refreshBootstrap();
  await loadDailyView(state.selectedDate);
};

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
            ? `<button type="button" class="btn btn-sm btn-danger" onclick="removePlanItem(${p.id})">Hapus</button>`
            : ''
        }
      </div>
    `
    )
    .join('');
}

// =========================================================================
// VIEW C: REPORT ARCHIVE (DAILY -> ANNUAL)
// =========================================================================
let reportRequest = 0;
let printingReport = false;
let restoreOpenReportPrint;

async function loadPeriodReport() {
  restoreOpenReportPrint?.();
  clearReportPrintPrompt();
  const request = ++reportRequest;
  const refDate = document.getElementById('report-ref-date').value || state.today;
  const entityId = document.getElementById('report-entity-filter').value || '0';
  const button = document.getElementById('btn-print-report');
  const status = document.getElementById('report-status');
  button.disabled = true;
  status.textContent = 'Memuat laporan...';
  state.lastReportData = null;
  document.getElementById('report-output-area').replaceChildren();

  try {
    const report = await api('/reports/period', {
      params: withScopeParams({ period_type: state.activePeriod, ref_date: refDate, entity_id: entityId }),
    });
    if (request !== reportRequest) return;
    state.lastReportData = report;
    renderPeriodReportDom();
    status.textContent = '';
    button.disabled = printingReport;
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
  } else if (meta.period_type === 'weekly') {
    title = `Weekly Report ${label(meta.start_date)} s.d. ${label(meta.end_date)}`;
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
  const button = document.getElementById('btn-print-report');
  const status = document.getElementById('report-status');
  const appendices = Array.from(document.querySelectorAll('#report-output-area .receipt-appendix-page:not(.claim-only-active)'))
    .filter((section) => section.getClientRects().length);
  const attachments = appendices.flatMap((appendix) => startReportImages(appendix, 'eager'));
  const brandMark = content?.querySelector('.report-brand-mark');
  const images = brandMark ? [brandMark, ...attachments] : attachments;
  const decoded = new Set();
  const stillCurrent = () => state.lastReportData === report && content?.isConnected && state.activeView === 'reports';
  printingReport = true;
  button.disabled = true;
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
    button.disabled = !state.lastReportData;
  }
}

function renderPeriodReportDom() {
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

// =========================================================================
// VIEW D: CASHFLOW
// =========================================================================
function renderAdvanceSummaryCards() {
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

let cashRequest = 0;
let cashPage = 1;

async function loadCashflowLedger(page = cashPage) {
  const request = ++cashRequest;
  const status = document.getElementById('cash-ledger-status');
  const container = document.getElementById('cash-ledger-table');
  const params = withScopeParams({
    entity_id: document.getElementById('cash-filter-entity').value || '0',
    status: document.getElementById('cash-filter-status').value || 'ALL',
    search: document.getElementById('cash-search').value.trim(),
    date_from: document.getElementById('cash-date-from').value,
    date_to: document.getElementById('cash-date-to').value,
    page,
  });
  status.textContent = 'Memuat transaksi...';
  container.inert = true;
  let res;
  try {
    res = await api('/cashflow', { params });
  } catch (err) {
    if (request === cashRequest) {
      status.textContent = `Gagal memuat transaksi: ${err.message}`;
      state._lastCashRows = [];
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
  state._lastCashRows = rows;
  if (!rows.length) {
    container.innerHTML = `<div class="empty-state">Tidak ada transaksi kas yang sesuai filter.</div>`;
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table mobile-row-table">
        <thead>
          <tr>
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
            .map(
              (r) => `
              <tr>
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
                        <button type="button" class="btn btn-sm btn-danger" onclick="removeCashTx(${r.id})">Hapus</button>
                      </td>`
                    : ''
                }
              </tr>
            `
            )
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
}

window.openSettleModal = function (txId) {
  if (state.readOnly) return;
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
    el.innerHTML = `<span style="color:var(--swiss-red);">Belum Cair · Sisa ${formatRp(maxTotal)}</span>`;
  } else if (val < maxTotal) {
    el.innerHTML = `<span style="color:var(--warn);">Sebagian · Sisa ${formatRp(sisa)}</span>`;
  } else {
    el.innerHTML = `<span style="color:var(--success);">Lunas · Sisa Rp 0</span>`;
  }
}

window.removeCashTx = async function (txId) {
  if (state.readOnly) return;
  if (!confirm('Hapus transaksi kas ini?')) return;
  await api('/cashflow/delete', { method: 'POST', body: { id: txId } });
  showToast('Transaksi kas dihapus.');
  await refreshBootstrap();
  await loadCashflowLedger();
};

// =========================================================================
// VIEW E: CONFIGURATION (PARENTS & ENTITIES)
// =========================================================================
function renderMasterTables() {
  const pWrap = document.getElementById('master-parents-table');
  if (!state.parents.length) {
    pWrap.innerHTML = `<div class="empty-state">Belum ada Work Parent terdaftar.</div>`;
  } else {
    pWrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table mobile-row-table">
          <thead>
            <tr>
              <th>Entitas</th>
              <th>Parent Pekerjaan</th>
              <th>Fungsi</th>
              <th style="min-width:150px;">Progres</th>
              <th>Status</th>
              <th class="text-right">Log</th>
              <th class="text-right">Piutang</th>
              ${!state.readOnly ? '<th>Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${state.parents
              .map(
                (p) => `
                <tr>
                  <td>
                    ${ownerBadgeHtml(p.owner_name)}
                    <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
                  </td>
                  <td class="mobile-row-title"><strong>${esc(p.title)}</strong>${p.description ? `<div style="font-size:11.5px;color:var(--text-muted);">${esc(p.description)}</div>` : ''}</td>
                  <td><span class="badge badge-role">${esc(p.role_tag)}</span></td>
                  <td>
                    ${
                      p.tracking_mode === 'ROUTINE'
                        ? `<span class="badge status-NON_REIMBURSE">Rutin (${p.log_count}x)</span>`
                        : `<div>
                            <div style="font-family:var(--font-mono);font-size:11px;font-weight:700;margin-bottom:3px;">${p.progress_pct || 0}%</div>
                            ${renderProgressBarHtml(p.progress_pct || 0, 6)}
                          </div>`
                    }
                  </td>
                  <td class="mobile-row-value"><span style="font-family:var(--font-mono);font-size:11.5px;font-weight:700;">${esc(p.status)}</span></td>
                  <td class="text-right" data-mobile-label="Log">${p.log_count}</td>
                  <td class="text-right" data-mobile-label="Piutang" style="color:${p.unpaid_reimburse > 0 ? 'var(--swiss-red)' : 'var(--text-muted)'};font-weight:600;">${formatRp(p.unpaid_reimburse)}</td>
                  ${
                    !state.readOnly
                      ? `<td class="mobile-row-actions" style="white-space:nowrap;">
                          <button type="button" class="btn btn-sm btn-outline" onclick="editMasterParent(${p.id})">Edit</button>
                          <button type="button" class="btn btn-sm btn-danger" onclick="deleteMasterParent(${p.id})">Hapus</button>
                        </td>`
                      : ''
                  }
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
  if (!state.entities.length) {
    eWrap.innerHTML = `<div class="empty-state">Belum ada Entitas terdaftar.</div>`;
    return;
  }

  eWrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Kode</th>
            <th>Nama Entitas</th>
            <th>Kategori</th>
            <th class="text-right">Parent</th>
            <th>Status</th>
            ${!state.readOnly ? '<th>Aksi</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${state.entities
            .map(
              (e) => `
              <tr>
                <td>
                  ${ownerBadgeHtml(e.owner_name)}
                  <span class="badge badge-entity" style="background:${esc(e.color_hex)}">${esc(e.code)}</span>
                </td>
                <td><strong>${esc(e.name)}</strong></td>
                <td style="font-family:var(--font-mono);font-size:11.5px;">${esc(e.entity_type)}</td>
                <td class="text-right">${Number(e.parent_count || 0)}</td>
                <td>${e.is_active ? '<span class="badge status-PAID">Aktif</span>' : '<span class="badge status-NON_REIMBURSE">Arsip</span>'}</td>
                ${
                  !state.readOnly
                    ? `<td style="white-space:nowrap;">
                        <button type="button" class="btn btn-sm btn-outline" onclick="editMasterEntity(${e.id})">Ubah</button>
                        <button type="button" class="btn btn-sm btn-danger" onclick="deleteMasterEntity(${e.id})">Hapus</button>
                      </td>`
                    : ''
                }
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
  document.getElementById('btn-submit-mp').textContent = 'Simpan';
  document.getElementById('btn-cancel-mp').classList.add('hidden');
}

function resetMasterEntityForm() {
  document.getElementById('me-id').value = '';
  document.getElementById('me-code').value = '';
  document.getElementById('me-name').value = '';
  document.getElementById('me-type').value = 'CORPORATE';
  document.getElementById('me-active').value = '1';
  document.getElementById('me-color').value = '#18181b';
  document.getElementById('btn-submit-me').textContent = 'Simpan';
  document.getElementById('me-cancel-wrap').classList.add('hidden');
}

window.editMasterParent = function (id) {
  if (state.readOnly) return;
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
  document.getElementById('btn-submit-mp').textContent = 'Update';
  document.getElementById('btn-cancel-mp').classList.remove('hidden');
  document.getElementById('master-parent-form').scrollIntoView({ behavior: 'smooth' });
};

window.deleteMasterParent = async function (id) {
  if (state.readOnly) return;
  const p = state.parents.find((x) => Number(x.id) === Number(id));
  if (!p) return;
  if (!confirm(`Hapus Parent "${p.title}"?`)) return;
  try {
    await api('/parents/delete', { method: 'POST', body: { id } });
    showToast('Parent Pekerjaan dihapus.');
    await refreshBootstrap();
  } catch (err) {
    alert(err.message);
  }
};

window.editMasterEntity = function (id) {
  if (state.readOnly) return;
  const e = state.entities.find((x) => Number(x.id) === Number(id));
  if (!e) return;
  document.getElementById('me-id').value = String(e.id);
  document.getElementById('me-code').value = e.code;
  document.getElementById('me-name').value = e.name;
  document.getElementById('me-type').value = e.entity_type;
  document.getElementById('me-active').value = e.is_active ? '1' : '0';
  document.getElementById('me-color').value = e.color_hex || '#18181b';
  document.getElementById('btn-submit-me').textContent = 'Update';
  document.getElementById('me-cancel-wrap').classList.remove('hidden');
  document.getElementById('master-entity-form').scrollIntoView({ behavior: 'smooth' });
};

window.deleteMasterEntity = async function (id) {
  if (state.readOnly) return;
  const e = state.entities.find((x) => Number(x.id) === Number(id));
  if (!e) return;
  if (!confirm(`Hapus entitas "[${e.code}] ${e.name}"?`)) return;
  try {
    await api('/entities/delete', { method: 'POST', body: { id } });
    resetMasterEntityForm();
    showToast(`Entitas [${e.code}] dihapus.`);
    await refreshBootstrap();
  } catch (err) {
    alert(err.message);
  }
};

// =========================================================================
// VIEW F: SETTINGS (SUPERADMIN USER MANAGEMENT, PROFILE, BACKUP & LOGOUT)
// =========================================================================
async function loadSettingsView() {
  applyRoleUiState();
  if (state.user.role === 'SUPERADMIN') {
    await loadManagedUsers();
  }
}

async function loadManagedUsers() {
  const res = await api('/users');
  state.managedUsers = res.users || [];
  const wrap = document.getElementById('sa-users-table');

  if (!state.managedUsers.length) {
    wrap.innerHTML = `<div class="empty-state">Belum ada pengguna terdaftar.</div>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Nama & Username</th>
            <th>Peran</th>
            <th>Status</th>
            <th class="text-right">Parent</th>
            <th class="text-right">Log</th>
            <th class="text-right">Piutang Reimburse</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${state.managedUsers
            .map(
              (u) => `
              <tr>
                <td>
                  <strong>${esc(u.display_name)}</strong>
                  <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-light);margin-left:4px;">@${esc(u.username)}</span>
                </td>
                <td><span class="role-pill ${u.role === 'SUPERADMIN' ? 'is-superadmin' : ''}">${esc(u.role)}</span></td>
                <td>${u.is_active ? '<span class="badge status-PAID">Aktif</span>' : '<span class="badge status-UNPAID">Nonaktif</span>'}</td>
                <td class="text-right">${u.role === 'SUPERADMIN' ? '-' : u.parents_count}</td>
                <td class="text-right">${u.role === 'SUPERADMIN' ? '-' : u.logs_count}</td>
                <td class="text-right">${u.role === 'SUPERADMIN' ? '-' : formatRp(u.unpaid_reimburse)}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-sm btn-outline" onclick="editManagedUser(${u.id})">Edit / Reset Sandi</button>
                  ${
                    u.role === 'MEMBER'
                      ? `<button type="button" class="btn btn-sm btn-primary" onclick="inspectMemberFromSettings(${u.id})">Pantau</button>`
                      : ''
                  }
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

function resetManagedUserForm() {
  document.getElementById('sau-id').value = '';
  document.getElementById('sau-username').value = '';
  document.getElementById('sau-display').value = '';
  document.getElementById('sau-password').value = '';
  document.getElementById('sau-password').required = true;
  document.getElementById('sau-pass-label').textContent = 'Password';
  document.getElementById('sau-active').value = '1';
  document.getElementById('btn-submit-sau').textContent = '+ Tambah';
  document.getElementById('btn-cancel-sau').classList.add('hidden');
}

window.editManagedUser = function (id) {
  const u = state.managedUsers.find((x) => Number(x.id) === Number(id));
  if (!u) return;
  document.getElementById('sau-id').value = String(u.id);
  document.getElementById('sau-username').value = u.username;
  document.getElementById('sau-display').value = u.display_name;
  document.getElementById('sau-password').value = '';
  document.getElementById('sau-password').required = false;
  document.getElementById('sau-pass-label').textContent = 'Password Baru (Opsional)';
  document.getElementById('sau-active').value = u.is_active ? '1' : '0';
  document.getElementById('btn-submit-sau').textContent = 'Simpan';
  document.getElementById('btn-cancel-sau').classList.remove('hidden');
  document.getElementById('sa-user-form').scrollIntoView({ behavior: 'smooth' });
};

window.inspectMemberFromSettings = async function (userId) {
  state.targetUserId = Number(userId);
  await refreshBootstrap();
  switchView('dashboard');
};

// =========================================================================
// THEME ENGINE (LIGHT / DARK)
// =========================================================================
function getActiveTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function setTheme(theme) {
  const clean = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', clean);
  try {
    localStorage.setItem('opshub-theme', clean);
  } catch (e) {}

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', clean === 'dark' ? '#09090b' : '#fafafa');
  }

  document.querySelectorAll('#settings-theme-tabs .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeChoice === clean);
  });
}

// =========================================================================
// SIDEBAR COLLAPSE & MOBILE DRAWER ENGINE
// =========================================================================
function closeMobileSidebar() {
  document.body.classList.remove('mobile-sidebar-open');
  document.getElementById('sidebar-backdrop')?.classList.add('hidden');
}

function openMobileSidebar() {
  document.body.classList.add('mobile-sidebar-open');
  document.getElementById('sidebar-backdrop')?.classList.remove('hidden');
}

function toggleSidebar() {
  if (window.innerWidth <= 960) {
    if (document.body.classList.contains('mobile-sidebar-open')) {
      closeMobileSidebar();
    } else {
      openMobileSidebar();
    }
    return;
  }

  const isCollapsed = document.documentElement.getAttribute('data-sidebar') === 'collapsed';
  if (isCollapsed) {
    document.documentElement.removeAttribute('data-sidebar');
    try {
      localStorage.setItem('opshub-sidebar', 'expanded');
    } catch (e) {}
  } else {
    document.documentElement.setAttribute('data-sidebar', 'collapsed');
    try {
      localStorage.setItem('opshub-sidebar', 'collapsed');
    } catch (e) {}
  }
}

// =========================================================================
// EVENT LISTENERS BINDING
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {
  setTheme(getActiveTheme());

  document.getElementById('btn-toggle-sidebar').addEventListener('click', toggleSidebar);
  document.getElementById('btn-open-mobile-sidebar').addEventListener('click', openMobileSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      const appShell = document.getElementById('app-shell');
      if (appShell && !appShell.classList.contains('hidden')) {
        e.preventDefault();
        toggleSidebar();
      }
    }
  });

  document.querySelectorAll('.js-theme-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTheme(getActiveTheme() === 'dark' ? 'light' : 'dark');
    });
  });

  document.querySelectorAll('#settings-theme-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTheme(btn.dataset.themeChoice);
    });
  });
  // Setup & Login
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
      setSessionUserFromAuth(res);
      await enterApp();
      showToast('Sistem OpsHub berhasil diaktifkan.');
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
      state.targetUserId = 0;
      setSessionUserFromAuth(res);
      await enterApp();
    } catch (err) {
      showAuthScreen(false, err.message);
    }
  });

  // Logout (Desktop Sidebar, Mobile Topbar & Settings Page)
  const doLogout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    location.reload();
  };
  document.getElementById('btn-logout-desktop').addEventListener('click', doLogout);
  document.getElementById('btn-logout-mobile').addEventListener('click', doLogout);
  document.getElementById('btn-logout-settings').addEventListener('click', doLogout);

  // Navigation
  document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Dashboard Shortcuts
  document.getElementById('btn-dash-to-daily').addEventListener('click', () => {
    switchView('daily').catch((err) => showToast(err.message));
    showWorkLogForm();
  });
  document.getElementById('btn-dash-to-reports').addEventListener('click', () => switchView('reports'));
  document.getElementById('btn-dash-to-config').addEventListener('click', () => switchView('configuration'));
  document.getElementById('btn-dash-to-plans').addEventListener('click', () => switchView('daily'));
  document.getElementById('btn-dash-to-cash').addEventListener('click', () => switchView('cashflow'));

  // Superadmin Member Filter Switcher
  document.getElementById('sa-member-filter').addEventListener('change', async (e) => {
    state.targetUserId = Number(e.target.value || 0);
    await refreshBootstrap();
    switchView(state.activeView);
  });

  // Daily Report Date Controls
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
      alert(err.message);
    }
  });

  // Work Log Form Controls
  initProjectPicker();
  initWorkLogSuggestions();
  const workLogForm = document.getElementById('work-log-form');
  workLogForm.addEventListener('input', (event) => {
    if (workLogDraftFields.includes(event.target.id)) saveWorkLogDraft();
  });
  workLogForm.addEventListener('change', (event) => {
    if (workLogDraftFields.includes(event.target.id)) saveWorkLogDraft();
  });
  document.getElementById('work-log-form').addEventListener('invalid', (event) => {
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

  document.getElementById('mp-tracking').addEventListener('change', (e) => {
    document.getElementById('mp-prog-wrap').classList.toggle('hidden', e.target.value === 'ROUTINE');
  });

  document.getElementById('btn-clear-from-plan').addEventListener('click', () => {
    document.getElementById('log-from-plan-id').value = '';
    document.getElementById('from-plan-banner').classList.add('hidden');
  });

  document.getElementById('btn-cancel-edit-log').addEventListener('click', () => {
    resetWorkLogForm();
    restoreWorkLogDraft();
  });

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

  document.getElementById('work-log-form').addEventListener('submit', async (e) => {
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
      try { submittedDraft = localStorage.getItem(draftKey); } catch { /* Storage may be unavailable. */ }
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
        tx_type: row.querySelector('.ce-type').value,
        item_label: row.querySelector('.ce-label').value,
        amount_total: Number(row.querySelector('.ce-amount').value || 0),
        amount_reimbursed: Number(row.querySelector('.ce-reimbursed').value || 0),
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
        // The server save has already completed.
      }
    }
    if (uploads === workLogUploads) {
      resetWorkLogForm();
      if (!draftKey) restoreWorkLogDraft();
      status.textContent = 'Pekerjaan tersimpan.';
    }
    try {
      await refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch {
      showToast('Pekerjaan tersimpan. Daftar belum berhasil diperbarui.');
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
      showToast('Rencana kerja disimpan.');
      await refreshBootstrap();
      await loadDailyView(state.selectedDate);
    } catch (err) {
      alert(err.message);
    }
  });

  // Report Archive Controls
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
  document.getElementById('report-output-area').addEventListener('toggle', (event) => {
    const appendix = event.target;
    if (appendix.matches('.receipt-appendix-page') && appendix.open && !printingReport) {
      startReportImages(appendix, 'lazy');
    }
  }, true);
  document.getElementById('btn-print-report').addEventListener('click', printPeriodReport);

  // Cashflow Controls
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
  document.getElementById('cash-ledger-table').addEventListener('click', (event) => {
    const button = event.target.closest('[data-cash-page]');
    if (button) loadCashflowLedger(Number(button.dataset.cashPage));
  });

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
      await refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      alert(err.message);
    }
  });

  // Standalone Cash Modal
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
    st.textContent = 'Mengunggah...';
    try {
      const up = await uploadReceiptFile(f);
      document.getElementById('sc-receipt-key').value = up.receipt_key;
      st.textContent = up.compressed
        ? `Terunggah (${formatBytes(up.originalSize)} -> ${formatBytes(up.finalSize)})`
        : `Terunggah (${formatBytes(up.finalSize)})`;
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
      showToast('Transaksi kas tersimpan.');
      await refreshBootstrap();
      await loadCashflowLedger();
    } catch (err) {
      alert(err.message);
    }
  });

  // Configuration Forms (Work Parents & Entities)
  document.getElementById('btn-cancel-mp').addEventListener('click', resetMasterParentForm);
  document.getElementById('btn-cancel-me').addEventListener('click', resetMasterEntityForm);

  document.getElementById('master-parent-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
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
      showToast('Work Parent disimpan.');
      await refreshBootstrap();
    } catch (err) {
      alert(err.message);
    }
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
      showToast('Entitas disimpan.');
      await refreshBootstrap();
    } catch (err) {
      alert(err.message);
    }
  });

  // Settings: One-Time Superadmin Provisioning
  document.getElementById('claim-superadmin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/users/init-superadmin', {
        method: 'POST',
        body: {
          username: document.getElementById('csa-username').value,
          display_name: document.getElementById('csa-display').value,
          password: document.getElementById('csa-password').value,
        },
      });
      state.canClaimSuperadmin = false;
      applyRoleUiState();
      showToast(`Akun Superadmin (@${res.superadmin_username}) aktif & panel inisialisasi dikunci.`);
    } catch (err) {
      alert(err.message);
    }
  });

  // Settings: Superadmin User Management
  document.getElementById('btn-cancel-sau').addEventListener('click', resetManagedUserForm);
  document.getElementById('sa-user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/users/save', {
        method: 'POST',
        body: {
          id: Number(document.getElementById('sau-id').value || 0),
          username: document.getElementById('sau-username').value,
          display_name: document.getElementById('sau-display').value,
          password: document.getElementById('sau-password').value || null,
          is_active: document.getElementById('sau-active').value === '1',
          role: 'MEMBER',
        },
      });
      resetManagedUserForm();
      showToast('Data akun anggota disimpan.');
      await refreshBootstrap();
      await loadManagedUsers();
    } catch (err) {
      alert(err.message);
    }
  });

  // Settings: Profile & Password
  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/auth/profile', {
        method: 'POST',
        body: {
          display_name: document.getElementById('prof-display').value,
          current_password: document.getElementById('prof-current-pass').value || null,
          new_password: document.getElementById('prof-new-pass').value || null,
        },
      });
      state.user.displayName = res.display_name;
      document.getElementById('prof-current-pass').value = '';
      document.getElementById('prof-new-pass').value = '';
      applyRoleUiState();
      showToast('Profil diperbarui.');
    } catch (err) {
      alert(err.message);
    }
  });

  // Settings: Backup Export, Restore & Clear
  document.getElementById('btn-export-backup').addEventListener('click', () => {
    const qs = state.user.role === 'SUPERADMIN' ? `?target_user_id=${state.targetUserId}` : '';
    window.location.href = `./opshub-api/backup/export${qs}`;
  });

  const importInput = document.getElementById('input-import-backup');
  document.getElementById('btn-trigger-import').addEventListener('click', () => {
    importInput.value = '';
    importInput.click();
  });
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    const targetMember = state.members.find((x) => Number(x.id) === Number(state.targetUserId));
    const scopeMsg = targetMember
      ? `ruang kerja anggota "${targetMember.display_name}"`
      : 'SELURUH DATA DIVISI';

    if (!confirm(`Pulihkan file "${file.name}" ke ${scopeMsg}? Data sebelumnya pada cakupan tersebut akan digantikan.`)) {
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('target_user_id', String(state.targetUserId || 0));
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
      switchView('dashboard');
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('btn-clear-data').addEventListener('click', async () => {
    const targetMember = state.members.find((x) => Number(x.id) === Number(state.targetUserId));
    const scopeMsg = targetMember
      ? `anggota "${targetMember.display_name}"`
      : 'SELURUH ANGGOTA DIVISI';

    const typed = prompt(`PERINGATAN: Seluruh log, kas, plan, dan parent milik ${scopeMsg} akan dihapus.\nKetik HAPUS untuk konfirmasi:`);
    if (typed !== 'HAPUS') {
      if (typed !== null) showToast('Dibatalkan.');
      return;
    }
    try {
      await api('/demo/clear', {
        method: 'POST',
        body: { target_user_id: state.targetUserId || 0 },
      });
      showToast('Data operasional telah direset.');
      await refreshBootstrap();
      switchView('dashboard');
    } catch (err) {
      alert(err.message);
    }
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
