/**
 * Fetch ticketized calendar OAuth URLs from authenticated workspace APIs.
 * Direct /v1/{provider}/connect/{slug} links without a ticket return 401.
 */
(function (global) {
  const PROVIDERS = { google: true, outlook: true, calendly: true };

  function apiOrigin(apiBase) {
    return new URL(apiBase).origin;
  }

  function sanitizeConnectUrl(raw, apiBase, provider) {
    if (!raw || !apiBase) return '';
    try {
      const url = new URL(String(raw), apiBase);
      if (url.origin !== apiOrigin(apiBase)) return '';
      if (provider && PROVIDERS[provider]) {
        const prefix = '/v1/' + provider + '/connect/';
        if (url.pathname.indexOf(prefix) !== 0) return '';
      } else if (!/^\/v1\/(google|outlook|calendly)\/connect\//.test(url.pathname)) {
        return '';
      }
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function withStaffParams(url, staffId, staffName) {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      if (staffId && !parsed.searchParams.get('staff_id')) {
        parsed.searchParams.set('staff_id', staffId);
      }
      if (staffName && !parsed.searchParams.get('staff_name')) {
        parsed.searchParams.set('staff_name', staffName);
      }
      return parsed.href;
    } catch (e) {
      return url;
    }
  }

  function stripStaffParams(url) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.delete('staff_id');
      parsed.searchParams.delete('staff_name');
      return parsed.href;
    } catch (e) {
      return url;
    }
  }

  function pickConnection(connections, provider, connectionId, staffName) {
    const list = Array.isArray(connections) ? connections : [];
    if (connectionId) {
      const byId = list.find(function (c) { return String(c.connection_id) === String(connectionId); });
      if (byId) return byId;
    }
    if (staffName) {
      const byStaff = list.find(function (c) {
        return c.provider === provider && String(c.staff_name || '') === String(staffName);
      });
      if (byStaff) return byStaff;
    }
    return list.find(function (c) { return c.provider === provider; }) || null;
  }

  function workspaceConnectUrl(workspace, provider) {
    if (!workspace) return '';
    if (provider === 'calendly' && workspace.calendly_connect_url) return workspace.calendly_connect_url;
    if (workspace[provider + '_connect_url']) return workspace[provider + '_connect_url'];
    if (workspace.connect_urls && workspace.connect_urls[provider]) return workspace.connect_urls[provider];
    if (workspace.connect_url && provider !== 'calendly') return workspace.connect_url;
    return '';
  }

  async function mintViaStaffCalendar(opts) {
    const request = opts.request;
    const slugPath = encodeURIComponent(opts.slug || '');
    const staffName = (opts.staffName || '').trim();
    let staffId = opts.staffId || '';
    let createdTemp = false;

    if (!staffId) {
      const staffList = await request('GET', '/v1/workspaces/' + slugPath + '/staff');
      const list = Array.isArray(staffList) ? staffList : [];
      if (staffName) {
        const match = list.find(function (s) { return String(s.name || '') === staffName; });
        if (match) staffId = match.id;
      }
    }

    if (!staffId) {
      const created = await request('POST', '/v1/workspaces/' + slugPath + '/staff', {
        name: staffName || ('ReachAI calendar connect ' + Date.now()),
        calendar_provider: opts.provider,
      });
      staffId = created && created.id;
      createdTemp = true;
      if (!staffId) throw new Error('Could not prepare a calendar connect link.');
    }

    try {
      const linked = await request(
        'POST',
        '/v1/workspaces/' + slugPath + '/staff/' + encodeURIComponent(staffId) + '/calendar',
        { provider: opts.provider }
      );
      let url = sanitizeConnectUrl(linked && linked.connect_url, opts.apiBase, opts.provider);
      if (!url) throw new Error('The server did not return a calendar connect link.');
      if (createdTemp) {
        url = stripStaffParams(url);
        if (staffName) url = withStaffParams(url, '', staffName);
      }
      return url;
    } finally {
      if (createdTemp && staffId) {
        try {
          await request('DELETE', '/v1/workspaces/' + slugPath + '/staff/' + encodeURIComponent(staffId));
        } catch (e) { /* ticket is already minted; leftover temp staff is non-fatal */ }
      }
    }
  }

  async function fetchConnectUrl(opts) {
    if (!opts || !PROVIDERS[opts.provider]) {
      throw new Error('Unsupported calendar provider.');
    }
    if (!opts.slug) throw new Error('Workspace is missing.');
    if (typeof opts.request !== 'function') throw new Error('Authenticated API helper is missing.');

    const slugPath = encodeURIComponent(opts.slug);
    let url = '';

    if (opts.staffId) {
      const linked = await opts.request(
        'POST',
        '/v1/workspaces/' + slugPath + '/staff/' + encodeURIComponent(opts.staffId) + '/calendar',
        { provider: opts.provider }
      );
      url = sanitizeConnectUrl(linked && linked.connect_url, opts.apiBase, opts.provider);
      if (url) return withStaffParams(url, opts.staffId, opts.staffName);
      if (linked && linked.needs_oauth === false) return '';
    }

    try {
      const status = await opts.request('GET', '/v1/calendar/status/' + slugPath);
      const match = pickConnection(status && status.connections, opts.provider, opts.connectionId, opts.staffName);
      url = sanitizeConnectUrl(match && match.connect_url, opts.apiBase, opts.provider);
      if (url) return withStaffParams(url, opts.staffId, opts.staffName || (match && match.staff_name));
    } catch (e) {
      if (opts.connectionId) throw e;
    }

    const workspace = await opts.request('GET', '/v1/workspaces/' + slugPath);
    url = sanitizeConnectUrl(workspaceConnectUrl(workspace, opts.provider), opts.apiBase, opts.provider);
    if (url) return withStaffParams(url, opts.staffId, opts.staffName);

    return mintViaStaffCalendar(opts);
  }

  function openOauthPopup() {
    return global.open('about:blank', 'reachai_oauth', 'width=600,height=720');
  }

  function navigateOauthPopup(popup, url) {
    if (!url) return null;
    if (popup && !popup.closed) {
      popup.location = url;
      return popup;
    }
    return global.open(url, 'reachai_oauth', 'width=600,height=720');
  }

  global.ReachAICalendarConnect = {
    fetchConnectUrl: fetchConnectUrl,
    sanitizeConnectUrl: sanitizeConnectUrl,
    openOauthPopup: openOauthPopup,
    navigateOauthPopup: navigateOauthPopup,
  };
})(typeof window !== 'undefined' ? window : global);
