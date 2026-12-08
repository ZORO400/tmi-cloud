/* Turtle Marketing Intelligence - Structured Upload, Column Mapping & Revision Workflow */
(() => {
  const { $, safe, toast } = window.TMI;
  const Parser = window.TMIParser;
  const Security = window.TMISecurity;
  const form = $('uploadForm');
  if (!form) return;

  const uploadState = {
    file: null,
    checksum: null,
    sheets: [],
    activeSheetIdx: 0,
    mapping: {},
    validation: null,
    overlapCheck: null,
  };

  function resetUploadState() {
    uploadState.file = null;
    uploadState.checksum = null;
    uploadState.sheets = [];
    uploadState.activeSheetIdx = 0;
    uploadState.mapping = {};
    uploadState.validation = null;
    uploadState.overlapCheck = null;
    $('fileName').textContent = 'No file selected';
    $('fileChecksumBadge').classList.add('hidden');
    $('mapperSection').classList.add('hidden');
    $('overlapWarningBox').classList.add('hidden');
    $('confirmOverlapCheckbox').checked = false;
    $('parentSubmissionId').value = '';
    $('revisionBanner').classList.add('hidden');
    $('cancelRevisionBtn').classList.add('hidden');
    $('uploadHeading').textContent = 'Submit a report';
  }

  window.TMIUpload = {
    startRevision(submission) {
      resetUploadState();
      $('parentSubmissionId').value = submission.id;
      $('reportType').value = submission.report_type;
      $('platform').value = submission.platform || 'Not applicable';
      $('periodStart').value = submission.period_start;
      $('periodEnd').value = submission.period_end;
      $('granularity').value = submission.granularity || 'weekly';
      $('dataSourceLabel').value = submission.data_source_label || 'agency_reported';
      $('attributionWindow').value = submission.attribution_window || '';
      $('campaignContext').value = submission.campaign_context || '';
      $('uploadHeading').textContent = `Upload Revision v${(submission.revision_number || 1) + 1}`;
      $('revisionBanner').innerHTML = `<strong>Revision Mode:</strong> Uploading a revised version of <em>${safe(submission.file_name)}</em> (v${submission.revision_number || 1}). Original file remains immutable. Review note: "${safe(submission.review_comment || 'Correction requested')}"`;
      $('revisionBanner').classList.remove('hidden');
      $('cancelRevisionBtn').classList.remove('hidden');
      window.TMI.go('upload');
    },
    resetUploadState,
  };

  $('cancelRevisionBtn').addEventListener('click', () => {
    form.reset();
    resetUploadState();
  });

  function populateSavedProfiles() {
    const sel = $('savedProfileSelect');
    const reportType = $('reportType').value;
    const profiles = (window.TMI.state.columnMappings || []).filter(
      (m) => m.report_type === reportType && (!window.TMI.state.profile?.agency_id || m.agency_id === window.TMI.state.profile.agency_id)
    );
    sel.innerHTML = '<option value="">Auto-detect headers</option>' +
      profiles.map((p) => `<option value="${safe(p.id)}">${safe(p.template_name)} (${safe(p.template_version)})</option>`).join('');
  }

  function renderMappingGrid() {
    const sheet = uploadState.sheets[uploadState.activeSheetIdx];
    if (!sheet) return;
    const headers = sheet.headers || [];
    const optionsHtml = '<option value="">— Not mapped —</option>' +
      headers.map((h) => `<option value="${safe(h)}">${safe(h)}</option>`).join('');

    $('mappingGrid').innerHTML = Parser.CANONICAL_FIELDS.map((f) => {
      const selected = uploadState.mapping[f.key] || '';
      return `<label>${safe(f.label)}<select data-canonical="${safe(f.key)}">${optionsHtml}</select></label>`;
    }).join('');

    $('mappingGrid').querySelectorAll('select[data-canonical]').forEach((sel) => {
      sel.value = uploadState.mapping[sel.dataset.canonical] || '';
      sel.addEventListener('change', () => {
        uploadState.mapping[sel.dataset.canonical] = sel.value || '';
        runValidation();
      });
    });
  }

  function runValidation() {
    const sheet = uploadState.sheets[uploadState.activeSheetIdx];
    if (!sheet) return;
    const ctx = {
      reportType: $('reportType').value,
      periodStart: $('periodStart').value,
      periodEnd: $('periodEnd').value,
      granularity: $('granularity').value,
      defaultPlatform: $('platform').value,
      dataSourceLabel: $('dataSourceLabel').value,
      attributionWindow: $('attributionWindow').value.trim() || 'Unspecified',
      agencyId: window.TMI.state.profile?.agency_id || null,
    };
    const res = Parser.mapAndValidateRows(sheet.rawRows, uploadState.mapping, ctx);
    uploadState.validation = res;

    // Auto-fill summary fields from validated rows
    if (res.summary) {
      $('plannedSpend').value = res.summary.planned_spend || 0;
      $('actualSpend').value = res.summary.actual_spend || 0;
      $('nonMediaCost').value = (res.summary.agency_fees || 0) + (res.summary.creative_cost || 0) + (res.summary.taxes_other || 0);
      $('revenue').value = res.summary.revenue || 0;
      $('conversions').value = res.summary.conversions || 0;
    }

    let html = '';
    if (res.ok) {
      html += `<div class="val-ok">✓ Validation passed: ${res.normalizedRows.length} normalized rows ready (raw headers preserved separately).</div>`;
    } else {
      html += `<div class="val-err"><strong>✕ ${res.errors.length} blocking validation error(s):</strong><ul>` +
        res.errors.slice(0, 12).map((e) => `<li>${safe(e)}</li>`).join('') + '</ul></div>';
    }
    if (res.warnings.length > 0) {
      html += `<div class="val-warn" style="margin-top:8px"><strong>⚠ ${res.warnings.length} warning(s):</strong><ul>` +
        res.warnings.slice(0, 8).map((w) => `<li>${safe(w)}</li>`).join('') + '</ul></div>';
    }
    $('validationReport').innerHTML = html;

    // Duplicate & overlapping period detection
    const overlap = Parser.detectDuplicatesAndOverlaps(window.TMI.state.submissions || [], {
      agency_id: window.TMI.state.profile?.agency_id,
      report_type: ctx.reportType,
      platform: ctx.defaultPlatform,
      period_start: ctx.periodStart,
      period_end: ctx.periodEnd,
      checksum_sha256: uploadState.checksum,
      parent_submission_id: $('parentSubmissionId').value || null,
    });
    uploadState.overlapCheck = overlap;
    if (overlap.hasDuplicateFile || overlap.hasOverlap) {
      const reasons = [];
      if (overlap.hasDuplicateFile) reasons.push(`identical file checksum matches "${overlap.duplicateFileMatches[0].file_name}"`);
      if (overlap.hasOverlap) reasons.push(`reporting period overlaps existing ${overlap.overlappingPeriodMatches[0].report_type} (${overlap.overlappingPeriodMatches[0].period_start} to ${overlap.overlappingPeriodMatches[0].period_end})`);
      $('overlapWarningText').textContent = `Warning: ${reasons.join(' and ')}. Check to confirm you intentionally want to submit this record.`;
      $('overlapWarningBox').classList.remove('hidden');
    } else {
      $('overlapWarningBox').classList.add('hidden');
    }
  }

  async function handleFileSelected() {
    const file = $('reportFile').files[0];
    if (!file) {
      resetUploadState();
      return;
    }
    const reportType = $('reportType').value;
    const check = Security.validateUploadFile(file, reportType);
    if (!check.ok) {
      $('uploadMessage').textContent = check.error;
      $('fileName').textContent = 'Invalid file selected';
      $('mapperSection').classList.add('hidden');
      return;
    }

    $('uploadMessage').textContent = '';
    uploadState.file = file;
    $('fileName').textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    uploadState.checksum = await Security.computeSha256(file);
    $('fileChecksumBadge').textContent = `SHA-256: ${uploadState.checksum.slice(0, 12)}…`;
    $('fileChecksumBadge').classList.remove('hidden');

    if (['xlsx', 'xls', 'csv'].includes(check.ext)) {
      try {
        if (check.ext === 'csv') {
          const text = await file.text();
          const parsed = Parser.parseCsvText(text);
          uploadState.sheets = [{ name: 'CSV', headers: parsed.headers, rawRows: parsed.rawRows }];
        } else {
          const buf = await file.arrayBuffer();
          const wb = Parser.parseWorkbookBuffer(buf, window.XLSX);
          uploadState.sheets = wb.sheets;
        }
        uploadState.activeSheetIdx = 0;
        $('sheetSelect').innerHTML = uploadState.sheets
          .map((s, i) => `<option value="${i}">${safe(s.name)} (${s.rawRows.length} rows)</option>`)
          .join('');
        populateSavedProfiles();
        const firstHeaders = uploadState.sheets[0]?.headers || [];
        uploadState.mapping = Parser.suggestColumnMapping(firstHeaders);
        renderMappingGrid();
        $('mapperSection').classList.remove('hidden');
        runValidation();
      } catch (err) {
        $('uploadMessage').textContent = `File parse error: ${err.message}`;
        $('mapperSection').classList.add('hidden');
      }
    } else {
      // PDF or supporting image
      uploadState.sheets = [];
      uploadState.validation = { ok: true, errors: [], warnings: [], normalizedRows: [], summary: null };
      $('mapperSection').classList.add('hidden');
    }
  }

  $('reportFile').addEventListener('change', handleFileSelected);
  $('sheetSelect').addEventListener('change', () => {
    uploadState.activeSheetIdx = Number($('sheetSelect').value || 0);
    const headers = uploadState.sheets[uploadState.activeSheetIdx]?.headers || [];
    uploadState.mapping = Parser.suggestColumnMapping(headers);
    renderMappingGrid();
    runValidation();
  });
  $('savedProfileSelect').addEventListener('change', () => {
    const id = $('savedProfileSelect').value;
    const sheet = uploadState.sheets[uploadState.activeSheetIdx];
    if (!sheet) return;
    const saved = (window.TMI.state.columnMappings || []).find((m) => m.id === id);
    uploadState.mapping = Parser.suggestColumnMapping(sheet.headers, saved?.mapping_json || null);
    renderMappingGrid();
    runValidation();
  });
  ['reportType', 'periodStart', 'periodEnd', 'granularity', 'platform'].forEach((id) => {
    $(id)?.addEventListener('change', () => {
      if (uploadState.sheets.length > 0) {
        populateSavedProfiles();
        runValidation();
      }
    });
  });

  $('saveMappingProfileBtn').addEventListener('click', async () => {
    try {
      const name = window.prompt('Name this reusable column mapping profile (e.g. "Meraqi Meta Weekly v1"):');
      if (!name || !name.trim()) return;
      const sheet = uploadState.sheets[uploadState.activeSheetIdx];
      await window.TMI.saveMappingProfile({
        agency_id: window.TMI.state.profile.agency_id,
        report_type: $('reportType').value,
        template_name: name.trim(),
        template_version: 'v1',
        sheet_name: sheet?.name || 'Sheet1',
        mapping_json: { ...uploadState.mapping },
        required_fields: Object.keys(uploadState.mapping).filter((k) => uploadState.mapping[k]),
        is_default: false,
      });
      populateSavedProfiles();
      toast('Column mapping profile saved.');
    } catch (err) {
      toast(err.message);
    }
  });

  async function submitWorkflow(targetStatus) {
    const msg = $('uploadMessage');
    msg.textContent = targetStatus === 'draft' ? 'Saving draft…' : 'Uploading and validating…';
    try {
      const { client, user, profile, sandboxStore } = window.TMI.state;
      const perms = Security.getPermissions(profile);
      if (!perms.canUpload) throw new Error('Active agency account required to upload reports.');

      const file = uploadState.file || $('reportFile').files[0];
      if (!file) throw new Error('Please select a report file.');

      const start = $('periodStart').value;
      const end = $('periodEnd').value;
      if (!start || !end || start > end) throw new Error('Enter a valid reporting date range.');

      if (uploadState.sheets.length > 0) {
        runValidation();
        if (!uploadState.validation?.ok) {
          throw new Error('Resolve all blocking validation errors before submitting.');
        }
        if ((uploadState.overlapCheck?.hasDuplicateFile || uploadState.overlapCheck?.hasOverlap) && !$('confirmOverlapCheckbox').checked) {
          throw new Error('Please review and confirm the duplicate/overlapping period warning before submitting.');
        }
      }

      const fileMeta = await window.TMIStorage.uploadReport(client, profile, user, file, $('reportType').value, sandboxStore);
      const sheet = uploadState.sheets[uploadState.activeSheetIdx];
      const rawRows = sheet ? sheet.rawRows : [];
      const normalizedRows = uploadState.validation?.normalizedRows || [];
      const sum = uploadState.validation?.summary;

      const record = {
        agency_id: profile.agency_id,
        submitted_by: user.id,
        report_type: $('reportType').value,
        platform: $('platform').value,
        campaign_context: $('campaignContext').value.trim() || null,
        period_start: start,
        period_end: end,
        granularity: $('granularity').value,
        data_source_label: $('dataSourceLabel').value,
        attribution_window: $('attributionWindow').value.trim() || 'Unspecified',
        planned_spend: Number($('plannedSpend').value || sum?.planned_spend || 0),
        actual_spend: Number($('actualSpend').value || sum?.actual_spend || 0),
        agency_fees: Number(sum?.agency_fees || 0),
        creative_cost: Number(sum?.creative_cost || 0),
        taxes_other: Number(sum?.taxes_other || 0),
        revenue: Number($('revenue').value || sum?.revenue || 0),
        conversions: Number($('conversions').value || sum?.conversions || 0),
        leads: Number(sum?.leads || 0),
        store_visits: Number(sum?.store_visits || 0),
        notes: $('notes').value.trim() || null,
        ...fileMeta,
        parser_version: Parser.PARSER_VERSION,
        original_headers: sheet ? sheet.headers : null,
        row_count: normalizedRows.length,
        validation_summary: uploadState.validation ? { warnings: uploadState.validation.warnings.length, skipped_totals: uploadState.validation.skippedTotalRows } : null,
        parent_submission_id: $('parentSubmissionId').value || null,
        status: targetStatus,
      };

      await window.TMI.persistSubmission(record, rawRows, normalizedRows);
      form.reset();
      resetUploadState();
      msg.textContent = '';
      toast(targetStatus === 'draft' ? 'Draft saved.' : 'Report submitted for Turtle review.');
      await window.TMI.refreshAll();
      window.TMI.go('submissions');
    } catch (err) {
      msg.textContent = err.message;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitWorkflow('submitted');
  });

  $('saveDraftBtn').addEventListener('click', () => {
    submitWorkflow('draft');
  });
})();
