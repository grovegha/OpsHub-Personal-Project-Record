/**
 * OpsHub v3.6 — Modular SPA Entry Point
 * - URL Hash / History Routing (#dashboard, #daily/YYYY-MM-DD, #reports, #cashflow, #configuration, #settings)
 * - Global Command Palette (Ctrl+K), Sidebar Shortcut (Ctrl+B), Offline Status Indicator
 * - Multi-User Silo & Superadmin Read-Only Governance
 */

import {
  state,
  callbacks,
  esc,
  nowTimeStr,
  showToast,
  withScopeParams,
  isConsolidatedSuperadmin,
  api,
  getActiveTheme,
  setTheme,
  closeMobileSidebar,
  openMobileSidebar,
  toggleSidebar,
  closeOpenOverlayModals,
} from './js/core.js?v=3.6.1';
import { renderDashboardView, bindDashboardEvents } from './js/dashboard.js?v=3.6.1';
import {
  populateParentSelects,
  loadDailyView,
  restoreWorkLogDraft,
  showWorkLogForm,
  openLogSearchDialog,
  quickLogForParent,
  duplicateWorkLogPayload,
  registerDailyGlobals,
  bindDailyEvents,
} from './js/daily.js?v=3.6.1';
import { loadPeriodReport, bindReportEvents } from './js/reports.js?v=3.6.1';
import {
  renderAdvanceSummaryCards,
  loadCashflowLedger,
  openStandaloneCashModal,
  registerCashflowGlobals,
  bindCashflowEvents,
} from './js/cashflow.js?v=3.6.1';
import {
  renderMasterTables,
  loadManagedUsers,
  auditOrphanStorage,
  registerAdminGlobals,
  bindAdminEvents,
} from './js/admin.js?v=3.6.1';
import { initUiControls, closeActiveUiPopover } from './js/ui-controls.js?v=3.6.1';

const VALID_VIEWS = new Set(['dashboard', 'daily', 'reports', 'cashflow', 'configuration', 'settings']);

function setSessionUserFromAuth(authPayload) {
  state.user.id = authPayload.user_id || null;
  state.user.username = authPayload.username || '';
  state.user.displayName = authPayload.display_name || authPayload.username || 'User';
  state.user.role = authPayload.role === 'SUPERADMIN' ? 'SUPERADMIN' : 'MEMBER';
  state.readOnly = state.user.role === 'SUPERADMIN';
  state.canClaimSuperadmin = Boolean(authPayload.can_claim_superadmin);
  if (typeof authPayload.ai_enabled === 'boolean') state.aiEnabled = authPayload.ai_enabled;
  if (authPayload.ai_provider) state.aiProvider = authPayload.ai_provider;
  if (authPayload.app_version) state.appVersion = authPayload.app_version;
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
  for (const id of ['report-entity-filter', 'cash-filter-entity', 'mp-filter-entity']) {
    const filter = document.getElementById(id);
    if (!filter) continue;
    const previous = filter.value;
    filter.innerHTML = filterOpts;
    if (Array.from(filter.options).some((option) => option.value === previous)) filter.value = previous;
  }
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

// =========================================================================
// URL HASH / HISTORY ROUTING
// =========================================================================
function parseHashRoute() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').trim();
  if (!raw) return { view: 'dashboard', date: null };
  const [viewPart, paramPart] = raw.split('/');
  if (!VALID_VIEWS.has(viewPart)) return { view: 'dashboard', date: null };
  const date = paramPart && /^\d{4}-\d{2}-\d{2}$/.test(paramPart) ? paramPart : null;
  return { view: viewPart, date };
}

function buildHashForRoute(viewName, dailyDate) {
  if (viewName === 'daily' && dailyDate) {
    return `#daily/${dailyDate}`;
  }
  return `#${viewName}`;
}

async function loadSettingsView() {
  applyRoleUiState();
  if (state.user.role === 'SUPERADMIN') {
    await loadManagedUsers();
    auditOrphanStorage();
  }
}

