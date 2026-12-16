// North Bear Pulse — admin console (with first-run setup wizard)
let sites = [];
let setup = null;
let lastDiscovery = null;

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, type = 'ok', ms = 4500) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show ${type}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.className = '', ms);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) { location.href = '/login'; throw new Error('Not logged in'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function refreshSetup() {
  setup = await api('/api/setup-status');
  renderSetup();
}

// ─── Setup wizard / status panel ──────────────────────────────────

function stepState() {
  return {
    email: setup.smtp && setup.smtpVerified,
    google: setup.google && setup.googleApiOk,
    sites: setup.sitesTotal > 0 && setup.sitesGoogleConnected === setup.sitesTotal,
  };
}

function stepBadge(done, n) {
  return `<span class="step-badge ${done ? 'done' : ''}">${done ? '✓' : n}</span>`;
}

function emailFormFields(s) {
  return `
    <div class="form-grid">
      <div class="field"><label>Mail server</label><input name="smtp_host" value="${esc(s.smtp_host || 'smtp.hostinger.com')}"></div>
      <div class="field"><label>Port</label><input name="smtp_port" value="${esc(s.smtp_port || 465)}"></div>
      <div class="field"><label>Mailbox (user)</label><input name="smtp_user" value="${esc(s.smtp_user)}" placeholder="reports@northbearmedia.co.uk"></div>
      <div class="field"><label>Mailbox password ${s.smtp_pass_set ? '(saved — leave blank to keep)' : ''}</label><input name="smtp_pass" type="password" placeholder="${s.smtp_pass_set ? '••••••••••••' : ''}"></div>
      <div class="field"><label>Send copies to me (BCC)</label><input name="email_bcc" value="${esc(s.email_bcc || 'info@northbearmedia.co.uk')}"></div>
      <div class="field"><label>From name (optional)</label><input name="email_from" value="${esc(s.email_from)}" placeholder="North Bear Media Reports &lt;reports@…&gt;"></div>
    </div>`;
}

function alertsHtml() {
  // Things the owner must SEE, not hunt for: a database that reset (detached
  // volume) and any report that failed to send in the last week.
  let html = '';
  if (setup.freshDatabase) {
    html += `<div class="panel" style="border-color:var(--red);margin-bottom:12px">
      <strong style="color:var(--red)">⚠ Fresh database detected.</strong>
      <span class="hint">This server started with an empty database. On first setup that's normal — but if you had sites configured, the Railway data volume may have detached. Do not re-enter data until you've checked the volume is mounted; a recent backup is in the data volume's <code>backups/</code> folder.</span></div>`;
  }
  if (setup.secrets === 'locked') {
    html += `<div class="panel" style="border-color:var(--red);margin-bottom:12px">
      <strong style="color:var(--red)">⚠ Saved keys and passwords cannot be read.</strong>
      <span class="hint">The <code>PULSE_SECRET_KEY</code> variable in Railway is missing, or is not the one this database was encrypted with. Email, Google and the other connections will not work until it is put back. Nothing has been lost: set the right key and redeploy.</span></div>`;
  } else if (setup.secrets === 'off') {
    html += `<div class="panel" style="border-color:var(--amber, #d9a400);margin-bottom:12px">
      <strong>Saved keys and passwords are not encrypted yet.</strong>
      <span class="hint">Add a <code>PULSE_SECRET_KEY</code> variable in Railway (a random string of 32 or more characters, also kept in your password manager) and redeploy. Pulse encrypts everything already saved on the next start.</span></div>`;
  }
  if (setup.failedReports7d?.length) {
    html += `<div class="panel" style="border-color:var(--red);margin-bottom:12px">
      <strong style="color:var(--red)">⚠ ${setup.failedReports7d.length} report send(s) failed in the last 7 days.</strong>
      <div class="hint" style="margin-top:6px">${setup.failedReports7d.slice(0, 6).map(f => `${esc(f.client_name)} — ${esc(String(f.error || '').slice(0, 100))}`).join('<br>')}</div></div>`;
  }
  return html;
}

function renderSetup() {
  const panel = $('#setupPanel');
  panel.style.display = 'block';
  const st = stepState();
  const allDone = st.email && st.google && st.sites;

  if (allDone) {
    panel.innerHTML = alertsHtml() + `
      <div class="row" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <span class="chip ok">Email ✓</span>
        <span class="chip ok">Google ✓</span>
        <span class="chip ok">${setup.sitesGoogleConnected}/${setup.sitesTotal} sites connected</span>
        ${setup.sitesMissingEmail ? `<span class="chip warn">${setup.sitesMissingEmail} site(s) need a client email</span>` : ''}
        <span class="hint">Reports run automatically at 07:00 ${esc(setup.timezone)} on each schedule — coming to you as a preview until you press <strong>● Go Live</strong> on a site.</span>
      </div>`;
    return;
  }

  panel.innerHTML = alertsHtml() + `
    <h2>Set up North Bear Pulse</h2>
    <div class="hint" style="margin-bottom:16px">Three steps, copy &amp; paste, ~15 minutes total — then everything runs itself.</div>

    <!-- STEP 1: EMAIL -->
    <div class="wizard-step">
      <div class="wizard-head">${stepBadge(st.email, 1)}<strong>Email sending</strong>
        ${st.email ? '<span class="chip ok">working ✓</span>' : '<span class="chip warn">needed to send reports</span>'}</div>
      <div class="wizard-body">
        <p class="hint" style="margin-bottom:10px">Use any Hostinger mailbox — e.g. create <strong>reports@northbearmedia.co.uk</strong> in hPanel → Emails (2 min), then enter it here. "Save &amp; send test" emails you a real test so you know it works.</p>
        <form id="emailForm">${emailFormFields(setup.settings)}</form>
        <div style="margin-top:12px"><button class="btn primary" id="saveEmailBtn">Save &amp; send me a test email</button></div>
      </div>
    </div>

    <!-- STEP 2: GOOGLE -->
    <div class="wizard-step">
      <div class="wizard-head">${stepBadge(st.google, 2)}<strong>Connect Google (one time — covers every client)</strong>
        ${st.google ? '<span class="chip ok">connected ✓</span>' : setup.google ? '<span class="chip warn">key saved — APIs not reachable yet</span>' : ''}</div>
      <div class="wizard-body">
        ${setup.google ? '' : `
        <ol class="wizard-list">
          <li><a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Create a Google Cloud project</a> (call it <em>NBM Pulse</em> — free, no billing needed).</li>
          <li>Enable three APIs (click each link → press <em>Enable</em>):
            <a href="https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com" target="_blank" rel="noopener">Analytics Data</a> ·
            <a href="https://console.cloud.google.com/apis/library/analyticsadmin.googleapis.com" target="_blank" rel="noopener">Analytics Admin</a> ·
            <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank" rel="noopener">Search Console</a></li>
          <li><a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener">Create a service account</a> (name: <em>nbm-pulse</em>, no roles) → open it → <em>Keys → Add key → Create new key → JSON</em>. A file downloads.</li>
          <li>Open that file in a text editor (or Notepad), copy everything, and paste it below:</li>
        </ol>
        <div class="field"><textarea id="saJson" rows="4" placeholder='{ "type": "service_account", "project_id": … }'></textarea></div>
        <div style="margin-top:10px"><button class="btn primary" id="saveGoogleBtn">Connect Google</button></div>`}
        ${setup.googleServiceAccountEmail ? `
        <div class="grant-box">
          <div><strong>Your robot's email</strong> — give it read access to each client's data (one-time, ~30 seconds each):</div>
          <div class="chip" id="copySaEmail" style="cursor:pointer;margin:8px 0" title="Click to copy">${esc(setup.googleServiceAccountEmail)} ⧉</div>
          <ul class="wizard-list">
            <li><strong>GA4:</strong> <a href="https://analytics.google.com/" target="_blank" rel="noopener">analytics.google.com</a> → Admin → <em>Account</em> access management → + Add user → paste → role <em>Viewer</em>. Adding it at <em>account</em> level covers every property in that account at once.</li>
            <li><strong>Search Console:</strong> <a href="https://search.google.com/search-console" target="_blank" rel="noopener">search console</a> → each property → Settings → Users → Add user → paste → <em>Full</em>.</li>
          </ul>
          <button class="btn" id="scanGoogleBtn">Scan my Google account</button>
          <span class="hint" id="scanResult"></span>
        </div>` : ''}
      </div>
    </div>

    <!-- STEP 3: SITES -->
    <div class="wizard-step">
      <div class="wizard-head">${stepBadge(st.sites, 3)}<strong>Wire up the websites</strong>
        <span class="chip ${st.sites ? 'ok' : ''}">${setup.sitesGoogleConnected}/${setup.sitesTotal} connected</span></div>
      <div class="wizard-body">
        <p class="hint" style="margin-bottom:10px">Once Google is connected, this fills in every site's Analytics &amp; Search Console automatically (and checks each website for installed tags). Re-run it any time.</p>
        <button class="btn primary" id="autoConnectAllBtn">⚡ Auto-connect all sites</button>
        <button class="btn" id="hostingerImportBtn">⬇ Import websites from Hostinger</button>
        ${setup.settings.fathom_token_set ? '<button class="btn" id="fathomMatchBtn">🔗 Connect Fathom to sites</button>' : ''}
        <div id="importBlock" style="margin-top:14px"></div>
      </div>
    </div>

    <p class="hint" style="margin-top:10px"><strong>Optional extra:</strong> Microsoft Clarity (heatmaps &amp; frustration signals) — for each site, grab an API token from <a href="https://clarity.microsoft.com" target="_blank" rel="noopener">clarity.microsoft.com</a> → project → Settings → Data Export, and paste it in the site's <em>Edit</em> form. Auto-connect finds the project ID by itself if Clarity is installed on the site.</p>
  `;

  // step 1 events
  $('#saveEmailBtn')?.addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'Saving…';
    try {
      const body = Object.fromEntries(new FormData($('#emailForm')).entries());
      body.smtp_secure = String(Number(body.smtp_port) === 465);
      await api('/api/settings', { method: 'PUT', body });
      e.target.textContent = 'Sending test…';
      const r = await api('/api/test-smtp', { method: 'POST', body: { to: body.email_bcc || body.smtp_user } });
      if (r.ok) toast(`Test email sent to ${r.sentTo} — check the inbox ✓`, 'ok', 7000);
      else toast(`Saved, but sending failed: ${r.error}`, 'err', 9000);
      await refreshSetup();
    } catch (err) { toast(err.message, 'err', 7000); }
    finally { e.target.disabled = false; e.target.textContent = 'Save & send me a test email'; }
  });

  // step 2 events
  $('#saveGoogleBtn')?.addEventListener('click', async (e) => {
    const json = $('#saJson').value.trim();
    if (!json) return toast('Paste the JSON key file contents first', 'err');
    e.target.disabled = true; e.target.textContent = 'Connecting…';
    try {
      const r = await api('/api/google/credentials', { method: 'POST', body: { json } });
      if (r.apiOk) toast(`Google connected ✓ — found ${r.propertiesFound} Analytics properties and ${r.gscSitesFound} Search Console sites`, 'ok', 8000);
      else toast(`Key saved (${r.clientEmail}). ${r.apiError || 'Now grant it access, then scan.'}`, 'err', 12000);
      await refreshSetup();
    } catch (err) { toast(err.message, 'err', 9000); e.target.disabled = false; e.target.textContent = 'Connect Google'; }
  });
  $('#copySaEmail')?.addEventListener('click', () => {
    navigator.clipboard.writeText(setup.googleServiceAccountEmail)
      .then(() => toast('Robot email copied — paste it into GA4 and Search Console user management'));
  });
  $('#scanGoogleBtn')?.addEventListener('click', () => scanGoogle());

  // step 3 events
  $('#autoConnectAllBtn')?.addEventListener('click', autoConnectAll);
  $('#hostingerImportBtn')?.addEventListener('click', hostingerImport);
  $('#fathomMatchBtn')?.addEventListener('click', fathomMatch);
  if (lastDiscovery) renderImportBlock();
}

