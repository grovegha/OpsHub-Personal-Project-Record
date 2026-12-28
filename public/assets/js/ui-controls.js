/**
 * OpsHub Custom shadcn/ui (base-nova) Form Controls
 * - Zero-dependency Calendar Date Picker, Custom Select Dropdown, and Time Picker
 * - Preserves 100% of native element IDs, `.value` getters/setters, `change`/`input` events,
 *   form `reset`, dynamic DOM rows, and `<dialog>` top-layer compatibility.
 */

const SKIP_SELECT_IDS = new Set(['log-parent-select', 'plan-parent-select', 'sc-parent']);

const MONTHS_LONG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const WEEKDAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const ICON_CHEVRON =
  '<svg class="ui-ctrl-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const ICON_CALENDAR =
  '<svg class="ui-ctrl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
const ICON_CLOCK =
  '<svg class="ui-ctrl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const ICON_CHECK =
  '<svg class="ui-opt-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICON_PREV =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
const ICON_NEXT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const enhancedRegistry = new Set();
let activePopover = null; // { el, trigger, nativeEl, cleanup, type }
let idSeq = 0;

function escHtml(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function localTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function localNowTime() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseIsoDate(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { year: y, month: m - 1, day: d };
}

function formatReadableDate(iso) {
  const p = parseIsoDate(iso);
  if (!p) return '';
  return `${p.day} ${MONTHS_SHORT[p.month]} ${p.year}`;
}

function parseTimeStr(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return { hour: h, minute: min, formatted: `${pad2(h)}:${pad2(min)}` };
}

function dispatchNativeChange(el) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function interceptValueSetter(el, onSet) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (!desc || !desc.get || !desc.set) return;
  try {
    Object.defineProperty(el, 'value', {
      configurable: true,
      get() {
        return desc.get.call(this);
      },
      set(val) {
        desc.set.call(this, val);
        onSet();
      },
    });
  } catch {
    // Fallback gracefully if property is non-configurable.
  }
}

function bindLabelAndValidation(nativeEl, trigger, openFn) {
  if (nativeEl.id) {
    const label = document.querySelector(`label[for="${CSS.escape(nativeEl.id)}"]`);
    if (label) {
      if (!label.id) label.id = `${nativeEl.id}-ui-lbl`;
      label.htmlFor = trigger.id;
      trigger.setAttribute('aria-labelledby', `${label.id} ${trigger.id}`);
    }
  }
  if (!trigger.hasAttribute('aria-labelledby') && nativeEl.getAttribute('aria-label')) {
    trigger.setAttribute('aria-label', nativeEl.getAttribute('aria-label'));
  }

  nativeEl.addEventListener('invalid', (e) => {
    e.preventDefault();
    trigger.setAttribute('aria-invalid', 'true');
    trigger.focus();
    openFn();
  });
}

// =========================================================================
// SHARED FLOATING POPOVER ENGINE (TOP-LAYER & VIEWPORT SAFE)
// =========================================================================
export function closeActiveUiPopover({ restoreFocus = false } = {}) {
  if (!activePopover) return false;
  const current = activePopover;
  activePopover = null;
  current.trigger.setAttribute('aria-expanded', 'false');
  current.trigger.classList.remove('is-open');
  current.cleanup?.();
  current.el.remove();
  if (restoreFocus && current.trigger.isConnected) {
    current.trigger.focus({ preventScroll: true });
  }
  return true;
}

