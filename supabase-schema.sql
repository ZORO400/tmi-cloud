-- Turtle Marketing Intelligence (TMI) - Production-Oriented Supabase Schema (v2)
-- Run in Supabase SQL Editor BEFORE inviting agency users.
-- IMPORTANT: Never expose the Supabase service_role key in browser code, GitHub, or localStorage.

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. CORE TABLES: AGENCIES & PROFILES
-- ============================================================================

create table if not exists public.agencies (
  id uuid primary key,
  code text unique not null,
  name text unique not null,
  region text not null,
  business_model text not null check (business_model in ('ecommerce', 'retail')),
  business_scope text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.agencies (id, code, name, region, business_model, business_scope) values
  ('11111111-1111-4111-8111-111111111111', 'MERAQI', 'Meraqi', 'East', 'ecommerce', 'East - E-commerce'),
  ('22222222-2222-4222-8222-222222222222', 'XPERT', 'XPert', 'Retail Stores', 'retail', 'Retail store marketing'),
  ('33333333-3333-4333-8333-333333333333', 'ASYM', 'Asymmetrique', 'Non-East', 'ecommerce', 'Non-East - E-commerce')
on conflict (id) do update set
  name = excluded.name,
  region = excluded.region,
  business_model = excluded.business_model,
  business_scope = excluded.business_scope,
  updated_at = now();

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  role text not null default 'agency' check (role in ('admin', 'agency', 'management', 'analyst')),
  agency_id uuid references public.agencies(id),
  active boolean not null default false,
  mfa_enforced boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_role_requires_agency check (role <> 'agency' or agency_id is not null or active = false)
);

create or replace function public.tmi_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_agencies_updated_at on public.agencies;
create trigger trg_agencies_updated_at before update on public.agencies
for each row execute procedure public.tmi_touch_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at before update on public.profiles
for each row execute procedure public.tmi_touch_updated_at();

-- New invited users receive an INACTIVE profile until Admin assigns role/agency and activates.
create or replace function public.tmi_create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role, active)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    'agency',
    false
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists tmi_auth_user_created on auth.users;
create trigger tmi_auth_user_created after insert on auth.users
for each row execute procedure public.tmi_create_profile_for_new_user();

-- ============================================================================
-- 2. SECURITY DEFINER ROLE HELPERS (avoid recursive RLS on profiles)
-- ============================================================================

create or replace function public.tmi_is_active_user()
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active = true
  );
$$;

create or replace function public.tmi_is_admin()
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.active = true
  );
$$;

create or replace function public.tmi_is_reviewer()
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('admin', 'analyst') and p.active = true
  );
$$;

create or replace function public.tmi_is_management()
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('admin', 'management', 'analyst') and p.active = true
  );
$$;

create or replace function public.tmi_my_agency_id()
returns uuid language sql stable security definer set search_path = public set row_security = off
as $$
  select p.agency_id from public.profiles p
  where p.id = auth.uid() and p.role = 'agency' and p.active = true
  limit 1;
$$;

-- ============================================================================
-- 3. ADMIN CONFIGURATION: REPORTING PERIODS, KPI DEFINITIONS, COLUMN MAPPINGS
-- ============================================================================

create table if not exists public.reporting_periods (
  id uuid primary key default gen_random_uuid(),
  financial_year text not null, -- e.g. 'FY 2026-27' (Apr-Mar)
  label text not null,
  period_start date not null,
  period_end date not null,
  submission_deadline timestamptz not null,
  is_locked boolean not null default false,
  locked_by uuid references auth.users(id),
  locked_at timestamptz,
  unlock_reason text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_rp_dates check (period_end >= period_start)
);

drop trigger if exists trg_reporting_periods_updated_at on public.reporting_periods;
create trigger trg_reporting_periods_updated_at before update on public.reporting_periods
for each row execute procedure public.tmi_touch_updated_at();

create table if not exists public.agency_budgets (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  reporting_period_id uuid references public.reporting_periods(id) on delete set null,
  financial_year text not null,
  period_start date not null,
  period_end date not null,
  approved_media_budget numeric(14,2) not null default 0 check (approved_media_budget >= 0),
  committed_spend numeric(14,2) not null default 0 check (committed_spend >= 0),
  agency_fee_budget numeric(14,2) not null default 0 check (agency_fee_budget >= 0),
  creative_budget numeric(14,2) not null default 0 check (creative_budget >= 0),
  taxes_other_budget numeric(14,2) not null default 0 check (taxes_other_budget >= 0),
  contribution_margin_pct numeric(5,2) check (contribution_margin_pct is null or (contribution_margin_pct > 0 and contribution_margin_pct <= 100)),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_budget_dates check (period_end >= period_start)
);

