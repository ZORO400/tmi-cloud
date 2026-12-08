# Turtle Marketing Intelligence (TMI)

A secure, cloud-connected, multi-agency marketing performance and reporting application built for Turtle and its three agency partners:
- **Meraqi** — East region, e-commerce / online business
- **XPert** — Retail store marketing (leads, store visits, offline sales)
- **Asymmetrique** — Non-East region, e-commerce / online business

> **Status:** Ready for controlled staging/Supabase verification with synthetic data. **Do not deploy to production, invite live agencies, or upload real Turtle confidential data** until live Supabase RLS, storage isolation, MFA, and backup/restore tests have been signed off.

---

## Repository Structure
- `index.html`, `style.css` — Nixtio-inspired premium light-mode workspace (Josefin Sans + Ubuntu, responsive desktop/tablet/mobile).
- `app.js` — Multi-role application controller (Supabase Cloud Auth + optional Local Synthetic Sandbox Preview).
- `upload.js` — Structured Excel/CSV/PDF/Image upload, sheet selection, column mapping, validation, draft/revision workflow.
- `storage.js` — Private file storage upload/download helper with client-side MIME/extension/size validation and SHA-256 checksums.
- `js/security.js` — RBAC permission matrix, service-role/secret key rejection guard, file validator, SHA-256 hashing.
- `js/dates.js` — All 13 date presets (including Indian FY Apr–Mar & YTD), 5 comparison modes, period grouping, and non-fabricated granularity filtering.
- `js/metrics.js` — Weighted period-total KPI calculations, agency-specific e-commerce vs retail funnels, attribution conflict guard, budget pacing estimates, break-even ROAS.
- `js/parser.js` — Excel/CSV parser, column auto-mapper + saved profiles, strict Clicks/Link Clicks/Outbound Clicks separation, validation, duplicate & overlap detection.
- `js/exporter.js` — Filtered CSV, Excel (`.xlsx`), and print-ready Management Report PDF export.
- `js/sandbox-backend.js` — In-memory synthetic sandbox enforcing the same RLS/immutability rules as `supabase-schema.sql` for local testing.
- `supabase-schema.sql` — Full PostgreSQL schema (11 tables), RLS policies, private `tmi-reports` bucket, locked-period triggers, and automatic audit logging.
- `supabase/migrations/001_rollback.sql` — Documented SQL rollback script.
- `supabase/functions/admin-manage-user/index.ts` — Secure Deno Edge Function for admin-only user invitation and role assignment.
- `tests/` — Automated Node.js test suite (`npm test`).
- `.env.example` — Environment variable template (never commit real secrets).

---

## Local Testing & Verification

Run the full automated test suite (Node.js 18+ required, zero external npm dependencies):
```bash
npm test
```

Preview locally (including the **Synthetic Sandbox** to test Turtle Admin, Meraqi, XPert, Asymmetrique, Management Viewer, and Turtle Analyst roles before connecting Supabase):
```bash
npm run serve
# Open http://localhost:8080
```

---

## Staging / Supabase Cloud Setup

1. **Create a Supabase project** under Turtle-controlled credentials (separate staging and production projects).
2. **Run `supabase-schema.sql`** in the Supabase SQL Editor.
3. **Disable public sign-ups** in *Authentication → Providers → Email* (invite-only). Enable **MFA (TOTP)** for all Admin accounts before production.
4. **Provision the first Turtle Admin**:
   - Invite the Turtle Admin email in *Authentication → Users*.
   - Run the activation SQL from Section 8 of `supabase-schema.sql`.
5. **Deploy the Admin User Provisioning Edge Function**:
   ```bash
   supabase functions deploy admin-manage-user
   supabase secrets set SUPABASE_URL=https://<project-ref>.supabase.co
   supabase secrets set SUPABASE_ANON_KEY=<public-anon-key>
   supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
   ```
   *Never put `SUPABASE_SERVICE_ROLE_KEY` in frontend code, GitHub, or browser `localStorage`.*
6. **Connect the frontend**:
   - Host the static frontend on Vercel, Netlify, or Cloudflare Pages (connected to the private GitHub repo).
   - Open the app, expand **First-time setup · Connect Supabase cloud project**, and enter only the Project URL and **public anon/publishable key**.
7. **Verify RLS & Storage Isolation before any real data**:
   - Provision test accounts for Admin, Meraqi, XPert, Asymmetrique, Management, and Analyst.
   - Verify each agency can only read/upload its own rows and files in `tmi-reports`, Management is strictly read-only, and inactive users are blocked.

---

## Backup, Restore & Rollback
- **Backups:** Enable Supabase Point-in-Time Recovery (PITR) or scheduled daily `pg_dump` backups before pilot launch. Test restoring a staging snapshot to verify table schemas, RLS policies, and `tmi-reports` storage objects.
- **Rollback:** Before applying schema updates, take a `pg_dump` snapshot. To roll back Schema v2 additions in a dev/staging environment, run `supabase/migrations/001_rollback.sql`.

---

## Remaining Limitations (Pre-Production Checklist)
- **Live Supabase Verification Pending:** Automated tests verify all security rules, calculations, date filters, parsing, and simulated RLS locally; live end-to-end verification against a real Turtle-owned Supabase project (including Edge Function deployment, MFA enforcement, and signed URL downloads across 5 test accounts) must be completed before pilot launch.
- **Server-Side Excel Parsing & Malware Scanning:** Excel/CSV parsing currently runs client-side with SheetJS + strict validation; for production untrusted uploads, add server-side malware scanning (e.g., ClamAV/cloud AV hook) and optional server-side parsing in an Edge Function.
- **Phase 2 & 3 Integrations:** Meta Ads API, Google Ads API, GA4, e-commerce backend, and retail POS reconciliation are intentionally not connected in Phase 1 (backend/POS-verified metrics display `Not Connected`).
- **Notifications & Rate Limiting:** Automated email reminders/escalations and edge rate limiting should be enabled in Supabase/Vercel before inviting external agencies.