async function scanGoogle() {
  const btn = $('#scanGoogleBtn'), out = $('#scanResult');
  if (btn) { btn.disabled = true; btn.textContent = 'Scanning…'; }
  try {
    lastDiscovery = await api('/api/google/discover?refresh=1');
    const nP = lastDiscovery.properties.length, nG = lastDiscovery.gscSites.length;
    const errs = Object.values(lastDiscovery.errors || {});
    if (out) out.textContent = ` Found ${nP} Analytics properties and ${nG} Search Console sites.${errs.length ? ' ⚠ ' + errs.join(' ') : ''}`;
    await refreshSetup();
    renderImportBlock();
    if (nP || nG) toast(`Scan complete — ${nP} Analytics properties, ${nG} Search Console sites visible`, 'ok', 7000);
    else toast(errs[0] || 'Nothing visible yet — grant the robot email access first, then re-scan', 'err', 10000);
  } catch (err) { toast(err.message, 'err', 9000); }
  if (btn) { btn.disabled = false; btn.textContent = 'Scan my Google account'; }
}

function renderImportBlock() {
  const block = $('#importBlock');
  if (!block || !lastDiscovery) return;
  const unlinked = lastDiscovery.properties.filter(p => !p.linked);
  if (!unlinked.length) { block.innerHTML = ''; return; }
  block.innerHTML = `
    <div class="grant-box">
      <strong>Found in your Google account but not in Pulse yet</strong>
      <div class="hint" style="margin:4px 0 10px">Tick the ones that are client websites and import them — Analytics &amp; Search Console come pre-wired. You just add each client's email afterwards.</div>
      ${unlinked.map(p => `
        <label class="import-row"><input type="checkbox" value="${esc(p.propertyId)}" checked>
          <strong>${esc(p.displayName)}</strong>
          <span class="hint">${esc(p.streams[0]?.defaultUri || 'no website address set in GA4')} · ${esc(p.accountName)}</span>
        </label>`).join('')}
      <button class="btn primary" id="importBtn" style="margin-top:10px">Import selected as new sites</button>
    </div>`;
  $('#importBtn').onclick = async (e) => {
    const ids = [...block.querySelectorAll('input:checked')].map(i => i.value);
    if (!ids.length) return toast('Nothing ticked', 'err');
    e.target.disabled = true;
    try {
      const r = await api('/api/google/import-sites', { method: 'POST', body: { propertyIds: ids } });
      toast(`Imported ${r.created.length} site(s) — add each client's email when you're ready to start their reports`, 'ok', 8000);
      lastDiscovery = null;
      await Promise.all([loadSites(), refreshSetup()]);
    } catch (err) { toast(err.message, 'err', 8000); e.target.disabled = false; }
  };
}

async function autoConnectAll(e) {
  const btn = e?.target || $('#autoConnectAllBtn');
  btn.disabled = true;
  let filledCount = 0;
  const notes = [];
  for (const site of sites.filter(s => s.active)) {
    btn.textContent = `Connecting ${site.client_name}…`;
    try {
      const r = await api(`/api/sites/${site.id}/autoconnect`, { method: 'POST' });
      filledCount += Object.keys(r.filled).length;
      r.notes.forEach(n => notes.push(`${site.client_name}: ${n}`));
    } catch (err) { notes.push(`${site.client_name}: ${err.message}`); }
  }
  btn.disabled = false; btn.textContent = '⚡ Auto-connect all sites';
  await Promise.all([loadSites(), refreshSetup()]);
  if (notes.length) showNotesModal('Auto-connect results', `${filledCount} connection(s) filled in automatically.`, notes);
  else toast(`Done — ${filledCount} connection(s) filled in, everything wired up ✓`, 'ok', 7000);
}

async function hostingerImport(e) {
  const btn = e.target;
  btn.disabled = true; btn.textContent = 'Fetching your websites…';
  let data;
  try { data = await api('/api/hostinger/websites'); }
  catch (err) {
    toast(err.message, 'err', 9000);
    btn.disabled = false; btn.textContent = '⬇ Import websites from Hostinger';
    return;
  }
  btn.disabled = false; btn.textContent = '⬇ Import websites from Hostinger';
  const fresh = data.websites.filter(w => !w.alreadyInPulse);
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop"><div class="modal">
    <h3>Websites on your Hostinger account</h3>
    ${fresh.length ? `
      <p class="hint" style="margin-bottom:10px">Tick the client websites to bring into Pulse. Each is set to monthly reports —
      nothing sends until you add that client's email address.</p>
      ${fresh.map(w => `
        <label class="import-row"><input type="checkbox" value="${esc(w.domain)}" checked>
          <strong>${esc(w.domain)}</strong></label>`).join('')}
      <div class="modal-actions">
        <button class="btn" id="cancelBtn">Cancel</button>
        <button class="btn primary" id="hostingerImportConfirm">Import &amp; auto-connect selected</button>
      </div>` : `
      <p class="hint">All ${data.websites.length} Hostinger website(s) are already in Pulse ✓</p>
      <div class="modal-actions"><button class="btn" id="cancelBtn">Close</button></div>`}
  </div></div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
  $('#hostingerImportConfirm')?.addEventListener('click', async (ev) => {
    const domains = [...document.querySelectorAll('#modalRoot input:checked')].map(i => i.value);
    if (!domains.length) return toast('Nothing ticked', 'err');
    ev.target.disabled = true; ev.target.textContent = 'Importing & connecting…';
    try {
      const r = await api('/api/hostinger/import-sites', { method: 'POST', body: { domains } });
      closeModal();
      const lines = r.results.map(x => `${x.domain}: ${x.filled.length ? 'connected ' + x.filled.join(', ') : x.notes[0] || 'imported'}`);
      showNotesModal('Hostinger import complete', `${r.created} site(s) imported.`, lines);
      await Promise.all([loadSites(), refreshSetup()]);
    } catch (err) { toast(err.message, 'err', 9000); ev.target.disabled = false; ev.target.textContent = 'Import & auto-connect selected'; }
  });
}

