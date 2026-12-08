/* Turtle Marketing Intelligence - Main Application Controller
 * Supports Supabase Cloud Mode (primary) and Synthetic Local Sandbox Preview (for pre-cloud testing).
 * Never stores or accepts service_role keys in browser code. */
(() => {
  const $ = (id) => document.getElementById(id);
  const Security = window.TMISecurity;
  const Dates = window.TMIDates;
  const Metrics = window.TMIMetrics;
  const Exporter = window.TMIExporter;

  const configKey = 'tmi_supabase_config_v1';

  const state = {
    mode: 'cloud', // 'cloud' | 'sandbox'
    client: null,
    sandboxStore: null,
    user: null,
    profile: null,
    perms: null,
    agencies: [],
    profiles: [],
    submissions: [],
    campaignMetrics: [],
    columnMappings: [],
    kpiDefinitions: [],
    reportingPeriods: [],
    agencyBudgets: [],
    auditLogs: [],
    page: 'overview',
  };

  const fmt = (n) => Metrics.formatMetric(n, 'currency', '₹0');
  const safe = Security.escapeHtml;

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3200);
  }

  function openModal(title, html) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    $('modalBackdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modalBackdrop').classList.add('hidden');
    $('modalBody').innerHTML = '';
  }

  $('modalClose')?.addEventListener('click', closeModal);
  $('modalBackdrop')?.addEventListener('click', (e) => {
    if (e.target === $('modalBackdrop')) closeModal();
  });

  function getConfig() {
    try { return JSON.parse(localStorage.getItem(configKey) || '{}'); } catch { return {}; }
  }

  function saveConfig(url, key) {
    const check = Security.validateCloudConfig(url, key);
    if (!check.ok) throw new Error(check.error);
    localStorage.setItem(configKey, JSON.stringify({ url: check.url, key: check.key }));
    connect();
  }

  function connect() {
    const cfg = getConfig();
    if (!cfg.url || !cfg.key || !window.supabase?.createClient) return null;
    const check = Security.validateCloudConfig(cfg.url, cfg.key);
    if (!check.ok) return null;
    state.client = window.supabase.createClient(check.url, check.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    return state.client;
  }

  function showLogin(msg = '') {
    $('loginView').classList.remove('hidden');
    $('appView').classList.add('hidden');
    $('loginMessage').textContent = msg;
  }

  function showApp() {
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
  }

  async function loadCloudProfile() {
    const { data, error } = await state.client
      .from('profiles')
      .select('id,email,role,agency_id,display_name,active,mfa_enforced,agencies(id,name,code,region,business_model,business_scope)')
      .eq('id', state.user.id)
      .single();
    if (error || !data) {
      throw new Error('Your user profile is not configured. Ask the Turtle Admin to assign your role and activate your account.');
    }
    if (data.active !== true) {
      throw new Error('Your account is currently inactive. Ask the Turtle Admin to activate your access.');
    }
    const perms = Security.getPermissions(data);
    if (!perms.canAccessApp) {
      throw new Error('Your account role or agency assignment is incomplete.');
    }
    state.profile = data;
    state.perms = perms;
  }

  async function startCloudSession(session) {
    state.mode = 'cloud';
    state.sandboxStore = null;
    state.user = session.user;
    await loadCloudProfile();
    await applySessionUI();
  }

  async function startSandboxSession(userId) {
    state.mode = 'sandbox';
    if (!state.sandboxStore) {
      state.sandboxStore = window.TMISandbox.createSandboxStore();
    }
    const userObj = state.sandboxStore.db.profiles.find((u) => u.id === userId);
    if (!userObj || !userObj.active) throw new Error('Selected synthetic user is inactive.');
    const agency = state.sandboxStore.db.agencies.find((a) => a.id === userObj.agency_id) || null;
    state.user = { id: userObj.id, email: userObj.email };
    state.profile = { ...userObj, agencies: agency };
    state.perms = Security.getPermissions(state.profile);
    $('sandboxQuickSwitch').value = userId;
    await applySessionUI();
  }

  async function applySessionUI() {
    showApp();
    const p = state.profile;
    const perms = state.perms;
    const isSandbox = state.mode === 'sandbox';

    $('sandboxBanner').classList.toggle('hidden', !isSandbox);
    $('envTitle').textContent = isSandbox ? 'Synthetic Sandbox' : 'Supabase Cloud';
    $('envSub').textContent = isSandbox ? 'Local in-memory test mode' : 'Private RLS-enforced cloud';
    $('envDot').classList.toggle('sandbox', isSandbox);
    $('liveIndicator').textContent = isSandbox ? 'Synthetic Preview' : 'Live Cloud';

    $('rolePill').textContent = (p.role || '').toUpperCase();
    $('avatar').textContent = (p.display_name || state.user.email || 'T').slice(0, 1).toUpperCase();

    document.querySelectorAll('.admin-only').forEach((e) => e.classList.toggle('hidden', !perms.canConfigureSystem));
    document.querySelectorAll('.agency-only').forEach((e) => e.classList.toggle('hidden', !perms.canUpload));
    $('agencyFilterWrap').classList.toggle('hidden', !perms.canViewAllAgencies);
    $('subAgencyFilter').classList.toggle('hidden', !perms.canViewAllAgencies);

    const roleWelcome = {
      admin: 'Good day, Turtle Admin.',
      management: 'Executive Marketing Overview.',
      analyst: 'Turtle Analyst Workspace.',
      agency: `Welcome, ${p.agencies?.name || p.display_name || 'Agency'}.`,
    };
    const roleSub = {
      admin: 'Full multi-agency governance, approvals, KPI configuration and audit oversight.',
      management: 'Read-only consolidated and agency-specific performance across Turtle partners.',
      analyst: 'Review agency submissions, inspect attribution and export management reports.',
      agency: `${p.agencies?.business_scope || 'Agency workspace'} · Isolated to your agency’s submissions and private files.`,
    };
    $('welcomeTitle').textContent = roleWelcome[p.role] || 'Welcome.';
    $('welcomeText').textContent = roleSub[p.role] || '';

    await refreshAll();
    go('overview');
  }

  async function refreshAll() {
    if (!state.profile) return;
    if (state.mode === 'sandbox') {
      const s = state.sandboxStore;
      const actor = state.profile;
      state.agencies = s.listAgencies(actor);
      state.submissions = s.listSubmissions(actor);
      state.campaignMetrics = s.listCampaignMetrics(actor);
      state.columnMappings = s.listColumnMappings(actor);
      state.kpiDefinitions = s.listKpiDefinitions(actor);
      state.reportingPeriods = s.listReportingPeriods(actor);
      state.agencyBudgets = s.listAgencyBudgets(actor);
      state.profiles = state.perms.canManageUsers ? s.listProfiles(actor) : [];
      state.auditLogs = state.perms.canViewAuditLog ? s.listAuditLogs(actor) : [];
    } else {
      const c = state.client;
      const [agRes, subRes, cmRes, mapRes, kpiRes, rpRes, budRes] = await Promise.all([
        c.from('agencies').select('*').order('name'),
        c.from('submissions').select('*,agencies(id,name,code,region,business_model,business_scope)').order('submitted_at', { ascending: false }).limit(500),
        c.from('campaign_metrics').select('*').limit(2000),
        c.from('column_mappings').select('*').order('created_at', { ascending: false }),
        c.from('kpi_definitions').select('*').order('code'),
        c.from('reporting_periods').select('*').order('period_start', { ascending: false }),
        c.from('agency_budgets').select('*'),
      ]);
      if (subRes.error) toast(subRes.error.message);
      state.agencies = agRes.data || [];
      state.submissions = subRes.data || [];
      state.campaignMetrics = cmRes.data || [];
      state.columnMappings = mapRes.data || [];
      state.kpiDefinitions = kpiRes.data || [];
      state.reportingPeriods = rpRes.data || [];
      state.agencyBudgets = budRes.data || [];

      if (state.perms.canManageUsers) {
        const pr = await c.from('profiles').select('*,agencies(name)').order('created_at', { ascending: false });
        state.profiles = pr.data || [];
      }
      if (state.perms.canViewAuditLog) {
        const al = await c.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
        state.auditLogs = al.data || [];
      }
    }

    populateAgencyDropdowns();
    renderOverview();
    renderSubmissions();
    renderManagementReport();
    if (state.perms.canManageUsers) renderAgenciesAndUsers();
    if (state.perms.canConfigureSystem) renderConfiguration();
    if (state.perms.canViewAuditLog) renderAuditLogs();
  }

  function populateAgencyDropdowns() {
    const opts = '<option value="all">All agencies</option>' +
      state.agencies.map((a) => `<option value="${safe(a.id)}">${safe(a.name)} (${safe(a.region)})</option>`).join('');
    const prevOverview = $('agencyFilter').value;
    const prevSub = $('subAgencyFilter').value;
    $('agencyFilter').innerHTML = opts;
    $('subAgencyFilter').innerHTML = opts;
    if ([...$('agencyFilter').options].some((o) => o.value === prevOverview)) $('agencyFilter').value = prevOverview;
    if ([...$('subAgencyFilter').options].some((o) => o.value === prevSub)) $('subAgencyFilter').value = prevSub;
  }

  function getFilteredApprovedMetrics(startIso, endIso) {
    const approvedIds = new Set(
      state.submissions
        .filter((s) => (s.status === 'approved' || s.status === 'locked') && s.is_latest_revision !== false)
        .map((s) => s.id)
    );
    const agencyFilter = state.perms.canViewAllAgencies ? $('agencyFilter').value : state.profile.agency_id;
    const platformFilter = $('platformFilter').value;

    const approvedRows = state.campaignMetrics.filter((m) => {
      if (!approvedIds.has(m.submission_id)) return false;
      if (agencyFilter && agencyFilter !== 'all' && m.agency_id !== agencyFilter) return false;
      if (platformFilter && platformFilter !== 'all' && m.platform !== platformFilter) return false;
      return true;
    });

    return Dates.filterRowsByDateRange(approvedRows, startIso, endIso);
  }

  function deltaBadgeHtml(delta) {
    if (!delta || delta.pct === null) return '';
    const cls = delta.favorable === true ? 'good' : delta.favorable === false ? 'bad' : 'neutral';
    const sign = delta.pct > 0 ? '+' : '';
    return `<span class="delta ${cls}">${sign}${delta.pct.toFixed(1)}%</span>`;
  }

  function renderOverview() {
    const from = $('dateFrom').value;
    const to = $('dateTo').value;
    const clickMetric = $('clickDefFilter').value || 'link_clicks';
    const compareMode = $('compareMode').value;

    $('periodBadge').textContent = from && to ? `${from} → ${to}` : 'ALL DATES';

    const primaryFilter = getFilteredApprovedMetrics(from, to);
    const primaryAgg = Metrics.aggregateMetrics(primaryFilter.matchedRows, { clickMetric });

    let compAgg = null;
    const compRange = Dates.getComparisonRange(from, to, compareMode, $('compFrom').value, $('compTo').value);
    if (compRange) {
      const compFilter = getFilteredApprovedMetrics(compRange.start, compRange.end);
      compAgg = Metrics.aggregateMetrics(compFilter.matchedRows, { clickMetric });
    }

    // Granularity & Attribution banners
    $('granularityBanner').innerHTML = `<strong>Data Granularity:</strong> ${safe(primaryFilter.granularityNotice)}` +
      (compRange ? ` &nbsp;|&nbsp; <strong>Comparison:</strong> ${safe(compRange.label)} (${safe(compRange.start)} to ${safe(compRange.end)})` : '');
    $('granularityBanner').classList.toggle('warn', primaryFilter.partialAggregateOverlap);

    if (primaryAgg.attribution.multi_platform_conflict) {
      const perPlat = Object.entries(primaryAgg.attribution.revenue_by_platform)
        .map(([plat, val]) => `${safe(plat)}: <strong>${fmt(val)}</strong>`)
        .join(' · ');
      $('attributionBanner').innerHTML = `<strong>Attribution Guard:</strong> ${safe(primaryAgg.attribution.warning)} Breakdown: ${perPlat}`;
      $('attributionBanner').classList.remove('hidden');
    } else {
      $('attributionBanner').classList.add('hidden');
    }

    const clickLabel = clickMetric === 'link_clicks' ? 'Link Clicks' : clickMetric === 'outbound_clicks' ? 'Outbound Clicks' : 'Clicks (All)';
    const kpiCards = [
      {
        title: 'Approved Planned Spend',
        val: fmt(primaryAgg.budget.planned_spend),
        sub: `Budget remaining: ${fmt(primaryAgg.budget.budget_remaining)}`,
        delta: compAgg ? Metrics.computeDelta(primaryAgg.budget.planned_spend, compAgg.budget.planned_spend, true) : null,
      },
      {
        title: 'Actual Media Spend',
        val: fmt(primaryAgg.budget.actual_spend),
        sub: `Utilisation: ${Metrics.formatMetric(primaryAgg.budget.budget_utilisation_pct, 'percent')}`,
        delta: compAgg ? Metrics.computeDelta(primaryAgg.budget.actual_spend, compAgg.budget.actual_spend, false) : null,
      },
      {
        title: `CTR (${clickLabel})`,
        val: Metrics.formatMetric(primaryAgg.ratios.ctr_pct, 'percent'),
        sub: `${Metrics.formatMetric(primaryAgg.totals[clickMetric])} clicks / ${Metrics.formatMetric(primaryAgg.totals.impressions)} impr.`,
        delta: compAgg ? Metrics.computeDelta(primaryAgg.ratios.ctr_pct, compAgg.ratios.ctr_pct, true) : null,
      },
      {
        title: `CPC / CPM (${clickLabel})`,
        val: Metrics.formatMetric(primaryAgg.ratios.cpc, 'currency_exact'),
        sub: `CPM: ${Metrics.formatMetric(primaryAgg.ratios.cpm, 'currency_exact')} · Non-media: ${fmt(primaryAgg.budget.non_media_costs)}`,
        delta: compAgg ? Metrics.computeDelta(primaryAgg.ratios.cpc, compAgg.ratios.cpc, false) : null,
      },
    ];

    $('commonKpiGrid').innerHTML = kpiCards.map((c) => `
      <article class="kpi">
        <span>${safe(c.title)} ${deltaBadgeHtml(c.delta)}</span>
        <strong>${safe(c.val)}</strong>
        <small>${safe(c.sub)}</small>
      </article>
    `).join('');

    // Agency-Specific Outcome Analytics (strictly separating E-commerce vs Retail)
    const visibleAgencies = state.perms.canViewAllAgencies
      ? ($('agencyFilter').value === 'all' ? state.agencies : state.agencies.filter((a) => a.id === $('agencyFilter').value))
      : state.agencies;

    $('agencyAnalyticsContainer').innerHTML = visibleAgencies.map((ag) => {
      const agRows = primaryFilter.matchedRows.filter((r) => r.agency_id === ag.id);
      const agg = Metrics.aggregateMetrics(agRows, { clickMetric });
      const bud = state.agencyBudgets.find((b) => b.agency_id === ag.id);
      const breakEven = Metrics.calculateBreakEvenRoas(bud?.contribution_margin_pct);

      if (ag.business_model === 'ecommerce') {
        const platRoasDisplay = agg.attribution.multi_platform_conflict
          ? 'Split by platform'
          : Metrics.formatMetric(agg.ratios.platform_roas, 'ratio');
        return `
          <article class="analytics-card">
            <div class="analytics-card-head">
              <div>
                <h4>${safe(ag.name)}</h4>
                <p class="muted small-text">${safe(ag.business_scope)} · E-commerce Funnel</p>
              </div>
              <span class="source-badge">${safe(agg.attribution.source_labels.join(', ') || 'No approved data')}</span>
            </div>
            <div class="metric-pairs">
              <div class="metric-pair"><span>Actual Media Spend</span><b>${fmt(agg.totals.actual_spend)}</b><small>Plan: ${fmt(agg.totals.planned_spend)}</small></div>
              <div class="metric-pair"><span>Purchases / Orders</span><b>${Metrics.formatMetric(agg.totals.purchases)}</b><small>Conv. Rate: ${Metrics.formatMetric(agg.ratios.conversion_rate_pct, 'percent')}</small></div>
              <div class="metric-pair"><span>Gross / Net Revenue</span><b>${fmt(agg.totals.gross_revenue)}</b><small>Net: ${fmt(agg.totals.net_revenue)} · RTO/Ref: ${fmt(agg.totals.refunds_rto)}</small></div>
              <div class="metric-pair"><span>Platform-Attributed ROAS</span><b>${safe(platRoasDisplay)}</b><small>Break-even: ${breakEven.value ? breakEven.value.toFixed(2) + 'x' : 'N/A'}</small></div>
              <div class="metric-pair"><span>CPA / AOV</span><b>${Metrics.formatMetric(agg.ratios.cpa, 'currency')}</b><small>AOV: ${Metrics.formatMetric(agg.ratios.aov, 'currency')}</small></div>
              <div class="metric-pair"><span>Backend-Verified Revenue</span><b>${agg.totals.backend_verified_revenue !== null ? fmt(agg.totals.backend_verified_revenue) : 'Not Connected'}</b><small>Phase 3 e-com reconciliation</small></div>
            </div>
          </article>
        `;
      }

      // Retail Store Marketing (XPert)
      return `
        <article class="analytics-card">
          <div class="analytics-card-head">
            <div>
              <h4>${safe(ag.name)}</h4>
              <p class="muted small-text">${safe(ag.business_scope)} · Retail Store Funnel</p>
            </div>
            <span class="source-badge">${safe(agg.attribution.source_labels.join(', ') || 'No approved data')}</span>
          </div>
          <div class="metric-pairs">
            <div class="metric-pair"><span>Actual Media Spend</span><b>${fmt(agg.totals.actual_spend)}</b><small>Plan: ${fmt(agg.totals.planned_spend)}</small></div>
            <div class="metric-pair"><span>Leads / Qualified Leads</span><b>${Metrics.formatMetric(agg.totals.leads)}</b><small>Qualified: ${Metrics.formatMetric(agg.totals.qualified_leads)}</small></div>
            <div class="metric-pair"><span>Cost per Lead (CPL)</span><b>${Metrics.formatMetric(agg.ratios.cpl, 'currency')}</b><small>CPQL: ${Metrics.formatMetric(agg.ratios.cost_per_qualified_lead, 'currency')}</small></div>
            <div class="metric-pair"><span>Store Visits (Reported)</span><b>${Metrics.formatMetric(agg.totals.store_visits)}</b><small>Cost/Visit: ${Metrics.formatMetric(agg.ratios.cost_per_store_visit, 'currency')}</small></div>
            <div class="metric-pair"><span>Verified Store Visits</span><b>${agg.totals.verified_store_visits !== null ? Metrics.formatMetric(agg.totals.verified_store_visits) : 'Not Connected'}</b><small>Phase 3 POS/CRM verification</small></div>
            <div class="metric-pair"><span>Store Sales / Offline Attr.</span><b>${fmt(agg.totals.store_sales)}</b><small>Offline POS: ${agg.totals.offline_attributed_sales !== null ? fmt(agg.totals.offline_attributed_sales) : 'Not Connected'}</small></div>
          </div>
        </article>
      `;
    }).join('') || '<div class="empty">No agency workspaces available.</div>';

    // Budget Breakdown & Pacing Table
    const daysElapsed = Math.max(1, Dates.diffDaysInclusive(from, to));
    $('budgetRows').innerHTML = visibleAgencies.map((ag) => {
      const agRows = primaryFilter.matchedRows.filter((r) => r.agency_id === ag.id);
      const agg = Metrics.aggregateMetrics(agRows, { clickMetric });
      const bud = state.agencyBudgets.find((b) => b.agency_id === ag.id);
      const approvedBudget = bud ? bud.approved_media_budget : agg.budget.planned_spend;
      const totalDays = bud ? Dates.diffDaysInclusive(bud.period_start, bud.period_end) : Math.max(30, daysElapsed);
      const pacing = Metrics.calculateBudgetPacing({
        approvedBudget,
        actualSpend: agg.budget.actual_spend,
        daysElapsed: Math.min(daysElapsed, totalDays),
        totalDaysInPeriod: totalDays,
      });
      return `<tr>
        <td><b>${safe(ag.name)}</b><br><small class="muted">${safe(ag.region)}</small></td>
        <td>${fmt(approvedBudget)}</td>
        <td>${fmt(agg.budget.actual_spend)}</td>
        <td>${Metrics.formatMetric(pacing.actual_utilisation_pct, 'percent')}</td>
        <td>${fmt(approvedBudget - agg.budget.actual_spend)}</td>
        <td>${fmt(agg.budget.non_media_costs)}<br><small class="muted">Fees ${fmt(agg.totals.agency_fees)} · Creative ${fmt(agg.totals.creative_cost)} · Tax ${fmt(agg.totals.taxes_other)}</small></td>
        <td><strong>${fmt(pacing.projected_spend_estimate)}</strong> <span class="source-badge">ESTIMATE</span><br><small class="muted">${safe(pacing.assumption)}</small></td>
      </tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No budget records available.</td></tr>';
  }

  function renderSubmissions() {
    const statusF = $('statusFilter').value;
    const typeF = $('subTypeFilter').value;
    const agF = state.perms.canViewAllAgencies ? $('subAgencyFilter').value : state.profile.agency_id;

    const rows = state.submissions.filter((x) => {
      if (statusF !== 'all' && x.status !== statusF) return false;
      if (typeF !== 'all' && x.report_type !== typeF) return false;
      if (agF && agF !== 'all' && x.agency_id !== agF) return false;
      return true;
    });

    const perms = state.perms;
    $('submissionRows').innerHTML = rows.map((x) => {
      const actions = [];
      actions.push(`<button class="table-action" data-history="${safe(x.id)}">History (v${x.revision_number || 1})</button>`);
      if (perms.canUpload && x.status === 'draft' && x.submitted_by === state.user.id) {
        actions.push(`<button class="table-action approve" data-submit-draft="${safe(x.id)}">Submit Draft</button>`);
      }
      if (perms.canUpload && x.status === 'correction' && x.is_latest_revision !== false) {
        actions.push(`<button class="table-action warn" data-revise="${safe(x.id)}">Upload Revision</button>`);
      }
      if (perms.canApproveOrRequestCorrection && x.status === 'submitted') {
        actions.push(`<button class="table-action approve" data-approve="${safe(x.id)}">Approve</button>`);
        actions.push(`<button class="table-action warn" data-correct="${safe(x.id)}">Request Correction</button>`);
      }
      if (perms.canLockOrReopen && x.status === 'approved') {
        actions.push(`<button class="table-action" data-lock="${safe(x.id)}">Lock Period</button>`);
        actions.push(`<button class="table-action" data-log-correction="${safe(x.id)}">Log Correction</button>`);
      }
      if (perms.canLockOrReopen && x.status === 'locked') {
        actions.push(`<button class="table-action warn" data-reopen="${safe(x.id)}">Reopen</button>`);
      }

      return `<tr>
        <td>${new Date(x.submitted_at).toLocaleDateString('en-IN')}</td>
        <td><b>${safe(x.agencies?.name || '')}</b></td>
        <td>${safe(x.report_type.replace('_', ' '))}<br><small class="muted">v${x.revision_number || 1}${x.is_latest_revision === false ? ' (superseded)' : ''}</small></td>
        <td>${safe(x.period_start)} – ${safe(x.period_end)}<br><small class="muted">${safe(x.granularity || 'weekly')} · ${safe(x.platform)}</small></td>
        <td><span class="source-badge">${safe((x.data_source_label || 'agency_reported').replace('_', ' '))}</span></td>
        <td>Plan: ${fmt(x.planned_spend)}<br>Act: <b>${fmt(x.actual_spend)}</b></td>
        <td><span class="status ${safe(x.status)}">${safe(x.status)}</span></td>
        <td><button class="table-action" data-download="${safe(x.id)}">Download</button></td>
        <td>${actions.join(' ')}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="9" class="empty">No submissions match these filters.</td></tr>';
  }

  function renderManagementReport() {
    const from = $('dateFrom').value;
    const to = $('dateTo').value;
    const clickMetric = $('clickDefFilter').value || 'link_clicks';
    const filtered = getFilteredApprovedMetrics(from, to);

    const rowsHtml = state.agencies.map((ag) => {
      const agRows = filtered.matchedRows.filter((r) => r.agency_id === ag.id);
      const agg = Metrics.aggregateMetrics(agRows, { clickMetric });
      const outcomeSummary = ag.business_model === 'ecommerce'
        ? `Purchases: ${Metrics.formatMetric(agg.totals.purchases)} · Gross Rev: ${fmt(agg.totals.gross_revenue)} · CPA: ${Metrics.formatMetric(agg.ratios.cpa, 'currency')}`
        : `Leads: ${Metrics.formatMetric(agg.totals.leads)} · Store Visits: ${Metrics.formatMetric(agg.totals.store_visits)} · CPL: ${Metrics.formatMetric(agg.ratios.cpl, 'currency')}`;
      return `<tr>
        <td><b>${safe(ag.name)}</b> (${safe(ag.region)})</td>
        <td>${safe(ag.business_model === 'ecommerce' ? 'E-commerce' : 'Retail Store')}</td>
        <td>${fmt(agg.budget.planned_spend)}</td>
        <td>${fmt(agg.budget.actual_spend)}</td>
        <td>${Metrics.formatMetric(agg.ratios.ctr_pct, 'percent')}</td>
        <td>${outcomeSummary}</td>
        <td><span class="source-badge">${safe(agg.attribution.source_labels.join(', ') || 'None')}</span></td>
      </tr>`;
    }).join('');

    $('managementReportBody').innerHTML = `
      <div class="info-banner">${safe(filtered.granularityNotice)} · Period: <strong>${safe(from)} to ${safe(to)}</strong></div>
      <div class="table-card">
        <div class="table-scroll">
          <table>
            <thead>
              <tr><th>Agency</th><th>Business Model</th><th>Planned Spend</th><th>Actual Spend</th><th>CTR</th><th>Agency-Specific Outcomes</th><th>Data Source</th></tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderAgenciesAndUsers() {
    $('agencyCardsContainer').innerHTML = state.agencies.map((a) => `
      <article class="agency-card">
        <span class="agency-symbol">${safe(a.name.slice(0, 1))}</span>
        <h4>${safe(a.name)}</h4>
        <p>${safe(a.business_scope)}</p>
        <small>Code: ${safe(a.code)} · Model: ${safe(a.business_model)}</small>
      </article>
    `).join('');

    $('userDirectoryRows').innerHTML = state.profiles.map((u) => {
      const agName = u.agencies?.name || state.agencies.find((a) => a.id === u.agency_id)?.name || 'All / Turtle';
      return `<tr>
        <td><b>${safe(u.display_name || '—')}</b></td>
        <td>${safe(u.email || '—')}</td>
        <td><span class="source-badge">${safe(u.role)}</span></td>
        <td>${safe(agName)}</td>
        <td><span class="status ${u.active ? 'approved' : 'correction'}">${u.active ? 'Active' : 'Inactive'}</span></td>
        <td><button class="table-action" data-toggle-user="${safe(u.id)}" ${u.id === state.user.id ? 'disabled' : ''}>${u.active ? 'Deactivate' : 'Activate'}</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">No users found.</td></tr>';
  }

  function renderConfiguration() {
    $('kpiConfigRows').innerHTML = state.kpiDefinitions.map((k) => `
      <tr>
        <td><code>${safe(k.code)}</code></td>
        <td><b>${safe(k.name)}</b></td>
        <td>${safe(k.applicable_scope)}</td>
        <td>${k.target_value !== null && k.target_value !== undefined ? safe(k.target_value) : '—'}</td>
        <td><small>${safe(k.formula_description)}</small></td>
      </tr>
    `).join('');

    $('periodConfigRows').innerHTML = state.reportingPeriods.map((p) => `
      <tr>
        <td>${safe(p.financial_year)}</td>
        <td><b>${safe(p.label)}</b></td>
        <td>${safe(p.period_start)} – ${safe(p.period_end)}</td>
        <td>${new Date(p.submission_deadline).toLocaleDateString('en-IN')}</td>
        <td><span class="status ${p.is_locked ? 'locked' : 'approved'}">${p.is_locked ? 'Locked' : 'Open'}</span></td>
      </tr>
    `).join('') || '<tr><td colspan="5" class="empty">No reporting periods configured.</td></tr>';

    $('mappingConfigRows').innerHTML = state.columnMappings.map((m) => {
      const ag = state.agencies.find((a) => a.id === m.agency_id)?.name || m.agency_id;
      const fieldsCount = Object.keys(m.mapping_json || {}).length;
      return `<tr>
        <td><b>${safe(ag)}</b></td>
        <td>${safe(m.report_type)}</td>
        <td>${safe(m.template_name)} (${safe(m.template_version)})</td>
        <td>${fieldsCount} mapped columns</td>
      </tr>`;
    }).join('') || '<tr><td colspan="4" class="empty">No saved mapping profiles yet.</td></tr>';
  }

  function renderAuditLogs() {
    $('auditRows').innerHTML = state.auditLogs.map((l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleString('en-IN')}</td>
        <td><span class="source-badge">${safe(l.actor_role || 'system')}</span></td>
        <td><b>${safe(l.action)}</b></td>
        <td>${safe(l.entity_type)} · <small>${safe(l.entity_id || '')}</small></td>
        <td><small>${safe(JSON.stringify(l.details || {}))}</small></td>
      </tr>
    `).join('') || '<tr><td colspan="5" class="empty">No audit events recorded yet.</td></tr>';
  }

  function go(page) {
    const perms = state.perms || {};
    if (['agencies', 'settings', 'audit'].includes(page) && !perms.canConfigureSystem) return;
    if (page === 'upload' && !perms.canUpload) return;

    state.page = page;
    document.querySelectorAll('.page').forEach((x) => x.classList.add('hidden'));
    $(`page-${page}`)?.classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach((x) => x.classList.toggle('active', x.dataset.page === page));

    const titles = {
      overview: 'Performance overview',
      submissions: 'Submission register',
      upload: 'Upload reports',
      reports: 'Management reports',
      agencies: 'Agencies & user access',
      settings: 'Admin configuration',
      audit: 'Immutable audit log',
    };
    $('pageTitle').textContent = titles[page] || 'Workspace';
    $('breadcrumb').textContent = `WORKSPACE / ${page.toUpperCase()}`;
  }

  // Persistence helpers shared with upload.js
  async function persistSubmission(record, rawRows, normalizedRows) {
    if (state.mode === 'sandbox') {
      return state.sandboxStore.createSubmission(state.profile, record, rawRows, normalizedRows);
    }
    const { data: sub, error } = await state.client.from('submissions').insert(record).select().single();
    if (error) throw error;
    if (rawRows.length > 0) {
      const rawPayload = rawRows.map((r, i) => ({
        submission_id: sub.id,
        agency_id: record.agency_id,
        row_index: i + 1,
        raw_data: r,
      }));
      await state.client.from('submission_raw_rows').insert(rawPayload);
    }
    if (normalizedRows.length > 0) {
      const cmPayload = normalizedRows.map((m) => ({ ...m, submission_id: sub.id, agency_id: record.agency_id }));
      const { error: cmErr } = await state.client.from('campaign_metrics').insert(cmPayload);
      if (cmErr) throw cmErr;
    }
    return sub;
  }

  async function saveMappingProfile(profileObj) {
    if (state.mode === 'sandbox') {
      const rec = state.sandboxStore.saveColumnMapping(state.profile, profileObj);
      state.columnMappings.unshift(rec);
      return rec;
    }
    const { data, error } = await state.client.from('column_mappings').insert(profileObj).select().single();
    if (error) throw error;
    state.columnMappings.unshift(data);
    return data;
  }

  // Expose public namespace for upload.js
  window.TMI = { $, state, fmt, safe, configKey, toast, refreshAll, go, persistSubmission, saveMappingProfile };

  // Event wiring
  document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));

  $('datePreset').addEventListener('change', () => {
    const val = $('datePreset').value;
    if (val === 'custom') return;
    const range = Dates.getPresetRange(val, new Date());
    $('dateFrom').value = range.start;
    $('dateTo').value = range.end;
    renderOverview();
    renderManagementReport();
  });

  ['dateFrom', 'dateTo'].forEach((id) => {
    $(id).addEventListener('change', () => { $('datePreset').value = 'custom'; });
  });

  $('compareMode').addEventListener('change', () => {
    const isCustom = $('compareMode').value === 'custom';
    $('compFromWrap').classList.toggle('hidden', !isCustom);
    $('compToWrap').classList.toggle('hidden', !isCustom);
    renderOverview();
  });

  $('applyDates').addEventListener('click', () => {
    renderOverview();
    renderManagementReport();
  });

  ['statusFilter', 'subTypeFilter', 'subAgencyFilter'].forEach((id) => {
    $(id)?.addEventListener('change', renderSubmissions);
  });

  $('loginSaveConfig').addEventListener('click', () => {
    try {
      saveConfig($('loginSbUrl').value, $('loginSbKey').value);
      $('loginMessage').textContent = 'Cloud connection saved. You can now sign in.';
      toast('Cloud connection saved.');
    } catch (e) {
      $('loginMessage').textContent = e.message;
    }
  });

  $('saveConfig').addEventListener('click', () => {
    try {
      saveConfig($('sbUrl').value, $('sbKey').value);
      $('configMessage').textContent = 'Connection saved in this browser.';
      toast('Configuration saved.');
    } catch (e) {
      $('configMessage').textContent = e.message;
    }
  });

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (!state.client) connect();
      if (!state.client) throw new Error('First connect your Supabase project below, or open the synthetic sandbox.');
      $('loginMessage').textContent = 'Signing in…';
      const { data, error } = await state.client.auth.signInWithPassword({
        email: $('email').value.trim(),
        password: $('password').value,
      });
      if (error) throw error;
      await startCloudSession(data.session);
    } catch (err) {
      showLogin(err.message);
    }
  });

  $('launchSandboxBtn').addEventListener('click', async () => {
    try {
      await startSandboxSession($('sandboxRoleSelect').value);
      toast('Opened Synthetic Sandbox Preview.');
    } catch (err) {
      showLogin(err.message);
    }
  });

  $('sandboxQuickSwitch').addEventListener('change', async () => {
    try {
      await startSandboxSession($('sandboxQuickSwitch').value);
      toast(`Switched sandbox role to ${state.profile.display_name}.`);
    } catch (err) {
      toast(err.message);
    }
  });

  $('signOut').addEventListener('click', async () => {
    if (state.mode === 'cloud' && state.client) {
      await state.client.auth.signOut();
    }
    state.user = null;
    state.profile = null;
    state.perms = null;
    showLogin('You have signed out.');
  });

  // Submissions table actions
  $('submissionRows').addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    try {
      if (btn.dataset.download) {
        const sub = state.submissions.find((s) => s.id === btn.dataset.download);
        await window.TMIStorage.downloadReport(state.client, state.profile, sub, state.sandboxStore);
      } else if (btn.dataset.history) {
        const sub = state.submissions.find((s) => s.id === btn.dataset.history);
        const chain = state.submissions.filter((s) => s.id === sub.id || s.parent_submission_id === sub.id || (sub.parent_submission_id && (s.id === sub.parent_submission_id || s.parent_submission_id === sub.parent_submission_id)));
        openModal('Revision & Audit Details', `
          <p class="small-text muted">Original files are immutable. Each revision creates a new version linked to the prior submission.</p>
          <table><thead><tr><th>Rev</th><th>File</th><th>Status</th><th>Submitted</th><th>Review Note</th></tr></thead>
          <tbody>${chain.map((c) => `<tr><td>v${c.revision_number || 1}</td><td>${safe(c.file_name)}</td><td><span class="status ${safe(c.status)}">${safe(c.status)}</span></td><td>${new Date(c.submitted_at).toLocaleDateString('en-IN')}</td><td>${safe(c.review_comment || c.unlock_reason || '—')}</td></tr>`).join('')}</tbody></table>
        `);
      } else if (btn.dataset.revise) {
        const sub = state.submissions.find((s) => s.id === btn.dataset.revise);
        window.TMIUpload.startRevision(sub);
      } else if (btn.dataset.submitDraft) {
        if (state.mode === 'sandbox') {
          state.sandboxStore.submitDraft(state.profile, btn.dataset.submitDraft);
        } else {
          const { error } = await state.client.from('submissions').update({ status: 'submitted', submitted_at: new Date().toISOString() }).eq('id', btn.dataset.submitDraft);
          if (error) throw error;
        }
        toast('Draft submitted for review.');
        await refreshAll();
      } else if (btn.dataset.approve) {
        if (state.mode === 'sandbox') {
          state.sandboxStore.reviewSubmission(state.profile, btn.dataset.approve, 'approved', 'Approved by reviewer');
        } else {
          const { error } = await state.client.from('submissions').update({ status: 'approved', reviewed_by: state.user.id, reviewed_at: new Date().toISOString() }).eq('id', btn.dataset.approve);
          if (error) throw error;
        }
        toast('Submission approved.');
        await refreshAll();
      } else if (btn.dataset.correct) {
        const comment = window.prompt('Enter required correction details for the agency:');
        if (!comment || !comment.trim()) return;
        if (state.mode === 'sandbox') {
          state.sandboxStore.reviewSubmission(state.profile, btn.dataset.correct, 'correction', comment.trim());
        } else {
          const { error } = await state.client.from('submissions').update({ status: 'correction', review_comment: comment.trim(), reviewed_by: state.user.id, reviewed_at: new Date().toISOString() }).eq('id', btn.dataset.correct);
          if (error) throw error;
        }
        toast('Returned to agency for correction.');
        await refreshAll();
      } else if (btn.dataset.lock) {
        if (state.mode === 'sandbox') {
          state.sandboxStore.reviewSubmission(state.profile, btn.dataset.lock, 'locked', 'Period locked by Admin');
        } else {
          const { error } = await state.client.from('submissions').update({ status: 'locked', locked_by: state.user.id, locked_at: new Date().toISOString() }).eq('id', btn.dataset.lock);
          if (error) throw error;
        }
        toast('Submission locked.');
        await refreshAll();
      } else if (btn.dataset.reopen) {
        const reason = window.prompt('Enter mandatory reason for reopening this locked submission (min 5 chars):');
        if (!reason || reason.trim().length < 5) {
          toast('A valid reason (min 5 characters) is required to reopen a locked submission.');
          return;
        }
        if (state.mode === 'sandbox') {
          state.sandboxStore.reopenLockedSubmission(state.profile, btn.dataset.reopen, reason.trim());
        } else {
          const { error } = await state.client.from('submissions').update({ status: 'approved', unlock_reason: reason.trim() }).eq('id', btn.dataset.reopen);
          if (error) throw error;
        }
        toast('Locked submission reopened with audit trail.');
        await refreshAll();
      } else if (btn.dataset.logCorrection) {
        const subId = btn.dataset.logCorrection;
        const field = window.prompt('Field to correct (planned_spend, actual_spend, revenue, conversions, leads, store_visits):', 'actual_spend');
        if (!field) return;
        const newVal = window.prompt(`New numeric value for ${field}:`);
        if (newVal === null || newVal === '') return;
        const reason = window.prompt('Audit reason for this logged correction (min 5 chars):');
        if (!reason || reason.trim().length < 5) return;
        if (state.mode === 'sandbox') {
          state.sandboxStore.logDataCorrection(state.profile, subId, field.trim(), Number(newVal), reason.trim());
        } else {
          const sub = state.submissions.find((s) => s.id === subId);
          await state.client.from('submission_corrections').insert({
            submission_id: subId,
            agency_id: sub.agency_id,
            corrected_by: state.user.id,
            field_name: field.trim(),
            old_value: String(sub[field.trim()] ?? ''),
            new_value: String(newVal),
            reason: reason.trim(),
          });
          await state.client.from('submissions').update({ [field.trim()]: Number(newVal) }).eq('id', subId);
        }
        toast('Logged correction applied and recorded in audit trail.');
        await refreshAll();
      }
    } catch (err) {
      toast(err.message);
    }
  });

  // Management report exports
  function getExportPayload() {
    const from = $('dateFrom').value;
    const to = $('dateTo').value;
    const filtered = getFilteredApprovedMetrics(from, to);
    const agencyById = Object.fromEntries(state.agencies.map((a) => [a.id, a.name]));
    const cols = [
      { key: 'agency_name', label: 'Agency', get: (r) => agencyById[r.agency_id] || r.agency_id },
      { key: 'period_start', label: 'Period Start' },
      { key: 'period_end', label: 'Period End' },
      { key: 'granularity', label: 'Granularity' },
      { key: 'platform', label: 'Platform' },
      { key: 'campaign_name', label: 'Campaign' },
      { key: 'data_source_label', label: 'Source' },
      { key: 'planned_spend', label: 'Planned Spend (INR)' },
      { key: 'actual_spend', label: 'Actual Spend (INR)' },
      { key: 'impressions', label: 'Impressions' },
      { key: 'link_clicks', label: 'Link Clicks' },
      { key: 'purchases', label: 'Purchases' },
      { key: 'gross_revenue', label: 'Gross Revenue (INR)' },
      { key: 'leads', label: 'Leads' },
      { key: 'store_visits', label: 'Store Visits' },
    ];
    return { cols, rows: filtered.matchedRows, from, to };
  }

  $('exportCsvBtn').addEventListener('click', () => {
    const { cols, rows, from, to } = getExportPayload();
    Exporter.exportCsv(`TMI_Report_${from}_to_${to}.csv`, cols, rows);
    toast('Exported CSV report.');
  });
  $('exportXlsxBtn').addEventListener('click', () => {
    try {
      const { cols, rows, from, to } = getExportPayload();
      Exporter.exportXlsx(`TMI_Report_${from}_to_${to}.xlsx`, 'TMI_Report', cols, rows, window.XLSX);
      toast('Exported Excel (.xlsx) report.');
    } catch (err) {
      toast(err.message);
    }
  });
  $('exportPdfBtn').addEventListener('click', () => {
    try {
      Exporter.openPrintPdfReport(
        'Turtle Marketing Intelligence — Management Report',
        `Period: ${$('dateFrom').value} to ${$('dateTo').value} · Generated ${new Date().toLocaleString('en-IN')}`,
        $('managementReportBody').innerHTML
      );
    } catch (err) {
      toast(err.message);
    }
  });

  // Admin: Invite user & toggle user active state
  $('inviteUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('inviteMessage');
    try {
      const payload = {
        action: 'invite',
        display_name: $('invName').value.trim(),
        email: $('invEmail').value.trim().toLowerCase(),
        role: $('invRole').value,
        agency_id: $('invRole').value === 'agency' ? $('invAgency').value : null,
      };
      if (state.mode === 'sandbox') {
        state.sandboxStore.db.profiles.unshift({
          id: `u-synth-${Date.now()}`,
          ...payload,
          active: true,
        });
        msg.textContent = 'Synthetic user added to sandbox directory.';
      } else {
        const { data, error } = await state.client.functions.invoke('admin-manage-user', { body: payload });
        if (error || data?.error) throw new Error(data?.error || error.message);
        msg.textContent = 'User invited securely via Edge Function.';
      }
      $('inviteUserForm').reset();
      await refreshAll();
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  $('userDirectoryRows').addEventListener('click', async (e) => {
    const id = e.target.dataset.toggleUser;
    if (!id) return;
    try {
      const target = state.profiles.find((u) => u.id === id);
      if (!target) return;
      if (state.mode === 'sandbox') {
        state.sandboxStore.updateUserProfile(state.profile, id, { active: !target.active });
      } else {
        const { error } = await state.client.from('profiles').update({ active: !target.active }).eq('id', id);
        if (error) throw error;
      }
      toast(`User ${target.active ? 'deactivated' : 'activated'}.`);
      await refreshAll();
    } catch (err) {
      toast(err.message);
    }
  });

  // Admin: Save KPI Definition
  $('kpiForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const kpi = {
        code: $('kpiCode').value.trim().toUpperCase(),
        name: $('kpiName').value.trim(),
        category: $('kpiScope').value === 'retail' ? 'retail' : $('kpiScope').value === 'ecommerce' ? 'ecommerce' : 'common_media',
        applicable_scope: $('kpiScope').value,
        target_value: $('kpiTarget').value ? Number($('kpiTarget').value) : null,
        formula_description: $('kpiFormula').value.trim(),
        unit: 'number',
        visible_to_agency: true,
        visible_to_management: true,
      };
      if (state.mode === 'sandbox') {
        state.sandboxStore.saveKpiDefinition(state.profile, kpi);
      } else {
        const { error } = await state.client.from('kpi_definitions').upsert(kpi, { onConflict: 'code' });
        if (error) throw error;
      }
      $('kpiForm').reset();
      toast('KPI definition saved.');
      await refreshAll();
    } catch (err) {
      toast(err.message);
    }
  });

  // Restore saved cloud connection on startup
  const cfg = getConfig();
  if (cfg.url) { $('loginSbUrl').value = cfg.url; $('sbUrl').value = cfg.url; }
  if (cfg.key) { $('loginSbKey').value = cfg.key; $('sbKey').value = cfg.key; }
  connect();

  if (state.client) {
    state.client.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        try {
          await startCloudSession(data.session);
        } catch (err) {
          await state.client.auth.signOut();
          showLogin(err.message);
        }
      }
    });
    state.client.auth.onAuthStateChange((_event, session) => {
      if (!session && state.mode === 'cloud') {
        state.user = null;
        state.profile = null;
        showLogin();
      }
    });
  }
})();
