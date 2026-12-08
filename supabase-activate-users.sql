-- Turtle Marketing Intelligence (TMI) - Step 2 User Activation Script
-- Run this in Supabase SQL Editor AFTER creating the 4 test users in Authentication -> Users.

-- 1. Backfill profile rows in case users were created before the trigger ran
insert into public.profiles (id, email, display_name, role, active)
select id, email, split_part(email, '@', 1), 'agency', false
from auth.users
on conflict (id) do nothing;

-- 2. Assign roles and agency isolation (replace emails if you used different ones)
update public.profiles p
set role = 'admin', active = true, agency_id = null, display_name = 'Turtle Admin'
from auth.users u
where p.id = u.id and lower(u.email) = lower('admin@turtle-test.local');

update public.profiles p
set role = 'agency', active = true, agency_id = '11111111-1111-4111-8111-111111111111', display_name = 'Meraqi User'
from auth.users u
where p.id = u.id and lower(u.email) = lower('meraqi@turtle-test.local');

update public.profiles p
set role = 'agency', active = true, agency_id = '22222222-2222-4222-8222-222222222222', display_name = 'XPert User'
from auth.users u
where p.id = u.id and lower(u.email) = lower('xpert@turtle-test.local');

update public.profiles p
set role = 'agency', active = true, agency_id = '33333333-3333-4333-8333-333333333333', display_name = 'Asymmetrique User'
from auth.users u
where p.id = u.id and lower(u.email) = lower('asym@turtle-test.local');

-- 3. Verify all accounts are active with the right role & agency
select u.email, p.display_name, p.role, p.agency_id, p.active
from auth.users u
left join public.profiles p on p.id = u.id
order by p.role, u.email;