async function fathomMatch(e) {
  const btn = e.target; btn.disabled = true; btn.textContent = 'Matching Fathom sites…';
  try {
    const r = await api('/api/fathom/match', { method: 'POST' });
    const lines = r.matched.map(m => `${m.site} → ${m.fathom}${m.already ? ' (already linked)' : ' ✓'}`)
      .concat(r.unmatched.map(u => `${u} — no Fathom site found (link manually in Edit)`));
    showNotesModal('Fathom connected', `${r.fathomSitesFound} Fathom site(s) found · ${r.matched.length} linked.`, lines);
    await Promise.all([loadSites(), refreshSetup()]);
  } catch (err) { toast(err.message, 'err', 9000); }
  btn.disabled = false; btn.textContent = '🔗 Connect Fathom to sites';
}

function showNotesModal(title, summary, notes) {
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop"><div class="modal">
    <h3>${esc(title)}</h3>
    <p style="margin-bottom:12px">${esc(summary)}</p>
    <ul class="wizard-list">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="modal-actions"><button class="btn primary" id="cancelBtn">OK</button></div>
  </div></div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
}

// ─── Settings modal (after first setup) ──────────────────────────
function showSettingsModal() {
  const s = setup.settings;
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop"><div class="modal">
    <h3>Settings</h3>
    <form id="settingsForm">
      ${emailFormFields(s)}
      <div class="form-grid" style="margin-top:14px">
        <div class="field full"><label>Report delivery</label>
          <div class="help">Delivery is now controlled <strong>per site</strong>: each one is in <em>preview</em> (reports come to you only) until you press <strong>● Go Live to client</strong> on that site's card. There's no single switch that releases everyone at once — you decide site by site, and you're always BCC'd on live reports.</div></div>
        <div class="field full"><label>Cookie consent banner (GDPR)</label>
          <select name="consent_banner">
            <option value="false" ${s.consent_banner ? '' : 'selected'}>Off — tags load for every visitor (current risk accepted)</option>
            <option value="true" ${s.consent_banner ? 'selected' : ''}>On — visitors see an Accept/No thanks bar; tags only load after Accept</option>
          </select>
          <div class="help">Turning this on rolls a North Bear-styled consent banner out to every <strong>file-hosted</strong> site automatically (within the hour, no re-publishing needed). Builder sites (Horizons) need the banner snippet pasted once — it's in each site's <em>Tracking code</em> window. Turning it off rolls the banner back off file-hosted sites the same way.</div></div>
        <div class="field full"><label>Setup mode (Google)</label>
          <select name="setup_mode">
            <option value="false" ${s.setup_mode_until ? '' : 'selected'}>Off. Pulse only reads from Google</option>
            <option value="true" ${s.setup_mode_until ? 'selected' : ''}>On${s.setup_mode_until ? ` until ${esc(new Date(s.setup_mode_until).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}` : ' for 24 hours'}. Pulse may create Analytics properties and register Search Console sites</option>
          </select>
          <div class="help">Leave this off. Switch it on only when adding a new site that needs its Analytics property or Search Console set up, and it switches itself off after a day. The wider Google scopes must also be allowed in Workspace admin for the setup to work.</div></div>
        <div class="field full"><label>App address (used in email links)</label>
          <input name="app_url" value="${esc(s.app_url)}" placeholder="${esc(location.origin)}"></div>
        <div class="field full"><label>Search Console reader (optional)</label>
          <input name="gsc_reader_email" value="${esc(s.gsc_reader_email)}" placeholder="you@yourdomain.co.uk">
          <div class="help">Your own Google email. With domain-wide delegation authorised in Google Workspace admin
          (incl. the <strong>webmasters.readonly</strong> scope), rankings are read as you — read-only, and no
          per-site grants are ever needed.</div></div>
        <div class="field full"><label>Hostinger API token ${s.hostinger_token_set ? '(saved — leave blank to keep)' : ''}</label>
          <input name="hostinger_api_token" type="password" placeholder="${s.hostinger_token_set ? '••••••••••••' : 'hPanel → Account → API → New token'}">
          <div class="help">Lets Pulse list every website on your Hostinger account and import them in one click.</div></div>
        <div class="field full"><label>Fathom API key ${s.fathom_token_set ? '(saved — leave blank to keep)' : ''}</label>
          <input name="fathom_api_token" type="password" placeholder="${s.fathom_token_set ? '••••••••••••' : 'Fathom → Settings → API → Create key'}">
          <div class="help">Real, bot-filtered visitor data with history — becomes the primary source for reports.
          After saving, use <strong>Connect Fathom</strong> in the setup panel to match it to your sites.</div></div>
        <div class="field full"><label>AI insights — Anthropic API key ${s.anthropic_key_set ? '(saved — leave blank to keep)' : ''}</label>
          <input name="anthropic_api_key" type="password" placeholder="${s.anthropic_key_set ? '••••••••••••' : 'console.anthropic.com → API keys'}">
          <div class="help">Writes the plain-English "what this means & what to do next" section of each report.
          ${s.anthropic_key_set ? 'Active ✓' : 'Without it, reports use a strong built-in insights section instead.'}</div></div>
        <div class="field full"><label>Site health: Google PageSpeed API key ${s.pagespeed_key_set ? '(saved, leave blank to keep)' : ''}</label>
          <input name="pagespeed_api_key" type="password" placeholder="${s.pagespeed_key_set ? '••••••••••••' : 'Google Cloud console, APIs and services, Credentials, Create API key'}">
          <div class="help">Lets Pulse run Google's speed and SEO test on every site for the Site health scores. Free.
          ${s.pagespeed_key_set ? 'Active ✓' : 'Without it Google refuses the test and the Site health section stays empty.'}</div></div>
        <div class="field full"><label>Rank check: Bright Data API key ${s.rank_key_set ? '(saved, leave blank to keep)' : ''}</label>
          <input name="brightdata_api_key" type="password" autocomplete="off" placeholder="${s.rank_key_set ? '••••••••••••' : 'brightdata.com, Account settings, Users and API keys'}">
          <div class="help">Looks up where each key search really ranks on Google UK, down to 100th, once a day, for sites on the weekly rankings report. The answers are on each site's Google watch page. Free at this volume, and Pulse never spends more than 60 Bright Data credits a day.
          ${s.rank_key_set ? 'Active ✓ <button class="btn small" type="button" id="rankNowBtn" style="margin-left:8px">Check ranks now</button> <button class="btn small danger" type="button" id="rankOffBtn" title="Forget the saved key. No more ranks are looked up until a key is saved again.">Remove key</button>' : 'Without it the Google watch page shows Search Console positions only.'}</div></div>
        <div class="field full"><label>Replace Google service account key (optional)</label>
          <textarea name="google_json" rows="3" placeholder='Paste new key JSON only if you need to replace it${setup.googleServiceAccountEmail ? ' — current: ' + esc(setup.googleServiceAccountEmail) : ''}'></textarea></div>
      </div>
    </form>
    <div class="modal-actions">
      <button class="btn left" id="testEmailBtn2">Send test email</button>
      <button class="btn" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="saveSettingsBtn">Save</button>
    </div>
  </div></div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = e => { if (e.target.id === 'backdrop') closeModal(); };
  $('#testEmailBtn2').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('/api/test-smtp', { method: 'POST', body: {} });
      toast(r.ok ? `Test email sent to ${r.sentTo} ✓` : `Failed: ${r.error}`, r.ok ? 'ok' : 'err', 8000);
    } catch (err) { toast(err.message, 'err'); }
    e.target.disabled = false;
  };
  if ($('#rankNowBtn')) $('#rankNowBtn').onclick = async (e) => {
    e.target.disabled = true;
    try {
      await api('/api/rank-check/run', { method: 'POST', body: {} });
      toast('Rank check started. The answers will be on the Google watch page in a few minutes.', 'ok', 8000);
    } catch (err) { toast(err.message, 'err', 8000); }
    e.target.disabled = false;
  };
  if ($('#rankOffBtn')) $('#rankOffBtn').onclick = async () => {
    if (!confirm('Remove the Bright Data key? No more ranks will be looked up until a key is saved again. The ranks already found stay on the page.')) return;
    try {
      const r = await api('/api/rank-check/key', { method: 'DELETE' });
      toast(r.settings && r.settings.rank_key_set ? 'The key could not be removed. Tell whoever looks after Pulse.' : 'Key removed. The rank check is off.', r.settings && r.settings.rank_key_set ? 'err' : 'ok', 8000);
      closeModal();
      await refreshSetup();
    } catch (err) { toast(err.message, 'err', 8000); }
  };
  $('#saveSettingsBtn').onclick = async () => {
    const body = Object.fromEntries(new FormData($('#settingsForm')).entries());
    body.smtp_secure = String(Number(body.smtp_port) === 465);
    const googleJson = body.google_json?.trim();
    delete body.google_json;
    try {
      await api('/api/settings', { method: 'PUT', body });
      if (googleJson) {
        const r = await api('/api/google/credentials', { method: 'POST', body: { json: googleJson } });
        toast(r.apiOk ? 'Settings saved, Google key replaced ✓' : `Saved. Google: ${r.apiError || 'grant access then scan'}`, r.apiOk ? 'ok' : 'err', 8000);
      } else toast('Settings saved');
      closeModal();
      await refreshSetup();
    } catch (err) { toast(err.message, 'err', 8000); }
  };
}

