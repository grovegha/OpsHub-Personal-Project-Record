/**
 * OpsHub Configuration (Filtered Work Parents & Entities) & Settings (Users, Full ZIP Backup, Orphan Sweeper)
 */

import {
  state,
  callbacks,
  esc,
  formatRp,
  formatBytes,
  showToast,
  showConfirm,
  ownerBadgeHtml,
  api,
  renderProgressBarHtml,
} from './core.js?v=3.6.0';

let lastOrphanAudit = null;

export function renderMasterTables() {
  const pWrap = document.getElementById('master-parents-table');
  const q = (document.getElementById('mp-search')?.value || '').trim().toLowerCase();
  const entFilter = document.getElementById('mp-filter-entity')?.value || '0';
  const statusFilter = document.getElementById('mp-filter-status')?.value || 'ALL';
  const modeFilter = document.getElementById('mp-filter-mode')?.value || 'ALL';

  const filteredParents = state.parents.filter((p) => {
    if (entFilter !== '0' && String(p.entity_id) !== String(entFilter)) return false;
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (modeFilter !== 'ALL' && (p.tracking_mode || 'PROJECT') !== modeFilter) return false;
    if (q) {
      const hay = `${p.title} ${p.description || ''} ${p.entity_code} ${p.entity_name} ${p.role_tag}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filteredParents.length) {
    pWrap.innerHTML = `<div class="empty-state">${state.parents.length ? 'Tidak ada Work Parent yang cocok dengan filter.' : 'Belum ada Work Parent terdaftar.'}</div>`;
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
            ${filteredParents
              .map(
                (p) => `
                <tr>
                  <td>
                    ${ownerBadgeHtml(p.owner_name)}
                    <span class="badge badge-entity" style="background:${esc(p.entity_color)}">${esc(p.entity_code)}</span>
                  </td>
                  <td class="mobile-row-title">
                    <button type="button" class="link-plain" data-open-parent-timeline="${p.id}" style="background:none;border:0;padding:0;color:var(--text);font:inherit;font-weight:700;text-align:left;cursor:pointer;text-decoration:underline;text-underline-offset:2px;">${esc(p.title)}</button>
                    ${p.description ? `<div style="font-size:11.5px;color:var(--text-muted);">${esc(p.description)}</div>` : ''}
                  </td>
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

export async function loadManagedUsers() {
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

export async function auditOrphanStorage() {
  if (state.user.role !== 'SUPERADMIN') return;
  const statsEl = document.getElementById('sa-storage-stats');
  const sweepBtn = document.getElementById('btn-sweep-orphans');
  statsEl.textContent = 'Memindai direktori lampiran privat...';
  sweepBtn.disabled = true;

  try {
    const res = await api('/storage/orphans', { params: { min_age_hours: 24 } });
    lastOrphanAudit = res;
    statsEl.innerHTML = `Total berkas: <strong>${res.total_files}</strong> (${formatBytes(res.total_bytes)}) · Terpakai DB: <strong>${res.referenced_files}</strong> · File yatim: <strong>${res.orphan_count}</strong> (${formatBytes(res.orphan_bytes)}) · Siap dibersihkan (&gt;24 jam): <strong>${res.eligible_count}</strong> (${formatBytes(res.eligible_bytes)})`;
    sweepBtn.disabled = res.eligible_count <= 0;
  } catch (err) {
    statsEl.textContent = `Gagal memindai: ${err.message}`;
  }
}

export function registerAdminGlobals() {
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
    const ok = await showConfirm({
      title: 'Hapus Work Parent',
      message: `Hapus Parent "${p.title}"?`,
      okText: 'Hapus',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/parents/delete', { method: 'POST', body: { id } });
      showToast('Parent Pekerjaan dihapus.');
      await callbacks.refreshBootstrap();
    } catch (err) {
      showToast(err.message);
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
    const ok = await showConfirm({
      title: 'Hapus Entitas',
      message: `Hapus entitas "[${e.code}] ${e.name}"?`,
      okText: 'Hapus',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/entities/delete', { method: 'POST', body: { id } });
      resetMasterEntityForm();
      showToast(`Entitas [${e.code}] dihapus.`);
      await callbacks.refreshBootstrap();
    } catch (err) {
      showToast(err.message);
    }
  };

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
    await callbacks.refreshBootstrap();
    callbacks.switchView('dashboard');
  };
}

export function bindAdminEvents(applyRoleUiState) {
  // Configuration filters + timeline click
  ['mp-search', 'mp-filter-entity', 'mp-filter-status', 'mp-filter-mode'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(id === 'mp-search' ? 'input' : 'change', renderMasterTables);
  });

  document.getElementById('master-parents-table').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-parent-timeline]');
    if (btn) callbacks.openLogSearch({ parentId: Number(btn.dataset.openParentTimeline) });
  });

  document.getElementById('mp-tracking').addEventListener('change', (e) => {
    document.getElementById('mp-prog-wrap').classList.toggle('hidden', e.target.value === 'ROUTINE');
  });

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
      await callbacks.refreshBootstrap();
    } catch (err) {
      showToast(err.message);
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
      await callbacks.refreshBootstrap();
    } catch (err) {
      showToast(err.message);
    }
  });

  // One-time Superadmin provisioning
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
      showToast(err.message);
    }
  });

  // Superadmin user management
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
      await callbacks.refreshBootstrap();
      await loadManagedUsers();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Profile & password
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
      showToast(err.message);
    }
  });

  // Backup export (Full ZIP & JSON)
  document.getElementById('btn-export-backup-zip').addEventListener('click', () => {
    const qs = state.user.role === 'SUPERADMIN' ? `?target_user_id=${state.targetUserId}` : '';
    window.location.href = `./opshub-api/backup/export-zip${qs}`;
  });
  document.getElementById('btn-export-backup').addEventListener('click', () => {
    const qs = state.user.role === 'SUPERADMIN' ? `?target_user_id=${state.targetUserId}` : '';
    window.location.href = `./opshub-api/backup/export${qs}`;
  });

  // Backup import (.ZIP or .JSON)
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

    const ok = await showConfirm({
      title: 'Pulihkan Backup',
      message: `Pulihkan file "${file.name}" ke ${scopeMsg}? Data sebelumnya pada cakupan tersebut akan digantikan.`,
      okText: 'Pulihkan Sekarang',
      danger: true,
    });
    if (!ok) return;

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
      const filesNote = r.receipt_files ? `, ${r.receipt_files} Berkas` : '';
      showToast(`Restore sukses: ${r.entities} Entitas, ${r.parents} Parent, ${r.logs} Log, ${r.cash} Kas${filesNote}.`);
      await callbacks.refreshBootstrap();
      callbacks.switchView('dashboard');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Orphan receipt audit & sweep
  document.getElementById('btn-audit-orphans')?.addEventListener('click', auditOrphanStorage);
  document.getElementById('btn-sweep-orphans')?.addEventListener('click', async () => {
    const eligible = lastOrphanAudit?.eligible_count || 0;
    const ok = await showConfirm({
      title: 'Bersihkan File Yatim',
      message: `Hapus permanen ${eligible} file nota/bukti yatim (>24 jam) yang tidak lagi direferensikan di database?`,
      okText: 'Bersihkan',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api('/storage/orphans/sweep', { method: 'POST', body: { min_age_hours: 24 } });
      showToast(`${res.deleted_count} file yatim dihapus (${formatBytes(res.freed_bytes)} dibebaskan).`);
      await auditOrphanStorage();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Clear all operational data
  document.getElementById('btn-clear-data').addEventListener('click', async () => {
    const targetMember = state.members.find((x) => Number(x.id) === Number(state.targetUserId));
    const scopeMsg = targetMember
      ? `anggota "${targetMember.display_name}"`
      : 'SELURUH ANGGOTA DIVISI';

    const ok = await showConfirm({
      title: 'Reset Data Operasional',
      message: `PERINGATAN: Seluruh log, kas, plan, dan parent milik ${scopeMsg} akan dihapus permanen.\nKetik HAPUS untuk konfirmasi:`,
      okText: 'Reset Permanen',
      danger: true,
      requireText: 'HAPUS',
    });
    if (!ok) return;

    try {
      await api('/demo/clear', {
        method: 'POST',
        body: { target_user_id: state.targetUserId || 0 },
      });
      showToast('Data operasional telah direset.');
      await callbacks.refreshBootstrap();
      callbacks.switchView('dashboard');
    } catch (err) {
      showToast(err.message);
    }
  });

  // PWA install
  document.getElementById('btn-install-pwa').addEventListener('click', async () => {
    if (!state.deferredPwaPrompt) return;
    state.deferredPwaPrompt.prompt();
    await state.deferredPwaPrompt.userChoice;
    state.deferredPwaPrompt = null;
    document.getElementById('btn-install-pwa').classList.add('hidden');
  });
}
