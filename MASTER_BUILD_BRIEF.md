# Turtle Marketing Intelligence (TMI) - Master Build Brief

## 1. Project objective
Build a secure, cloud-based, multi-agency marketing performance and reporting application owned by Turtle. This must be a real shared application, not a browser-only mockup. Three external agencies and Turtle users must sign in from different locations and work in one shared system.

## 2. Agencies and business scope
- Meraqi: East region, e-commerce / online business.
- XPert: retail store marketing; campaigns intended to generate store leads, visits and offline sales.
- Asymmetrique: Non-East region, e-commerce / online business.

Do not compare all agencies using identical outcome KPIs. Shared media-delivery metrics can be compared, while business outcome metrics must be agency-specific.

## 3. User roles and access
- Super Admin (Turtle): access to all agencies, all submissions, settings, users, approvals, reports, audit history and configuration.
- Agency user: access only to their own agency's workspace, files, submissions, tasks and reports. Must not read another agency's records or files.
- Management viewer: read-only access to consolidated and agency-level dashboards, as granted by Turtle.
- Optional Turtle analyst: read access to all reporting plus ability to review submissions, without permission to change security settings.

Use individual accounts per person, not shared agency passwords. Disable public self-registration. Provision accounts through a secure admin-only server function or trusted backend process. Never expose a service-role key in browser code.

## 4. Core agency workflow
Each agency must be able to:
1. Sign in securely.
2. View its own dashboard and reporting deadlines.
3. Upload an approved media plan (XLSX, XLS, CSV, PDF).
4. Upload actual ads spend exports (XLSX, XLS, CSV; Meta and Google exports where possible).
5. Upload weekly performance results (XLSX, XLS, CSV, PDF).
6. Upload supporting evidence such as invoices, screenshots or campaign summaries.
7. Enter reporting period, platform, campaign context and notes.
8. See upload validation errors before submission.
9. Submit reports for Turtle review.
10. See status: Draft, Submitted, Correction Required, Approved, Locked, Overdue.
11. Respond to correction requests and upload revised versions while preserving history.

Original uploaded files must be retained privately. Do not overwrite the original submission when a revision is uploaded.

## 5. Admin workflow
Turtle Admin must be able to:
- View all agencies and consolidated reporting.
- Create, deactivate and manage users and assign roles/agency memberships.
- Review, approve or return submissions for correction.
- View/download original uploaded files.
- Configure reporting periods, financial year, deadlines and targets.
- Configure KPI definitions, formulas, visibility and agency applicability.
- Configure and save Excel column mappings for each agency and report type.
- Configure upload templates and required fields.
- Configure dashboard widgets and saved report views.
- Export filtered data to Excel/CSV/PDF.
- View audit history for logins, uploads, approvals, data edits and configuration changes.
- Reopen locked periods with a recorded reason.
- Correct data only through a logged correction workflow; never silently edit submitted source data.

## 6. Required reporting and date filters
All reporting views must support:
- Today, Yesterday, Last 7 days, Last 14 days, Last 30 days.
- This week, Last week, This month, Last month.
- This quarter, Last quarter, Financial year (April-March), Year to date.
- Custom start date and end date.
- Comparison to previous period, previous week, previous month, same period last year, and custom comparison period.
- Filters for agency, region, platform, campaign, report type and status where applicable.
- Daily, weekly, monthly, quarterly and financial-year grouping.

Store daily-grain campaign data wherever available. If an agency only provides weekly/monthly totals, show that the data is aggregated and do not imply exact daily performance for a partial date range. Custom date filtering must not fabricate daily splits.

## 7. Data and KPI requirements
Common media metrics:
- Planned spend, actual spend, committed spend, budget remaining, budget utilisation and spend variance.
- Impressions, reach, frequency, clicks, link clicks, outbound clicks, CTR, CPC and CPM.
- Landing page views and website sessions where available.