drop trigger if exists trg_agency_budgets_updated_at on public.agency_budgets;
create trigger trg_agency_budgets_updated_at before update on public.agency_budgets
for each row execute procedure public.tmi_touch_updated_at();

create table if not exists public.kpi_definitions (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  category text not null check (category in ('common_media', 'ecommerce', 'retail', 'budget')),
  formula_description text not null,
  unit text not null default 'number' check (unit in ('currency', 'percent', 'number', 'ratio')),
  applicable_scope text not null default 'all' check (applicable_scope in ('all', 'ecommerce', 'retail', 'MERAQI', 'XPERT', 'ASYM')),
  target_value numeric(14,4),
  higher_is_better boolean not null default true,
  visible_to_agency boolean not null default true,
  visible_to_management boolean not null default true,
  active boolean not null default true,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_kpi_definitions_updated_at on public.kpi_definitions;
create trigger trg_kpi_definitions_updated_at before update on public.kpi_definitions
for each row execute procedure public.tmi_touch_updated_at();

-- Seed baseline KPI definitions (agency-specific outcome separation)
insert into public.kpi_definitions (code, name, category, formula_description, unit, applicable_scope, higher_is_better) values
  ('BUDGET_UTIL', 'Budget Utilisation', 'budget', 'actual_spend / approved_planned_spend * 100', 'percent', 'all', true),
  ('CTR_LINK', 'Link CTR', 'common_media', 'link_clicks / impressions * 100', 'percent', 'all', true),
  ('CPC_LINK', 'Cost per Link Click', 'common_media', 'actual_spend / link_clicks', 'currency', 'all', false),
  ('CPM', 'CPM', 'common_media', 'actual_spend / impressions * 1000', 'currency', 'all', false),
  ('ECOM_ROAS', 'Platform-Attributed ROAS', 'ecommerce', 'attributed_revenue / actual_spend', 'ratio', 'ecommerce', true),
  ('ECOM_CPA', 'Cost per Purchase (CPA)', 'ecommerce', 'actual_spend / purchases', 'currency', 'ecommerce', false),
  ('ECOM_AOV', 'Average Order Value', 'ecommerce', 'gross_revenue / orders', 'currency', 'ecommerce', true),
  ('RETAIL_CPL', 'Cost per Lead (CPL)', 'retail', 'actual_spend / leads', 'currency', 'retail', false),
  ('RETAIL_CPV', 'Cost per Store Visit', 'retail', 'actual_spend / store_visits', 'currency', 'retail', false)
on conflict (code) do nothing;

create table if not exists public.column_mappings (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  report_type text not null check (report_type in ('media_plan', 'ads_spend', 'performance', 'supporting')),
  template_name text not null,
  template_version text not null default 'v1',
  sheet_name text,
  mapping_json jsonb not null default '{}'::jsonb,
  required_fields text[] not null default array['date', 'campaign_name'],
  is_default boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, report_type, template_name, template_version)
);

drop trigger if exists trg_column_mappings_updated_at on public.column_mappings;
create trigger trg_column_mappings_updated_at before update on public.column_mappings
for each row execute procedure public.tmi_touch_updated_at();

