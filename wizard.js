/* ============================================================
 * ReachAI wizard — state + API + step navigation
 * Day 4 of self-serve build
 * ============================================================ */

const API_BASE = 'https://reachai-api.onrender.com';
const STORAGE_KEY = 'reachai_wizard_state';

/* ── State management ─────────────────────────────────────── */

const initialState = {
  step: 1,
  email: '',
  session_token: '',
  workspace_id: '',
  slug: '',
  business_name: '',
  industry: '',
  website_url: '',
  business_category: '',
  service_zip_codes: '',
  service_radius_miles: '',
  directory_opt_in: false,
  extracted: null,
  calendar_provider: '',
  calendar_email: '',
  assistant_name: 'Sarah',
  greeting: "Hi! I'm Sarah. How can I help you today?",
  tone: 'warm',
  brand_color: '#175A74',
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...initialState };
    return { ...initialState, ...JSON.parse(raw) };
  } catch (e) {
    return { ...initialState };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Could not save wizard state:', e);
  }
}

function resetState() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  state = { ...initialState };
}

let state = loadState();

/* ── API helpers ──────────────────────────────────────────── */

async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.session_token) {
    headers['Authorization'] = `Bearer ${state.session_token}`;
  }

  let response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(`Network error: could not reach ReachAI server. ${e.message}`);
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try { data = await response.json(); } catch (e) { /* empty body */ }
  } else {
    data = { text: await response.text() };
  }

  if (!response.ok) {
    const detail = (data && (data.detail || data.message)) || `HTTP ${response.status}`;
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  return data;
}

function showError(message) {
  const banner = document.getElementById('error-banner');
  document.getElementById('error-message').textContent = message;
  banner.hidden = false;
  setTimeout(() => { banner.hidden = true; }, 8000);
}

document.getElementById('error-close').addEventListener('click', () => {
  document.getElementById('error-banner').hidden = true;
});

/* ── Step navigation ──────────────────────────────────────── */

function showStep(n) {
  state.step = n;
  saveState();

  document.querySelectorAll('.step-panel').forEach(p => {
    p.hidden = parseInt(p.dataset.step, 10) !== n;
  });

  document.querySelectorAll('.step-rail .step').forEach(s => {
    const sn = parseInt(s.dataset.step, 10);
    s.classList.remove('current', 'done');
    if (sn < n) s.classList.add('done');
    if (sn === n) s.classList.add('current');
  });

  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { /* ignore */ }
}

/* ── Magic link callback (URL hash) ───────────────────────── */

function parseHashParams() {
  const hash = window.location.hash.slice(1);
  if (!hash) return {};
  const params = {};
  hash.split('&').forEach(part => {
    const [k, v] = part.split('=');
    if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
  });
  return params;
}

async function handleMagicLinkReturn() {
  const params = parseHashParams();

  if (params.session) {
    state.session_token = params.session;
    saveState();

    // Verify the token and load user info
    try {
      const me = await api('GET', '/v1/auth/me');
      state.email = me.email;
      saveState();
    } catch (e) {
      showError(`Sign-in failed: ${e.message}. Please request a new link.`);
      window.history.replaceState({}, '', window.location.pathname);
      showStep(1);
      return;
    }

    // Clear the hash so refreshing doesn't try to re-use the token
    window.history.replaceState({}, '', window.location.pathname + window.location.search);

    // Check for existing workspaces — returning users go straight to dashboard
    try {
      const workspaces = await api('GET', '/v1/workspaces/me');
      if (Array.isArray(workspaces) && workspaces.length > 0) {
        const completed = workspaces.find(w => w.onboarding_step === 'complete');
        const setupNew = new URLSearchParams(window.location.search).get('setup') === '1';
        if (completed && !setupNew) {
          state.workspace_id = completed.id;
          state.slug = completed.slug;
          state.business_name = completed.name || '';
          saveState();
          window.location.href = `provider.html?slug=${encodeURIComponent(completed.slug)}`;
          return;
        }
        // In-progress workspace — restore and continue from calendar step
        const inProgress = (setupNew && state.slug)
          ? (workspaces.find(w => w.slug === state.slug) || workspaces.find(w => w.onboarding_step !== 'complete') || workspaces[0])
          : workspaces[0];
        state.workspace_id = inProgress.id;
        state.slug = inProgress.slug;
        state.business_name = inProgress.name || '';
        saveState();
        showStep(inProgress.onboarding_step === 'complete' ? 2 : 3);
        if (inProgress.onboarding_step !== 'complete') hydrateStep3();
        return;
      }
    } catch (e) {
      console.warn('Could not load workspaces:', e);
    }

    // New user — start from business step
    showStep(2);
  }
}