E-commerce metrics for Meraqi and Asymmetrique:
- Product views, add to cart, checkout, purchases, conversion rate, orders, gross revenue, net revenue, refunds/returns/RTO where available, CAC/CPA, AOV, platform-attributed ROAS and backend-verified revenue.

Retail metrics for XPert:
- Leads, qualified leads, cost per lead, store visits, verified store visits, store-level sales and offline attribution where available.

Do not invent unavailable data. Display N/A or Not Connected. Distinguish agency-reported, ad-platform-attributed, GA4-attributed and Turtle backend/POS-verified metrics. Do not add platform-attributed revenue across Meta and Google as if it were unique revenue. Add clear attribution-window and source labels.

Calculate ratios from period totals, not averages of daily percentages:
- CTR = clicks / impressions * 100 (label the click definition used).
- CPC = spend / clicks.
- CPM = spend / impressions * 1000.
- ROAS = attributed revenue / ad spend.
- CPA = ad spend / conversions.
- Budget utilisation = actual spend / approved planned spend * 100.
- Spend variance = approved plan - actual spend.
- Conversion rate = conversions / the explicitly selected denominator.
Handle divide-by-zero and missing data safely.

## 8. Budget and profitability
Track media spend separately from agency fees, creative production, taxes and other costs. Provide approved annual/monthly/weekly budgets, committed spend, actual spend, remaining budget, pacing and forecast. Forecasts must be labelled as estimates and explain their assumptions.

Future profitability module may include net revenue, COGS, gross margin, fulfilment/payment costs, returns and contribution after advertising. Break-even ROAS must use an approved contribution margin assumption. Do not claim profitability from ROAS alone.

## 9. Excel/file processing
- Support XLSX, XLS, CSV, PDF and supporting image files as appropriate.
- Parse workbook sheet names and headers; let user choose the relevant sheet when ambiguous.
- Provide column mapping preview and validation before submission.
- Preserve original file, original headers, upload timestamp, uploader, checksum, file size and parser version.
- Detect duplicate files/submissions and overlapping periods; warn and require confirmation rather than silently dropping data.
- Validate date ranges, currency, numeric values, missing mandatory fields, totals and duplicate rows.
- Do not assume that Clicks, Link Clicks and Outbound Clicks mean the same thing.
- Save reusable mapping profiles by agency, report type and template version.
- Keep imported raw rows separate from normalised reporting tables.

## 10. Security and production requirements
- Use Supabase Auth (or equivalent managed authentication), PostgreSQL and private object storage.
- Enforce tenant/agency isolation at database level with Row Level Security on every relevant table and storage object path.
- Admin access must be checked server-side/database-side, not merely by hiding UI elements.
- Public sign-up disabled; MFA required for admins before production.
- Never put service-role/secret keys in HTML, JavaScript, GitHub or browser storage.
- Validate file extension, MIME type, size and content; scan files for malware before production use.
- Use signed, short-lived download URLs for private files.
- Add audit logs, backups, restore testing, retention policy, rate limiting and error monitoring.
- Use separate development, staging and production environments.
- No real Turtle/agency data until access isolation has been tested using separate accounts for all roles.

## 11. Integrations - phased
Phase 1: manual agency uploads with standardised parsing and admin approval.
Phase 2: Meta Ads API, Google Ads API and GA4 integration with read-only access and reconciliation against agency uploads.
Phase 3: Turtle e-commerce backend, retail POS, CRM/store lead tracking and finance/invoice reconciliation.
Never claim a platform integration is live until credentials, permissions, data sync and reconciliation have been tested.

## 12. Agency scorecard and operations - later phases
- Configurable agency scorecard with business KPI achievement, cost efficiency, budget adherence, reporting accuracy, timeliness, execution and strategic recommendations.
- Do not use a single universal score for e-commerce and retail; allow different weights and targets by agency.
- Task tracking with owner, priority, deadline, status, comments, attachments and escalation.
- Email/in-app reminders and weekly management report.

## 13. AI assistant - future phase
Add an assistant only after reliable source data and permissions exist. It must answer from authorised data only, cite the selected period and source, distinguish facts from recommendations, disclose missing data, and never fabricate metrics or claim actions were taken when they were not.