-- ============================================================================
-- 4. SUBMISSIONS, IMMUTABLE RAW ROWS, NORMALIZED METRICS & CORRECTIONS
-- ============================================================================

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id),
  submitted_by uuid not null references auth.users(id),
  report_type text not null check (report_type in ('media_plan', 'ads_spend', 'performance', 'supporting')),
  platform text not null default 'Not applicable',
  campaign_context text,
  period_start date not null,
  period_end date not null,
  granularity text not null default 'weekly' check (granularity in ('daily', 'weekly', 'monthly', 'custom_aggregate')),
  data_source_label text not null default 'agency_reported' check (data_source_label in ('agency_reported', 'platform_attributed', 'ga4_attributed', 'turtle_verified')),
  attribution_window text not null default 'Unspecified',
  -- Summary totals (derived from normalized rows or declared for PDF/supporting docs)
  planned_spend numeric(14,2) not null default 0 check (planned_spend >= 0),
  actual_spend numeric(14,2) not null default 0 check (actual_spend >= 0),
  agency_fees numeric(14,2) not null default 0 check (agency_fees >= 0),
  creative_cost numeric(14,2) not null default 0 check (creative_cost >= 0),
  taxes_other numeric(14,2) not null default 0 check (taxes_other >= 0),
  revenue numeric(14,2) not null default 0 check (revenue >= 0),
  conversions integer not null default 0 check (conversions >= 0),
  leads integer not null default 0 check (leads >= 0),
  store_visits integer not null default 0 check (store_visits >= 0),
  notes text,
  -- Immutable raw file metadata
  file_path text not null,
  file_name text not null,
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  file_mime_type text,
  checksum_sha256 text,
  parser_version text default 'tmi-parser-2.0',
  original_headers jsonb,
  mapping_profile_id uuid references public.column_mappings(id) on delete set null,
  row_count integer not null default 0 check (row_count >= 0),
  validation_summary jsonb,
  -- Revision history (never overwrite original submission)
  parent_submission_id uuid references public.submissions(id) on delete restrict,
  revision_number integer not null default 1 check (revision_number >= 1),
  is_latest_revision boolean not null default true,
  -- Workflow status & review
  status text not null default 'submitted' check (status in ('draft', 'submitted', 'correction', 'approved', 'locked', 'overdue')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_comment text,
  locked_by uuid references auth.users(id),
  locked_at timestamptz,
  unlock_reason text,
  updated_at timestamptz not null default now(),
  constraint valid_reporting_period check (period_end >= period_start)
);

create index if not exists submissions_agency_period_idx on public.submissions(agency_id, period_start, period_end);
create index if not exists submissions_status_idx on public.submissions(status);
create index if not exists submissions_checksum_idx on public.submissions(agency_id, checksum_sha256);
create index if not exists submissions_parent_idx on public.submissions(parent_submission_id);

drop trigger if exists trg_submissions_updated_at on public.submissions;
create trigger trg_submissions_updated_at before update on public.submissions
for each row execute procedure public.tmi_touch_updated_at();

-- Prevent silent modification of locked submissions unless explicitly unlocked by admin with a reason
create or replace function public.tmi_guard_locked_submission()
returns trigger language plpgsql as $$
begin
  if old.status = 'locked' then
    if not public.tmi_is_admin() then
      raise exception 'Locked submissions can only be reopened by a Turtle Admin.';
    end if;
    if new.status = 'locked' then
      raise exception 'Submission is locked. Reopen it with a recorded reason before making changes.';
    end if;
    if coalesce(trim(new.unlock_reason), '') = '' then
      raise exception 'Reopening a locked submission requires a non-empty unlock_reason.';
    end if;
  end if;
  -- Never allow overwriting immutable file metadata after initial insert
  if new.file_path <> old.file_path or new.file_name <> old.file_name or coalesce(new.checksum_sha256, '') <> coalesce(old.checksum_sha256, '') then
    raise exception 'Original file metadata is immutable. Upload a new revision instead.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_locked_submission on public.submissions;
create trigger trg_guard_locked_submission before update on public.submissions
for each row execute procedure public.tmi_guard_locked_submission();