function positionPopover(popEl, trigger, { matchTriggerWidth = false, minWidth = 180 } = {}) {
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 6;
  const margin = 12;

  if (matchTriggerWidth) {
    const targetW = Math.min(vw - margin * 2, Math.max(rect.width, minWidth));
    popEl.style.width = `${Math.round(targetW)}px`;
  }

  // Measure after inserting into DOM
  const popRect = popEl.getBoundingClientRect();
  const popW = popRect.width || minWidth;
  const popH = popRect.height || 260;

  let left = rect.left;
  if (left + popW > vw - margin) {
    left = Math.max(margin, rect.right - popW);
  }
  if (left < margin) left = margin;

  const spaceBelow = vh - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  let top;
  if (spaceBelow >= popH || spaceBelow >= spaceAbove) {
    top = rect.bottom + gap;
    if (top + popH > vh - margin) {
      top = Math.max(margin, vh - margin - popH);
    }
  } else {
    top = Math.max(margin, rect.top - gap - popH);
  }

  popEl.style.left = `${Math.round(left)}px`;
  popEl.style.top = `${Math.round(top)}px`;
}

function mountPopover(trigger, nativeEl, popEl, opts = {}) {
  closeActiveUiPopover();

  const openDialog = trigger.closest('dialog[open]');
  const host = openDialog || document.body;
  host.appendChild(popEl);

  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('is-open');

  positionPopover(popEl, trigger, opts);
  requestAnimationFrame(() => {
    if (popEl.isConnected) {
      positionPopover(popEl, trigger, opts);
      popEl.classList.add('is-visible');
    }
  });

  const onPointerDown = (e) => {
    if (popEl.contains(e.target) || trigger.contains(e.target)) return;
    closeActiveUiPopover();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeActiveUiPopover({ restoreFocus: true });
    }
  };

  const onScroll = (e) => {
    if (popEl.contains(e.target)) return;
    if (!trigger.isConnected) {
      closeActiveUiPopover();
      return;
    }
    positionPopover(popEl, trigger, opts);
  };

  const onResize = () => {
    if (!trigger.isConnected) {
      closeActiveUiPopover();
      return;
    }
    positionPopover(popEl, trigger, opts);
  };

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onResize);

  activePopover = {
    el: popEl,
    trigger,
    nativeEl,
    type: opts.type || 'generic',
    cleanup() {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    },
  };
}

