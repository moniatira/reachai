/**
 * ReachAI dashboard extras: workspace switcher, staff calendars,
 * utilization, master calendar, and directory settings.
 */
(function () {
  const STAFF_COLORS = ['#175A74', '#0E9268', '#F8794A', '#2C7E9B', '#B25E09', '#993C1D'];
  let _opsReady = false;
  let _staff = [];
  let _workspaces = [];
  let _utilRange = 'this_week';
  let _lastUtil = null;
  let _lastBookings = [];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeColor(color) {
    return /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? String(color) : '#175A74';
  }

  function slugPath(slug) {
    return encodeURIComponent(slug || '');
  }

  function isoDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function startOfWeek(d) {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = copy.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    copy.setDate(copy.getDate() + diff);
    return copy;
  }

  function rangeForPreset(preset) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (preset === 'next_7') {
      const end = new Date(today);
      end.setDate(end.getDate() + 6);
      return { start: isoDate(today), end: isoDate(end) };
    }
    if (preset === 'last_30') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      return { start: isoDate(start), end: isoDate(today) };
    }
    const start = startOfWeek(today);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { start: isoDate(start), end: isoDate(end) };
  }

  function parseZips(raw) {
    const text = String(raw || '').trim();
    if (!text) return { ok: true, value: [] };
    const zips = [];
    for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
      const digits = part.replace(/\D/g, '');
      if (digits.length !== 5) {
        return { ok: false, error: 'Enter 5-digit US zip codes, like 78701.' };
      }
      if (!zips.includes(digits)) zips.push(digits);
    }
    return { ok: true, value: zips };
  }

  function providerLabel(provider) {
    return ({
      google: 'Google Calendar',
      outlook: 'Outlook',
      calendly: 'Calendly',
      internal: 'Internal calendar',
    })[provider] || (provider || 'Internal calendar');
  }

  function formatWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit',
    });
  }

  function formatMinutes(mins) {
    const n = Number(mins) || 0;
    const h = Math.floor(n / 60);
    const m = n % 60;
    if (h && m) return h + 'h ' + m + 'm';
    if (h) return h + 'h';
    return m + 'm';
  }

  function csvEscape(value) {
    let text = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function downloadCsv(filename, rows) {
    const csv = rows.map(function (row) {
      return row.map(csvEscape).join(',');
    }).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function complianceKey(slug) {
    return 'reachai_compliance_' + (slug || 'workspace');
  }

  function defaultCompliance() {
    const business = (_workspace && _workspace.name) || 'your business';
    return {
      quiet_hours_start: '08:00',
      quiet_hours_end: '20:00',
      stop_opt_out_enabled: true,
      ai_disclosure: "Hi, I'm an AI assistant for " + business + ". I can answer questions and book appointments.",
      owner_approval_before_send: true,
    };
  }

  function loadCompliance() {
    const defaults = defaultCompliance();
    try {
      const raw = localStorage.getItem(complianceKey(_currentSlug));
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        quiet_hours_start: parsed.quiet_hours_start || defaults.quiet_hours_start,
        quiet_hours_end: parsed.quiet_hours_end || defaults.quiet_hours_end,
        stop_opt_out_enabled: true,
        ai_disclosure: parsed.ai_disclosure || defaults.ai_disclosure,
        owner_approval_before_send: parsed.owner_approval_before_send !== false,
      };
    } catch (e) {
      return defaults;
    }
  }

  function fillComplianceForm() {
    const prefs = loadCompliance();
    const start = document.getElementById('compliance-quiet-start');
    const end = document.getElementById('compliance-quiet-end');
    const disclosure = document.getElementById('compliance-disclosure');
    const approval = document.getElementById('compliance-owner-approval');
    if (start) start.value = prefs.quiet_hours_start;
    if (end) end.value = prefs.quiet_hours_end;
    if (disclosure) disclosure.value = prefs.ai_disclosure;
    if (approval) approval.checked = !!prefs.owner_approval_before_send;
  }

  function saveCompliance() {
    const msg = document.getElementById('compliance-save-msg');
    if (!_currentSlug) {
      if (msg) { msg.style.color = '#A32D2D'; msg.textContent = 'Sign in to a workspace first.'; }
      return;
    }
    const prefs = {
      quiet_hours_start: (document.getElementById('compliance-quiet-start') || {}).value || '08:00',
      quiet_hours_end: (document.getElementById('compliance-quiet-end') || {}).value || '20:00',
      stop_opt_out_enabled: true,
      ai_disclosure: ((document.getElementById('compliance-disclosure') || {}).value || '').trim(),
      owner_approval_before_send: !!(document.getElementById('compliance-owner-approval') || {}).checked,
    };
    try {
      localStorage.setItem(complianceKey(_currentSlug), JSON.stringify(prefs));
      if (msg) {
        msg.style.color = 'var(--teal)';
        msg.textContent = '✓ Saved in this browser. Backend sync is not wired yet.';
      }
    } catch (e) {
      if (msg) { msg.style.color = '#A32D2D'; msg.textContent = 'Could not save preferences in this browser.'; }
    }
  }

  async function exportBookingsCsv() {
    const btn = document.getElementById('bookings-export-btn');
    if (!_currentSlug) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Exporting…'; }
    try {
      const appts = await apiGet('/v1/workspaces/' + slugPath(_currentSlug) + '/appointments?limit=500');
      _lastBookings = Array.isArray(appts) ? appts : [];
      const rows = [[
        'id', 'customer_name', 'customer_email', 'service_name', 'channel',
        'scheduled_for', 'duration_minutes', 'staff_name', 'status',
      ]];
      _lastBookings.forEach(function (b) {
        rows.push([
          b.id, b.customer_name, b.customer_email, b.service_name, b.channel,
          b.scheduled_for, b.duration_minutes, b.staff_name || '', b.status || '',
        ]);
      });
      downloadCsv((_currentSlug || 'workspace') + '-bookings.csv', rows);
    } catch (e) {
      alert('Could not export bookings: ' + e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Export bookings CSV'; }
    }
  }

  function utilizationRows(data) {
    const rows = [[
      'workspace', 'staff', 'role', 'utilization_pct', 'bookings_count',
      'completed_count', 'cancelled_count', 'booked_minutes', 'available_minutes', 'next_open_slot',
    ]];
    function addStaff(workspaceName, staff) {
      (staff || []).forEach(function (s) {
        rows.push([
          workspaceName || '',
          s.name || '',
          s.role || '',
          s.utilization_pct == null ? '' : s.utilization_pct,
          s.bookings_count == null ? '' : s.bookings_count,
          s.completed_count == null ? '' : s.completed_count,
          s.cancelled_count == null ? '' : s.cancelled_count,
          s.booked_minutes == null ? '' : s.booked_minutes,
          s.available_minutes == null ? '' : s.available_minutes,
          s.next_open_slot || '',
        ]);
      });
    }
    if (data && Array.isArray(data.workspaces)) {
      data.workspaces.forEach(function (report) {
        addStaff(report.workspace_name || report.workspace_slug || '', report.staff);
      });
    } else if (data) {
      addStaff(data.workspace_name || data.workspace_slug || '', data.staff);
    }
    if (data && data.rollup) {
      rows.push([]);
      rows.push(['rollup_total_bookings', data.rollup.total_bookings == null ? '' : data.rollup.total_bookings]);
      rows.push(['rollup_total_booked_hours', data.rollup.total_booked_hours == null ? '' : data.rollup.total_booked_hours]);
      rows.push(['rollup_overall_utilization_pct', data.rollup.overall_utilization_pct == null ? '' : data.rollup.overall_utilization_pct]);
    }
    return rows;
  }

  async function exportUtilizationCsv() {
    const btn = document.getElementById('util-export-btn');
    if (!_currentSlug) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Exporting…'; }
    try {
      if (!_lastUtil) await loadUtilizationView();
      if (!_lastUtil) throw new Error('Utilization data is not loaded yet.');
      downloadCsv((_currentSlug || 'workspace') + '-utilization.csv', utilizationRows(_lastUtil));
    } catch (e) {
      alert('Could not export utilization: ' + e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Export utilization CSV'; }
    }
  }

  function persistSlug(slug) {
    try {
      const sess = getSession();
      sess.slug = slug;
      localStorage.setItem(WIZARD_KEY, JSON.stringify(sess));
    } catch (e) {}
  }

  async function apiGet(path) {
    return dashApi(path);
  }

  function setStatus(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text || '';
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  async function loadWorkspaces() {
    const switcher = document.getElementById('workspace-switcher');
    const select = document.getElementById('workspace-switcher-select');
    const addBtn = document.getElementById('add-workspace-btn');
    try {
      const list = await apiGet('/v1/workspaces/me');
      _workspaces = Array.isArray(list) ? list : [];
    } catch (e) {
      _workspaces = [];
    }
    if (addBtn) addBtn.hidden = false;
    if (!switcher || !select) return;
    if (_workspaces.length > 1) {
      switcher.hidden = false;
      select.innerHTML = _workspaces.map(function (w) {
        return '<option value="' + esc(w.slug) + '"' + (w.slug === _currentSlug ? ' selected' : '') + '>' + esc(w.name || w.slug) + '</option>';
      }).join('');
    } else {
      switcher.hidden = true;
    }
    const scopeWrap = document.getElementById('util-scope-wrap');
    if (scopeWrap) scopeWrap.hidden = _workspaces.length < 2;
  }

  function switchWorkspace(slug) {
    if (!slug || slug === _currentSlug) return;
    persistSlug(slug);
    window.location.href = 'provider.html?slug=' + encodeURIComponent(slug);
  }

  async function createWorkspace() {
    const name = (document.getElementById('workspace-form-name').value || '').trim();
    const msg = document.getElementById('workspace-modal-msg');
    if (!name) {
      if (msg) msg.textContent = 'Business name is required.';
      return;
    }
    if (msg) msg.textContent = 'Creating workspace…';
    try {
      const ws = await dashApiPost('/v1/onboarding/start', { business_name: name });
      const sess = getSession();
      sess.workspace_id = ws.id;
      sess.slug = ws.slug;
      sess.business_name = ws.name || name;
      sess.step = 2;
      localStorage.setItem(WIZARD_KEY, JSON.stringify(sess));
      window.location.href = 'get-started.html?setup=1';
    } catch (e) {
      if (msg) msg.textContent = 'Could not create workspace. ' + e.message;
    }
  }

  function fillSettingsForm() {
    if (!_workspace) return;
    const cat = document.getElementById('settings-category');
    const zips = document.getElementById('settings-zips');
    const radius = document.getElementById('settings-radius');
    const opt = document.getElementById('settings-directory-opt-in');
    const routing = document.getElementById('booking-routing-select');
    if (cat) cat.value = _workspace.business_category || '';
    if (zips) zips.value = Array.isArray(_workspace.service_zip_codes) ? _workspace.service_zip_codes.join(', ') : (_workspace.service_zip_codes || '');
    if (radius) radius.value = _workspace.service_radius_miles == null ? '' : _workspace.service_radius_miles;
    if (opt) opt.checked = !!_workspace.directory_opt_in;
    if (routing) routing.value = _workspace.booking_routing === 'round_robin' ? 'round_robin' : 'least_booked';
  }

  async function saveDirectorySettings() {
    const slug = _currentSlug;
    if (!slug) return;
    const msg = document.getElementById('settings-save-msg');
    const zipParsed = parseZips(document.getElementById('settings-zips').value);
    if (!zipParsed.ok) {
      if (msg) { msg.style.color = '#A32D2D'; msg.textContent = zipParsed.error; }
      return;
    }
    const radiusRaw = document.getElementById('settings-radius').value.trim();
    const body = {
      business_category: document.getElementById('settings-category').value || null,
      service_zip_codes: zipParsed.value,
      directory_opt_in: document.getElementById('settings-directory-opt-in').checked,
    };
    if (radiusRaw !== '') {
      const radius = parseInt(radiusRaw, 10);
      if (!Number.isFinite(radius) || radius < 0) {
        if (msg) { msg.style.color = '#A32D2D'; msg.textContent = 'Service radius must be a whole number of miles.'; }
        return;
      }
      body.service_radius_miles = radius;
    }
    if (msg) { msg.style.color = 'var(--text-muted)'; msg.textContent = 'Saving…'; }
    try {
      _workspace = await dashApiPatch('/v1/workspaces/' + slugPath(slug) + '/settings', body);
      fillSettingsForm();
      if (msg) { msg.style.color = 'var(--teal)'; msg.textContent = '✓ Saved'; }
    } catch (e) {
      if (msg) { msg.style.color = '#A32D2D'; msg.textContent = 'Save failed — ' + e.message; }
    }
  }

  async function saveRouting() {
    const slug = _currentSlug;
    if (!slug) return;
    const msg = document.getElementById('booking-routing-msg');
    const routing = document.getElementById('booking-routing-select').value;
    if (msg) { msg.style.color = 'var(--text-muted)'; msg.textContent = 'Saving…'; }
    try {
      _workspace = await dashApiPatch('/v1/workspaces/' + slugPath(slug) + '/settings', { booking_routing: routing });
      if (msg) { msg.style.color = 'var(--teal)'; msg.textContent = '✓ Saved'; }
    } catch (e) {
      if (msg) { msg.style.color = '#A32D2D'; msg.textContent = 'Save failed — ' + e.message; }
    }
  }

  function renderStaffList() {
    const el = document.getElementById('staff-list');
    if (!el) return;
    if (!_staff.length) {
      el.innerHTML = '<div class="staff-empty">Working solo? Your single calendar handles everything automatically. Add team members anytime to pool calendars and track utilization.</div>';
      return;
    }
    el.innerHTML = _staff.map(function (s) {
      const color = safeColor(s.color);
      const active = s.is_active !== false;
      return '<div class="staff-row" data-staff-id="' + esc(s.id) + '">' +
        '<span class="staff-swatch" style="background:' + esc(color) + '"></span>' +
        '<div class="staff-meta">' +
          '<h4>' + esc(s.name) + ' <span class="staff-badge' + (active ? '' : ' inactive') + '">' + (active ? 'Active' : 'Inactive') + '</span></h4>' +
          '<p>' + esc(s.role || 'Team member') + ' · ' + esc(providerLabel(s.calendar_provider)) +
            (s.email ? ' · ' + esc(s.email) : '') + '</p>' +
        '</div>' +
        '<div class="staff-actions">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-staff-edit="' + esc(s.id) + '">Edit</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-staff-toggle="' + esc(s.id) + '">' + (active ? 'Deactivate' : 'Activate') + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-staff-link="google" data-staff-id="' + esc(s.id) + '">Google</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-staff-link="outlook" data-staff-id="' + esc(s.id) + '">Outlook</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-staff-link="internal" data-staff-id="' + esc(s.id) + '">Internal</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" style="color:#A32D2D" data-staff-delete="' + esc(s.id) + '">Delete</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  async function loadStaff() {
    const el = document.getElementById('staff-list');
    if (!_currentSlug || !el) return;
    el.innerHTML = '<div class="ops-status">Loading staff…</div>';
    try {
      const list = await apiGet('/v1/workspaces/' + slugPath(_currentSlug) + '/staff');
      _staff = Array.isArray(list) ? list : [];
      renderStaffList();
      fillStaffFilter();
    } catch (e) {
      _staff = [];
      el.innerHTML = '<div class="ops-status">Could not load staff. The server may be waking up. <button class="btn btn-ghost btn-sm" type="button" data-staff-retry>Try again</button></div>';
    }
  }

  function fillStaffFilter() {
    const select = document.getElementById('util-staff-filter');
    if (!select) return;
    const current = select.value;
    select.innerHTML = '<option value="">All staff</option>' + _staff.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>';
    }).join('');
    if (current) select.value = current;
  }

  function openStaffModal(staff) {
    document.getElementById('staff-modal-title').textContent = staff ? 'Edit staff member' : 'Add staff member';
    document.getElementById('staff-edit-id').value = staff ? staff.id : '';
    document.getElementById('staff-form-name').value = staff ? (staff.name || '') : '';
    document.getElementById('staff-form-role').value = staff ? (staff.role || '') : '';
    document.getElementById('staff-form-email').value = staff ? (staff.email || '') : '';
    document.getElementById('staff-form-phone').value = staff ? (staff.phone || '') : '';
    document.getElementById('staff-form-color').value = safeColor((staff && staff.color) || STAFF_COLORS[_staff.length % STAFF_COLORS.length]);
    document.getElementById('staff-form-capacity').value = staff && staff.daily_capacity_minutes != null ? staff.daily_capacity_minutes : '';
    document.getElementById('staff-form-provider').value = (staff && staff.calendar_provider) || 'internal';
    document.getElementById('staff-modal-msg').textContent = '';
    openModal('staff-modal');
  }

  async function saveStaffMember() {
    const slug = _currentSlug;
    const msg = document.getElementById('staff-modal-msg');
    const id = document.getElementById('staff-edit-id').value;
    const name = document.getElementById('staff-form-name').value.trim();
    if (!name) {
      msg.textContent = 'Name is required.';
      return;
    }
    const body = {
      name: name,
      role: document.getElementById('staff-form-role').value.trim() || null,
      phone: document.getElementById('staff-form-phone').value.trim() || null,
      color: safeColor(document.getElementById('staff-form-color').value),
      calendar_provider: document.getElementById('staff-form-provider').value,
    };
    const email = document.getElementById('staff-form-email').value.trim();
    if (email) body.email = email;
    const capRaw = document.getElementById('staff-form-capacity').value.trim();
    if (capRaw !== '') body.daily_capacity_minutes = parseInt(capRaw, 10) || 0;
    msg.textContent = 'Saving…';
    try {
      let saved;
      if (id) saved = await dashApiPatch('/v1/workspaces/' + slugPath(slug) + '/staff/' + encodeURIComponent(id), body);
      else saved = await dashApiPost('/v1/workspaces/' + slugPath(slug) + '/staff', body);
      closeModal('staff-modal');
      await loadStaff();
      if (!id && (body.calendar_provider === 'google' || body.calendar_provider === 'outlook')) {
        await linkStaffCalendar(saved.id, body.calendar_provider, saved.name);
      } else if (body.calendar_provider === 'internal') {
        await dashApiPost('/v1/workspaces/' + slugPath(slug) + '/staff/' + encodeURIComponent(saved.id) + '/calendar', { provider: 'internal' });
        await loadStaff();
      }
    } catch (e) {
      msg.textContent = 'Could not save staff member. ' + e.message;
    }
  }

  async function toggleStaff(id) {
    const staff = _staff.find(function (s) { return s.id === id; });
    if (!staff) return;
    try {
      await dashApiPatch('/v1/workspaces/' + slugPath(_currentSlug) + '/staff/' + encodeURIComponent(id), { is_active: staff.is_active === false });
      await loadStaff();
    } catch (e) {
      alert('Could not update staff member: ' + e.message);
    }
  }

  async function deleteStaff(id) {
    const staff = _staff.find(function (s) { return s.id === id; });
    if (!staff) return;
    if (!confirm('Remove ' + staff.name + ' from this workspace?')) return;
    try {
      await dashApiDelete('/v1/workspaces/' + slugPath(_currentSlug) + '/staff/' + encodeURIComponent(id));
      await loadStaff();
    } catch (e) {
      alert('Could not delete staff member: ' + e.message);
    }
  }

  async function calendarConnectRequest(method, path, body) {
    if (method === 'GET') return dashApi(path);
    if (method === 'POST') return dashApiPost(path, body || {});
    if (method === 'PATCH') return dashApiPatch(path, body || {});
    if (method === 'DELETE') return dashApiDelete(path);
    throw new Error('Unsupported request.');
  }

  async function linkStaffCalendar(staffId, provider, staffName) {
    const slug = _currentSlug;
    if (provider === 'internal') {
      try {
        await dashApiPost('/v1/workspaces/' + slugPath(slug) + '/staff/' + encodeURIComponent(staffId) + '/calendar', { provider: provider });
        await loadStaff();
      } catch (e) {
        alert('Could not link calendar: ' + e.message);
      }
      return;
    }
    const popup = (window.ReachAICalendarConnect && ReachAICalendarConnect.openOauthPopup)
      ? ReachAICalendarConnect.openOauthPopup()
      : window.open('about:blank', 'reachai_oauth', 'width=600,height=720');
    if (!popup) {
      alert('Please allow popups for this page, then try connecting again.');
      return;
    }
    try {
      if (!window.ReachAICalendarConnect) throw new Error('Calendar connect helper failed to load.');
      const connectUrl = await ReachAICalendarConnect.fetchConnectUrl({
        apiBase: API_BASE,
        provider: provider,
        slug: slug,
        staffId: staffId,
        staffName: staffName || '',
        request: calendarConnectRequest,
      });
      if (!connectUrl) {
        try { popup.close(); } catch (closeErr) {}
        await loadStaff();
        return;
      }
      ReachAICalendarConnect.navigateOauthPopup(popup, connectUrl);
    } catch (e) {
      try { popup.close(); } catch (closeErr) {}
      alert('Could not link calendar: ' + e.message);
      return;
    }
    const started = Date.now();
    const timer = setInterval(async function () {
      if ((popup && popup.closed) || Date.now() - started > 180000) {
        clearInterval(timer);
        await loadStaff();
      }
    }, 1500);
  }

  function applyRangePreset(preset) {
    _utilRange = preset;
    const range = rangeForPreset(preset);
    const startEl = document.getElementById('util-start-date');
    const endEl = document.getElementById('util-end-date');
    if (startEl) startEl.value = range.start;
    if (endEl) endEl.value = range.end;
    document.querySelectorAll('#util-range-pills .range-pill').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-range') === preset);
    });
  }

  function currentRange() {
    const start = document.getElementById('util-start-date').value;
    const end = document.getElementById('util-end-date').value;
    if (start && end) return { start: start, end: end };
    return rangeForPreset(_utilRange);
  }

  function renderUtilization(data) {
    const cards = document.getElementById('util-summary-cards');
    const table = document.getElementById('util-staff-table');
    const status = document.getElementById('util-status');
    const rollup = (data && data.rollup) || {};
    const staff = (data && data.staff) || [];
    if (status) status.textContent = '';
    if (cards) cards.hidden = false;
    document.getElementById('util-total-bookings').textContent = rollup.total_bookings == null ? '—' : rollup.total_bookings;
    document.getElementById('util-total-hours').textContent = rollup.total_booked_hours == null ? '—' : rollup.total_booked_hours;
    document.getElementById('util-overall-pct').textContent = rollup.overall_utilization_pct == null ? '—' : (rollup.overall_utilization_pct + '%');
    const busiest = rollup.busiest_staff && rollup.busiest_staff.name ? rollup.busiest_staff.name : '—';
    const least = rollup.least_booked_staff && rollup.least_booked_staff.name ? rollup.least_booked_staff.name : '—';
    document.getElementById('util-busiest').textContent = busiest;
    document.getElementById('util-least').textContent = least === '—' ? '' : ('Most available: ' + least);

    if (!staff.length) {
      table.innerHTML = '<div class="staff-empty">No staff utilization yet. Add team members to compare booked hours, or keep working solo with your connected calendar.</div>';
      return;
    }
    table.innerHTML = '<table class="util-table"><thead><tr>' +
      '<th>Staff</th><th>Utilization</th><th>Bookings</th><th>Booked / available</th><th>Next open slot</th>' +
      '</tr></thead><tbody>' + staff.map(function (s) {
        const pct = Math.max(0, Math.min(100, Number(s.utilization_pct) || 0));
        return '<tr>' +
          '<td><strong>' + esc(s.name) + '</strong><div class="master-event-sub">' + esc(s.role || '') + '</div></td>' +
          '<td><div>' + pct + '%</div><div class="util-bar"><span style="width:' + pct + '%"></span></div></td>' +
          '<td>' + esc(s.bookings_count) + '</td>' +
          '<td>' + esc(formatMinutes(s.booked_minutes)) + ' / ' + esc(formatMinutes(s.available_minutes)) + '</td>' +
          '<td>' + esc(formatWhen(s.next_open_slot)) + '</td>' +
        '</tr>';
      }).join('') + '</tbody></table>';
  }

  function renderOwnerUtilization(data) {
    const reports = (data && data.workspaces) || [];
    const mergedStaff = [];
    reports.forEach(function (report) {
      (report.staff || []).forEach(function (s) {
        mergedStaff.push(Object.assign({}, s, { name: s.name + ' · ' + (report.workspace_name || report.workspace_slug || '') }));
      });
    });
    renderUtilization({
      staff: mergedStaff,
      rollup: data.rollup || {},
    });
    if (!(data.rollup && data.rollup.busiest_staff)) {
      document.getElementById('util-busiest').textContent = reports.length ? (reports.length + ' workspaces') : '—';
      document.getElementById('util-least').textContent = '';
    }
  }

  function renderMasterCalendar(payload) {
    const el = document.getElementById('master-cal-list');
    if (!el) return;
    const events = (payload && payload.events) || [];
    if (!events.length) {
      el.innerHTML = '<div class="staff-empty">No bookings or busy blocks in this date range.</div>';
      return;
    }
    el.innerHTML = events.map(function (ev) {
      const color = safeColor(ev.staff_color);
      const kind = ev.kind === 'busy' ? 'Busy' : (ev.status === 'cancelled' ? 'Cancelled' : 'Booking');
      const title = ev.kind === 'busy'
        ? ((ev.staff_name || 'Staff') + ' is busy')
        : ((ev.customer_name || 'Customer') + (ev.service_name ? ' · ' + ev.service_name : ''));
      const sync = ev.master_event_uri ? 'Mirrored to master calendar' : (ev.event_uri ? 'Synced' : '');
      return '<div class="master-event">' +
        '<div class="master-event-time">' + esc(formatWhen(ev.start)) + '</div>' +
        '<span class="staff-swatch" style="background:' + esc(color) + '"></span>' +
        '<div><div class="master-event-title">' + esc(title) + '</div>' +
        '<div class="master-event-sub">' + esc(kind) + (ev.staff_name ? ' · ' + esc(ev.staff_name) : '') + (sync ? ' · ' + esc(sync) : '') + '</div></div>' +
        (ev.staff_name ? '<span class="staff-badge" style="background:' + esc(color) + '22;color:' + esc(color) + '">' + esc(ev.staff_name) + '</span>' : '<span></span>') +
      '</div>';
    }).join('');
  }

  async function loadUtilizationView() {
    if (!_currentSlug) return;
    const status = document.getElementById('util-status');
    const cards = document.getElementById('util-summary-cards');
    const master = document.getElementById('master-cal-list');
    if (status) status.textContent = 'Loading utilization…';
    if (cards) cards.hidden = true;
    if (master) master.innerHTML = '<div class="ops-status">Loading schedule…</div>';
    const range = currentRange();
    const staffId = document.getElementById('util-staff-filter').value;
    const scope = (document.getElementById('util-scope-select') || {}).value || 'workspace';
    try {
      if (!_staff.length) {
        try {
          const list = await apiGet('/v1/workspaces/' + slugPath(_currentSlug) + '/staff');
          _staff = Array.isArray(list) ? list : [];
          fillStaffFilter();
        } catch (e) {}
      }
      let util;
      if (scope === 'owner') {
        util = await apiGet('/v1/utilization?start_date=' + encodeURIComponent(range.start) + '&end_date=' + encodeURIComponent(range.end));
        _lastUtil = util;
        renderOwnerUtilization(util);
      } else {
        util = await apiGet('/v1/workspaces/' + slugPath(_currentSlug) + '/utilization?start_date=' + encodeURIComponent(range.start) + '&end_date=' + encodeURIComponent(range.end));
        _lastUtil = util;
        renderUtilization(util);
      }
      let calPath = '/v1/workspaces/' + slugPath(_currentSlug) + '/master-calendar?start_date=' + encodeURIComponent(range.start) + '&end_date=' + encodeURIComponent(range.end);
      if (staffId) calPath += '&staff_id=' + encodeURIComponent(staffId);
      const cal = await apiGet(calPath);
      renderMasterCalendar(cal);
    } catch (e) {
      _lastUtil = null;
      if (status) status.textContent = 'Could not load utilization. The server may be waking up — try again in a moment.';
      if (master) master.innerHTML = '<div class="ops-status">Could not load the master calendar. <button class="btn btn-ghost btn-sm" type="button" id="util-retry-inline">Try again</button></div>';
      const retry = document.getElementById('util-retry-inline');
      if (retry) retry.addEventListener('click', loadUtilizationView);
    }
  }

  function bindOpsUi() {
    if (_opsReady) return;
    _opsReady = true;
    const switcher = document.getElementById('workspace-switcher-select');
    if (switcher) switcher.addEventListener('change', function () { switchWorkspace(switcher.value); });
    const addBtn = document.getElementById('add-workspace-btn');
    if (addBtn) addBtn.addEventListener('click', function () {
      document.getElementById('workspace-form-name').value = '';
      document.getElementById('workspace-modal-msg').textContent = '';
      openModal('workspace-modal');
    });
    document.getElementById('workspace-modal-cancel').addEventListener('click', function () { closeModal('workspace-modal'); });
    document.getElementById('workspace-modal-save').addEventListener('click', createWorkspace);
    document.getElementById('staff-add-btn').addEventListener('click', function () { openStaffModal(null); });
    document.getElementById('staff-modal-cancel').addEventListener('click', function () { closeModal('staff-modal'); });
    document.getElementById('staff-modal-save').addEventListener('click', saveStaffMember);
    document.getElementById('booking-routing-save').addEventListener('click', saveRouting);
    document.getElementById('settings-save-btn').addEventListener('click', saveDirectorySettings);
    const complianceSave = document.getElementById('compliance-save-btn');
    if (complianceSave) complianceSave.addEventListener('click', saveCompliance);
    const bookingsExport = document.getElementById('bookings-export-btn');
    if (bookingsExport) bookingsExport.addEventListener('click', exportBookingsCsv);
    const utilExport = document.getElementById('util-export-btn');
    if (utilExport) utilExport.addEventListener('click', exportUtilizationCsv);
    document.getElementById('util-refresh-btn').addEventListener('click', loadUtilizationView);
    document.getElementById('util-staff-filter').addEventListener('change', loadUtilizationView);
    const scope = document.getElementById('util-scope-select');
    if (scope) scope.addEventListener('change', loadUtilizationView);
    document.querySelectorAll('#util-range-pills .range-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyRangePreset(btn.getAttribute('data-range'));
        loadUtilizationView();
      });
    });
    document.getElementById('staff-list').addEventListener('click', function (ev) {
      const t = ev.target;
      if (!(t instanceof HTMLElement)) return;
      if (t.dataset.staffRetry !== undefined) {
        loadStaff();
      } else if (t.dataset.staffEdit) {
        const staff = _staff.find(function (s) { return s.id === t.dataset.staffEdit; });
        if (staff) openStaffModal(staff);
      } else if (t.dataset.staffToggle) {
        toggleStaff(t.dataset.staffToggle);
      } else if (t.dataset.staffDelete) {
        deleteStaff(t.dataset.staffDelete);
      } else if (t.dataset.staffLink) {
        const staff = _staff.find(function (s) { return s.id === t.dataset.staffId; });
        linkStaffCalendar(t.dataset.staffId, t.dataset.staffLink, staff && staff.name);
      }
    });
    document.getElementById('staff-modal').addEventListener('click', function (ev) {
      if (ev.target.id === 'staff-modal') closeModal('staff-modal');
    });
    document.getElementById('workspace-modal').addEventListener('click', function (ev) {
      if (ev.target.id === 'workspace-modal') closeModal('workspace-modal');
    });
    applyRangePreset('this_week');
  }

  window.reloadStaff = loadStaff;
  window.onProviderOpsTab = function (tabId) {
    if (!_currentSlug) return;
    if (tabId === 'staff') loadStaff();
    if (tabId === 'utilization') loadUtilizationView();
    if (tabId === 'settings') {
      fillSettingsForm();
      fillComplianceForm();
    }
  };
  window.initProviderOps = async function () {
    bindOpsUi();
    fillSettingsForm();
    fillComplianceForm();
    await loadWorkspaces();
    if (document.getElementById('staff') && document.getElementById('staff').classList.contains('active')) {
      await loadStaff();
    }
  };
})();