function switchView(viewName, dailyDate = state.selectedDate, { syncHash = true } = {}) {
  const safeView = VALID_VIEWS.has(viewName) ? viewName : 'dashboard';
  closeActiveUiPopover();
  closeMobileSidebar();
  const changedView = state.activeView !== safeView;
  state.activeView = safeView;
  document.querySelectorAll('.view-section').forEach((s) => s.classList.add('hidden'));
  const targetSection = document.getElementById(`view-${safeView}`);
  if (targetSection) targetSection.classList.remove('hidden');

  document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === safeView);
  });

  if (syncHash) {
    const nextHash = buildHashForRoute(safeView, dailyDate);
    if (window.location.hash !== nextHash) {
      history.pushState(null, '', nextHash);
    }
  }

  if (changedView) window.scrollTo(0, 0);

  if (safeView === 'dashboard') {
    renderDashboardView();
  } else if (safeView === 'daily') {
    return loadDailyView(dailyDate || state.today);
  } else if (safeView === 'reports') {
    loadPeriodReport();
  } else if (safeView === 'cashflow') {
    renderAdvanceSummaryCards();
    loadCashflowLedger();
  } else if (safeView === 'configuration') {
    renderMasterTables();
  } else if (safeView === 'settings') {
    loadSettingsView();
  }
}

