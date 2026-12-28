/**
 * ReachAI founder admin dashboard.
 * Calls GET /v1/admin/overview with X-Admin-API-Key.
 * The key is never hardcoded; it may be remembered in sessionStorage only.
 */
(function () {
  const API_BASE = 'https://reachai-api.onrender.com';
  const SESSION_KEY = 'reachai_admin_api_key';

  let _overview = null;
  let _workspaces = [];

  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function firstDefined() {
    for (let i = 0; i < arguments.length; i++) {
      const value = arguments[i];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return null;
  }

  function asNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function formatCount(value) {
    const n = asNumber(value);
    return n == null ? '—' : n.toLocaleString('en-US');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: 'numeric', minute: '2-digit',
    });
  }

  function zipList(value) {
    if (Array.isArray(value)) return value.filter(Boolean).map(String);
    if (typeof value === 'string' && value.trim()) {
      return value.split(/[,;\s]+/).map(function (part) { return part.trim(); }).filter(Boolean);
    }
    return [];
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

  function getStoredKey() {
    try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; }
  }

  function storeKey(key, remember) {
    try {
      if (remember && key) sessionStorage.setItem(SESSION_KEY, key);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function clearKey() {
    storeKey('', false);
    const input = $('admin-api-key');
    if (input) input.value = '';
  }

  function showGate(message) {
    const gate = $('admin-gate');
    const app = $('admin-app');
    const signOut = $('admin-signout-btn');
    if (gate) gate.hidden = false;
    if (app) app.hidden = true;
    if (signOut) signOut.hidden = true;
    const err = $('admin-gate-error');
    if (err) {
      if (message) {
        err.hidden = false;
        err.textContent = message;
      } else {
        err.hidden = true;
        err.textContent = '';
      }
    }
  }

  function showApp() {
    const gate = $('admin-gate');
    const app = $('admin-app');
    const signOut = $('admin-signout-btn');
    if (gate) gate.hidden = true;
    if (app) app.hidden = false;
    if (signOut) signOut.hidden = false;
  }

  function setStatus(text) {
    const el = $('admin-status');
    if (el) el.textContent = text || '';
  }

  function totalsFrom(payload) {
    const root = payload && typeof payload === 'object' ? payload : {};
    const totals = root.totals && typeof root.totals === 'object' ? root.totals : root;
    return {
      workspaces: firstDefined(totals.workspaces, totals.total_workspaces, totals.signups, totals.workspace_count),
      signups_last_24h: firstDefined(totals.signups_last_24h, totals.signups_24h, totals.new_workspaces_24h),
      signups_last_7d: firstDefined(totals.signups_last_7d, totals.signups_7d, totals.new_workspaces_7d),
      users: firstDefined(totals.users, totals.total_users, totals.user_count),
      staff_members: firstDefined(totals.staff_members, totals.staff, totals.staff_count),
      bookings: firstDefined(totals.bookings, totals.total_bookings, totals.booking_count),
      chat_sessions: firstDefined(totals.chat_sessions, totals.sessions, totals.messages_sessions, totals.conversations),
      chat_messages: firstDefined(totals.chat_messages, totals.messages, totals.message_count),
      directory_opt_in_workspaces: firstDefined(
        totals.directory_opt_in_workspaces,
        totals.directory_opt_ins,
        totals.directory_opt_in,
        totals.directory_listings
      ),
    };
  }

  function workspacesFrom(payload) {
    const root = payload && typeof payload === 'object' ? payload : {};
    const list = firstDefined(root.recent_workspaces, root.workspaces, root.items, root.results);
    return Array.isArray(list) ? list : [];
  }

  function normalizeWorkspace(row) {
    const item = row && typeof row === 'object' ? row : {};
    return {
      slug: firstDefined(item.slug, item.workspace_slug, item.id) || '',
      business_name: firstDefined(item.business_name, item.name, item.workspace_name) || 'Untitled workspace',
      owner_email: firstDefined(item.owner_email, item.email, item.owner) || '',
      business_category: firstDefined(item.business_category, item.category) || '',
      service_zip_codes: zipList(firstDefined(item.service_zip_codes, item.zip_codes, item.zips)),
      directory_opt_in: !!(item.directory_opt_in || item.directoryOptIn),
      staff_count: firstDefined(item.staff_count, item.staff, item.staff_members),
      bookings_count: firstDefined(item.bookings_count, item.bookings, item.usage, item.booking_count),
      created_at: firstDefined(item.created_at, item.created, item.signup_at) || '',
    };
  }

  function kpiCard(label, value, sub) {
    return '<div class="metric">' +
      '<div class="metric-label">' + esc(label) + '</div>' +
      '<div class="metric-value">' + esc(formatCount(value)) + '</div>' +
      (sub ? '<div class="metric-change">' + esc(sub) + '</div>' : '') +
      '</div>';
  }

  function renderKpis(payload) {
    const grid = $('admin-kpi-grid');
    if (!grid) return;
    const totals = totalsFrom(payload);
    const usersValue = totals.users != null ? totals.users : totals.staff_members;
    const usersLabel = totals.users != null ? 'Users' : 'Staff members';
    const usersSub = totals.users != null && totals.staff_members != null
      ? formatCount(totals.staff_members) + ' staff members'
      : (totals.users == null && totals.staff_members != null ? 'From staff roster' : '');
    grid.innerHTML =
      kpiCard('Workspaces', totals.workspaces, totals.signups_last_24h != null ? formatCount(totals.signups_last_24h) + ' signups in 24h' : '') +
      kpiCard('Signups · 7 days', totals.signups_last_7d, totals.signups_last_24h != null ? formatCount(totals.signups_last_24h) + ' in the last 24h' : '') +
      kpiCard(usersLabel, usersValue, usersSub) +
      kpiCard('Bookings', totals.bookings, '') +
      kpiCard('Chat sessions', totals.chat_sessions, totals.chat_messages != null ? formatCount(totals.chat_messages) + ' messages' : '') +
      kpiCard('Directory opt-ins', totals.directory_opt_in_workspaces, '');
  }

  function fillCategoryFilter(rows) {
    const select = $('admin-category-filter');
    if (!select) return;
    const current = select.value;
    const cats = [];
    rows.forEach(function (row) {
      const cat = (row.business_category || '').trim();
      if (cat && cats.indexOf(cat) === -1) cats.push(cat);
    });
    cats.sort();
    select.innerHTML = '<option value="">All categories</option>' + cats.map(function (cat) {
      return '<option value="' + esc(cat) + '">' + esc(cat) + '</option>';
    }).join('');
    if (current) select.value = current;
  }

  function filteredWorkspaces() {
    const query = (($('admin-search') || {}).value || '').trim().toLowerCase();
    const category = (($('admin-category-filter') || {}).value || '').trim().toLowerCase();
    const directory = (($('admin-directory-filter') || {}).value || '').trim();
    return _workspaces.filter(function (row) {
      if (category && String(row.business_category || '').toLowerCase() !== category) return false;
      if (directory === 'yes' && !row.directory_opt_in) return false;
      if (directory === 'no' && row.directory_opt_in) return false;
      if (!query) return true;
      const hay = [
        row.business_name, row.slug, row.owner_email, row.business_category,
        (row.service_zip_codes || []).join(' '),
      ].join(' ').toLowerCase();
      return hay.indexOf(query) !== -1;
    });
  }

  function renderTable() {
    const wrap = $('admin-table-wrap');
    const count = $('admin-workspace-count');
    if (!wrap) return;
    const rows = filteredWorkspaces();
    if (count) {
      count.textContent = rows.length + ' of ' + _workspaces.length + ' shown';
    }
    if (!_workspaces.length) {
      wrap.innerHTML = '<div class="staff-empty">No workspaces have signed up yet.</div>';
      return;
    }
    if (!rows.length) {
      wrap.innerHTML = '<div class="staff-empty">No workspaces match these filters.</div>';
      return;
    }
    wrap.innerHTML = '<table class="util-table admin-table"><thead><tr>' +
      '<th>Business</th><th>Category</th><th>Zip codes</th><th>Directory</th>' +
      '<th>Owner email</th><th>Created</th><th>Bookings / usage</th>' +
      '</tr></thead><tbody>' + rows.map(function (row) {
        const zips = row.service_zip_codes.length ? row.service_zip_codes.join(', ') : '—';
        const badge = row.directory_opt_in
          ? '<span class="staff-badge">Opted in</span>'
          : '<span class="staff-badge inactive">Not listed</span>';
        const usage = [];
        if (row.bookings_count != null && row.bookings_count !== '') usage.push(formatCount(row.bookings_count) + ' bookings');
        if (row.staff_count != null && row.staff_count !== '') usage.push(formatCount(row.staff_count) + ' staff');
        return '<tr>' +
          '<td><strong>' + esc(row.business_name) + '</strong><div class="master-event-sub">' + esc(row.slug || '—') + '</div></td>' +
          '<td>' + esc(row.business_category || '—') + '</td>' +
          '<td>' + esc(zips) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td>' + esc(row.owner_email || '—') + '</td>' +
          '<td>' + esc(formatDate(row.created_at)) + '</td>' +
          '<td>' + esc(usage.length ? usage.join(' · ') : '—') + '</td>' +
          '</tr>';
      }).join('') + '</tbody></table>';
  }

  function exportCsv() {
    const rows = filteredWorkspaces();
    const data = [[
      'business_name', 'slug', 'category', 'zip_codes', 'directory_opt_in',
      'owner_email', 'created_at', 'bookings_count', 'staff_count',
    ]];
    rows.forEach(function (row) {
      data.push([
        row.business_name,
        row.slug,
        row.business_category,
        (row.service_zip_codes || []).join(' '),
        row.directory_opt_in ? 'yes' : 'no',
        row.owner_email,
        row.created_at,
        row.bookings_count == null ? '' : row.bookings_count,
        row.staff_count == null ? '' : row.staff_count,
      ]);
    });
    downloadCsv('reachai-workspaces.csv', data);
  }

  async function fetchOverview(key) {
    const response = await fetch(API_BASE + '/v1/admin/overview', {
      headers: { 'X-Admin-API-Key': key },
    });
    let detail = '';
    let payload = null;
    try { payload = await response.json(); } catch (e) { payload = null; }
    if (payload && typeof payload.detail === 'string') detail = payload.detail;
    if (response.status === 401) {
      const err = new Error(detail || 'Missing admin API key');
      err.status = 401;
      throw err;
    }
    if (response.status === 403) {
      const err = new Error(detail || 'Invalid admin API key');
      err.status = 403;
      throw err;
    }
    if (!response.ok) {
      const err = new Error(detail || ('HTTP ' + response.status));
      err.status = response.status;
      throw err;
    }
    return payload || {};
  }

  function authMessage(err) {
    if (!err) return 'Could not load the founder dashboard.';
    if (err.status === 401) return 'Missing admin API key. Enter the founder key to continue.';
    if (err.status === 403) {
      if (/not configured/i.test(err.message || '')) {
        return 'Admin access is not configured on the server yet.';
      }
      return 'That admin API key was rejected. Check the founder key and try again.';
    }
    return err.message || 'Could not load the founder dashboard.';
  }

  async function loadOverview(key, remember) {
    const btn = $('admin-signin-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
    setStatus('Loading overview…');
    try {
      const payload = await fetchOverview(key);
      _overview = payload;
      _workspaces = workspacesFrom(payload).map(normalizeWorkspace);
      storeKey(key, remember);
      showApp();
      renderKpis(payload);
      fillCategoryFilter(_workspaces);
      renderTable();
      setStatus('Updated ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        clearKey();
        showGate(authMessage(err));
      } else {
        if (getStoredKey() || ($('admin-app') && !$('admin-app').hidden)) {
          showApp();
          setStatus(authMessage(err) + ' The server may be waking up — try Refresh.');
        } else {
          showGate(authMessage(err));
        }
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Open dashboard'; }
    }
  }

  function currentKey() {
    const typed = (($('admin-api-key') || {}).value || '').trim();
    return typed || getStoredKey();
  }

  function bindUi() {
    const form = $('admin-signin-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const key = (($('admin-api-key') || {}).value || '').trim();
        const remember = !!(($('admin-remember-key') || {}).checked);
        if (!key) {
          showGate('Enter the founder admin API key.');
          return;
        }
        loadOverview(key, remember);
      });
    }
    const signOut = $('admin-signout-btn');
    if (signOut) {
      signOut.addEventListener('click', function () {
        clearKey();
        _overview = null;
        _workspaces = [];
        showGate('');
      });
    }
    const refresh = $('admin-refresh-btn');
    if (refresh) {
      refresh.addEventListener('click', function () {
        const key = currentKey();
        if (!key) {
          showGate('Enter the founder admin API key.');
          return;
        }
        loadOverview(key, !!(($('admin-remember-key') || {}).checked));
      });
    }
    const exportBtn = $('admin-export-btn');
    if (exportBtn) exportBtn.addEventListener('click', exportCsv);
    ['admin-search', 'admin-category-filter', 'admin-directory-filter'].forEach(function (id) {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', renderTable);
      el.addEventListener('change', renderTable);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindUi();
    const stored = getStoredKey();
    if (stored) {
      const input = $('admin-api-key');
      if (input) input.value = stored;
      loadOverview(stored, true);
    } else {
      showGate('');
    }
  });
})();