## 14. UI/UX direction
Primary visual reference: https://dribbble.com/shots/26081670-Dashboard-UI-Design-AI-Assistant
Create an original Turtle interface inspired by the reference, not a pixel-for-pixel copy.
- Premium, minimal, light interface with cool lavender/blue-grey surfaces, restrained accents, rounded cards and subtle depth.
- Josefin Sans for brand headings; Ubuntu for interface, tables and data.
- Spacious layout, clear hierarchy, restrained glass effects and subtle animation.
- Keep dense reporting tables highly readable and accessible; avoid excessive blur/transparency.
- Responsive desktop/tablet/mobile layouts.
- Separate agency, admin and management navigation.
- Custom date range and comparison controls should be visible in reporting views.

## 15. Recommended technical architecture
- Source control: Turtle-owned private GitHub repository.
- Frontend: Next.js/React or a well-structured static frontend if justified.
- Hosting: Vercel or another production host connected to GitHub.
- Backend/database/auth/storage: Supabase (PostgreSQL, Auth, private Storage, RLS).
- Secure server functions/Edge Functions for user provisioning, privileged actions and notifications.
- Excel parsing: server-side parsing for untrusted uploads where possible; validate all input.
- Keep environment secrets in hosting provider secrets, never in repository.

GitHub Pages alone is not sufficient for this application. It can host a public static frontend but cannot provide secure server-side authentication, shared database or protected upload processing. Do not present a GitHub Pages-only site as a live multi-agency portal.

## 16. Existing starter files
The accompanying starter bundle contains:
- index.html
- style.css
- app.js
- upload.js
- storage.js
- supabase-schema.sql
- README.md

Treat these as a starter only. First inspect every file, run it, identify bugs and missing functionality, and then improve it. Do not claim production readiness. The current starter has basic Supabase login, profile role checks, agency-scoped submission UI, upload workflow, basic date filtering and a SQL schema with agencies/profiles/submissions/RLS/storage setup. It does not yet implement the complete campaign-level analytics engine, robust per-agency template mapping, in-app account provisioning, full audit logs, integrations, notification service or full admin configuration builder.

## 17. Required first development tasks
1. Inspect the repository and all existing files before editing.
2. Confirm the repository branch and preserve existing work.
3. Run the app locally or in a safe preview and report actual test results.
4. Review the SQL schema and test RLS with separate Admin, Meraqi, XPert, Asymmetrique and Management accounts.
5. Fix security defects before adding features.
6. Implement a clean, responsive login and role-based workspaces.
7. Complete secure media plan, ads spend, performance and supporting-file uploads.
8. Implement file validation, raw-file retention, column mapping and approval/revision history.
9. Implement accurate custom date filtering and period comparisons with explicit daily/aggregated data granularity.
10. Build admin configuration for agencies, users, reporting periods, KPI definitions, targets and mappings.
11. Add tests for access isolation, upload validation, calculations, date filters and approval workflows.
12. Document exact setup, deployment, environment variables, migration and rollback steps.
13. Do not deploy to production, expose credentials, invite agencies or use real data without explicit Turtle approval.

## 18. Acceptance criteria
The application is ready for controlled pilot only when:
- Each of the three agency accounts can sign in and see only its own data/files.
- Turtle Admin can see all agencies and manage submissions.
- Management users have read-only permissions as configured.
- Each agency can upload a media plan, ads spend report and performance report.
- Admin can review, approve or request correction, with revision history retained.
- Custom date ranges and comparisons work accurately without fabricated daily values.
- Dashboard calculations reconcile to the underlying approved records.
- RLS and storage isolation tests pass for every role.
- Backups and restore are tested.
- No secret keys are present in client code or Git history.
- Setup and operating documentation is complete.

The coding agent should communicate progress in concrete deliverables, avoid repeatedly asking the user to manually create code files, and ask only for credentials or business decisions that cannot be inferred. Never ask the user to paste secret keys into chat.