// =========================================================================
// COMMAND PALETTE (Ctrl+K)
// =========================================================================
function initCommandPalette() {
  const dialog = document.getElementById('dialog-command-palette');
  const search = document.getElementById('cmd-palette-search');
  const results = document.getElementById('cmd-palette-results');
  if (!dialog || !dialog.showModal) return;

  function buildCommands() {
    const cmds = [
      { group: 'Navigasi', title: 'Dashboard', sub: 'Ringkasan harian & KPI', run: () => switchView('dashboard') },
      { group: 'Navigasi', title: 'Daily Report (Hari Ini)', sub: `Catat pekerjaan ${state.today}`, run: () => switchView('daily', state.today) },
      { group: 'Navigasi', title: 'Report Archive', sub: 'Laporan Daily hingga Annual & Custom', run: () => switchView('reports') },
      { group: 'Navigasi', title: 'Cashflow', sub: 'Buku kas, reimburse & uang muka', run: () => switchView('cashflow') },
      { group: 'Navigasi', title: 'Configuration', sub: 'Kelola Work Parents & Entitas', run: () => switchView('configuration') },
      { group: 'Navigasi', title: 'Settings', sub: 'Profil, backup ZIP & akun', run: () => switchView('settings') },
      { group: 'Aksi Cepat', title: 'Cari Riwayat Pekerjaan', sub: 'Telusuri semua log lintas tanggal', run: () => openLogSearchDialog() },
      { group: 'Aksi Cepat', title: 'Ganti Tema Light / Dark', sub: `Tema aktif: ${getActiveTheme()}`, run: () => setTheme(getActiveTheme() === 'dark' ? 'light' : 'dark') },
    ];
    if (!state.readOnly) {
      cmds.splice(6, 0,
        {
          group: 'Aksi Cepat',
          title: '+ Catat Pekerjaan Baru',
          sub: 'Buka form Daily Report hari ini',
          run: async () => {
            await switchView('daily', state.today);
            showWorkLogForm();
            document.getElementById('log-description').focus();
          },
        },
        {
          group: 'Aksi Cepat',
          title: '+ Catat Transaksi Kas Mandiri',
          sub: 'Buka modal pencatatan kas / uang muka',
          run: () => openStandaloneCashModal(null),
        }
      );
    }

    state.parents
      .filter((p) => p.status === 'ACTIVE')
      .slice(0, 30)
      .forEach((p) => {
        cmds.push({
          group: 'Proyek & Rutinitas Aktif',
          title: p.title,
          sub: `[${p.entity_code}] ${p.role_tag} · ${p.tracking_mode === 'ROUTINE' ? `${p.log_count}x Rutin` : `${p.progress_pct || 0}%`} — Klik untuk Timeline`,
          run: () => openLogSearchDialog({ parentId: p.id }),
        });
      });

    return cmds;
  }

  let currentList = [];

  function renderPalette() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const all = buildCommands();
    currentList = all.filter((c) => {
      if (!terms.length) return true;
      const hay = `${c.group} ${c.title} ${c.sub}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });

    if (!currentList.length) {
      results.innerHTML = `<p class="empty-state">Tidak ada perintah atau proyek yang cocok.</p>`;
      return;
    }

    const grouped = new Map();
    currentList.forEach((item, idx) => {
      if (!grouped.has(item.group)) grouped.set(item.group, []);
      grouped.get(item.group).push({ ...item, idx });
    });

    results.innerHTML = [...grouped].map(([grp, items]) => `
      <div class="project-picker-group">
        <h3>${esc(grp)}</h3>
        ${items.map((item) => `
          <button type="button" class="project-picker-option" data-cmd-idx="${item.idx}">
            <strong>${esc(item.title)}</strong>
            <span>${esc(item.sub)}</span>
          </button>
        `).join('')}
      </div>
    `).join('');
  }

  function openPalette() {
    const appShell = document.getElementById('app-shell');
    if (!appShell || appShell.classList.contains('hidden')) return;
    search.value = '';
    renderPalette();
    dialog.showModal();
    search.focus();
  }

  function executeIdx(idx) {
    const cmd = currentList[idx];
    dialog.close();
    if (cmd) cmd.run();
  }

  search.addEventListener('input', renderPalette);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && currentList.length) {
      e.preventDefault();
      executeIdx(0);
    } else if (e.key === 'ArrowDown') {
      const first = results.querySelector('[data-cmd-idx]');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  results.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cmd-idx]');
    if (btn) executeIdx(Number(btn.dataset.cmdIdx));
  });
  document.getElementById('cmd-palette-close')?.addEventListener('click', () => dialog.close());
  document.getElementById('btn-open-palette')?.addEventListener('click', openPalette);

  return openPalette;
}

// =========================================================================
// AUTH & BOOTSTRAP LIFECYCLE
// =========================================================================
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
  const initialRoute = parseHashRoute();
  state.selectedDate = initialRoute.date || state.today;
  document.getElementById('daily-date').value = state.selectedDate;
  document.getElementById('report-ref-date').value = state.today;
  document.getElementById('log-time').value = nowTimeStr();
  restoreWorkLogDraft();

  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  const initialHash = buildHashForRoute(initialRoute.view, state.selectedDate);
  if (window.location.hash !== initialHash) {
    history.replaceState(null, '', initialHash);
  }
  await switchView(initialRoute.view, state.selectedDate, { syncHash: false });
}

function updateOfflineBanner() {
  const banner = document.getElementById('offline-banner');
  if (banner) banner.classList.toggle('hidden', navigator.onLine !== false);
}

async function initApp() {
  updateOfflineBanner();
  window.addEventListener('online', () => {
    updateOfflineBanner();
    showToast('Koneksi kembali online.');
  });
  window.addEventListener('offline', updateOfflineBanner);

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
    state.aiEnabled = Boolean(auth.ai_enabled);
    state.aiProvider = auth.ai_provider || 'openai';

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

// Wire shared callbacks & globals
callbacks.switchView = switchView;
callbacks.refreshBootstrap = refreshBootstrap;
callbacks.loadDailyView = loadDailyView;
callbacks.loadCashflowLedger = loadCashflowLedger;
callbacks.openLogSearch = openLogSearchDialog;
callbacks.quickLogForParent = quickLogForParent;
callbacks.duplicateWorkLog = duplicateWorkLogPayload;

window.filterSuperadminMember = async function (userId) {
  state.targetUserId = Number(userId || 0);
  await refreshBootstrap();
  if (state.activeView !== 'dashboard' && state.activeView !== 'configuration' && state.activeView !== 'settings') {
    switchView(state.activeView, state.selectedDate, { syncHash: false });
  }
};

registerDailyGlobals();
registerCashflowGlobals();
registerAdminGlobals();

document.addEventListener('DOMContentLoaded', () => {
  setTheme(getActiveTheme());
  const openPalette = initCommandPalette();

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
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette?.();
    } else if (e.key === 'Escape') {
      if (closeActiveUiPopover({ restoreFocus: true })) return;
      closeOpenOverlayModals();
    }
  });

  const handleHistoryNavigation = () => {
    const appShell = document.getElementById('app-shell');
    if (!appShell || appShell.classList.contains('hidden')) return;
    const { view, date } = parseHashRoute();
    const targetDate = date || state.selectedDate;
    if (view === state.activeView && (view !== 'daily' || targetDate === state.selectedDate)) return;
    switchView(view, targetDate, { syncHash: false });
  };
  window.addEventListener('hashchange', handleHistoryNavigation);
  window.addEventListener('popstate', handleHistoryNavigation);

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
    Promise.resolve(switchView('daily')).catch((err) => showToast(err.message));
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
    switchView(state.activeView, state.selectedDate, { syncHash: false });
  });

  // Feature event bindings
  bindDashboardEvents();
  bindDailyEvents();
  bindReportEvents();
  bindCashflowEvents();
  bindAdminEvents(applyRoleUiState);

  // Upgrade native select, date, and time inputs to custom shadcn popovers
  initUiControls();

  initApp();
});