// =========================================================================
// 1. SHADCN CUSTOM SELECT DROPDOWN
// =========================================================================
function enhanceSelect(select) {
  if (select.dataset.uiEnhanced === '1') return;
  if (SKIP_SELECT_IDS.has(select.id) || select.hidden || select.dataset.uiNative === 'true') return;

  select.dataset.uiEnhanced = '1';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = select.id ? `${select.id}-ui-trigger` : `ui-select-${++idSeq}`;
  trigger.className = 'ui-ctrl-trigger ui-select-trigger';
  if (select.classList.contains('sa-monitor-select')) {
    trigger.classList.add('ui-ctrl-pill', 'ui-sa-trigger');
  }
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = `<span class="ui-ctrl-value"></span>${ICON_CHEVRON}`;

  select.classList.add('ui-native-sr');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(trigger);

  const valSpan = trigger.querySelector('.ui-ctrl-value');

  function sync() {
    const opt = select.selectedOptions?.[0] || Array.from(select.options).find((o) => o.value === select.value) || select.options[0];
    const text = opt ? opt.textContent.trim() : 'Pilih...';
    valSpan.textContent = text;
    trigger.classList.toggle('is-placeholder', !opt || opt.value === '');
    trigger.disabled = Boolean(select.disabled);
    if (select.value !== '') trigger.removeAttribute('aria-invalid');
  }

  function openSelectPopover() {
    if (trigger.disabled) return;
    if (activePopover && activePopover.trigger === trigger) {
      closeActiveUiPopover({ restoreFocus: true });
      return;
    }

    const pop = document.createElement('div');
    pop.className = 'ui-popover ui-select-popover';
    pop.setAttribute('role', 'listbox');

    const list = document.createElement('div');
    list.className = 'ui-select-list';

    const appendOptionBtn = (opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-select-item';
      btn.setAttribute('role', 'option');
      const isSelected = opt.value === select.value;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected) btn.classList.add('is-selected');
      if (opt.disabled) btn.disabled = true;
      btn.dataset.val = opt.value;
      btn.innerHTML = `<span class="ui-select-item-label">${escHtml(opt.textContent.trim())}</span>${isSelected ? ICON_CHECK : ''}`;
      btn.addEventListener('click', () => {
        if (opt.disabled) return;
        const changed = select.value !== opt.value;
        select.value = opt.value;
        sync();
        closeActiveUiPopover({ restoreFocus: true });
        if (changed) dispatchNativeChange(select);
      });
      list.appendChild(btn);
    };

    Array.from(select.children).forEach((child) => {
      if (child.tagName === 'OPTGROUP') {
        const grp = document.createElement('div');
        grp.className = 'ui-select-group-label';
        grp.textContent = child.label || '';
        list.appendChild(grp);
        Array.from(child.children).forEach((o) => {
          if (o.tagName === 'OPTION') appendOptionBtn(o);
        });
      } else if (child.tagName === 'OPTION') {
        appendOptionBtn(child);
      }
    });

    if (!list.childElementCount) {
      list.innerHTML = '<div class="ui-popover-empty">Tidak ada pilihan.</div>';
    }

    pop.appendChild(list);

    // Keyboard navigation inside listbox
    pop.addEventListener('keydown', (e) => {
      const items = Array.from(list.querySelectorAll('.ui-select-item:not(:disabled)'));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(idx + 1) % items.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      }
    });

    mountPopover(trigger, select, pop, { matchTriggerWidth: true, minWidth: 180, type: 'select' });

    const selectedBtn = list.querySelector('.ui-select-item.is-selected') || list.querySelector('.ui-select-item:not(:disabled)');
    if (selectedBtn) {
      selectedBtn.scrollIntoView({ block: 'nearest' });
      selectedBtn.focus({ preventScroll: true });
    }
  }

  trigger.addEventListener('click', openSelectPopover);
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openSelectPopover();
    }
  });

  bindLabelAndValidation(select, trigger, openSelectPopover);
  interceptValueSetter(select, sync);
  select.addEventListener('change', sync);

  const mo = new MutationObserver(sync);
  mo.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });

  sync();
  enhancedRegistry.add({ el: select, sync });
}