// ─── Sites ────────────────────────────────────────────────────────
const FREQ_LABEL = { weekly: 'Weekly (Wednesdays)', monthly: 'Monthly (3rd)', quarterly: 'Quarterly', none: 'No schedule yet' };

function sourceChip(label, configured) {
  return `<span class="chip ${configured ? 'ok' : ''}">${label}${configured ? ' ✓' : ' —'}</span>`;
}

function renderSites() {
  $('#loading').style.display = 'none';
  $('#siteCount').textContent = `${sites.length} site${sites.length === 1 ? '' : 's'}`;
  const grid = $('#sitesGrid');
  if (!sites.length) {
    grid.innerHTML = `<div class="panel" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">
      No client sites yet. Click <strong>+ Add client site</strong>, or connect Google above and import them in one go.</div>`;
    return;
  }
  grid.innerHTML = sites.map(s => `
    <div class="site-card ${s.active ? '' : 'inactive'}" data-id="${s.id}">
      <div>
        <div class="name">${esc(s.client_name)} ${s.active ? '' : '<span class="chip warn">paused</span>'}
          ${s.delivery_live
            ? '<span class="chip ok" title="Reports are being sent to this client">● LIVE → client</span>'
            : '<span class="chip" title="Reports come to you only until you set this site Live">preview (you only)</span>'}</div>
        ${s.domain ? `<a class="domain" href="https://${esc(s.domain)}" target="_blank" rel="noopener">${esc(s.domain)}</a>` : '<span class="meta">no domain set</span>'}
      </div>
      <div class="row">
        ${s.fathom_site_id ? sourceChip('Fathom', true) : sourceChip('Analytics', !!s.ga4_property_id)}
        ${sourceChip('Search', !!s.gsc_site_url)}
        ${sourceChip('Clarity', !!s.has_clarity_token)}
        ${!s.contact_emails ? '<span class="chip warn">no client email</span>' : ''}
      </div>
      <div class="meta">
        ${esc(FREQ_LABEL[s.report_frequency] || s.report_frequency)}${s.next_report_at && s.report_frequency !== 'none' ? ` · next: ${esc(s.next_report_at)}` : ''}<br>
        ${s.lastReport
          ? `Last report: ${esc(s.lastReport.created_at.slice(0, 16))} ${s.lastReport.held ? '<span style="color:var(--amber)">⏸ held for you, see History</span>' : s.lastReport.status === 'sent' ? '<span style="color:var(--green-light)">✓ sent</span>' : '<span style="color:var(--red)">✗ failed</span>'}`
          : 'No reports sent yet'}
      </div>
      <div class="actions">
        ${s.delivery_live
          ? '<button class="btn small" data-act="delivery" data-live="0" title="Stop sending to the client; reports come to you again">■ Set to preview</button>'
          : `<button class="btn small primary" data-act="delivery" data-live="1" ${s.contact_emails ? '' : 'disabled title="Add a client email first"'}>● Go Live to client</button>`}
        ${(!s.ga4_property_id || !s.gsc_site_url) ? '<button class="btn small primary" data-act="autoconnect">⚡ Auto-connect</button>' : ''}
        <button class="btn small" data-act="copy-link">Copy dashboard link</button>
        <button class="btn small" data-act="rotate-link">New link</button>
        <a class="btn small" href="/r/${esc(s.dashboard_token)}" target="_blank" rel="noopener">Open dashboard</a>
        ${s.gsc_site_url && /[^\s,;]/.test(s.target_keywords || '') ? `<a class="btn small" href="/watch/${s.id}" target="_blank" rel="noopener" title="Is this site moving the right way on Google? Live from Search Console, for you only.">Google watch</a>` : ''}
        <a class="btn small" href="/api/sites/${s.id}/preview.pdf" target="_blank" rel="noopener">Preview PDF</a>
        <button class="btn small" data-act="send">Send report now</button>
        <button class="btn small" data-act="test">Test connections</button>
        <button class="btn small" data-act="snippet">Tracking code</button>
        <button class="btn small" data-act="work" title="Log work you did for this client. It shows in their report beside the results.">Work log</button>
        <button class="btn small" data-act="history">History</button>
        <button class="btn small" data-act="edit">Edit</button>
      </div>
    </div>
  `).join('');
}

$('#sitesGrid').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = e.target.closest('.site-card');
  const site = sites.find(s => s.id === Number(card.dataset.id));
  const act = btn.dataset.act;

  if (act === 'delivery') {
    const goLive = btn.dataset.live === '1';
    if (goLive) {
      if (!confirm(`Go LIVE for ${site.client_name}?\n\nFrom now on their reports will be emailed to:\n${site.contact_emails}\n(You stay BCC'd.)\n\nUntil now these came only to you. Continue?`)) return;
    } else {
      if (!confirm(`Set ${site.client_name} back to preview?\n\nReports will stop going to the client and come to you only.`)) return;
    }
    btn.disabled = true; btn.textContent = goLive ? 'Going live…' : 'Updating…';
    try {
      await api(`/api/sites/${site.id}/delivery`, { method: 'POST', body: { live: goLive } });
      toast(goLive ? `${site.client_name} is LIVE — reports now go to the client (you're BCC'd)` : `${site.client_name} set back to preview — reports come to you only`, 'ok', 8000);
      await loadSites();
    } catch (err) { toast(err.message, 'err', 8000); await loadSites(); }
  } else if (act === 'copy-link') {
    await navigator.clipboard.writeText(site.dashboardUrl);
    toast('Dashboard link copied — safe to send to the client');
  } else if (act === 'rotate-link') {
    if (!confirm(`Generate a new dashboard link for ${site.client_name}? The current link will stop working immediately — use this if the old link was shared outside the client's team.`)) return;
    try {
      await api(`/api/sites/${site.id}/rotate-token`, { method: 'POST' });
      toast('New dashboard link generated — the old one no longer works. Copy the new link to share it.', 'ok', 8000);
      await loadSites();
    } catch (err) { toast(err.message, 'err', 8000); }
  } else if (act === 'autoconnect') {
    btn.disabled = true; btn.textContent = 'Connecting…';
    try {
      const r = await api(`/api/sites/${site.id}/autoconnect`, { method: 'POST' });
      const got = Object.keys(r.filled);
      if (got.length) toast(`Connected: ${got.join(', ')} ✓`, 'ok', 7000);
      if (r.notes.length) showNotesModal(`Auto-connect — ${site.client_name}`, got.length ? `Filled in: ${got.join(', ')}` : 'Nothing new could be filled in automatically yet.', r.notes);
      await Promise.all([loadSites(), refreshSetup()]);
    } catch (err) { toast(err.message, 'err', 8000); }
  } else if (act === 'send') {
    if (!confirm(`Email a report to ${site.contact_emails || '(no email set!)'} now?`)) return;
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await api(`/api/sites/${site.id}/send-report`, { method: 'POST' });
      if (r.ok) toast(`Report sent to ${r.sentTo.join(', ')}${r.warnings?.length ? ` (warnings: ${r.warnings.length})` : ''}${r.check?.holds?.length ? `. Sense check flagged: ${r.check.holds[0]}` : ''}`, r.check?.holds?.length ? 'err' : 'ok', r.check?.holds?.length ? 12000 : undefined);
      else toast(`Failed: ${r.error}`, 'err', 8000);
      await loadSites();
    } catch (err) { toast(err.message, 'err', 8000); }
    btn.disabled = false; btn.textContent = 'Send report now';
  } else if (act === 'test') {
    btn.disabled = true; btn.textContent = 'Testing…';
    try {
      const r = await api(`/api/sites/${site.id}/test-connections`, { method: 'POST' });
      const fmt = (name, c) => `${name}: ${c.status === 'ok' ? '✓ working' : c.status === 'not-configured' ? 'not set up' : '✗ ' + c.error}`;
      showNotesModal(`Connections — ${site.client_name}`, '', [fmt('Fathom Analytics', r.fathom), fmt('Google Analytics', r.ga4), fmt('Search Console', r.gsc), fmt('Microsoft Clarity', r.clarity)]);
    } catch (err) { toast(err.message, 'err'); }
    btn.disabled = false; btn.textContent = 'Test connections';
  } else if (act === 'snippet') {
    showSnippetModal(site);
  } else if (act === 'work') {
    showWorkModal(site);
  } else if (act === 'history') {
    showHistoryModal(site);
  } else if (act === 'edit') {
    showSiteModal(site);
  }
});