-- Separate table for immutable imported raw rows (original headers preserved)
create table if not exists public.submission_raw_rows (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  agency_id uuid not null references public.agencies(id),
  row_index integer not null check (row_index >= 1),
  raw_data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists raw_rows_submission_idx on public.submission_raw_rows(submission_id);

-- Normalized reporting fact table (daily or explicitly marked aggregate grain)
create table if not exists public.campaign_metrics (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  agency_id uuid not null references public.agencies(id),
  metric_date date, -- populated ONLY when row is true daily grain
  period_start date not null,
  period_end date not null,
  granularity text not null check (granularity in ('daily', 'weekly', 'monthly', 'custom_aggregate')),
  platform text not null default 'Not applicable',
  campaign_name text not null default 'Unspecified Campaign',
  data_source_label text not null default 'agency_reported' check (data_source_label in ('agency_reported', 'platform_attributed', 'ga4_attributed', 'turtle_verified')),
  attribution_window text not null default 'Unspecified',
  -- Common media & budget metrics
  planned_spend numeric(14,2) not null default 0 check (planned_spend >= 0),
  actual_spend numeric(14,2) not null default 0 check (actual_spend >= 0),
  committed_spend numeric(14,2) not null default 0 check (committed_spend >= 0),
  agency_fees numeric(14,2) not null default 0 check (agency_fees >= 0),
  creative_cost numeric(14,2) not null default 0 check (creative_cost >= 0),
  taxes_other numeric(14,2) not null default 0 check (taxes_other >= 0),
  impressions bigint not null default 0 check (impressions >= 0),
  reach bigint not null default 0 check (reach >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  link_clicks bigint not null default 0 check (link_clicks >= 0),
  outbound_clicks bigint not null default 0 check (outbound_clicks >= 0),
  landing_page_views bigint not null default 0 check (landing_page_views >= 0),
  sessions bigint not null default 0 check (sessions >= 0),
  -- E-commerce metrics (Meraqi & Asymmetrique)
  product_views bigint not null default 0 check (product_views >= 0),
  add_to_cart bigint not null default 0 check (add_to_cart >= 0),
  checkouts bigint not null default 0 check (checkouts >= 0),
  purchases integer not null default 0 check (purchases >= 0),
  orders integer not null default 0 check (orders >= 0),
  gross_revenue numeric(14,2) not null default 0 check (gross_revenue >= 0),
  net_revenue numeric(14,2) not null default 0 check (net_revenue >= 0),
  refunds_rto numeric(14,2) not null default 0 check (refunds_rto >= 0),
  platform_attributed_revenue numeric(14,2) not null default 0 check (platform_attributed_revenue >= 0),
  backend_verified_revenue numeric(14,2), -- null = Not Connected
  -- Retail metrics (XPert)
  leads integer not null default 0 check (leads >= 0),
  qualified_leads integer not null default 0 check (qualified_leads >= 0),
  store_visits integer not null default 0 check (store_visits >= 0),
  verified_store_visits integer, -- null = Not Connected
  store_sales numeric(14,2) not null default 0 check (store_sales >= 0),
  offline_attributed_sales numeric(14,2), -- null = Not Connected
  created_at timestamptz not null default now(),
  constraint valid_cm_dates check (period_end >= period_start),
  constraint daily_requires_metric_date check (granularity <> 'daily' or metric_date is not null)
);

create index if not exists cm_agency_date_idx on public.campaign_metrics(agency_id, period_start, period_end);
create index if not exists cm_submission_idx on public.campaign_metrics(submission_id);

-- Logged admin corrections (never silently edit submitted data)
create table if not exists public.submission_corrections (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  agency_id uuid not null references public.agencies(id),
  corrected_by uuid not null references auth.users(id),
  field_name text not null,
  old_value text,
  new_value text,
  reason text not null check (length(trim(reason)) >= 5),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 5. APPEND-ONLY AUDIT LOGS
-- ============================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  actor_role text,
  agency_id uuid references public.agencies(id),
  action text not null, -- e.g. login, upload, approve, request_correction, lock_period, reopen_period, data_correction, config_update, user_update
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);
create index if not exists audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);

-- Automatic audit logging trigger on submission status changes
create or replace function public.tmi_audit_submission_change()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if tg_op = 'INSERT' then
    insert into public.audit_logs (actor_id, actor_role, agency_id, action, entity_type, entity_id, details)
    values (
      auth.uid(), v_role, new.agency_id,
      case when new.parent_submission_id is not null then 'upload_revision' else 'upload_submission' end,
      'submission', new.id::text,
      jsonb_build_object('report_type', new.report_type, 'status', new.status, 'revision', new.revision_number, 'file_name', new.file_name)
    );
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.audit_logs (actor_id, actor_role, agency_id, action, entity_type, entity_id, details)
    values (
      auth.uid(), v_role, new.agency_id,
      'status_' || new.status,
      'submission', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status, 'review_comment', new.review_comment, 'unlock_reason', new.unlock_reason)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_submission on public.submissions;
create trigger trg_audit_submission after insert or update on public.submissions
for each row execute procedure public.tmi_audit_submission_change();

-- ============================================================================
-- 6. ROW LEVEL SECURITY (RLS) POLICIES ON EVERY TABLE
-- ============================================================================

alter table public.agencies enable row level security;
alter table public.profiles enable row level security;
alter table public.reporting_periods enable row level security;
alter table public.agency_budgets enable row level security;
alter table public.kpi_definitions enable row level security;
alter table public.column_mappings enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_raw_rows enable row level security;
alter table public.campaign_metrics enable row level security;
alter table public.submission_corrections enable row level security;
alter table public.audit_logs enable row level security;

-- AGENCIES: management/admin/analyst see all; active agency sees ONLY its own agency
drop policy if exists "authenticated users read agencies" on public.agencies;
drop policy if exists "active users read permitted agencies" on public.agencies;
create policy "active users read permitted agencies" on public.agencies
for select to authenticated
using (public.tmi_is_management() or id = public.tmi_my_agency_id());

drop policy if exists "admins manage agencies" on public.agencies;
create policy "admins manage agencies" on public.agencies
for all to authenticated
using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- PROFILES: users read own profile; admins read/update all profiles
drop policy if exists "read own profile or admin" on public.profiles;
create policy "read own profile or admin" on public.profiles
for select to authenticated
using (id = auth.uid() or public.tmi_is_admin());

drop policy if exists "admins update profiles" on public.profiles;
create policy "admins update profiles" on public.profiles
for update to authenticated
using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- REPORTING PERIODS: active users read; admins manage
drop policy if exists "active users read reporting periods" on public.reporting_periods;
create policy "active users read reporting periods" on public.reporting_periods
for select to authenticated using (public.tmi_is_active_user());

drop policy if exists "admins manage reporting periods" on public.reporting_periods;
create policy "admins manage reporting periods" on public.reporting_periods
for all to authenticated using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- AGENCY BUDGETS: management reads all; agency reads own; admin manages
drop policy if exists "read own agency budgets or management" on public.agency_budgets;
create policy "read own agency budgets or management" on public.agency_budgets
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "admins manage agency budgets" on public.agency_budgets;
create policy "admins manage agency budgets" on public.agency_budgets
for all to authenticated using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- KPI DEFINITIONS: active users read visible KPIs; admin manages
drop policy if exists "active users read kpi definitions" on public.kpi_definitions;
create policy "active users read kpi definitions" on public.kpi_definitions
for select to authenticated
using (
  public.tmi_is_admin()
  or (public.tmi_is_management() and visible_to_management = true)
  or (public.tmi_my_agency_id() is not null and visible_to_agency = true)
);

drop policy if exists "admins manage kpi definitions" on public.kpi_definitions;
create policy "admins manage kpi definitions" on public.kpi_definitions
for all to authenticated using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- COLUMN MAPPINGS: agency reads/inserts own mappings; admin manages all
drop policy if exists "read own agency mappings or management" on public.column_mappings;
create policy "read own agency mappings or management" on public.column_mappings
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "agency saves own mappings" on public.column_mappings;
create policy "agency saves own mappings" on public.column_mappings
for insert to authenticated
with check (agency_id = public.tmi_my_agency_id());

drop policy if exists "admins manage column mappings" on public.column_mappings;
create policy "admins manage column mappings" on public.column_mappings
for all to authenticated using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- SUBMISSIONS: strict agency tenant isolation
drop policy if exists "read own agency submissions or management" on public.submissions;
create policy "read own agency submissions or management" on public.submissions
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "agency inserts own submissions" on public.submissions;
create policy "agency inserts own submissions" on public.submissions
for insert to authenticated
with check (
  submitted_by = auth.uid()
  and agency_id = public.tmi_my_agency_id()
  and status in ('draft', 'submitted')
);

-- Agency can only update their own DRAFT to submit it (cannot approve/lock or edit submitted)
drop policy if exists "agency submits own draft" on public.submissions;
create policy "agency submits own draft" on public.submissions
for update to authenticated
using (
  agency_id = public.tmi_my_agency_id()
  and submitted_by = auth.uid()
  and status = 'draft'
)
with check (
  agency_id = public.tmi_my_agency_id()
  and submitted_by = auth.uid()
  and status in ('draft', 'submitted')
);

drop policy if exists "admins review submissions" on public.submissions;
drop policy if exists "reviewers update submissions" on public.submissions;
create policy "reviewers update submissions" on public.submissions
for update to authenticated
using (public.tmi_is_reviewer())
with check (
  public.tmi_is_admin()
  or (public.tmi_is_reviewer() and status in ('approved', 'correction'))
);

-- SUBMISSION RAW ROWS: immutable once inserted; agency isolated
drop policy if exists "read own raw rows or management" on public.submission_raw_rows;
create policy "read own raw rows or management" on public.submission_raw_rows
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "agency inserts own raw rows" on public.submission_raw_rows;
create policy "agency inserts own raw rows" on public.submission_raw_rows
for insert to authenticated
with check (agency_id = public.tmi_my_agency_id());

-- CAMPAIGN METRICS: normalized facts; agency isolated
drop policy if exists "read own campaign metrics or management" on public.campaign_metrics;
create policy "read own campaign metrics or management" on public.campaign_metrics
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "agency inserts own campaign metrics" on public.campaign_metrics;
create policy "agency inserts own campaign metrics" on public.campaign_metrics
for insert to authenticated
with check (agency_id = public.tmi_my_agency_id());

drop policy if exists "admins manage campaign metrics" on public.campaign_metrics;
create policy "admins manage campaign metrics" on public.campaign_metrics
for all to authenticated using (public.tmi_is_admin()) with check (public.tmi_is_admin());

-- SUBMISSION CORRECTIONS: agency sees own; admin/analyst reads all; admin inserts
drop policy if exists "read own corrections or management" on public.submission_corrections;
create policy "read own corrections or management" on public.submission_corrections
for select to authenticated
using (public.tmi_is_management() or agency_id = public.tmi_my_agency_id());

drop policy if exists "admins log corrections" on public.submission_corrections;
create policy "admins log corrections" on public.submission_corrections
for insert to authenticated
with check (public.tmi_is_admin() and corrected_by = auth.uid());

-- AUDIT LOGS: append-only! Admins read all; active users can append their own action events; NO update/delete.
drop policy if exists "admins read audit logs" on public.audit_logs;
create policy "admins read audit logs" on public.audit_logs
for select to authenticated
using (public.tmi_is_admin());

drop policy if exists "active users append own audit logs" on public.audit_logs;
create policy "active users append own audit logs" on public.audit_logs
for insert to authenticated
with check (public.tmi_is_active_user() and actor_id = auth.uid());

-- ============================================================================
-- 7. PRIVATE FILE STORAGE BUCKET & ISOLATION POLICIES
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tmi-reports',
  'tmi-reports',
  false,
  26214400, -- 25 MB limit
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv',
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage paths: <agency_uuid>/<auth_user_uuid>/<uuid>-<sanitized_filename>
-- Agency users can upload ONLY to their own agency/user path (no overwrite/update/delete).
drop policy if exists "agency uploads to own folder" on storage.objects;
create policy "agency uploads to own folder" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'tmi-reports'
  and (storage.foldername(name))[1] = public.tmi_my_agency_id()::text
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- Agency users can read files in their own agency folder (supporting multi-user agency teams).
-- Admin, Management, and Analyst can read all report files.
drop policy if exists "read own agency files or admin" on storage.objects;
drop policy if exists "read own agency files or management" on storage.objects;
create policy "read own agency files or management" on storage.objects
for select to authenticated
using (
  bucket_id = 'tmi-reports'
  and (
    public.tmi_is_management()
    or (storage.foldername(name))[1] = public.tmi_my_agency_id()::text
  )
);

-- Only Turtle Admins can delete files (e.g. retention/compliance cleanup).
drop policy if exists "admins delete report files" on storage.objects;
create policy "admins delete report files" on storage.objects
for delete to authenticated
using (bucket_id = 'tmi-reports' and public.tmi_is_admin());

-- ============================================================================
-- 8. INITIAL PROVISIONING SQL TEMPLATES (Run manually for first Admin only)
-- ============================================================================
-- 1. Disable public sign-ups in Supabase Authentication -> Providers -> Email.
-- 2. Invite your first Turtle Admin user in Supabase Authentication -> Users.
-- 3. Activate the Admin profile (replace email):
--    update public.profiles p
--    set role = 'admin', active = true, agency_id = null, display_name = 'Turtle Admin', mfa_enforced = true
--    from auth.users u where p.id = u.id and lower(u.email) = lower('admin@turtle.example');
-- 4. Deploy supabase/functions/admin-manage-user so Admin can invite and manage
--    Meraqi (11111111-1111-4111-8111-111111111111),
--    XPert (22222222-2222-4222-8222-222222222222),
--    Asymmetrique (33333333-3333-4333-8333-333333333333),
--    Management, and Analyst accounts securely without exposing service_role keys.