// =========================================================================
// 2. SHADCN CALENDAR DATE PICKER
// =========================================================================
function enhanceDateInput(input) {
  if (input.dataset.uiEnhanced === '1') return;
  if (input.dataset.uiNative === 'true') return;

  input.dataset.uiEnhanced = '1';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = input.id ? `${input.id}-ui-trigger` : `ui-date-${++idSeq}`;
  trigger.className = 'ui-ctrl-trigger ui-date-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = `<span class="ui-ctrl-value mono-num"></span>${ICON_CALENDAR}`;

  input.classList.add('ui-native-sr');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.after(trigger);

  const valSpan = trigger.querySelector('.ui-ctrl-value');

  function sync() {
    const readable = formatReadableDate(input.value);
    const placeholder = input.getAttribute('aria-label') || 'Pilih tanggal';
    valSpan.textContent = readable || placeholder;
    trigger.classList.toggle('is-placeholder', !readable);
    trigger.disabled = Boolean(input.disabled);
    if (readable) trigger.removeAttribute('aria-invalid');
  }

  function openDatePopover() {
    if (trigger.disabled) return;
    if (activePopover && activePopover.trigger === trigger) {
      closeActiveUiPopover({ restoreFocus: true });
      return;
    }

    const todayIso = localTodayIso();
    const todayParts = parseIsoDate(todayIso);
    const parsed = parseIsoDate(input.value) || todayParts;
    let viewYear = parsed.year;
    let viewMonth = parsed.month;
    let mode = 'days'; // 'days' | 'months'

    const pop = document.createElement('div');
    pop.className = 'ui-popover ui-calendar-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Pilih tanggal');

    function selectIso(iso) {
      const changed = input.value !== iso;
      input.value = iso;
      sync();
      closeActiveUiPopover({ restoreFocus: true });
      if (changed) dispatchNativeChange(input);
    }

    function renderCalendar() {
      const selectedIso = input.value || '';

      if (mode === 'months') {
        pop.innerHTML = `
          <div class="ui-cal-header">
            <button type="button" class="ui-cal-nav" data-cal-act="prev-year" aria-label="Tahun sebelumnya">${ICON_PREV}</button>
            <button type="button" class="ui-cal-caption" data-cal-act="toggle-mode">${viewYear}</button>
            <button type="button" class="ui-cal-nav" data-cal-act="next-year" aria-label="Tahun berikutnya">${ICON_NEXT}</button>
          </div>
          <div class="ui-cal-months-grid">
            ${MONTHS_SHORT.map(
              (mLabel, mIdx) => `
              <button type="button" class="ui-cal-month-btn ${mIdx === viewMonth ? 'is-selected' : ''}" data-pick-month="${mIdx}">
                ${mLabel}
              </button>
            `
            ).join('')}
          </div>
        `;
      } else {
        const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

        const cells = [];
        for (let i = firstDayOfWeek - 1; i >= 0; i--) {
          const d = prevMonthDays - i;
          const dt = new Date(viewYear, viewMonth - 1, d);
          const iso = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
          cells.push({ day: d, iso, outside: true });
        }
        for (let d = 1; d <= daysInMonth; d++) {
          const iso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
          cells.push({ day: d, iso, outside: false });
        }
        const remaining = 42 - cells.length;
        for (let d = 1; d <= remaining; d++) {
          const dt = new Date(viewYear, viewMonth + 1, d);
          const iso = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
          cells.push({ day: d, iso, outside: true });
        }

        pop.innerHTML = `
          <div class="ui-cal-header">
            <button type="button" class="ui-cal-nav" data-cal-act="prev-month" aria-label="Bulan sebelumnya">${ICON_PREV}</button>
            <button type="button" class="ui-cal-caption" data-cal-act="toggle-mode" title="Pilih bulan & tahun">
              <span>${MONTHS_LONG[viewMonth]} ${viewYear}</span>
              ${ICON_CHEVRON}
            </button>
            <button type="button" class="ui-cal-nav" data-cal-act="next-month" aria-label="Bulan berikutnya">${ICON_NEXT}</button>
          </div>
          <div class="ui-cal-weekdays">
            ${WEEKDAYS_SHORT.map((w) => `<span>${w}</span>`).join('')}
          </div>
          <div class="ui-cal-days">
            ${cells
              .map((c) => {
                const cls = ['ui-cal-day'];
                if (c.outside) cls.push('is-outside');
                if (c.iso === todayIso) cls.push('is-today');
                if (c.iso === selectedIso) cls.push('is-selected');
                return `<button type="button" class="${cls.join(' ')}" data-pick-iso="${c.iso}">${c.day}</button>`;
              })
              .join('')}
          </div>
          <div class="ui-cal-footer">
            ${!input.required ? '<button type="button" class="ui-cal-foot-btn" data-cal-act="clear">Hapus</button>' : '<span></span>'}
            <button type="button" class="ui-cal-foot-btn is-accent" data-cal-act="today">Hari Ini</button>
          </div>
        `;
      }

      if (activePopover && activePopover.el === pop) {
        positionPopover(pop, trigger, { matchTriggerWidth: false, minWidth: 284 });
      }
    }

    pop.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const act = btn.dataset.calAct;
      if (act === 'prev-month') {
        viewMonth -= 1;
        if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
        renderCalendar();
      } else if (act === 'next-month') {
        viewMonth += 1;
        if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
        renderCalendar();
      } else if (act === 'prev-year') {
        viewYear -= 1;
        renderCalendar();
      } else if (act === 'next-year') {
        viewYear += 1;
        renderCalendar();
      } else if (act === 'toggle-mode') {
        mode = mode === 'days' ? 'months' : 'days';
        renderCalendar();
      } else if (act === 'today') {
        selectIso(todayIso);
      } else if (act === 'clear') {
        selectIso('');
      } else if (btn.dataset.pickMonth !== undefined) {
        viewMonth = Number(btn.dataset.pickMonth);
        mode = 'days';
        renderCalendar();
      } else if (btn.dataset.pickIso) {
        selectIso(btn.dataset.pickIso);
      }
    });

    renderCalendar();
    mountPopover(trigger, input, pop, { matchTriggerWidth: false, minWidth: 284, type: 'date' });
    (pop.querySelector('.ui-cal-day.is-selected') || pop.querySelector('.ui-cal-caption'))?.focus({ preventScroll: true });
  }

  trigger.addEventListener('click', openDatePopover);
  bindLabelAndValidation(input, trigger, openDatePopover);
  interceptValueSetter(input, sync);
  input.addEventListener('change', sync);

  const mo = new MutationObserver(sync);
  mo.observe(input, { attributes: true, attributeFilter: ['disabled', 'required', 'aria-label'] });

  sync();
  enhancedRegistry.add({ el: input, sync });
}