/* ============================================================
 * STEP 1 — Email
 * ============================================================ */

document.getElementById('step1-submit').addEventListener('click', async () => {
  const email = document.getElementById('step1-email').value.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    showError('Please enter a valid email address.');
    return;
  }

  const btn = document.getElementById('step1-submit');
  btn.disabled = true;
  btn.textContent = 'Sending…';

  try {
    await api('POST', '/v1/auth/request-link', { email });
    state.email = email;
    saveState();
    document.getElementById('step1-sent-email').textContent = email;
    document.getElementById('step1-sent').hidden = false;
    btn.textContent = '✓ Sent';
    setTimeout(() => {
      btn.textContent = 'Send sign-in link →';
      btn.disabled = false;
    }, 3000);
  } catch (e) {
    showError(`Could not send link: ${e.message}`);
    btn.textContent = 'Try again';
    btn.disabled = false;
  }
});

document.getElementById('step1-resend').addEventListener('click', async (ev) => {
  ev.preventDefault();
  if (state.email) {
    try {
      await api('POST', '/v1/auth/request-link', { email: state.email });
      showError('New sign-in link sent — check your inbox.');
    } catch (e) {
      showError(`Resend failed: ${e.message}`);
    }
  }
});

document.getElementById('step1-have-session').addEventListener('click', (ev) => {
  ev.preventDefault();
  const raw = prompt('Paste the sign-in link from your email:');
  if (!raw) return;
  let token = raw.trim();
  const match = token.match(/session=([^&]+)/);
  if (match) token = decodeURIComponent(match[1]);
  window.location.hash = `session=${encodeURIComponent(token)}`;
  window.location.reload();
});

/* ============================================================
 * STEP 2 — Business
 * ============================================================ */

// Restore previous values if returning
function hydrateStep2() {
  if (state.business_name) document.getElementById('step2-name').value = state.business_name;
  if (state.industry) document.getElementById('step2-industry').value = state.industry;
  if (state.website_url) document.getElementById('step2-website').value = state.website_url;
  if (state.business_category) document.getElementById('step2-category').value = state.business_category;
  if (state.service_zip_codes) document.getElementById('step2-zips').value = state.service_zip_codes;
  if (state.service_radius_miles !== '' && state.service_radius_miles != null) {
    document.getElementById('step2-radius').value = state.service_radius_miles;
  }
  document.getElementById('step2-directory-opt-in').checked = !!state.directory_opt_in;
  if (state.extracted) {
    renderExtraction(state.extracted);
  }
}

function parseServiceZips(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ok: true, value: '' };
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  const zips = [];
  for (const part of parts) {
    const digits = part.replace(/\D/g, '');
    if (digits.length !== 5) {
      return { ok: false, error: `Enter 5-digit US zip codes, like 78701. "${part}" is not valid.` };
    }
    if (!zips.includes(digits)) zips.push(digits);
  }
  return { ok: true, value: zips.join(', ') };
}

function directoryPayloadFromStep2() {
  const category = document.getElementById('step2-category').value;
  const zipParsed = parseServiceZips(document.getElementById('step2-zips').value);
  const radiusRaw = document.getElementById('step2-radius').value.trim();
  const optIn = document.getElementById('step2-directory-opt-in').checked;
  if (!zipParsed.ok) return zipParsed;
  let radius = null;
  if (radiusRaw !== '') {
    radius = parseInt(radiusRaw, 10);
    if (!Number.isFinite(radius) || radius < 0) {
      return { ok: false, error: 'Service radius must be a whole number of miles.' };
    }
  }
  return {
    ok: true,
    business_category: category || '',
    service_zip_codes: zipParsed.value,
    service_radius_miles: radius,
    directory_opt_in: optIn,
  };
}