// ─── Site form modal ──────────────────────────────────────────────
function showSiteModal(site = null) {
  const isNew = !site;
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop">
    <div class="modal">
      <h3>${isNew ? 'Add client site' : 'Edit ' + esc(site.client_name)}</h3>
      <form id="siteForm" class="form-grid">
        <div class="field"><label>Client / business name *</label>
          <input name="client_name" required value="${esc(site?.client_name)}" placeholder="e.g. RMS Fire Protection"></div>
        <div class="field"><label>Website domain</label>
          <input name="domain" value="${esc(site?.domain)}" placeholder="e.g. rmsfire.co.uk"></div>
        <div class="field"><label>Contact name</label>
          <input name="contact_name" value="${esc(site?.contact_name)}" placeholder="e.g. Sarah"></div>
        <div class="field"><label>Report email(s)</label>
          <input name="contact_emails" value="${esc(site?.contact_emails)}" placeholder="client@email.com, second@email.com">
          <div class="help">Separate multiple addresses with commas</div></div>
        <div class="field"><label>Report frequency</label>
          <select name="report_frequency">
            ${['weekly', 'monthly', 'quarterly', 'none'].map(f => `<option value="${f}" ${site?.report_frequency === f ? 'selected' : (!site && f === 'monthly' ? 'selected' : '')}>${FREQ_LABEL[f]}</option>`).join('')}
          </select></div>
        <div class="field"><label>Status</label>
          <select name="active"><option value="1" ${site?.active !== 0 ? 'selected' : ''}>Active</option><option value="0" ${site?.active === 0 ? 'selected' : ''}>Paused</option></select></div>
        <div class="field"><label>Client delivery</label>
          <select name="delivery_live"><option value="0" ${site?.delivery_live ? '' : 'selected'}>Preview — reports come to me only</option><option value="1" ${site?.delivery_live ? 'selected' : ''}>LIVE — reports go to the client</option></select>
          <div class="help">You can also flip this from the site card with the <strong>Go Live</strong> button. Nothing reaches a client until this is set to LIVE.</div></div>

        <div class="field full"><label>Target keywords (their ideal Google searches)</label>
          <input name="target_keywords" value="${esc(site?.target_keywords)}" placeholder="e.g. care home derby, respite care ripley, dementia care">
          <div class="help">Comma-separated. Reports & dashboard show where they rank for each — including "not appearing yet".</div></div>
        <div class="full" style="font-size:11px;color:var(--text-muted);margin-top:-8px">A name stands for every search containing those words. Put one in [square brackets] to count that exact search only, for example [man tge]. Up to 15.</div>

        <div class="field full"><label>What we did this week (weekly rankings report)</label>
          <textarea name="weekly_notes" rows="5" placeholder="One item per line, e.g. New page for MAN TGE vans, linked from the top menu.">${esc(site?.weekly_notes)}</textarea>
          <div class="help">Only used when the frequency is Weekly and target keywords are set: the report is then the one-page Google rankings sheet, and these lines are printed on it as you wrote them. Update them each week. If they are the same as last week's, the report is held for you to check.</div></div>
        <div class="field"><label>Enquiry counting began (weekly rankings report)</label>
          <input type="date" name="enquiry_since" value="${esc(site?.enquiry_since)}">
          <div class="help">The day the enquiry events (form sent, phone tap, email tap) went live on the site. The report's "Counted from" uses it. Leave blank and it goes by the first enquiry recorded.</div></div>

        <div class="full" style="border-top:1px solid var(--border);padding-top:14px;margin-top:4px">
          <strong style="font-size:13px">Data sources</strong>
          <div class="help" style="margin-top:2px">Tip: save with just the domain, then hit <strong>⚡ Auto-connect</strong> on the site card — it fills these in for you.</div>
        </div>
        <div class="field"><label>GA4 property ID</label>
          <input name="ga4_property_id" value="${esc(site?.ga4_property_id)}" placeholder="auto-connect fills this">
          <div class="help">GA4 → Admin → Property details (numbers only)</div></div>
        <div class="field"><label>GA4 measurement ID</label>
          <input name="ga4_measurement_id" value="${esc(site?.ga4_measurement_id)}" placeholder="auto-connect fills this">
          <div class="help">The G-XXXX one, used for the tracking code</div></div>
        <div class="field"><label>Search Console property</label>
          <input name="gsc_site_url" value="${esc(site?.gsc_site_url)}" placeholder="auto-connect fills this">
          <div class="help">"sc-domain:example.co.uk" or "https://example.co.uk/"</div></div>
        <div class="field"><label>Fathom site ID</label>
          <input name="fathom_site_id" value="${esc(site?.fathom_site_id)}" placeholder="Connect Fathom fills this">
          <div class="help">Primary data source when set. Use “Connect Fathom” to fill automatically.</div></div>
        <div class="field"><label>Clarity project ID</label>
          <input name="clarity_project_id" value="${esc(site?.clarity_project_id)}" placeholder="auto-connect detects this">
          <div class="help">From the Clarity project URL</div></div>
        <div class="field full"><label>Clarity API token ${site?.has_clarity_token ? '(already saved — leave blank to keep)' : ''}</label>
          <input name="clarity_api_token" placeholder="${site?.has_clarity_token ? '••••••••••••' : 'Clarity → Settings → Data Export → Generate token'}">
          <div class="help">The one thing that can't be auto-fetched — Clarity → project → Settings → Data Export → Generate new API token</div></div>
        <div class="field full"><label>About this business</label>
          <textarea name="notes" rows="2" placeholder="e.g. MAN commercial vehicle dealership — sales, leasing, servicing and Ford van conversions, north of England">${esc(site?.notes)}</textarea>
          <div class="help">One or two lines on what they do and who they serve. The report writer uses this to make its recommendations specific to the business.</div></div>
      </form>
      <div class="modal-actions">
        ${isNew ? '' : '<button class="btn danger left" id="deleteBtn">Delete site</button>'}
        <button class="btn" id="cancelBtn">Cancel</button>
        <button class="btn primary" id="saveBtn">${isNew ? 'Add site' : 'Save changes'}</button>
      </div>
    </div>
  </div>`;

  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = e => { if (e.target.id === 'backdrop') closeModal(); };
  if (!isNew) $('#deleteBtn').onclick = async () => {
    if (!confirm(`Delete ${site.client_name}? This removes their dashboard, history and Clarity snapshots permanently.`)) return;
    await api(`/api/sites/${site.id}`, { method: 'DELETE' });
    toast('Site deleted');
    closeModal();
    await Promise.all([loadSites(), refreshSetup()]);
  };
  $('#saveBtn').onclick = async () => {
    const form = $('#siteForm');
    if (!form.reportValidity()) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.active = body.active === '1';
    body.delivery_live = body.delivery_live === '1';
    try {
      const saved = isNew
        ? await api('/api/sites', { method: 'POST', body })
        : await api(`/api/sites/${site.id}`, { method: 'PUT', body });
      closeModal();
      await Promise.all([loadSites(), refreshSetup()]);
      if (isNew && saved.domain && !saved.ga4_property_id) {
        toast('Site added — running auto-connect…', 'ok');
        try {
          const r = await api(`/api/sites/${saved.id}/autoconnect`, { method: 'POST' });
          const got = Object.keys(r.filled);
          toast(got.length ? `Auto-connected: ${got.join(', ')} ✓` : 'Added. Auto-connect found nothing yet — grant the robot access and retry.', got.length ? 'ok' : 'err', 8000);
          await Promise.all([loadSites(), refreshSetup()]);
        } catch { /* site saved fine; connect later */ }
      } else {
        toast(isNew ? 'Site added' : 'Saved');
      }
    } catch (err) { toast(err.message, 'err', 7000); }
  };
}

// ─── Tracking snippet modal ───────────────────────────────────────
async function showSnippetModal(site) {
  // ALWAYS serve the canonical block from the server — identical to what
  // the file injector installs, and self-deduplicating at runtime (if a
  // copy of GA/Clarity/Fathom is already on the page, ours stands down),
  // so a paste can never double-count. The hand-built fallback below only
  // renders if the endpoint is unreachable.
  try {
    const r = await api(`/api/sites/${site.id}/snippet`);
    if (r.snippet) return showSnippetModalContent(site, r.snippet,
      r.consentBanner
        ? 'Cookie consent banner is ON — this single block shows the Accept bar and only loads the analytics after the visitor accepts.'
        : 'One combined block: Google Analytics + Clarity + Fathom, safe to paste even if a tag already exists on the page (it self-deduplicates).');
  } catch { /* fall through to the plain snippet */ }
  const parts = [];
  if (site.ga4_measurement_id) {
    parts.push(`<!-- Google Analytics 4 -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${site.ga4_measurement_id}"><\/script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${site.ga4_measurement_id}');
<\/script>`);
  }
  if (site.clarity_project_id) {
    parts.push(`<!-- Microsoft Clarity -->
<script>
  (function(c,l,a,r,i,t,y){
    c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
    t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
    y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
  })(window, document, "clarity", "script", "${site.clarity_project_id}");
<\/script>`);
  }
  if (site.fathom_site_id) {
    parts.push(`<!-- Fathom Analytics -->
<script src="https://cdn.usefathom.com/script.js" data-site="${site.fathom_site_id}" defer><\/script>`);
  }
  showSnippetModalContent(site, parts.join('\n\n'), '');
}

const PRIVACY_PARA = (domain) => `Cookies & analytics: ${domain} uses Google Analytics, Fathom Analytics and Microsoft Clarity to understand visitor numbers and how the site is used, so we can keep improving it. These tools are run on our behalf by North Bear Media and may set cookies in your browser. Data is aggregated and never sold. Questions or requests: contact us via the details on this site.`;

function showSnippetModalContent(site, snippet, banner) {
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop">
    <div class="modal" style="max-width:680px">
      <h3>Tracking code — ${esc(site.client_name)}</h3>
      ${snippet ? `
        ${banner ? `<p class="hint" style="margin-bottom:8px;color:var(--green-light)">${esc(banner)}</p>` : ''}
        <p class="hint" style="margin-bottom:12px">Paste this just before the closing <strong>&lt;/head&gt;</strong> tag on every page.
        In Hostinger Website Builder: <em>Settings → Integrations → Custom code → Head</em>. In WordPress: use the theme's header.php or a "header scripts" plugin.</p>
        <code class="snippet" id="snippetCode">${esc(snippet)}</code>
        <p class="hint" style="margin:14px 0 6px"><strong>Privacy policy line</strong> — drop this into the site's privacy/cookies page so the policy names the tools:</p>
        <code class="snippet" id="privacyCode">${esc(PRIVACY_PARA(site.domain || 'this site'))}</code>` :
        `<p class="hint">Add a <strong>GA4 measurement ID</strong> and/or <strong>Clarity project ID</strong> to this site first (⚡ Auto-connect usually finds them), then the code to paste will appear here.</p>`}
      <div class="modal-actions">
        ${snippet ? '<button class="btn primary" id="copySnippet">Copy code</button><button class="btn" id="copyPrivacy">Copy privacy line</button>' : ''}
        <button class="btn" id="cancelBtn">Close</button>
      </div>
    </div>
  </div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = e => { if (e.target.id === 'backdrop') closeModal(); };
  if (snippet) {
    $('#copySnippet').onclick = async () => {
      await navigator.clipboard.writeText(snippet);
      toast('Tracking code copied');
    };
    $('#copyPrivacy').onclick = async () => {
      await navigator.clipboard.writeText(PRIVACY_PARA(site.domain || 'this site'));
      toast('Privacy wording copied');
    };
  }
}

// Work log: what North Bear did for this client. Each entry appears in
// the client's report and dashboard for the period its date falls in.
async function showWorkModal(site) {
  const items = await api(`/api/sites/${site.id}/work`);
  const today = new Date().toLocaleDateString('en-CA');
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop">
    <div class="modal" style="max-width:720px">
      <h3>Work log: ${esc(site.client_name)}</h3>
      <p class="hint" style="margin:-8px 0 16px">Log what you did and it appears in this client's next report and on their dashboard, under "What we did for you". The client reads these words, so write them the way you would say them.</p>
      <form id="workForm" class="form-grid">
        <div class="field"><label>Date done</label><input name="done_on" type="date" value="${today}" max="${today}" required></div>
        <div class="field"><label>What was done</label><input name="title" maxlength="140" placeholder="New page for fire blanket sales" required></div>
        <div class="field full"><label>A line of detail (optional)</label><input name="detail" maxlength="400" placeholder="Written around the searches people use to find them"></div>
        <div class="field full"><button class="btn primary" type="submit">Add to the log</button></div>
      </form>
      ${items.length ? `<table class="data" style="margin-top:18px">
        <thead><tr><th>Date</th><th>What was done</th><th></th></tr></thead>
        <tbody>${items.map(w => `
          <tr><td style="white-space:nowrap">${esc(w.done_on)}</td>
            <td><strong>${esc(w.title)}</strong>${w.detail ? `<br><span class="hint">${esc(w.detail)}</span>` : ''}</td>
            <td><button class="btn small danger" data-remove="${w.id}">Remove</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="hint" style="margin-top:18px">Nothing logged yet for this client.</p>'}
      <div class="modal-actions"><button class="btn" id="cancelBtn">Close</button></div>
    </div>
  </div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = e => { if (e.target.id === 'backdrop') closeModal(); };
  $('#workForm').onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      await api(`/api/sites/${site.id}/work`, { method: 'POST', body });
      toast('Added to the log');
      showWorkModal(site);
    } catch (err) { toast(err.message, 'err', 8000); }
  };
  document.querySelectorAll('[data-remove]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Remove this entry from the log?')) return;
      try { await api(`/api/work/${btn.dataset.remove}`, { method: 'DELETE' }); showWorkModal(site); }
      catch (err) { toast(err.message, 'err', 8000); }
    };
  });
}

// ─── History modal ────────────────────────────────────────────────
async function showHistoryModal(site) {
  const reports = await api(`/api/sites/${site.id}/reports`);
  $('#modalRoot').innerHTML = `
  <div class="modal-backdrop" id="backdrop">
    <div class="modal" style="max-width:720px">
      <h3>Report history — ${esc(site.client_name)}</h3>
      ${reports.length ? `<table class="data">
        <thead><tr><th>Sent</th><th>Period</th><th>To</th><th>Type</th><th>Status</th><th></th></tr></thead>
        <tbody>${reports.map(r => `
          <tr>
            <td>${esc(r.created_at.slice(0, 16))}</td>
            <td>${esc(r.period_label || `${r.period_start} – ${r.period_end}`)}</td>
            <td class="trunc" title="${esc(r.sent_to)}">${esc(r.sent_to)}</td>
            <td>${esc(r.trigger_type)}</td>
            <td>${String(r.sent_to || '').startsWith('HELD') ? '<span style="color:var(--amber)">⏸ held</span>'
              : String(r.sent_to || '').startsWith('RELEASED') ? '<span style="color:var(--text-muted)">released by you</span>'
              : r.status === 'sent' ? `<span style="color:var(--green-light)"${r.error ? ` title="${esc(r.error)}"` : ''}>✓ sent${r.error ? ' (notes)' : ''}</span>`
              : `<span style="color:var(--red)" title="${esc(r.error)}">✗ failed</span>`}</td>
            <td>${r.status === 'sent' && r.pdf_path ? `<a class="btn small" href="/api/reports/${r.id}/download">PDF</a>` : ''}
              ${String(r.sent_to || '').startsWith('HELD') ? `<button class="btn small primary" data-release="${r.id}">Send to client</button>` : ''}</td>
          </tr>${r.error && (String(r.sent_to || '').startsWith('HELD') || r.status === 'sent') ? `
          <tr><td colspan="6" class="hint" style="white-space:normal;padding-top:0">${esc(r.error)}</td></tr>` : ''}`).join('')}
        </tbody></table>` : '<p class="hint">No reports yet for this site.</p>'}
      <div class="modal-actions"><button class="btn" id="cancelBtn">Close</button></div>
    </div>
  </div>`;
  $('#cancelBtn').onclick = closeModal;
  $('#backdrop').onclick = e => { if (e.target.id === 'backdrop') closeModal(); };
  document.querySelectorAll('[data-release]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Send this report to the client as it is?')) return;
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await api(`/api/reports/${btn.dataset.release}/release`, { method: 'POST' });
        if (r.ok) toast(`Report sent to ${r.sentTo.join(', ')}`); else toast(`Failed: ${r.error}`, 'err', 8000);
        await loadSites(); showHistoryModal(site);
      } catch (err) { toast(err.message, 'err', 8000); btn.disabled = false; btn.textContent = 'Send to client'; }
    };
  });
}

function closeModal() { $('#modalRoot').innerHTML = ''; }

// ─── Top bar actions ──────────────────────────────────────────────
$('#addSiteBtn').onclick = () => showSiteModal();
$('#settingsBtn').onclick = () => showSettingsModal();
$('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.href = '/login'; };
$('#siteAuditBtn').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Checking Hostinger…';
  try {
    const data = await api('/api/hostinger/websites');
    const list = (data.websites || []).slice().sort((a, b) => Number(a.alreadyInPulse) - Number(b.alreadyInPulse) || a.domain.localeCompare(b.domain));
    const missing = list.filter(w => !w.alreadyInPulse);
    const rows = list.map(w => `<tr>
      <td style="padding:5px 10px"><strong>${esc(w.domain)}</strong></td>
      <td style="padding:5px 10px">${w.alreadyInPulse ? '✅ tracked in Pulse' : '<span style=\'color:#d9534f\'>❌ not tracked</span>'}</td>
      <td style="padding:5px 10px">${w.alreadyInPulse ? '' : `<label class=\'hint\'><input type=\'checkbox\' class=\'audit-import\' value=\'${esc(w.domain)}\'> import</label>`}</td>
    </tr>`).join('');
    $('#modalRoot').innerHTML = `
    <div class="modal-backdrop" id="backdrop"><div class="modal" style="max-width:760px">
      <h3>Site audit — Hostinger vs Pulse</h3>
      <p class="hint" style="margin:4px 0 12px">${list.length} website(s) on your Hostinger account · <strong>${missing.length} not tracked in Pulse</strong>. Hostinger is the source of truth; anything ❌ was never set up. Tick to bring it in (Analytics/Search Console auto-connect; add the client email after).</p>
      <div style="overflow:auto;max-height:60vh"><table class="data" style="width:100%">
        <thead><tr><th style="text-align:left;padding:5px 10px">Website</th><th style="text-align:left;padding:5px 10px">Status</th><th style="text-align:left;padding:5px 10px"></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="modal-actions" style="margin-top:14px;display:flex;gap:8px">
        ${missing.length ? '<button class="btn primary" id="auditImportBtn">Import ticked sites</button>' : ''}
        <button class="btn" id="closeBtn">Close</button>
      </div>
    </div></div>`;
    $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
    $('#closeBtn').onclick = closeModal;
    $('#auditImportBtn')?.addEventListener('click', async (ev) => {
      const domains = [...document.querySelectorAll('.audit-import:checked')].map(c => c.value);
      if (!domains.length) return toast('Tick at least one site to import', 'err');
      ev.target.disabled = true; ev.target.textContent = 'Importing & auto-connecting…';
      try {
        const r = await api('/api/hostinger/import-sites', { method: 'POST', body: { domains } });
        toast(`${r.created} site(s) imported and auto-connected`, 'ok', 8000);
        closeModal(); await loadSites();
      } catch (err) { toast(err.message, 'err'); ev.target.disabled = false; ev.target.textContent = 'Import ticked sites'; }
    });
  } catch (err) { toast(err.message, 'err', 9000); }
  e.target.disabled = false; e.target.textContent = 'Site audit';
};

$('#connectionsBtn').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Checking…';
  try {
    const h = await api('/api/connections');
    const cell = c => c
      ? `<td style="padding:6px 10px;white-space:nowrap">${c.ok ? '✅' : '❌'} <span class="hint">${esc(c.detail || '')}</span></td>`
      : '<td style="padding:6px 10px">—</td>';
    $('#modalRoot').innerHTML = `
    <div class="modal-backdrop" id="backdrop"><div class="modal" style="max-width:1050px">
      <h3>Connections — live check (last 7 days)</h3>
      ${(() => {
        // One-line fleet answer to "is everything hooked up?", plus the
        // exact list of sites still needing something — so the state of
        // the whole estate is readable without scanning every row.
        const four = ['ga', 'search', 'clarity', 'fathom'];
        const full = h.sites.filter(r => !r.error && four.every(k => r[k]?.ok));
        const partial = h.sites.filter(r => r.error || !four.every(k => r[k]?.ok));
        const need = partial.map(r => {
          const missing = r.error ? ['check failed'] : four.filter(k => !r[k]?.ok)
            .map(k => ({ ga: 'Analytics', search: 'Search Console', clarity: 'Clarity', fathom: 'Fathom' }[k]));
          return `<li><strong>${esc(r.client)}</strong> — ${esc(missing.join(', '))}</li>`;
        }).join('');
        return `<div class="panel" style="margin:6px 0 12px;border-color:${partial.length ? 'var(--border)' : 'var(--green)'}">
          <strong style="font-size:15px">${full.length} of ${h.sites.length} sites fully connected on all four sources</strong>
          ${partial.length ? `<div class="hint" style="margin-top:8px">Still needing something:</div>
          <ul class="wizard-list" style="margin:6px 0 0">${need}</ul>
          <div class="hint" style="margin-top:8px">Reasons and the exact fix for each are in the rows below.</div>`
          : '<div class="hint" style="margin-top:6px">Every site is reporting data from Google Analytics, Search Console, Clarity and Fathom. ✓</div>'}
        </div>`;
      })()}
      <p class="hint" style="margin:4px 0 12px">Checked ${new Date(h.checkedAt).toLocaleTimeString('en-GB')} · ✅ pulling data · ❌ needs attention (reason shown)</p>
      ${h.pagespeed && h.pagespeed.ok === false ? `<p class="hint" style="margin:-4px 0 12px;color:var(--red)">❌ Site health scores: Google refused the speed test (${esc(h.pagespeed.error || 'no reason given')}). Add a PageSpeed API key in Settings.</p>` : ''}
      ${h.pagespeed && h.pagespeed.ok ? `<p class="hint" style="margin:-4px 0 12px">✅ Site health scores: Google speed test working</p>` : ''}
      <div style="overflow:auto;max-height:65vh">
      <table class="data" style="width:100%">
        <thead><tr><th style="text-align:left;padding:6px 10px">Site</th><th style="text-align:left;padding:6px 10px">Google Analytics</th><th style="text-align:left;padding:6px 10px">Search Console</th><th style="text-align:left;padding:6px 10px">Clarity</th><th style="text-align:left;padding:6px 10px">Fathom</th><th style="text-align:left;padding:6px 10px">Reports</th></tr></thead>
        <tbody>${h.sites.map(r => `<tr>
          <td style="padding:6px 10px"><strong>${esc(r.client)}</strong><br><span class="hint">${esc(r.domain)}</span></td>
          ${r.error ? `<td colspan="5" style="padding:6px 10px">❌ ${esc(r.error)}</td>` : cell(r.ga) + cell(r.search) + cell(r.clarity) + cell(r.fathom) + cell(r.delivery)}
        </tr>${r.gscDiag ? `<tr><td colspan="6" style="padding:2px 10px 10px">
          <div class="grant-box" style="margin:0"><strong>Search Console — ${esc(r.domain)}:</strong>
          <ul class="wizard-list" style="margin:6px 0">${(r.gscDiag.findings || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
          ${r.gscDiag.tag ? `<div class="hint">The tag Google expects (paste into the builder's HEAD custom-code, then Publish — Pulse verifies within the hour):</div>
          <code style="user-select:all;display:inline-block;margin-top:6px;word-break:break-all">${esc(r.gscDiag.tag)}</code>` : ''}</div>
        </td></tr>` : ''}`).join('')}</tbody>
      </table></div>
      <div class="modal-actions" style="margin-top:14px"><button class="btn" id="closeBtn">Close</button></div>
    </div></div>`;
    $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
    $('#closeBtn').onclick = closeModal;
  } catch (err) { toast(err.message, 'err'); }
  e.target.disabled = false; e.target.textContent = 'Connections';
};

// ─── Uptime: is every client site up, in date and listed on Google ─────
// Owner only. Nothing here is shown on client dashboards or in reports.
function ukWhen(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function pctCell(v) {
  if (v == null) return '<span class="hint">no data yet</span>';
  const colour = v >= 99.5 ? 'var(--green)' : v >= 97 ? '#d9a400' : '#d9534f';
  return `<strong style="color:${colour}">${v}%</strong>`;
}
function daysCell(days, warnAt, sourceNote) {
  if (days == null) return '<span class="hint">not known</span>';
  const colour = days <= warnAt ? '#d9534f' : 'inherit';
  const txt = days < 0 ? `expired ${Math.abs(days)} days ago` : `${days} days`;
  return `<span style="color:${colour}">${esc(txt)}</span>${sourceNote ? `<br><span class="hint">${esc(sourceNote)}</span>` : ''}`;
}
function minutesText(m) {
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h < 24 ? `${h} h${r ? ` ${r} min` : ''}` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

async function showUptime() {
  const u = await api('/api/uptime');
  const last = u.lastRound;
  const staleMs = last ? Date.now() - Date.parse(last.at) : Infinity;
  const banner = !last
    ? '<div class="panel" style="margin:6px 0 12px">No checks have run yet. The first round runs within five minutes of Pulse starting.</div>'
    : staleMs > 15 * 60_000
      ? `<div class="panel" style="margin:6px 0 12px;border-color:#d9534f"><strong>Monitoring has not run since ${esc(ukWhen(last.at))}.</strong> Pulse itself may be stopped or restarting.</div>`
      : last.massFailure
        ? `<div class="panel" style="margin:6px 0 12px;border-color:#d9a400"><strong>The last round (${esc(ukWhen(last.at))}) could not reach ${last.failed} of ${last.checked} sites at once.</strong> That points at Pulse's own connection, so nothing was marked down.</div>`
        : '';
  const down = u.sites.filter(r => r.status === 'down');
  const warn = u.sites.filter(r => r.status !== 'paused' && (r.noindexFailing || (r.certDays != null && r.certDays <= 14) || (r.domainDays != null && r.domainDays <= 30) || r.certTrusted === false));
  const summary = `<div class="panel" style="margin:6px 0 12px;border-color:${down.length ? '#d9534f' : 'var(--green)'}">
      <strong style="font-size:15px">${down.length ? `${down.length} site${down.length === 1 ? '' : 's'} down now: ${esc(down.map(r => r.domain).join(', '))}` : `All ${u.sites.filter(r => r.status !== 'paused').length} monitored sites are up`}</strong>
      ${warn.length ? `<div class="hint" style="margin-top:6px">Needs a look: ${esc(warn.map(r => r.domain).join(', '))}</div>` : ''}
    </div>`;
  const statusCell = r => {
    if (r.status === 'paused') return '⏸️ <strong>Paused</strong>';
    if (r.status === 'down') return `🔴 <strong>Down</strong><br><span class="hint">${esc(r.lastError || '')}</span>`;
    if (r.status === 'up') return `🟢 <strong>Up</strong><br><span class="hint">HTTP ${esc(r.lastStatus)} in ${esc(r.lastMs)} ms</span>`;
    return r.lastChecked && r.lastError
      ? `🟠 <strong>One failed check</strong><br><span class="hint">rechecking (${esc(r.lastError)})</span>`
      : '⚪ <span class="hint">not checked yet</span>';
  };
  const googleCell = r => r.noindex
    ? (r.hiddenOk ? '<span class="hint">Hidden on purpose</span>' : '<strong style="color:#d9534f">NOINDEX</strong><br><span class="hint">telling Google not to list it</span>')
    : (r.lastChecked ? 'Listed' : '<span class="hint">-</span>');
  const certCell = r => r.certTrusted === false && r.certExpiresAt
    ? `<strong style="color:#d9534f">Not trusted</strong><br><span class="hint">${esc(r.certUntrustedReason)}</span>`
    : daysCell(r.certDays, 14, r.certError && !r.certExpiresAt ? r.certError : '');
  const incidentCell = r => {
    const i = r.lastIncident;
    if (!i) return '<span class="hint">none</span>';
    return i.open
      ? `<strong style="color:#d9534f">Down since ${esc(ukWhen(i.startedAt))}</strong><br><span class="hint">${esc(i.reason)}</span>`
      : `Down ${esc(minutesText(i.minutes))} on ${esc(ukWhen(i.startedAt))}<br><span class="hint">${esc(i.reason)}</span>`;
  };
  const th = t => `<th style="text-align:left;padding:6px 8px;white-space:nowrap">${t}</th>`;
  const td = h => `<td style="padding:6px 8px;vertical-align:top">${h}</td>`;
  $('#modalRoot').innerHTML = `
    <div class="modal-backdrop" id="backdrop"><div class="modal" style="max-width:1200px">
      <h3>Uptime</h3>
      <p class="hint" style="margin:4px 0 10px">Every site's homepage is checked every ${u.roundMinutes} minutes. A site is called down only after two failed checks in a row. Certificates and domains are read once a day. Alerts go to you only. Clients see only an uptime score in their dashboard and PDF, once there are 14 days of data, and only for sites with "In client reports" ticked.${last ? ` Last check: ${esc(ukWhen(last.at))}.` : ''}</p>
      ${banner}${summary}
      <div style="overflow:auto;max-height:62vh">
      <table class="data" style="width:100%;font-size:13px">
        <thead><tr>${th('Site')}${th('Now')}${th('24 hours')}${th('7 days')}${th('30 days')}${th('Avg response')}${th('Certificate')}${th('Domain')}${th('Google')}${th('Last incident')}${th('Monitor')}${th('Hidden from Google')}${th('In client reports')}</tr></thead>
        <tbody>${u.sites.map(r => `<tr>
          ${td(`<strong>${esc(r.client)}</strong><br><span class="hint">${esc(r.domain)}</span>`)}
          ${td(statusCell(r))}
          ${td(pctCell(r.uptime24h))}${td(pctCell(r.uptime7d))}${td(pctCell(r.uptime30d))}
          ${td(r.avgMs7d == null ? '<span class="hint">-</span>' : `${esc(r.avgMs7d)} ms`)}
          ${td(certCell(r))}
          ${td(daysCell(r.domainDays, 30, r.domainExpiresAt ? (r.domainSource === 'rdap' ? 'from the registry' : 'from Hostinger') : ''))}
          ${td(googleCell(r))}
          ${td(incidentCell(r))}
          ${td(`<label style="white-space:nowrap"><input type="checkbox" data-mon-pause="${r.id}" ${r.paused ? '' : 'checked'}> on</label>`)}
          ${td(`<label style="white-space:nowrap"><input type="checkbox" data-mon-hidden="${r.id}" ${r.hiddenOk ? 'checked' : ''}> yes</label>`)}
          ${td(`<label style="white-space:nowrap"><input type="checkbox" data-mon-reports="${r.id}" ${r.inReports ? 'checked' : ''}> show</label>`)}
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="grant-box" style="margin-top:12px"><strong>Status feed for your assistant</strong>
        <div class="hint" style="margin:4px 0 6px">Read only. Gives the time of the last check and every site's state. Keep this link private.</div>
        <code id="uptimeFeedUrl" style="user-select:all;word-break:break-all">${esc(u.feedUrl)}</code>
        <button class="btn" id="uptimeFeedCopy" style="margin-left:8px">Copy</button>
        <button class="btn" id="uptimeFeedRotate" style="margin-left:4px">New link</button>
      </div>
      <div class="modal-actions" style="margin-top:14px">
        <button class="btn" id="uptimeRefresh">Refresh</button>
        <button class="btn" id="closeBtn">Close</button>
      </div>
    </div></div>`;
  $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
  $('#closeBtn').onclick = closeModal;
  $('#uptimeRefresh').onclick = () => showUptime().catch(err => toast(err.message, 'err'));
  $('#uptimeFeedCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(u.feedUrl); toast('Feed link copied'); } catch { toast('Select the link and copy it', 'err'); }
  };
  $('#uptimeFeedRotate').onclick = async () => {
    if (!confirm('Generate a new status feed link? The current one stops working immediately, so paste the new one into your assistant.')) return;
    try { await api('/api/uptime/rotate-feed-token', { method: 'POST' }); toast('New feed link generated'); await showUptime(); }
    catch (err) { toast(err.message, 'err'); }
  };
  document.querySelectorAll('[data-mon-pause]').forEach(el => el.onchange = async () => {
    try {
      await api(`/api/sites/${el.dataset.monPause}/monitor`, { method: 'POST', body: { paused: !el.checked } });
      toast(el.checked ? 'Monitoring switched back on' : 'Monitoring paused for this site');
      showUptime().catch(err => toast(err.message, 'err'));
    } catch (err) { toast(err.message, 'err'); el.checked = !el.checked; }
  });
  document.querySelectorAll('[data-mon-reports]').forEach(el => el.onchange = async () => {
    try {
      await api(`/api/sites/${el.dataset.monReports}/monitor`, { method: 'POST', body: { inReports: el.checked } });
      toast(el.checked ? 'Uptime will show in this client\'s reports (once there are 14 days of data)' : 'Uptime hidden from this client\'s reports');
    } catch (err) { toast(err.message, 'err'); el.checked = !el.checked; }
  });
  document.querySelectorAll('[data-mon-hidden]').forEach(el => el.onchange = async () => {
    try {
      await api(`/api/sites/${el.dataset.monHidden}/monitor`, { method: 'POST', body: { hiddenOk: el.checked } });
      toast(el.checked ? 'Noted: this site is meant to be hidden from Google' : 'Noindex will be flagged for this site again');
      showUptime().catch(err => toast(err.message, 'err'));
    } catch (err) { toast(err.message, 'err'); el.checked = !el.checked; }
  });
}

$('#uptimeBtn').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Loading…';
  try { await showUptime(); } catch (err) { toast(err.message, 'err'); }
  e.target.disabled = false; e.target.textContent = 'Uptime';
};

// One click → the entire estate's status on the clipboard as plain text,
// ready to paste to whoever is helping. The server sees Google, Fathom,
// Clarity and its own internals; a support session usually can't.
$('#diagnosticBtn').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Gathering…';
  try {
    const res = await fetch('/api/diagnostic');
    if (res.status === 401) { location.href = '/login'; return; }
    const text = await res.text();
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch { /* fall back to the on-screen copy */ }
    $('#modalRoot').innerHTML = `
    <div class="modal-backdrop" id="backdrop"><div class="modal" style="max-width:900px">
      <h3>Full diagnostic</h3>
      <p class="hint" style="margin:4px 0 10px">${copied ? 'Copied to your clipboard — paste it straight into the chat.' : 'Select all and copy, then paste it into the chat.'} Contains no passwords or API keys.</p>
      <textarea id="diagText" rows="18" style="width:100%;font-family:ui-monospace,Menlo,monospace;font-size:11.5px">${esc(text)}</textarea>
      <div class="modal-actions" style="margin-top:12px">
        <button class="btn primary" id="diagCopy">Copy again</button>
        <button class="btn" id="closeBtn">Close</button>
      </div>
    </div></div>`;
    $('#backdrop').onclick = ev => { if (ev.target.id === 'backdrop') closeModal(); };
    $('#closeBtn').onclick = closeModal;
    $('#diagCopy').onclick = async () => {
      const ta = $('#diagText'); ta.select();
      try { await navigator.clipboard.writeText(ta.value); toast('Copied'); }
      catch { document.execCommand('copy'); toast('Copied'); }
    };
  } catch (err) { toast(err.message, 'err', 8000); }
  e.target.disabled = false; e.target.textContent = 'Copy diagnostic';
};

$('#syncClarityBtn').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Syncing…';
  try {
    const r = await api('/api/sync-clarity', { method: 'POST' });
    toast(`Clarity sync complete: ${r.synced} site(s) snapshotted${r.approximate ? '. Taken outside the midnight window, so yesterday holds the last 24 hours and is marked approximate' : ''}`);
  } catch (err) { toast(err.message, 'err'); }
  e.target.disabled = false; e.target.textContent = 'Sync Clarity';
};

// ─── Boot ─────────────────────────────────────────────────────────
async function loadSites() {
  sites = await api('/api/sites');
  renderSites();
}
(async () => {
  try {
    await Promise.all([refreshSetup(), loadSites()]);
    // Quietly self-heal the app URL so email links point at the real
    // deployment instead of localhost — zero-setup nicety.
    const saved = setup.settings.app_url || '';
    if ((!saved || saved.includes('localhost')) && !location.origin.includes('localhost')) {
      await api('/api/settings', { method: 'PUT', body: { app_url: location.origin } });
      await refreshSetup();
    }
  } catch (err) { /* redirected to login */ }
})();