// =========================================================================
// 3. SHADCN TIME PICKER POPOVER
// =========================================================================
function enhanceTimeInput(input) {
  if (input.dataset.uiEnhanced === '1') return;
  if (input.dataset.uiNative === 'true') return;

  input.dataset.uiEnhanced = '1';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = input.id ? `${input.id}-ui-trigger` : `ui-time-${++idSeq}`;
  trigger.className = 'ui-ctrl-trigger ui-time-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = `<span class="ui-ctrl-value mono-num"></span>${ICON_CLOCK}`;

  input.classList.add('ui-native-sr');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.after(trigger);

  const valSpan = trigger.querySelector('.ui-ctrl-value');

  function sync() {
    const parsed = parseTimeStr(input.value);
    valSpan.textContent = parsed ? parsed.formatted : 'Pilih jam';
    trigger.classList.toggle('is-placeholder', !parsed);
    trigger.disabled = Boolean(input.disabled);
    if (parsed) trigger.removeAttribute('aria-invalid');
  }

  function openTimePopover() {
    if (trigger.disabled) return;
    if (activePopover && activePopover.trigger === trigger) {
      closeActiveUiPopover({ restoreFocus: true });
      return;
    }

    const current = parseTimeStr(input.value) || parseTimeStr(localNowTime());
    let selHour = current.hour;
    let selMin = current.minute;

    const pop = document.createElement('div');
    pop.className = 'ui-popover ui-time-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Pilih jam');

    function applyTime(h, m, { close = false } = {}) {
      selHour = h;
      selMin = m;
      const val = `${pad2(h)}:${pad2(m)}`;
      const changed = input.value !== val;
      input.value = val;
      sync();
      if (changed) dispatchNativeChange(input);
      if (close) {
        closeActiveUiPopover({ restoreFocus: true });
      } else {
        updateSelectedButtons();
      }
    }

    const hoursHtml = Array.from({ length: 24 }, (_, h) =>
      `<button type="button" class="ui-time-cell ${h === selHour ? 'is-selected' : ''}" data-pick-hour="${h}">${pad2(h)}</button>`
    ).join('');

    const minsHtml = Array.from({ length: 60 }, (_, m) =>
      `<button type="button" class="ui-time-cell ${m === selMin ? 'is-selected' : ''}" data-pick-min="${m}">${pad2(m)}</button>`
    ).join('');

    pop.innerHTML = `
      <div class="ui-time-top">
        <input type="text" class="ui-time-manual mono-num" value="${pad2(selHour)}:${pad2(selMin)}" maxlength="5" inputmode="numeric" placeholder="HH:MM" aria-label="Ketik jam HH:MM" />
        <button type="button" class="ui-cal-foot-btn is-accent" data-time-act="now">Sekarang</button>
      </div>
      <div class="ui-time-cols">
        <div class="ui-time-col-wrap">
          <div class="ui-time-col-head">Jam</div>
          <div class="ui-time-col" data-col="hour">${hoursHtml}</div>
        </div>
        <div class="ui-time-col-wrap">
          <div class="ui-time-col-head">Menit</div>
          <div class="ui-time-col" data-col="min">${minsHtml}</div>
        </div>
      </div>
    `;

    const manualInput = pop.querySelector('.ui-time-manual');

    function updateSelectedButtons() {
      pop.querySelectorAll('[data-pick-hour]').forEach((b) => {
        b.classList.toggle('is-selected', Number(b.dataset.pickHour) === selHour);
      });
      pop.querySelectorAll('[data-pick-min]').forEach((b) => {
        b.classList.toggle('is-selected', Number(b.dataset.pickMin) === selMin);
      });
      if (document.activeElement !== manualInput) {
        manualInput.value = `${pad2(selHour)}:${pad2(selMin)}`;
      }
    }

    pop.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.timeAct === 'now') {
        const now = parseTimeStr(localNowTime());
        applyTime(now.hour, now.minute, { close: true });
      } else if (btn.dataset.pickHour !== undefined) {
        applyTime(Number(btn.dataset.pickHour), selMin, { close: false });
      } else if (btn.dataset.pickMin !== undefined) {
        applyTime(selHour, Number(btn.dataset.pickMin), { close: true });
      }
    });

    manualInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const p = parseTimeStr(manualInput.value);
        if (p) applyTime(p.hour, p.minute, { close: true });
      }
    });
    manualInput.addEventListener('change', () => {
      const p = parseTimeStr(manualInput.value);
      if (p) applyTime(p.hour, p.minute, { close: false });
    });

    mountPopover(trigger, input, pop, { matchTriggerWidth: false, minWidth: 224, type: 'time' });

    pop.querySelector('[data-col="hour"] .is-selected')?.scrollIntoView({ block: 'center' });
    pop.querySelector('[data-col="min"] .is-selected')?.scrollIntoView({ block: 'center' });
  }

  trigger.addEventListener('click', openTimePopover);
  bindLabelAndValidation(input, trigger, openTimePopover);
  interceptValueSetter(input, sync);
  input.addEventListener('change', sync);

  const mo = new MutationObserver(sync);
  mo.observe(input, { attributes: true, attributeFilter: ['disabled', 'required'] });

  sync();
  enhancedRegistry.add({ el: input, sync });
}