document.getElementById('step2-back').addEventListener('click', () => showStep(1));

document.getElementById('step2-submit').addEventListener('click', async () => {
  const name = document.getElementById('step2-name').value.trim();
  const industry = document.getElementById('step2-industry').value;
  const website = document.getElementById('step2-website').value.trim();
  const directory = directoryPayloadFromStep2();

  if (!name) {
    showError('Business name is required.');
    return;
  }
  if (!directory.ok) {
    showError(directory.error);
    return;
  }

  const btn = document.getElementById('step2-submit');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  try {
    // Create workspace (or reuse if already created)
    if (!state.workspace_id) {
      const startBody = { business_name: name };
      if (directory.business_category) startBody.business_category = directory.business_category;
      if (directory.service_zip_codes) startBody.service_zip_codes = directory.service_zip_codes;
      if (directory.service_radius_miles != null) startBody.service_radius_miles = directory.service_radius_miles;
      startBody.directory_opt_in = !!directory.directory_opt_in;
      const ws = await api('POST', '/v1/onboarding/start', startBody);
      state.workspace_id = ws.id;
      state.slug = ws.slug;
      saveState();
    }

    // Save business info
    const body = { workspace_id: state.workspace_id };
    if (name) body.business_name = name;
    if (industry) body.industry = industry;
    if (website) body.website_url = website.startsWith('http') ? website : `https://${website}`;
    if (directory.business_category) body.business_category = directory.business_category;
    if (directory.service_zip_codes) body.service_zip_codes = directory.service_zip_codes;
    if (directory.service_radius_miles != null) body.service_radius_miles = directory.service_radius_miles;
    body.directory_opt_in = !!directory.directory_opt_in;

    await api('PATCH', '/v1/onboarding/business', body);
    state.business_name = name;
    state.industry = industry;
    state.website_url = body.website_url || '';
    state.business_category = directory.business_category;
    state.service_zip_codes = directory.service_zip_codes;
    state.service_radius_miles = directory.service_radius_miles == null ? '' : directory.service_radius_miles;
    state.directory_opt_in = !!directory.directory_opt_in;
    saveState();

    // If website provided AND extraction not yet done, trigger extraction
    if (state.website_url && !state.extracted) {
      btn.textContent = 'Reading your website…';
      document.getElementById('extract-status').hidden = false;
      document.getElementById('extract-spinner').hidden = false;

      try {
        const extractResult = await api('POST', `/v1/workspaces/${state.slug}/extract`, {
          website_url: state.website_url,
        });
        state.extracted = extractResult.extracted;
        saveState();
        renderExtraction(state.extracted);
        // Don't auto-advance — let user see what was extracted, click Continue again
        btn.disabled = false;
        btn.textContent = 'Looks good — continue →';
        return;
      } catch (e) {
        // Extraction failed — not fatal, continue without it
        document.getElementById('extract-status').hidden = true;
        console.warn('Extraction failed:', e);
      }
    }

    showStep(3);
  } catch (e) {
    showError(`Could not save business info: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = state.extracted ? 'Looks good — continue →' : 'Continue →';
  }
});

function renderExtraction(extracted) {
  document.getElementById('extract-spinner').hidden = true;
  const result = document.getElementById('extract-result');
  result.hidden = false;

  let html = '<div class="extract-card"><div class="extract-card-head">✓ Your AI now knows your business</div>';

  if (extracted.business_summary) {
    html += `<div class="extract-row"><span class="extract-label">Summary:</span> ${escapeHtml(extracted.business_summary)}</div>`;
  }

  const services = extracted.services || [];
  if (services.length > 0) {
    html += `<div class="extract-row"><span class="extract-label">Found ${services.length} service${services.length === 1 ? '' : 's'}:</span><ul class="extract-services">`;
    services.slice(0, 6).forEach(s => {
      html += `<li><strong>${escapeHtml(s.name || 'Untitled')}</strong>`;
      if (s.description) html += ` — ${escapeHtml(s.description)}`;
      html += '</li>';
    });
    html += '</ul></div>';
  }

  const contact = extracted.contact || {};
  if (contact.email || contact.phone) {
    html += `<div class="extract-row"><span class="extract-label">Contact:</span> `;
    if (contact.email) html += `${escapeHtml(contact.email)} `;
    if (contact.phone) html += `· ${escapeHtml(contact.phone)}`;
    html += `</div>`;
  }

  html += '</div>';
  result.innerHTML = html;
}

function escapeHtml(text) {
  if (text == null) return '';
  return String(text).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

/* ============================================================
 * STEP 3 — Calendar
 * ============================================================ */

document.getElementById('step3-back').addEventListener('click', () => showStep(2));

document.getElementById('cal-calendly').addEventListener('click', () => connectCalendar('calendly'));
document.getElementById('cal-google').addEventListener('click', () => connectCalendar('google'));
document.getElementById('cal-outlook').addEventListener('click', () => connectCalendar('outlook'));

async function disconnectCalendar() {
  if (!state.calendar_provider || !state.slug) return;
  const btn = document.getElementById('cal-change');
  if (btn) { btn.disabled = true; btn.textContent = 'Disconnecting…'; }
  try {
    await api('DELETE', `/v1/calendar/${state.slug}/${state.calendar_provider}`);
  } catch (e) {
    console.warn('Disconnect failed (proceeding anyway):', e);
  }
  state.calendar_provider = '';
  state.calendar_email = '';
  saveState();
  document.getElementById('cal-connected').hidden = true;
  document.getElementById('step3-continue').disabled = true;
  document.querySelectorAll('.cal-card').forEach(c => c.classList.remove('cal-card-picked'));
}

document.getElementById('cal-change').addEventListener('click', disconnectCalendar);

async function connectCalendar(provider) {
  if (!state.slug) {
    showError('Please complete step 2 (business details) before connecting a calendar.');
    return;
  }

  // Disconnect the existing provider first if switching
  if (state.calendar_provider && state.calendar_provider !== provider) {
    await disconnectCalendar();
  }

  // Update in-memory only — don't persist until OAuth actually completes.
  // Saving here would cause hydrateStep3 to auto-detect on the next visit.
  state.calendar_provider = provider;

  document.getElementById('cal-status').hidden = false;
  const providerLabel = { google: 'Google', calendly: 'Calendly', outlook: 'Outlook' }[provider] || provider;
  document.getElementById('cal-status-text').textContent = `Opening ${providerLabel} authorization…`;

  // Save state so we can resume after OAuth callback
  // The OAuth callback redirects to the API's success page, NOT back here.
  // So we open OAuth in a popup, and poll the calendar status endpoint to detect connection.
  // Open the popup during the click gesture, then fill it with a freshly minted ticket URL.
  const popup = (window.ReachAICalendarConnect && ReachAICalendarConnect.openOauthPopup)
    ? ReachAICalendarConnect.openOauthPopup()
    : window.open('about:blank', 'reachai_oauth', 'width=600,height=720');

  if (!popup) {
    showError('Please allow popups to authorize your calendar, then try again.');
    document.getElementById('cal-status').hidden = true;
    return;
  }

  let connectUrl = '';
  try {
    if (!window.ReachAICalendarConnect) throw new Error('Calendar connect helper failed to load.');
    connectUrl = await ReachAICalendarConnect.fetchConnectUrl({
      apiBase: API_BASE,
      provider,
      slug: state.slug,
      request: api,
    });
  } catch (e) {
    try { popup.close(); } catch (closeErr) {}
    showError(`Could not start calendar authorization: ${e.message}`);
    document.getElementById('cal-status').hidden = true;
    return;
  }

  if (!connectUrl) {
    try { popup.close(); } catch (closeErr) {}
    showError('Could not start calendar authorization. Please try again.');
    document.getElementById('cal-status').hidden = true;
    return;
  }

  ReachAICalendarConnect.navigateOauthPopup(popup, connectUrl);

  // Wait for popup to close, then check status once
  // (polling while open can false-positive on pre-existing connections)
  const waitInterval = setInterval(async () => {
    if (!popup.closed) return;
    clearInterval(waitInterval);
    try {
      const status = await api('GET', `/v1/calendar/status/${state.slug}`);
      const conn = (status.connections || []).find(c => c.provider === provider);
      if (conn) {
        markCalendarConnected(conn);
      } else {
        document.getElementById('cal-status').hidden = true;
      }
    } catch (e) {
      document.getElementById('cal-status').hidden = true;
    }
  }, 1000);
}

function markCalendarConnected(conn) {
  state.calendar_provider = conn.provider;
  state.calendar_email = conn.account_email || '';
  saveState();

  document.getElementById('cal-status').hidden = true;
  document.getElementById('cal-connected').hidden = false;
  const providerName = { google: 'Google Calendar', calendly: 'Calendly', outlook: 'Outlook' }[state.calendar_provider] || state.calendar_provider;
  document.getElementById('cal-connected-name').textContent = `${providerName} connected`;
  document.getElementById('cal-connected-detail').textContent = conn.account_email
    ? `as ${conn.account_email}`
    : 'authorized successfully';

  document.getElementById('step3-continue').disabled = false;

  // Highlight the picked card
  document.querySelectorAll('.cal-card').forEach(c => c.classList.remove('cal-card-picked'));
  const pickedCard = document.querySelector(`.cal-card[data-provider="${state.calendar_provider}"]`);
  if (pickedCard) pickedCard.classList.add('cal-card-picked');
}

document.getElementById('step3-continue').addEventListener('click', () => showStep(4));
document.getElementById('step5-new-workspace').addEventListener('click', () => { resetState(); showStep(1); });

// On step 3 load, restore calendar state only if user already chose a provider this session
async function hydrateStep3() {
  if (!state.slug || !state.calendar_provider) return;
  try {
    const status = await api('GET', `/v1/calendar/status/${state.slug}`);
    const conn = (status.connections || []).find(c => c.provider === state.calendar_provider);
    if (conn) markCalendarConnected(conn);
  } catch (e) {
    // Workspace not yet set up — that's fine
  }
}

/* ============================================================
 * STEP 4 — Assistant
 * ============================================================ */

function hydrateStep4() {
  document.getElementById('step4-name').value = state.assistant_name || 'Sarah';
  document.getElementById('step4-tone').value = state.tone || 'warm';
  document.getElementById('step4-greeting').value = state.greeting || "Hi! I'm Sarah. How can I help you today?";
  document.getElementById('step4-color').value = state.brand_color || '#175A74';
  document.getElementById('step4-color-text').value = state.brand_color || '#175A74';
  updatePreview();
}

function updatePreview() {
  const name = document.getElementById('step4-name').value || 'Sarah';
  const greeting = document.getElementById('step4-greeting').value || `Hi! I'm ${name}. How can I help you today?`;
  const color = document.getElementById('step4-color').value || '#175A74';

  document.getElementById('preview-assistant-name').textContent = name;
  document.getElementById('preview-greeting').textContent = greeting;
  document.getElementById('preview-head').style.background = color;
  document.querySelectorAll('.chat-mock-bot').forEach(el => {
    el.style.borderColor = color + '33';
  });
  document.querySelectorAll('.chat-mock-user').forEach(el => {
    el.style.background = color;
  });
}

['step4-name', 'step4-tone', 'step4-greeting', 'step4-color', 'step4-color-text'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('input', () => {
      // Sync color picker and text input
      if (id === 'step4-color') document.getElementById('step4-color-text').value = el.value;
      if (id === 'step4-color-text') {
        const v = el.value.trim();
        if (/^#[0-9A-Fa-f]{6}$/.test(v)) document.getElementById('step4-color').value = v;
      }
      updatePreview();
    });
  }
});

document.getElementById('step4-back').addEventListener('click', () => showStep(3));

document.getElementById('step4-submit').addEventListener('click', async () => {
  const btn = document.getElementById('step4-submit');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  state.assistant_name = document.getElementById('step4-name').value.trim() || 'Sarah';
  state.tone = document.getElementById('step4-tone').value;
  state.greeting = document.getElementById('step4-greeting').value.trim();
  state.brand_color = document.getElementById('step4-color').value;
  saveState();

  try {
    await api('PATCH', '/v1/onboarding/assistant', {
      workspace_id: state.workspace_id,
      assistant_name: state.assistant_name,
      greeting: state.greeting,
      tone: state.tone,
      brand_primary: state.brand_color,
    });

    // Try to complete onboarding — may fail if calendar not connected (shouldn't happen)
    try {
      await api('POST', '/v1/onboarding/complete', { workspace_id: state.workspace_id });
    } catch (e) {
      console.warn('Complete failed:', e);
    }

    showStep(5);
    hydrateStep5();
  } catch (e) {
    showError(`Could not save assistant settings: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Continue →';
  }
});

/* ============================================================
 * STEP 5 — Install
 * ============================================================ */

function hydrateStep5() {
  const embedCode = `<script src="${API_BASE}/v1/widget/${state.slug}.js" async><\/script>`;
  document.getElementById('embed-code').textContent = embedCode;
  document.getElementById('step5-dashboard').href = `provider.html?slug=${encodeURIComponent(state.slug)}`;
}

document.getElementById('embed-copy').addEventListener('click', async () => {
  const code = document.getElementById('embed-code').textContent;
  const btn = document.getElementById('embed-copy');
  try {
    await navigator.clipboard.writeText(code);
    btn.textContent = '✓ Copied!';
    setTimeout(() => { btn.textContent = 'Copy code'; }, 2000);
  } catch (e) {
    // Fallback for older browsers
    const ta = document.createElement('textarea');
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btn.textContent = '✓ Copied!';
    setTimeout(() => { btn.textContent = 'Copy code'; }, 2000);
  }
});

/* ============================================================
 * Initial render
 * ============================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Returning from magic link email
  if (window.location.hash.includes('session=')) {
    await handleMagicLinkReturn();
    hydrateStep2();
    hydrateStep4();
    if (state.step === 3) hydrateStep3();
    if (state.step === 5) hydrateStep5();
    return;
  }

  // 2. Direct navigation — check for an existing valid session before wiping state
  const savedToken = state.session_token;
  if (savedToken) {
    try {
      const workspaces = await api('GET', '/v1/workspaces/me');
      if (Array.isArray(workspaces) && workspaces.length > 0) {
        const completed = workspaces.find(w => w.onboarding_step === 'complete');
        const setupNew = new URLSearchParams(window.location.search).get('setup') === '1';
        if (completed && !setupNew) {
          // Setup already done — send straight to dashboard
          window.location.href = `provider.html?slug=${encodeURIComponent(completed.slug)}`;
          return;
        }
        // Mid-wizard — restore and resume at calendar step
        const inProgress = (setupNew && state.slug)
          ? (workspaces.find(w => w.slug === state.slug) || workspaces.find(w => w.onboarding_step !== 'complete') || workspaces[0])
          : workspaces[0];
        resetState();
        state.session_token = savedToken;
        state.workspace_id = inProgress.id;
        state.slug = inProgress.slug;
        state.business_name = inProgress.name || '';
        saveState();
        hydrateStep2();
        hydrateStep4();
        const resumeStep = inProgress.onboarding_step === 'complete' ? 2 : 3;
        showStep(resumeStep);
        if (resumeStep === 3) hydrateStep3();
        return;
      }
    } catch (e) {
      // Token expired or API error — fall through to fresh start
    }
  }

  // 3. No valid session — fresh start
  resetState();
  showStep(1);
  hydrateStep2();
  hydrateStep4();
});
