/**
 * OpsHub Core State, API Client, Formatting, Dialogs, Uploads & Theme Helpers
 */

export const state = {
  csrfToken: document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
  mode: '',
  appVersion: '3.6.2',
  aiEnabled: false,
  aiProvider: 'openai',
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
    activity_7d: [],
    activity_by_date: {},
  },
  dailyData: null,
  lastReportData: null,
  lastAiSummary: null,
  lastCashRows: [],
  selectedCashIds: new Set(),
  logBaseProgress: 0,
  deferredPwaPrompt: null,
};

export const callbacks = {
  switchView: async () => {},
  refreshBootstrap: async () => {},
  loadDailyView: async () => {},
  loadCashflowLedger: async () => {},
  openLogSearch: () => {},
  quickLogForParent: () => {},
  duplicateWorkLog: () => {},
};

export function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRp(num) {
  const n = Number(num || 0);
  const sign = n < 0 ? '-' : '';
  return sign + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID');
}

export function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}

export function nowTimeStr() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

export function addDays(isoDate, delta) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
}

export function showConfirm({
  title = 'Konfirmasi',
  message = '',
  okText = 'Lanjutkan',
  danger = false,
  requireText = '',
} = {}) {
  const dialog = document.getElementById('dialog-confirm');
  if (!dialog || !dialog.showModal) {
    if (requireText) {
      return Promise.resolve(window.prompt(message) === requireText);
    }
    return Promise.resolve(window.confirm(message));
  }

  const titleEl = document.getElementById('confirm-dialog-title');
  const msgEl = document.getElementById('confirm-dialog-message');
  const inputWrap = document.getElementById('confirm-dialog-input-wrap');
  const inputEl = document.getElementById('confirm-dialog-input');
  const okBtn = document.getElementById('confirm-dialog-ok');
  const cancelBtn = document.getElementById('confirm-dialog-cancel');

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = okText;
  okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

  if (requireText) {
    inputWrap.classList.remove('hidden');
    inputEl.value = '';
    inputEl.placeholder = `Ketik ${requireText}`;
    okBtn.disabled = true;
  } else {
    inputWrap.classList.add('hidden');
    okBtn.disabled = false;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      inputEl.removeEventListener('input', onInput);
      dialog.removeEventListener('cancel', onCancel);
      if (dialog.open) dialog.close();
      resolve(val);
    };

    const onInput = () => {
      okBtn.disabled = inputEl.value.trim() !== requireText;
    };
    const onOk = () => {
      if (requireText && inputEl.value.trim() !== requireText) return;
      finish(true);
    };
    const onCancel = (e) => {
      if (e) e.preventDefault();
      finish(false);
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    inputEl.addEventListener('input', onInput);
    dialog.addEventListener('cancel', onCancel);

    dialog.showModal();
    if (requireText) inputEl.focus();
    else okBtn.focus();
  });
}

export function withScopeParams(params = {}) {
  if (state.user.role === 'SUPERADMIN') {
    return { target_user_id: state.targetUserId, ...params };
  }
  return params;
}

export function isConsolidatedSuperadmin() {
  return state.user.role === 'SUPERADMIN' && Number(state.targetUserId) === 0;
}

export function ownerBadgeHtml(ownerName) {
  if (!isConsolidatedSuperadmin() || !ownerName) return '';
  return `<span class="badge badge-owner">${esc(ownerName)}</span>`;
}

export async function api(endpoint, { method = 'GET', params = null, body = null } = {}) {
  let url = `./opshub-api${endpoint}`;
  if (params) {
    const cleanParams = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') cleanParams[k] = v;
    }
    const qs = new URLSearchParams(cleanParams).toString();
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
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Respons server tidak valid (HTTP ${res.status}).`);
  }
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

export async function compressImageBeforeUpload(file) {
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

export async function uploadReceiptFile(rawFile) {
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

export function receiptUrl(receiptKey) {
  return `./opshub-api/receipts/${encodeURIComponent(receiptKey)}`;
}

export function statusBadgeHtml(status, txType) {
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

export function renderProgressBarHtml(pct, heightPx = 8) {
  const safePct = Math.min(100, Math.max(0, Number(pct || 0)));
  const cls = safePct >= 100 ? 'prog-fill-done' : 'prog-fill-active';
  return `
    <div class="prog-track" style="height:${heightPx}px;">
      <div class="prog-fill ${cls}" style="width:${safePct}%;"></div>
    </div>
  `;
}

export function getActiveTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function setTheme(theme) {
  const clean = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.setAttribute('data-theme', clean);
  void root.offsetHeight;
  root.classList.remove('theme-switching');
  try {
    localStorage.setItem('opshub-theme', clean);
  } catch {
    // Ignore storage errors in restricted environments.
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', clean === 'dark' ? '#0c0c0e' : '#f5f5f5');
  }

  document.querySelectorAll('#settings-theme-tabs .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeChoice === clean);
  });
}

export function closeMobileSidebar() {
  document.body.classList.remove('mobile-sidebar-open');
  document.getElementById('sidebar-backdrop')?.classList.add('hidden');
}

export function openMobileSidebar() {
  document.body.classList.add('mobile-sidebar-open');
  document.getElementById('sidebar-backdrop')?.classList.remove('hidden');
}

export function toggleSidebar() {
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
    } catch {
      // Ignore storage errors.
    }
  } else {
    document.documentElement.setAttribute('data-sidebar', 'collapsed');
    try {
      localStorage.setItem('opshub-sidebar', 'collapsed');
    } catch {
      // Ignore storage errors.
    }
  }
}

export function bindModalBackdropClose(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.add('hidden');
  });
}

export function closeOpenOverlayModals() {
  let closed = false;
  document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((el) => {
    el.classList.add('hidden');
    closed = true;
  });
  return closed;
}

export async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
}