// =========================================================================
// PUBLIC INITIALIZER & AUTO-OBSERVER FOR DYNAMIC ROWS
// =========================================================================
export function enhanceControlsIn(root = document) {
  if (!root || !root.querySelectorAll) return;
  if (root instanceof Element) {
    if (root.matches('select')) enhanceSelect(root);
    else if (root.matches('input[type="date"]')) enhanceDateInput(root);
    else if (root.matches('input[type="time"]')) enhanceTimeInput(root);
  }
  root.querySelectorAll('select').forEach(enhanceSelect);
  root.querySelectorAll('input[type="date"]').forEach(enhanceDateInput);
  root.querySelectorAll('input[type="time"]').forEach(enhanceTimeInput);
}

export function syncAllUiControls() {
  for (const entry of enhancedRegistry) {
    if (!entry.el.isConnected) {
      enhancedRegistry.delete(entry);
      continue;
    }
    entry.sync();
  }
}

export function initUiControls() {
  enhanceControlsIn(document);

  // Sync triggers after native form.reset()
  document.addEventListener('reset', () => {
    setTimeout(syncAllUiControls, 0);
  });

  // Auto-enhance dynamically inserted rows (e.g., cash entry rows in daily.js)
  const bodyObserver = new MutationObserver((mutations) => {
    for (const mut of mutations) {
      for (const node of mut.addedNodes) {
        if (node.nodeType === 1) enhanceControlsIn(node);
      }
    }
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });
}
